# AGENTS.md

AIエージェント向けのルールです。Codexはこのファイルを直接読み、Claude Codeは `CLAUDE.md` から取り込みます。ルールの追加・変更はこのファイルだけに書きます。

## 重要な決定はADRに残す

このリポジトリで重要な決定をするときは、変更と同じ作業の中で `adr/` 配下にADR（アーキテクチャ決定レコード）を作成します（ADR-0009）。

- **ADRを作る場面**：次の2つを両方満たす決定だけをADRにします。それ以外の変更（バグ修正、内容の追加・修正、ファイル配置の小さな調整など）は、PRの説明とコミットメッセージに記録します。当たるかどうか迷ったら、利用者に確認します。
  - **今後の開発を継続して制約する**：この決定のあとも、新しい作業がこの決定に従い続ける。
  - **後から理由が必要になる**：あとで「なぜこうしたか」を問われる、または見直すときに当時の判断材料が要る。
- **当てはまりやすい例**：技術・道具の選択（言語、ライブラリ、生成の仕組みなど）、ディレクトリ構成や命名の決まり、リポジトリ全体に効くルール（`AGENTS.md` のルール、共通デザインの方針など）、元に戻しにくい変更。これらに当たっても、2つを満たさない小さな決定（1つのファイルの置き場所、1ページだけの見た目の調整など）はADRにしません。
- **Markdownだけを書く**：1つの決定につき `adr/adr-NNNN-［決定の要約］.md` を1つ作成します。HTML（`adr/html/adr-NNNN-*.html`）は `node adr/build_index.mjs` が生成するので、書きません（ADR-0005・ADR-0006）。
- **生成されたHTMLは読まない・直さない**：`adr/html/` 配下のHTMLは生成物です。内容の確認や修正はMarkdownで行い、HTMLを読んだり直接編集したりしません。
- **雛形から作る**：直下の `adr.md` を複製し、［ ］内を書き換えます。`adr.html` は雛形の見た目の見本で、生成するHTMLのスタイルの元になります。ADRには雛形にある書き方（見出し・段落・リスト・表・引用）だけを使います。章立て（背景・課題／判断基準／検討した選択肢／決定／結果・影響／確認と見直し／関連ADR・参考資料／変更履歴）は削らず、該当がない章は「なし」と書きます。
- **番号**：`NNNN` は `adr/` 内の既存ADRの最大番号に1を足した4桁の連番です。`node adr/build_index.mjs` を実行すると次の番号が表示されます。タイトル・本文・フッターの `ADR-0001` も同じ番号に書き換えます。要約部分は英小文字とハイフンで短く付けます（例：`adr-0002-add-data-transition.md`）。
- **HTMLと一覧を生成する**：ADRのMarkdownを追加・変更したら `node adr/build_index.mjs` を実行し、各ADRのHTMLと `adr/README.md`・`adr/html/index.html` の一覧を更新します。一覧のマーカー（`adr:index:start`〜`adr:index:end`）の間は手で編集しません。作業の最後に `node adr/build_index.mjs --check` で、HTMLと一覧が最新であることを確認します。
- **作業はADRに書かない**：ADRは決定の記録です。実施する作業や確認はIssueとPRで管理し、「確認と見直し」には確認する指標と見直す条件だけを書きます。PRのレビューで済む確認は書きません。
- **承認済みのADRは書き換えない**：直してよいのは、ステータス、置き換えたADRへのリンク、誤字・リンク切れの修正だけです。直したら変更履歴に記録します。決定を変える場合は新しいADRを作り、古いADRのステータスを「置換」にして、変更履歴と関連ADRで相互にリンクします。
- **ステータス**：利用者の合意前は「提案中」で作成します。利用者が変更を承認したら「承認」に更新し、変更履歴に記録します。
- **HTMLのスタイル**：生成するHTMLは、`adr.html` の `<head>`（共通CSSを含む）をそのまま使います。`base.css` や `adr.html` の見た目を変えたら、`node adr/build_index.mjs` で全ADRのHTMLを作り直します。

## Contextは責務を実現する手段全体を扱う

