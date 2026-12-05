# ADR-0014：複数のIssueをFableの振り分け担当とOpusの実行担当で並列に処理する

ADR / puzzles・AIによる開発の進め方

> 複数のGitHub Issueは、Claude Codeの `/run-issues` で処理する。振り分けはFable・effort mediumのサブエージェント（dispatcher）、Issueごとの実装はOpus・effort highのサブエージェント（taskworker）が、Issueごとに別のworktreeで並列に行う。

| 項目 | 内容 |
| --- | --- |
| ステータス | 提案中 |
| 決定日 | 2026.12.05 |
| 決定者 | mikunup（リポジトリ管理者） |
| 関係者 | Claude Code（作成） |
| 対象範囲 | `.claude/agents/dispatcher.md`・`.claude/agents/taskworker.md`・`.claude/skills/run-issues/`・IssueからPRまでの進め方 |

<details>
<summary>ステータスの意味</summary>

| ステータス | 意味 |
| --- | --- |
| 提案中 | レビュー・合意を待っている状態。 |
| 承認 | 合意され、この決定に従って進める状態。 |
| 却下 | 検討したが採用しなかった状態。理由を残します。 |
| 廃止 | 前提が変わり、もう従わない状態。 |
| 置換 | 別のADRで置き換えた状態。「関連ADR」に後継を記載します。 |

</details>

## 目次

