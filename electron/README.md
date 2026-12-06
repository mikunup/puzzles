# puzzles デスクトップ版（Electron）

リポジトリ直下の HTML を、Electron のデスクトップアプリとして起動するためのフォルダです。
現在は次のページに対応し、編集内容をページごとの保存ファイル（`datas/`）に都度保存します（[ADR-0015](../adr/adr-0015-open-pages-in-electron-by-page-table.md)）。

| ページ名 | HTML | 保存ファイル | メニュー「表示」のキー |
| --- | --- | --- | --- |
| `outline` | [outline.html](../outline.html)（アウトライン） | `datas/outline.json` | Cmd/Ctrl + Shift + H |
| `business_flow` | [business_flow.html](../business_flow.html)（業務フロー図） | `datas/business_flow.json` | Cmd/Ctrl + Shift + B |

## 起動方法

```sh
cd electron
npm install
npm start          # アウトラインを開く
npm run flow       # 業務フロー図を開く
```

ほかのページから開くときは `npm start -- --page=<ページ名>` を使います（例：`npm start -- --page=business_flow`）。
起動後は、メニュー「表示」から各ページへ切り替えられます。

## ファイル構成

| ファイル | 内容 |
| --- | --- |
| `package.json` | Electron の依存関係と `npm start`・`npm run flow` スクリプト |
| `main.js` | ページの対応表（`PAGES`）・ウィンドウ作成・メニュー・リンクの扱い・JSON ファイルの読み書き |
| `preload.js` | 表示中のページから保存ファイルを読み書きし、「今日のタスク」を実行するための橋渡し |
| `.claude/commands/today.md` | Claude Code の `/today` コマンド（今日のタスクの提案） |
| `scripts/outline_tree.mjs` | `datas/outline.json` の未完了タスクを階層とidつきで出力する（`/today` が使う。読むだけ） |
| `datas/outline.json` | アウトラインの保存データ（初回の編集時に自動作成。Git 管理外） |
| `datas/business_flow.json` | 業務フロー図の保存データ（初回の起動・編集時に自動作成。Git 管理外） |

## ページの追加

`main.js` の `PAGES` に1行足します。メニュー「表示」にも自動で並びます。

```js
const PAGES = {
  outline: { label: 'アウトライン', file: 'outline.html', data: 'outline.json', accelerator: 'CmdOrCtrl+Shift+H' },
  // ページ名: { label: メニューの表示名, file: リポジトリ直下の HTML, data: datas/ の保存ファイル, accelerator: キー（省略可） }
};
```

- `data` を書いたページだけに、`preload.js` が `globalThis.puzzlesFile`（`label`・`load()`・`save(json)`）を公開します。HTML 側は `puzzlesFile` があるときだけファイルに保存し、ないとき（ブラウザ版・表にないページ）はこれまでどおり localStorage にだけ保存します。
- 保存先は、表示中のページに対応するファイルに限ります。メインプロセスが送り元のページを確かめるため、ページを切り替えた直後に前のページから届いた保存で、別のページのファイルを上書きしません。
- 起動時に開くページを増やすときは、`package.json` の `scripts` に `electron . --page=<ページ名>` を追加します。

## アプリの動作

- **データの保存**：編集するたびに、ページに対応する `electron/datas/*.json` へ自動保存します。形式は「全タブをJSON保存」と同じなので、ブラウザ版の読み込み（アウトラインは「読み込み」、業務フロー図は「JSON読み込み」）でそのまま開けます。
  - 一時ファイルに書いてから置き換えるため、保存中にアプリが終了してもファイルは壊れません。
  - 起動時は保存ファイルを読み込みます。ファイルがないときは、アプリ内の localStorage（バックアップとして並行して保存）から読み込みます。
  - ブラウザ版の outline.html・business_flow.html は、これまでどおりブラウザ内（localStorage）にだけ保存します。
  - アプリ内の localStorage は、以前の版（`package.json` の `name` が `puzzles-outline`）と同じフォルダを使い続けます。
