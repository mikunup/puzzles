'use strict';
const { app, BrowserWindow, Menu, shell, ipcMain } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(__dirname, 'datas');

// アプリで開くページ。ページを追加するときは、この表に1行足し、package.json の scripts に
// "<ページ名>": "electron . --page=<ページ名>" を足す。1回の起動で開くのは1ページだけ
//   file：リポジトリ直下の HTML
//   data：electron/datas/ の保存ファイル。ページは globalThis.puzzlesFile で読み書きする
//   userData：アプリ内の localStorage などの置き場所（appData 直下のフォルダ名）。ページごとに分ける
const PAGES = {
  // アウトラインは以前の版（package.json の name が puzzles-outline）のフォルダを使い続ける
  outline: { label: 'アウトライン', file: 'outline.html', data: 'outline.json', userData: 'puzzles-outline' },
  business_flow: { label: '業務フロー図', file: 'business_flow.html', data: 'business_flow.json', userData: 'puzzles-business_flow' },
  object_model: { label: 'オブジェクトモデル', file: 'object_model.html', data: 'object_model.json', userData: 'puzzles-object_model' },
};
// --page を付けずに起動したとき（npm start）に開くページ
const DEFAULT_PAGE = 'outline';
const PAGE = startPage();
// 保存領域をページごとに分ける。localStorage（バックアップ・今日のタスクの直前の結果）もページごとのフォルダに置く
app.setPath('userData', path.join(app.getPath('appData'), PAGES[PAGE].userData));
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

// IPC の送り元が、起動したページを表示しているときだけ PAGE を返す。
// リンクから別の HTML（README.html・ほかのページ）へ移ったときは保存ファイルを渡さず、別のページの保存領域と混ぜない
function senderPage(e) {
  try {
    return fileURLToPath(e.senderFrame.url) === pagePath(PAGE) ? PAGE : null;
  } catch {
    return null;
  }
}

// 送り元が page を表示しているときだけ、そのページの保存ファイルのパスを返す
function dataFileFor(e, page) {
  if (page !== PAGE || senderPage(e) !== page) return null;
  return path.join(DATA_DIR, PAGES[page].data);
}

// 表示中のページに対応する electron/datas/ の JSON ファイルを保存・読み込みする
ipcMain.on('puzzles-file:info', (e) => {
  const page = senderPage(e);
  e.returnValue = page ? { page, label: 'datas/' + PAGES[page].data } : null;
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

function createWindow(page = PAGE) {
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

// outline.html・business_flow.html・object_model.html は Ctrl+R を「やり直す」に使うため、既定メニューのリロード（Ctrl/Cmd+R）を外す
function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { role: 'fileMenu' },
    { role: 'editMenu' },
    {
      label: '表示',
      submenu: [
        { label: PAGES[PAGE].label + 'へ戻る', accelerator: 'CmdOrCtrl+Shift+H', click: (_, w) => w && w.loadFile(pagePath(PAGE)) },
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

// 同じページは1つだけ起動する（保存ファイルと localStorage を2つのアプリで同時に書かないため）。
// 2つ目を起動したときは、起動済みのウィンドウを前面に出して終了する。別のページは同時に起動できる
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(start);
}

function start() {
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}

app.on('before-quit', stopToday);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
