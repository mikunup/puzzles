'use strict';
const { app, BrowserWindow, Menu, shell, ipcMain } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(__dirname, 'datas');

// アプリで開くページ。ページを追加するときは、この表に1行足す（メニュー「表示」にも並ぶ）
//   file：リポジトリ直下の HTML
//   data：electron/datas/ の保存ファイル。ページは globalThis.puzzlesFile で読み書きする（省略するとファイル保存なし）
//   accelerator：メニュー「表示」から開くキー（省略可）
const PAGES = {
  outline: { label: 'アウトライン', file: 'outline.html', data: 'outline.json', accelerator: 'CmdOrCtrl+Shift+H' },
  business_flow: { label: '業務フロー図', file: 'business_flow.html', data: 'business_flow.json', accelerator: 'CmdOrCtrl+Shift+B' },
};
// 起動時に開くページ。npm start -- --page=<ページ名>（npm run flow など）で別のページから開く
const DEFAULT_PAGE = 'outline';
// アプリ内の localStorage（バックアップ・今日のタスクの直前の結果）の置き場所。
// package.json の name を puzzles-outline から変えても以前のデータを読めるよう、元のフォルダ名に固定する
app.setPath('userData', path.join(app.getPath('appData'), 'puzzles-outline'));
const MAX_BYTES = 50 * 1024 * 1024;
const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TODAY_TIMEOUT_MS = 180 * 1000;
const TODAY_MAX_OUTPUT = 1024 * 1024;
// /today に許可するツール：未完了タスクのツリー取得（node スクリプト）と読み取りだけ
const TODAY_TOOLS = 'Bash(node scripts/outline_tree.mjs:*),Read';

const pagePath = (name) => path.join(ROOT, PAGES[name].file);

function startPage() {
  const arg = process.argv.find((a) => a.startsWith('--page='));
  const name = arg ? arg.slice('--page='.length) : DEFAULT_PAGE;
  if (Object.hasOwn(PAGES, name)) return name;
  console.error(`ページ「${name}」はありません。${Object.keys(PAGES).join('・')} から指定してください。${DEFAULT_PAGE} を開きます。`);
  return DEFAULT_PAGE;
}

// IPC の送り元が表示しているページ名（表にないページなら null）
function senderPage(e) {
  try {
    const file = fileURLToPath(e.senderFrame.url);
    return Object.keys(PAGES).find((name) => pagePath(name) === file) || null;
  } catch {
    return null;
  }
}

// 送り元が page を表示していて、そのページに保存ファイルがあるときだけパスを返す。
// ページを切り替えた直後に前のページから届いた保存で、別のページのファイルを上書きしないため
function dataFileFor(e, page) {
  if (typeof page !== 'string' || !Object.hasOwn(PAGES, page) || !PAGES[page].data || senderPage(e) !== page) return null;
  return path.join(DATA_DIR, PAGES[page].data);
}

// 表示中のページに対応する electron/datas/ の JSON ファイルを保存・読み込みする
ipcMain.on('puzzles-file:info', (e) => {
  const page = senderPage(e);
  e.returnValue = page && PAGES[page].data ? { page, label: 'datas/' + PAGES[page].data } : null;
});

ipcMain.on('puzzles-file:load', (e, page) => {
  const file = dataFileFor(e, page);
  try {
    e.returnValue = file && fs.existsSync(file) ? fs.readFileSync(file, 'utf-8') : null;
  } catch (err) {
    console.error('読み込みに失敗しました:', err);
    e.returnValue = null;
  }
});

ipcMain.handle('puzzles-file:save', (e, page, json) => {
  const file = dataFileFor(e, page);
  if (!file) return '表示中のページと保存先が一致しません。';
  if (typeof json !== 'string' || Buffer.byteLength(json) > MAX_BYTES) return '保存データが不正です。';
  try {
    const text = JSON.stringify(JSON.parse(json), null, 2) + '\n';
    fs.mkdirSync(DATA_DIR, { recursive: true });
    // 書き込み途中で終了してもファイルが壊れないよう、一時ファイルに書いてから置き換える
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, text, 'utf-8');
    fs.renameSync(tmp, file);
    return true;
  } catch (err) {
    console.error('保存に失敗しました:', err);
    return String(err.message || err);
  }
});

// 「今日のタスク」：electron/ を作業フォルダに claude -p "/today …" を実行する（同時に1つまで）
let todayChild = null;

function stopToday() {
  if (todayChild) { todayChild.kill(); todayChild = null; }
}

ipcMain.handle('today:run', (_e, args) => {
  if (todayChild) return { ok: false, error: 'すでに実行中です。' };
  // 引数は制御文字を除き、100文字までにする。shell を通さずに起動する
  const text = String(args ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 100);
  return new Promise((resolve) => {
    let out = '', err = '', settled = false;
    const finish = (result) => { if (!settled) { settled = true; clearTimeout(timer); todayChild = null; resolve(result); } };
    const child = spawn(CLAUDE_BIN, ['-p', ('/today ' + text).trim(), '--allowedTools', TODAY_TOOLS], {
      cwd: __dirname, shell: false, stdio: ['ignore', 'pipe', 'pipe'],
    });
    todayChild = child;
    child.stdout.setEncoding('utf-8');
    child.stderr.setEncoding('utf-8');
    const timer = setTimeout(() => { child.kill(); finish({ ok: false, error: '180秒を超えたため中止しました。' }); }, TODAY_TIMEOUT_MS);
    child.stdout.on('data', (d) => { if (out.length < TODAY_MAX_OUTPUT) out += d; });
    child.stderr.on('data', (d) => { if (err.length < TODAY_MAX_OUTPUT) err += d; });
    child.on('error', (e) => finish({
      ok: false,
      error: e.code === 'ENOENT'
        ? `claude が見つかりません（${CLAUDE_BIN}）。環境変数 CLAUDE_BIN に claude のパスを指定して起動してください。`
        : String(e.message || e),
    }));
    child.on('close', (code, signal) => {
      if (signal) finish({ ok: false, canceled: true, error: '中止しました。' });
      else if (code === 0) finish({ ok: true, text: out });
      else finish({ ok: false, error: (err || out).trim() || `claude が終了コード ${code} で終了しました。` });
    });
  });
});

ipcMain.handle('today:cancel', () => { const running = !!todayChild; stopToday(); return running; });

function createWindow(page = startPage()) {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    title: PAGES[page].label + '｜puzzles',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  win.loadFile(pagePath(page));

  // リポジトリ内の HTML（README.html など）はアプリ内で遷移、外部リンクは既定ブラウザで開く
  const isLocal = (url) => url.startsWith('file://') && decodeURI(new URL(url).pathname).startsWith(ROOT);
  win.webContents.on('will-navigate', (e, url) => {
    if (!isLocal(url)) { e.preventDefault(); shell.openExternal(url); }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!isLocal(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

// outline.html・business_flow.html は Ctrl+R を「やり直す」に使うため、既定メニューのリロード（Ctrl/Cmd+R）を外す
function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { role: 'fileMenu' },
    { role: 'editMenu' },
    {
      label: '表示',
      submenu: [
        ...Object.keys(PAGES).map((name) => ({
          label: PAGES[name].label,
          accelerator: PAGES[name].accelerator,
          click: (_, w) => w && w.loadFile(pagePath(name)),
        })),
        { type: 'separator' },
        { label: '再読み込み', accelerator: 'F5', role: 'reload' },
        { role: 'toggleDevTools', accelerator: isMac ? 'Alt+Cmd+I' : 'Ctrl+Shift+I' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', stopToday);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