- **ファイル書き出し**：アウトラインの「全タブをJSON保存」「Markdown保存」、業務フロー図の「このタブをJSON保存」「全タブをJSON保存」「Markdown保存」「HTML保存」を押すと、保存ダイアログが開きます。業務フロー図の「印刷・PDF」は印刷ダイアログを開きます。
- **リンク**：README.html・「資料一覧へ」などリポジトリ内の HTML はアプリ内で開き、外部リンクは既定のブラウザで開きます。

## 業務フロー図（Electron 版）

- **保存状態**：業務名の右に、`datas/business_flow.json に保存済み` などの保存状態を表示します。保存できないときは「ファイルに保存できません：理由」を表示し、画面下にも通知します。フッターの説明も保存先に合わせて変わります。
- **保存ファイルが読めないとき**：`datas/business_flow.json` が壊れているなどで読み込めないときは、localStorage のバックアップから開き、「ファイルを読み込めませんでした」と表示します。ファイルは、利用者が編集するまで上書きしません。
- **業務分析の更新フローは変わりません**：`business_flow.md` は、これまでどおり `business_flow.html` 内の初期データから `node build_model_markdown.mjs` で生成します。`datas/business_flow.json` を直接 MD にする仕組みはありません。資料へ反映するときは、保存ファイル（または「全タブをJSON保存」で書き出した JSON）の内容を HTML の初期データへ反映してから MD を生成します（ADR-0010・ADR-0012）。
- オブジェクトモデル（`object_model.html`）は、まだ対応表に入っていません。README.html のリンクからアプリ内で開けますが、ファイルには保存せず、アプリ内の localStorage にだけ保存します。

## アウトライン：今日のタスク（Electron 版のみ）

画面上部のカレンダーアイコンからダイアログを開き、「実行」を押すと、Claude Code に未完了タスクから今日の作業を提案させます。提案した項目には **✦**（AIフォーカス）が付き、上位の階層が自動で展開されます。