1. [背景・課題](#01-背景課題)
2. [判断基準](#02-判断基準)
3. [検討した選択肢](#03-検討した選択肢)
4. [決定](#04-決定)
5. [結果・影響](#05-結果影響)
6. [確認と見直し](#06-確認と見直し)
7. [関連ADR・参考資料](#07-関連adr参考資料)
8. [変更履歴](#08-変更履歴)

## 01. 背景・課題

### 現状

- Issueは、利用者が1件ずつAIに依頼し、1つの作業ツリーで順番に処理している。
- 複数のIssueを同時に依頼すると、同じ作業ツリーで変更が混ざり、どのIssueの変更かを分けられない。
- Issue同士の依存や、同じファイルへの変更を事前に確かめる手順がない。

### 制約・前提

- AIによる作業はClaude Codeで行う。Codexは `AGENTS.md` だけを読むため、この仕組みは使わない。
- ADRの番号は `node adr/build_index.mjs` が既存の最大番号から決めるので、同時に作ると同じ番号になる。
- ADRの一覧（`adr/README.md`・`adr/html/index.html`）と共通CSS（`bases/base.css`）は、複数の変更が同じファイルに集まる。
- PRのレビューとマージは利用者が行う。

> **この ADR で決めること**
> 複数のIssueを、変更が混ざらず、衝突を抑えながら、どの仕組みで並列に処理するか。

## 02. 判断基準

1. **Issueごとの変更が混ざらないこと**
   PRとIssueが1対1に対応し、利用者がIssue単位でレビュー・マージできる。
2. **衝突を事前に避けられること**
   依存関係や同じファイルへの変更を、実装の前に見つけて順番を決められる。
3. **判断と実装に合った品質とコストであること**
   振り分けは複数のIssueを見比べる判断、実装は1件の深い作業なので、それぞれに合ったモデルを使う。
4. **追加の道具を増やさないこと**
   Claude Codeの標準機能（サブエージェント・スキル・worktree）と `gh` だけで動く。

## 03. 検討した選択肢

| 判断基準 | 選択肢 A：振り分け担当と実行担当のサブエージェント（採用） | 選択肢 B：メインの会話から実行担当を直接並列起動 | 選択肢 C：現状維持（1件ずつ依頼） |
| --- | --- | --- | --- |
| 変更が混ざらない | ◎ Issueごとに別のworktreeとブランチ | ◎ 同じくworktreeで分けられる | ○ 1件ずつなので混ざらない |
| 衝突を事前に避ける | ◎ dispatcherが依存と変更範囲を見て振り分ける | △ メイン会話のモデル次第で、手順が毎回変わる | ○ 順番に処理するので衝突しにくい |
| 品質とコスト | ◎ 振り分けをFable・medium、実装をOpus・highに固定できる | △ 振り分けのモデルがメイン会話のモデルに左右される | ○ 1つのモデルで済む |
| 道具を増やさない | ◎ 標準機能だけで動く | ◎ 標準機能だけで動く | ◎ 変更なし |

◎：基準を十分に満たす　○：満たす　△：課題がある　×：満たさない

### 選択肢ごとの詳細

#### 選択肢 A：振り分け担当と実行担当のサブエージェント

`/run-issues` がFable・effort mediumのdispatcherを起動し、dispatcherがIssueを振り分けて、Opus・effort highのtaskworkerをIssueごとに並列で起動する。

- **良い点**：振り分けと実装のモデル・手順を定義ファイルで固定できる。衝突しそうなIssueを保留にできる。ADR番号をdispatcherが割り当てるので、重複しない。
- **懸念点**：サブエージェントが2段になり、トークンの消費が増える。並列の数だけ同時にコストがかかる。

#### 選択肢 B：メインの会話から実行担当を直接並列起動

メインの会話がIssueを読み、taskworkerを並列で起動する。

- **良い点**：構成が1段少なく単純。
- **懸念点**：振り分けの判断が、その時のメイン会話のモデルと指示に依存する。手順が会話ごとにぶれる。

#### 選択肢 C：現状維持（1件ずつ依頼）

- **良い点**：仕組みを作らずに済み、衝突も起きにくい。
- **懸念点**：Issueが複数あると待ち時間が積み上がる。

## 04. 決定

> **DECISION**
> 複数のIssueは、選択肢 A（`/run-issues` → Fable・effort mediumのdispatcher → Opus・effort highのtaskworker）で並列に処理する。

### 決定の理由

- 基準1：taskworkerは `isolation: worktree` で起動し、1件のIssueにつき1つのブランチと1つのPRを作る。
- 基準2：dispatcherが実装の前に依存関係と変更範囲を調べ、重なるIssueを保留にする。ADR番号もdispatcherが割り当てる。
- 基準3：複数のIssueを見比べる振り分けにFable・effort medium（調べて振り分けるだけで実装はしないため）、1件を深く実装する作業にOpus・effort highを使う。
- 選択肢 Bは、振り分けのモデルと手順が固定できないため選ばなかった。
- 選択肢 Cは、Issueが増えたときの待ち時間を減らせないため選ばなかった。

### 決めたルール

- 1つのtaskworkerが扱うIssueは1件だけで、作るPRも1件だけにする。PRはドラフトにせず、マージは利用者が行う。
- dispatcherはファイルを変更しない。taskworkerはほかのサブエージェントを起動しない。
- 同時に起動するtaskworkerは標準で4件までにする。
- ADRが必要なIssueには、dispatcherが番号を割り当てる。番号を受け取っていないtaskworkerはADRを作らずに報告する。
- 完了条件が不明確、範囲外の変更が必要、外部パッケージが必要などの場合、taskworkerは推測で進めずに止まって報告する。

## 05. 結果・影響

### 良い影響

- 複数のIssueを同時に進められ、Issue単位でPRをレビュー・マージできる。
- 衝突しそうなIssueや、判断が要るIssueが実装前に一覧になる。

### 受け入れる不利益

- 並列で動く分、同じ時間に使うトークンが増える。振り分けにFableを使う分のコストもかかる。
- dispatcherの見積もりが外れると、PR同士が衝突することがある。その場合は後からマージするPRを `main` に合わせて直す。
- ADRを追加するPRが複数あると、ADRの一覧（`adr/README.md`・`adr/html/index.html`）が衝突する。`main` に合わせたあと `node adr/build_index.mjs` を実行し直して解消する。
- サブエージェントのコマンド実行（`git push`・`gh pr create` など）で許可を求められると、並列の作業が利用者の応答を待って止まる。

### その他の影響

- 説明用の資料として `aiworker.md` と `aiworker.html` を置く。
- PRをマージ・クローズしても、手元のworktreeとブランチは消えない。`node cleanup_worktrees.mjs` で、PRに含まれる作業だけを片付ける。worktreeの置き場所（`.claude/worktrees/`）は `.gitignore` に入れる。
- Codexはこの仕組みを使わない。Codexで作業するときは、これまでどおり1件ずつ依頼する。

## 06. 確認と見直し

### 確認する指標

- taskworkerが作ったPRのうち、手直しなしでマージできた割合
- PR同士の衝突が起きた回数
- `blocked`・`needs-confirmation` になったIssueの割合と、その理由

### 見直しの条件・時期

- PR同士の衝突が続く場合は、振り分けの基準（変更範囲の見積もり方、同時実行数）を見直す。
- Claude Codeのサブエージェントやworktreeの仕様が変わり、この構成で動かなくなった場合。
- 振り分けまたは実装のモデルを変える場合。

## 07. 関連ADR・参考資料

- [ADR-0001：AIエージェント向けルールをAGENTS.mdに置き、CLAUDE.mdから取り込む](adr-0001-share-agent-rules-with-agents-md.md) — 関連する。リポジトリのルールは `AGENTS.md` に置き、サブエージェントはそれを読んで従う。
- [ADR-0009：ADRは今後の開発を継続して制約し、後から理由が必要になる決定だけに使う](adr-0009-narrow-adr-criteria.md) — 依存する。taskworkerがADRを作るかの判断基準。
- [aiworker.md](../aiworker.md) — この仕組みの説明資料。
- [Claude Code サブエージェント](https://code.claude.com/docs/en/sub-agents) — `model`・`effort`・`isolation` の指定と、サブエージェントの多段起動。

## 08. 変更履歴

| 日付 | ステータス | 内容 | 記入者 |
| --- | --- | --- | --- |
| 2026.12.05 | 提案中 | 初版を作成 | Claude Code |

---

DECISION RECORD / ADR-0014 Claude Code
