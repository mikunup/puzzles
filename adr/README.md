# ADR一覧

このリポジトリで行ったアーキテクチャ上の決定（ADR）の一覧です。ADRはMarkdown（`.md`）で書き、HTML（`.html`）は `adr/build_index.mjs` がMarkdownから生成し、`adr/html/` に置きます（ADR-0005・ADR-0006）。

<a href="html/index.html" target="_blank" rel="noopener noreferrer">HTML版の一覧を開く ↗</a>（キーワード検索・ステータスでの絞り込み・並べ替えができます）

## 一覧

<!-- adr:index:start -->
全 17 件　（提案中 2　承認 13　却下 0　廃止 0　置換 2）

| 番号 | タイトル | ステータス | 決定日 | 対象範囲 | HTML |
| --- | --- | --- | --- | --- | --- |
| ADR-0001 | [AIエージェント向けルールをAGENTS.mdに置き、CLAUDE.mdから取り込む](adr-0001-share-agent-rules-with-agents-md.md) | 承認 | 2026.11.14 | リポジトリ直下の `AGENTS.md`・`CLAUDE.md` | [開く](html/adr-0001-share-agent-rules-with-agents-md.html) |
| ADR-0002 | [ADR一覧をスクリプトで生成し、MarkdownとHTMLで提供する](adr-0002-generate-adr-index.md) | 承認 | 2026.11.14 | `adr/README.md`・`adr/index.html`・`adr/build_index.mjs` | [開く](html/adr-0002-generate-adr-index.html) |
| ADR-0003 | [リポジトリのスクリプトをNode.jsに統一し、Pythonを使わない](adr-0003-use-nodejs-for-scripts.md) | 承認 | 2026.11.14 | `bases/sync_styles.mjs`・`adr/build_index.mjs`・リポジトリのスクリプト全般 | [開く](html/adr-0003-use-nodejs-for-scripts.html) |
| ADR-0004 | [業務定義シートとアウトラインの共通CSSを、共通デザインに揃える](adr-0004-unify-tab-design.md) | 承認 | 2026.11.14 | `business_definition_sheet.html`・`outline.html` の共通CSSの範囲 | [開く](html/adr-0004-unify-tab-design.html) |
| ADR-0005 | [ADRはMarkdownだけを書き、HTMLはスクリプトで生成する](adr-0005-generate-adr-html-from-markdown.md) | 承認 | 2026.11.14 | `adr/` のADR・`adr/build_index.mjs`・`adr/render_adr.mjs`・`AGENTS.md` のADRルール | [開く](html/adr-0005-generate-adr-html-from-markdown.html) |
| ADR-0006 | [生成したADRのHTMLを adr/html/ に置く](adr-0006-move-adr-html-to-subdirectory.md) | 承認 | 2026.11.14 | `adr/html/`・`adr/build_index.mjs`・`adr/render_adr.mjs` | [開く](html/adr-0006-move-adr-html-to-subdirectory.html) |
| ADR-0007 | [ADRは重要な決定だけに使い、作業の管理はIssueとPRで行う](adr-0007-limit-adr-scope.md) | 置換 | 2026.11.14 | `AGENTS.md` のADRルール・雛形 `adr.md`・`adr.html` | [開く](html/adr-0007-limit-adr-scope.html) |
| ADR-0008 | [bases/ の基準はMarkdownを元にし、HTMLはそれに合わせて直す](adr-0008-summarize-bases-in-markdown.md) | 承認 | 2026.11.14 | `bases/README.md`・`bases/` のHTML・`bases/base.css`・`AGENTS.md` のルール | [開く](html/adr-0008-summarize-bases-in-markdown.html) |
| ADR-0009 | [ADRは今後の開発を継続して制約し、後から理由が必要になる決定だけに使う](adr-0009-narrow-adr-criteria.md) | 承認 | 2026.11.14 | `AGENTS.md` のADRルール・`adr/README.md` | [開く](html/adr-0009-narrow-adr-criteria.html) |
| ADR-0010 | [業務フローとオブジェクトモデルのHTML更新後にMarkdownを生成する](adr-0010-generate-model-markdown-from-html.md) | 承認 | 2026.11.15 | `business_flow.html`・`object_model.html`・対応するMD・`build_model_markdown.mjs`・`AGENTS.md` | [開く](html/adr-0010-generate-model-markdown-from-html.html) |
| ADR-0011 | [業務モデル資料はHTMLとMarkdownまで作成し、JSONは必要になってから検討する](adr-0011-use-markdown-before-json.md) | 置換 | 2026.11.15 | 業務フロー・オブジェクトモデルの資料生成とAIへの受け渡し | [開く](html/adr-0011-use-markdown-before-json.html) |
| ADR-0012 | [ブラウザの編集結果をJSON経由でHTMLへ反映してMDを生成する](adr-0012-roundtrip-browser-edits-through-json.md) | 承認 | 2026.11.15 | 業務フロー・オブジェクトモデルの資料更新、AGENTS.md、README、Context、Spec | [開く](html/adr-0012-roundtrip-browser-edits-through-json.html) |
| ADR-0013 | [Contextは実行場所を問わず責務を実現する手段全体を定義する](adr-0013-include-all-context-capabilities.md) | 承認 | 2026.11.15 | AGENTS.mdのContext定義ルール・context/配下の定義書 | [開く](html/adr-0013-include-all-context-capabilities.html) |
| ADR-0014 | [複数のIssueをFableの振り分け担当とOpusの実行担当で並列に処理する](adr-0014-parallelize-issues-with-subagents.md) | 承認 | 2026.12.05 | `.claude/agents/dispatcher.md`・`.claude/agents/taskworker.md`・`.claude/skills/run-issues/`・IssueからPRまでの進め方 | [開く](html/adr-0014-parallelize-issues-with-subagents.html) |
| ADR-0015 | [Electron版はページの対応表でページごとに起動し、保存領域をページごとに分ける](adr-0015-open-pages-in-electron-by-page-table.md) | 承認 | 2026.12.06 | `electron/main.js`・`electron/preload.js`・`electron/package.json`、Electron版に対応するHTML（`outline.html`・`business_flow.html`・`object_model.html`、今後追加するページ） | [開く](html/adr-0015-open-pages-in-electron-by-page-table.html) |
| ADR-0016 | [業務フロー・オブジェクトモデルの保存JSONから確認用のMDを生成する](adr-0016-generate-markdown-from-saved-json.md) | 提案中 | 2026.12.06 | `build_model_markdown.mjs`、`electron/package.json`、業務分析コンテキスト（`context/business-analysis.md`）の更新フロー、`AGENTS.md` の更新フローのルール | [開く](html/adr-0016-generate-markdown-from-saved-json.html) |
| ADR-0017 | [/run-issues のtaskworkerはメインの会話から起動し、実行後の質問・依頼もメインの会話から直接送る](adr-0017-message-taskworkers-from-main-conversation.md) | 提案中 | 2026.12.06 | `.claude/skills/run-issues/`・`.claude/skills/conversation-issue/`・`.claude/agents/dispatcher.md`・`.claude/agents/taskworker.md`・`try_issue.mjs`・`aiworker.md`・`aiworker.html` | [開く](html/adr-0017-message-taskworkers-from-main-conversation.html) |
<!-- adr:index:end -->