- **必要なもの**：[Claude Code](https://docs.claude.com/claude-code) の `claude` コマンドとログイン済みの環境。Finder などから起動して `claude` が見つからないときは、環境変数 `CLAUDE_BIN` にパスを指定して起動します（例：`CLAUDE_BIN="$(which claude)" npm start`）。
- **引数**：「件数 タブ名」の順に入力します（例：`3 タスク整理`）。省略時は5件・アーカイブタブ以外の全タブです。「現在のタブ」で表示中のタブ名を入れられます。
- **実行の仕組み**：`electron/` を作業フォルダにして `claude -p "/today <引数>" --allowedTools "Bash(node scripts/outline_tree.mjs:*),Read"` を実行します。
  - `/today` は `electron/.claude/commands/today.md` に定義しています。Claude Code はプロジェクトのコマンドを作業フォルダの `.claude/commands/` から読むため、リポジトリ直下ではなく `electron/` の下に置いています。リポジトリ直下で `claude` を起動したときには `/today` は使えません。
  - 許可するツールは、未完了タスクのツリーを出力する `node scripts/outline_tree.mjs` と `Read` だけです。`datas/outline.json` は読むだけで、変更しません。
  - 引数は制御文字を除いて100文字までにし、シェルを通さず（`shell: false`）に起動します。
  - 180秒を超えると中止します。実行中は「中止」で止められ、アプリを終了したときも止めます。同時に実行できるのは1つだけです。
- **結果**：提案はMarkdownで表示します。末尾の ```focus-ids``` ブロックにある項目のidに ✦ を付け直します（前回の ✦ は外します）。直前の結果はアプリ内の localStorage（`puzzles.outline.today.v1`）に残り、次に開いたときにも表示されます。「コピー」でMarkdownをコピーできます。
- **✦ を外す**：行の ✦ をクリックすると、その項目のマークだけ外れます（u で元に戻せます）。
- ブラウザ版の outline.html には `claude` を実行する仕組みがないため、カレンダーアイコンは表示しません。

## アウトライン：アーカイブと今日のふりかえり（ブラウザ版・Electron 版）

- **アーカイブ（Shift+a）**：選択した完了項目を「アーカイブ」タブ（初回に自動作成）の日付見出し（例：`2026-11-12（木）`）の下へ、元の親の階層ごと移します。
  - 子がある項目は子孫がすべて ✓、子がない項目は自分が ✓ のときに移せます。未完了の子がある項目は移さず、メッセージを表示します。
  - 子を移して親が空になったら、親も上へ順に移します。以前に子だけ移して空で残った親も、アーカイブタブに同じ階層があれば移せます。
  - アーカイブタブの親は、日付見出しからの項目名の並びが同じものを1つにまとめます。同じ日に同じ名前の階層から移した項目は、別のタブから移したものでも同じ親の下に入ります。
  - アーカイブタブの項目はアーカイブできません。元に戻す（u）で取り消せますが、時間がたってから元の場所へ戻す機能はありません。
- **今日のふりかえり**：旗アイコンから開きます。アーカイブタブ以外の全タブを対象に、次を表示します。
  - **やりきったこと**：アーカイブできる項目の一覧と ✓ の数。子がすべて ✓ の案件は親ごと1件にまとめます。
  - **✓ 済みで、未完了の子が残る項目**：表示するだけで、アーカイブしません。
  - **✦ AI提案の残り**：✦ が付いていて未完了の項目。
  - 「✓ N 件をアーカイブして一日を終える」で、やりきったことの項目をまとめてアーカイブします。

## アウトライン：保存データの項目

「今日のタスク」とアーカイブのため、保存データ（`datas/outline.json`・localStorage・JSON書き出し）に次の項目を追加しました。どちらも `true` のときだけ保存するため、以前のデータはそのまま読み込めます。

| 対象 | 項目 | 内容 |
| --- | --- | --- |
| 項目 | `aiFocus: true` | ✦（AIが今日のタスクとして提案した項目） |
| タブ | `archive: true` | アーカイブタブ |

## ショートカット

outline.html・business_flow.html では Ctrl+R を「やり直す」に使うため、Electron 標準メニューのリロード（Ctrl/Cmd+R）は外しています。ページ内のキー操作（業務フロー図の f：全画面、u／Ctrl+R：元に戻す／やり直す など）は、ブラウザ版と同じです。

| 操作 | キー |
| --- | --- |
| アウトラインを開く | Cmd/Ctrl + Shift + H |
| 業務フロー図を開く | Cmd/Ctrl + Shift + B |
| 再読み込み | F5 |
| 開発者ツール | Alt + Cmd + I（macOS）／ Ctrl + Shift + I（Windows・Linux） |
| ウィンドウの全画面 | Ctrl + Cmd + F（macOS）／ F11（Windows・Linux） |

## トラブルシューティング

### `Electron failed to install correctly` と表示される

Node v26 などの新しいバージョンでは、`npm install` 時に Electron 本体の zip 展開がエラーなしで途中終了することがあります。
`electron` フォルダで次を実行し、キャッシュ済みの zip を手動で展開してください（macOS / Apple Silicon の例）。

```sh
cd node_modules/electron && rm -rf dist && mkdir dist && \
ditto -x -k ~/Library/Caches/electron/*/electron-v33*darwin-arm64.zip dist && \
printf 'Electron.app/Contents/MacOS/Electron' > path.txt
```

Node 22 LTS を使うと、この問題は起きにくくなります。

### `Cannot read properties of undefined (reading 'whenReady')` と表示される

環境変数 `ELECTRON_RUN_AS_NODE` が設定されていると、Electron が Node として動き、アプリが起動しません。
VS Code 関連のツールから起動したときに設定されていることがあります。外して起動してください。

```sh
env -u ELECTRON_RUN_AS_NODE npm start
```
