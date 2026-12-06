# puzzles デスクトップ版（Electron）

リポジトリ直下の HTML を、Electron のデスクトップアプリとして起動するためのフォルダです。
ページごとに `npm run <ページ名>` で起動し、保存領域（保存ファイルとアプリ内の localStorage）もページごとに分けます（[ADR-0015](../adr/adr-0015-open-pages-in-electron-by-page-table.md)）。

| ページ名 | HTML | 起動 | 保存ファイル | アプリ内の localStorage |
| --- | --- | --- | --- | --- |
| `outline` | [outline.html](../outline.html)（アウトライン） | `npm run outline`（`npm start` も同じ） | `datas/outline.json` | `puzzles-outline` |
| `business_flow` | [business_flow.html](../business_flow.html)（業務フロー図） | `npm run business_flow` | `datas/business_flow.json` | `puzzles-business_flow` |
| `object_model` | [object_model.html](../object_model.html)（オブジェクトモデル） | `npm run object_model` | `datas/object_model.json` | `puzzles-object_model` |

アプリ内の localStorage は、OS のアプリデータのフォルダ（macOS は `~/Library/Application Support/`）の下に、ページごとのフォルダ名で置きます。

## 起動方法

```sh
cd electron
npm install
npm run outline         # アウトラインを開く（npm start も同じ）
npm run business_flow   # 業務フロー図を開く
npm run object_model    # オブジェクトモデルを開く
```

- 1回の起動で開くのは1ページだけです。別のページは、別のコマンドで同時に起動できます。
- 同じページをもう一度起動すると、起動済みのウィンドウを前面に出して、新しいほうは終了します（同じ保存ファイルを2つのアプリで同時に書かないため）。

## ファイル構成

| ファイル | 内容 |
| --- | --- |
| `package.json` | Electron の依存関係と、ページごとの起動スクリプト（`npm run outline`・`business_flow`・`object_model`）、保存ファイルから MD を作るスクリプト（`npm run md:business_flow`・`md:object_model`） |
| `main.js` | ページの対応表（`PAGES`）・保存領域の切り替え・ウィンドウ作成・メニュー・リンクの扱い・JSON ファイルの読み書き |
| `preload.js` | 起動したページから保存ファイルを読み書きし、「今日のタスク」を実行するための橋渡し |
| `.claude/commands/today.md` | Claude Code の `/today` コマンド（今日のタスクの提案） |
| `scripts/outline_tree.mjs` | `datas/outline.json` の未完了タスクを階層とidつきで出力する（`/today` が使う。読むだけ） |
| `datas/*.json` | ページごとの保存データ（`outline.json`・`business_flow.json`・`object_model.json`。初回の起動・編集時に自動作成。Git 管理外） |
| `datas/*.md` | 保存ファイルから作った確認用の MD（`npm run md:business_flow`・`md:object_model` で作成。Git 管理外） |

## ページの追加

1. `main.js` の `PAGES` に1行足します。

   ```js
   const PAGES = {
     // ページ名: { label: 表示名, file: リポジトリ直下の HTML, data: datas/ の保存ファイル, userData: アプリ内の localStorage のフォルダ名 }
     object_model: { label: 'オブジェクトモデル', file: 'object_model.html', data: 'object_model.json', userData: 'puzzles-object_model' },
   };
   ```

2. `package.json` の `scripts` に `"<ページ名>": "electron . --page=<ページ名>"` を足します。
3. HTML 側で、`globalThis.puzzlesFile`（`label`・`load()`・`save(json)`）があるときだけファイルに保存します。ないとき（ブラウザ版）はこれまでどおり localStorage にだけ保存します。

- `puzzlesFile` を受け取れるのは、起動したページだけです。リンクから README.html やほかのページへ移ったときは渡さないため、別のページの保存ファイルを読み書きしません。
- ページ名は HTML のファイル名（拡張子なし）、保存ファイルは `datas/<ページ名>.json`、localStorage のフォルダは `puzzles-<ページ名>` にそろえます（アウトラインは以前の版と同じ `puzzles-outline`）。

## アプリの動作

- **データの保存**：編集するたびに、起動したページの `electron/datas/<ページ名>.json` へ自動保存します。形式は「全タブをJSON保存」と同じなので、ブラウザ版の読み込み（アウトラインは「読み込み」、業務フロー図・オブジェクトモデルは「JSON読み込み」）でそのまま開けます。
  - 一時ファイルに書いてから置き換えるため、保存中にアプリが終了してもファイルは壊れません。
  - 起動時は保存ファイルを読み込みます。ファイルがないときは、そのページのアプリ内の localStorage（バックアップとして並行して保存）から読み込みます。
  - ブラウザ版の各 HTML は、これまでどおりブラウザ内（localStorage）にだけ保存します。
- **保存状態**：業務フロー図は業務名の右、オブジェクトモデルは「通常モード」の右に、`datas/<ページ名>.json に保存済み` などの保存状態を表示します。保存できないときは「ファイルに保存できません：理由」を表示し、画面下にも通知します。フッターの説明も保存先に合わせて変わります。
- **保存ファイルが読めないとき**：保存ファイルが壊れているなどで読み込めないときは、localStorage のバックアップから開き、「ファイルを読み込めませんでした」と表示します。
- **ファイル書き出し**：「全タブをJSON保存」「Markdown保存」などを押すと、保存ダイアログが開きます。業務フロー図の「印刷・PDF」は印刷ダイアログを開きます。
- **リンク**：README.html・「資料一覧へ」などリポジトリ内の HTML はアプリ内で開き、外部リンクは既定のブラウザで開きます。起動したページ以外ではファイルに保存しないため、ほかのページはそのページのコマンドで起動してください。
- **リポジトリのMDはHTMLから作ります**：`business_flow.md`・`object_model.md` は、これまでどおり HTML 内の初期データから `node build_model_markdown.mjs` で生成します。資料へ反映するときは、保存ファイル（または「全タブをJSON保存」で書き出した JSON）の内容を HTML の初期データへ反映してから MD を生成します（ADR-0010・ADR-0012）。

## 業務フロー図・オブジェクトモデル：保存ファイルからMDを作る

編集中の内容を AI への質問・レビューに使うときは、保存ファイルから確認用の MD を作れます（[ADR-0016](../adr/adr-0016-generate-markdown-from-saved-json.md)）。

```sh
cd electron
npm run md:business_flow   # datas/business_flow.json → datas/business_flow.md
npm run md:object_model    # datas/object_model.json → datas/object_model.md
```

- 全タブを、リポジトリの `business_flow.md`・`object_model.md` と同じ表の構成で出力します。
- 出力は `datas/` の中（Git 管理外）です。リポジトリの MD は上書きしません。
- 保存ファイルの形式違い・IDの重複・参照先がないときはエラーにし、MD を書きません。
- ブラウザ版の「全タブをJSON保存」で書き出した JSON も、リポジトリ直下で `node build_model_markdown.mjs --from <JSON> [--out <MD>]` で MD にできます。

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

outline.html・business_flow.html・object_model.html では Ctrl+R を「やり直す」に使うため、Electron 標準メニューのリロード（Ctrl/Cmd+R）は外しています。ページ内のキー操作（業務フロー図の f：全画面、u／Ctrl+R：元に戻す／やり直す など）は、ブラウザ版と同じです。

| 操作 | キー |
| --- | --- |
| 起動したページへ戻る（メニュー「表示」） | Cmd/Ctrl + Shift + H |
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