上の一覧と各ADRのHTMLは `adr/build_index.mjs` が生成します。マーカー（`adr:index:start`〜`adr:index:end`）の間と、`html/` 配下のHTMLは手で編集しないでください。

## ADRを追加する

ADRにするのは、「今後の開発を継続して制約する」と「後から理由が必要になる」の両方を満たす決定だけです。技術・道具の選択、ディレクトリ構成や命名の決まり、リポジトリ全体に効くルール、元に戻しにくい変更は当てはまりやすい例ですが、2つを満たさない小さな決定はADRにしません。それ以外の変更はPRの説明とコミットメッセージに記録します（ADR-0009）。

1. `node adr/build_index.mjs` を実行し、表示される「次の番号」を確認します。
2. リポジトリ直下の雛形 `adr.md` を複製し、`adr/adr-［番号］-［英小文字とハイフンの要約］.md` を作ります。HTMLは作りません。
3. ［ ］内を書き換えます。一覧には、見出し（`# ADR-0000：タイトル`）、冒頭の要約（`> `で始まる行）、ステータス・決定日・対象範囲の表を使います。書き方は雛形にあるもの（見出し・段落・リスト・表・引用）だけを使います。
4. もう一度 `node adr/build_index.mjs` を実行し、ADRのHTML（`html/`）と、このファイル・`html/index.html` の一覧を生成します。

ステータスを変えたときやタイトルを直したときも、同じように再実行します。`node adr/build_index.mjs --check` は書き換えずに確認だけを行い、HTMLや一覧が古いときは終了コード1を返します。

スクリプトは次の場合にエラーで止まり、一覧を書き換えません。

- ファイル名が `adr-0000-英小文字とハイフン.md` の形でない
- 番号が重複している
- 元になる `.md` がない `html/adr-*.html` が残っている
- 見出しの番号がファイル名と違う
- ステータスが「提案中・承認・却下・廃止・置換」のいずれでもない