Contextの対象と機能一覧はブラウザ機能に限定しません。そのコンテキストの責務を実現する、このプロジェクトのHTML・スクリプト・Skills・CLI・AIへの依頼手順などを含め、責務・実行手段・参照先を対応付けます。実装済み、運用手順、未実装・未定義を区別し、未作成のSkillなどを利用可能と記載しません。実行場所だけを理由に対象から外しません（ADR-0013）。

## スクリプトはNode.jsで書く

- **業務分析コンテキストの更新フロー**：対象は `context/business-analysis.md` で定義する業務分析コンテキストの `business_flow.html`・`object_model.html` と対応するMDです。他のコンテキストや資料へ一律には適用しません。この対象は「HTML雛形作成 → ブラウザで編集 → JSON保存 → JSONをHTML内の初期データへ反映 → MD生成」の順で更新します。ブラウザで編集しただけではHTMLファイルは更新されません。保存したJSONの内容をHTMLへ反映してから `node build_model_markdown.mjs` を実行し、最後に `node build_model_markdown.mjs --check` を実行します。`business_flow.md`・`object_model.md` は生成物なので直接編集しません。JSONは編集結果の受け渡しに使い、AIへの質問・レビュー・開発にはまずMDを使います（ADR-0010・ADR-0012）。HTMLへ反映する前の保存JSON（`electron/datas/*.json`・「全タブをJSON保存」）は、`node build_model_markdown.mjs --from <JSON>` で確認用のMDにできます。確認用のMDはリポジトリで管理せず、`business_flow.md`・`object_model.md` の代わりにしません（ADR-0016）。

リポジトリで使うスクリプトはNode.js（標準モジュールのみ、拡張子 `.mjs`）で書き、Pythonは使いません（ADR-0003）。外部パッケージが必要になる場合は、先に利用者へ確認します。

- **共通CSSの反映**：`bases/base.css` を変更したら `node bases/sync_styles.mjs` を実行します。確認だけなら `--check`、保存時の自動反映は `--watch` です。
- **共通CSSの範囲は直接編集しない**：各HTMLの `<!-- bases:styles:start -->`〜`<!-- bases:styles:end -->` の中は同期で上書きされます。ページ固有のCSSは範囲外の `<style>` に書き、共通の変更は `bases/base.css` に書きます。HTMLを変更した作業の最後に `node bases/sync_styles.mjs --check` を実行し、「すべてのHTMLに反映済みです。」になることを確認します（ADR-0004）。
- **ADRのHTMLと一覧の生成**：`node adr/build_index.mjs`（確認だけなら `--check`）。
- **worktreeの片付け**：`node cleanup_worktrees.mjs` で、PRがマージ済み・クローズ済みのtaskworkerのworktreeとブランチを削除します。確認だけなら `--check` です（ADR-0014・`aiworker.md`）。
- **Issueのブランチの動作確認**：`node try_issue.mjs <Issue番号>` で、taskworkerのIssueのブランチをメインの作業ツリーにdetached HEADで取り出します。戻るときは `--back` です。メインの作業ツリーが切り替わるので、AIは利用者に頼まれたときだけ実行します（ADR-0017・`aiworker.md`）。

## デザインの基準は bases/README.md を正とする

`bases/` のデザイン・レイアウトの基準は、`bases/README.md`（Markdown）を元にします。基準を読むときはこのファイルを読み、`bases/` のHTMLは見本の見た目や操作を確かめる必要があるときだけ読みます（ADR-0008）。

- **Markdownから変える**：基準（色・部品・ルールなど）を変えるときは、同じ作業の中で次の順に直します。影響がない段は飛ばしますが、途中の段から始めません。

  ```text
  bases/README.md → bases/base.css → bases/*.html（影響あるもの） → *.html（影響あるもの）
  ```

  `base.css` を直したら `node bases/sync_styles.mjs` を実行します。共通CSSの範囲は自動で更新されるので、各HTMLでは範囲外のページ固有のCSS・HTML・JavaScriptを直します。手順の詳細は `bases/README.md` の「このファイルの更新」にあります。
- **食い違いはMarkdownを正とする**：`bases/README.md` とHTMLの内容が食い違うときは、Markdownに合わせてHTMLを直します。
