'use strict';
// 表示中のページから electron/datas/ の JSON ファイルを読み書きするための橋渡し
const { contextBridge, ipcRenderer } = require('electron');

// 保存ファイルはページごとに main.js の PAGES で決まる。保存ファイルがないページには puzzlesFile を公開しない
const fileInfo = ipcRenderer.sendSync('puzzles-file:info');
if (fileInfo) {
  contextBridge.exposeInMainWorld('puzzlesFile', {
    label: fileInfo.label,
    // 起動時に同期で読み込む（ファイルがなければ null）
    load: () => ipcRenderer.sendSync('puzzles-file:load', fileInfo.page),
    // 変更のたびに保存する（成功で true、失敗でエラーメッセージを返す Promise）
    save: (json) => ipcRenderer.invoke('puzzles-file:save', fileInfo.page, json),
  });
}

// 「今日のタスク」：claude -p "/today <引数>" を実行する（{ ok, text } または { ok: false, error } を返す Promise）
contextBridge.exposeInMainWorld('puzzlesToday', {
  run: (args) => ipcRenderer.invoke('today:run', String(args ?? '')),
  cancel: () => ipcRenderer.invoke('today:cancel'),
});
