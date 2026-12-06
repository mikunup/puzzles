# AIワーカー：複数のIssueを並列で処理する仕組み

Claude Codeに複数のGitHub Issueをまとめて渡すと、AIがIssueを振り分け、Issueごとに別の作業場所で同時に実装し、それぞれPRを作ります。実行後は、Issueごとの担当に追加の質問や対応依頼を送れます。この資料では、仕組み、使い方、結果の見方、困ったときの対応を説明します。決定の理由は [ADR-0014](adr/adr-0014-parallelize-issues-with-subagents.md) と [ADR-0017](adr/adr-0017-message-taskworkers-from-main-conversation.md) にあります。

## 使い方

Claude Codeで、処理したいIssue番号を並べて実行します。

```text
/run-issues 12 13 14
```

同時に動かす数を減らしたいときは、指示を添えます。

```text
/run-issues 12 13 14 15 16 同時実行は2件まで
```

終わると、Issueごとの結果（PRのURL・確認結果）、追加の質問・依頼の送り先、今回は実行しなかったIssue、確認したいことの一覧が表示されます。PRを確認して、問題がなければマージします。

PRを見て直してほしいところや聞きたいことがあれば、同じ会話でIssue番号を指定して、担当と会話します。そのIssueを担当したtaskworkerが、最初の作業の文脈を持ったまま答え、対応します。修正か質問かは、会話の内容から決まります。修正させずに聞くだけのときは `-plan` を付けます。

```text
/conversation-issue 12 一覧の並び順を作成日の新しい順にしてください        # 修正する
/conversation-issue 13 scope を outline.html だけにした理由を教えてください # 質問に答える
/conversation-issue -plan 12 一覧の並び順を作成日の新しい順にしたい         # 修正せず、直し方を答える
```

`/conversation-issue` を使わずに「#12の〜を直して」と頼んでも、同じように担当へ送られます。詳しくは「[実行後の質問・追加依頼](#実行後の質問追加依頼)」を見てください。

実際に動かして確かめたいときは、Issueのブランチをメインの作業ツリーに取り出します。確かめ終わったら元に戻します。

```text
node try_issue.mjs 12      # #12 のブランチの先端を取り出す（detached HEAD）
node try_issue.mjs --back  # 取り出す前の場所に戻る
```

詳しくは「[動作確認：ブランチを取り出す](#動作確認ブランチを取り出す)」を見てください。

## 全体の流れ

```mermaid
flowchart TD
  U["利用者<br>/run-issues 12 13 14"] --> M["メインの会話<br>/run-issues"]
  M --> D["dispatcher（Fable・medium）<br>Issueを読んで振り分け、依頼文を作る"]
  D -->|振り分け案| M
  M -->|実行| W1["taskworker（Opus・high）<br>#12 を実装"]
  M -->|実行| W2["taskworker（Opus・high）<br>#13 を実装"]
  M -->|保留| H["#14<br>次の回に回す"]
  W1 --> P1["PR（#12）"]
  W2 --> P2["PR（#13）"]
  P1 --> R["メインの会話が結果をまとめて<br>利用者に報告"]
  P2 --> R
  H --> R
  R -.->|/conversation-issue 12 〜| W1
```

1. `/run-issues` が、振り分け担当の **dispatcher** を起動します。
2. dispatcherがIssueを読み、変更するファイルや依存関係を調べて、「実行」「保留」「要確認」に分けます。実行するIssueごとに、taskworkerへの依頼文（ブランチ名・変更してよい範囲・ADR番号など）を作って返します。
3. メインの会話（`/run-issues` を実行している会話）が、その依頼文で、実行担当の **taskworker** をIssueごとに同時に起動します。taskworkerはそれぞれ専用の作業場所（worktree）とブランチで実装し、確認コマンドを実行して、PRを作ります。
4. メインの会話が全員の報告をまとめて、利用者に返します。
5. 実行後、利用者が追加の質問・依頼をすると、メインの会話が担当のtaskworkerへ直接送ります（`/conversation-issue`）。

taskworkerをdispatcherではなくメインの会話から起動するのは、実行後にメインの会話から各taskworkerへ直接話しかけられるようにするためです。Claude Codeでは、サブエージェントを起動した会話が、そのエージェントに続きを頼めます。

## 役割

| 役割 | モデル | すること | しないこと | 定義ファイル |
| --- | --- | --- | --- | --- |
| `/run-issues` | 利用中の会話のモデル | dispatcherを起動する、依頼文のとおりにtaskworkerを起動する、結果をまとめて伝える | Issueを読む・振り分ける・依頼文を書き換える・実装する | [.claude/skills/run-issues/SKILL.md](.claude/skills/run-issues/SKILL.md) |
| `/conversation-issue` | 利用中の会話のモデル | 追加の質問・依頼を担当のtaskworkerへ送る、送れなければ新しいtaskworkerに引き継ぐ | 自分で調べて答える・直す | [.claude/skills/conversation-issue/SKILL.md](.claude/skills/conversation-issue/SKILL.md) |
| dispatcher | Fable（effort medium） | Issueを読む、振り分ける、ブランチ名・変更範囲・ADR番号を決める、taskworkerへの依頼文を作る | ファイルの変更、コミット、PRの作成、taskworkerの起動 | [.claude/agents/dispatcher.md](.claude/agents/dispatcher.md) |
| taskworker | Opus（effort high） | Issue 1件を実装し、確認・コミット・プッシュ・PR作成まで行う。実行後の追加の質問に答え、追加の依頼に対応する | ほかのIssueの作業、マージ、Issueのクローズ | [.claude/agents/taskworker.md](.claude/agents/taskworker.md) |

振り分けは複数のIssueを見比べる判断なので、最も能力の高いFableに任せます。調べて振り分けるだけで実装はしないので、effortは標準的なmediumにします。実装は1件のIssueを深く進める作業なので、Opusを高いeffortで動かします。

## 振り分けのルール

dispatcherは、Issueを次の3つに分けます。

| 区分 | 当てはまるIssue | どうなるか |
| --- | --- | --- |
| 実行 | ほかの実行Issueと変更するファイルが重ならない | 今回taskworkerが実装し、PRを作る |
| 保留 | まだマージされていないIssueに依存する／ほかのIssueや作業中のPRと同じファイルを変更する | 今回は実行しない。前のPRをマージしてから、もう一度 `/run-issues` で渡す |
| 要確認 | 完了条件が読み取れない、内容が矛盾している | 実行しない。確認したいことが表示されるので、Issueに書き足してから渡し直す |

- 同時に動くtaskworkerは、標準で **4件まで** です。それより多いときは、dispatcherが4件ずつの組に分け、メインの会話が組の順に動かします。
- 重なるかどうか判断できないときは、保留にします。並列で衝突するより、次の回に回すほうを優先します。
- 次のファイルは複数の変更が集まりやすいので、同じ回に複数のIssueから変更しないようにします：`AGENTS.md`、`bases/base.css`、`bases/README.md`、ADRの一覧（`adr/README.md`・`adr/html/index.html`）。

## taskworker同士が衝突しない仕組み

複数のtaskworkerが、1つのリポジトリで同時に作業します。手元の作業場所と、GitHub上のブランチ・PR・Issueを、それぞれIssueごとに分けることで、作業が混ざらないようにしています。同じファイルを同時に変更しないための振り分けは、前の「振り分けのルール」で説明しています。

### 1. 手元：作業場所を分ける

```text
puzzles/.git  ← オブジェクトとリモートの情報は全員で共有
 ├─ メインの作業ツリー（main）       ← 利用者用。taskworkerは触らない
 ├─ worktree A（issue-12-xxx）      ← taskworker #12 専用
 └─ worktree B（issue-13-yyy）      ← taskworker #13 専用
```

- **作業ツリーを分ける**：taskworkerは `isolation: worktree` の指定で起動するので、1人に1つのgit worktreeが割り当てられます。worktreeは、同じリポジトリから作る別の作業フォルダーです。編集中のファイル、ステージング（index）、チェックアウト中のブランチがworktreeごとに分かれているので、ほかのtaskworkerの変更が混ざりません。
- **ブランチを分ける**：1件のIssueに1つのブランチ（`issue-<番号>-<要約>`）を使います。gitは同じブランチを2つのworktreeで同時にチェックアウトできないので、2人が同じブランチで作業することは起きません。
- **リモートの取得は1回だけ**：`.git` の中のリモートの情報（`refs/remotes/origin/*`）は、すべてのworktreeで共有しています。複数のtaskworkerが同時に `git fetch` を実行すると、同じ参照を書き換えようとして `cannot lock ref` で失敗することがあります。そこで、dispatcherが起動前に1回だけfetchし、そのときの `origin/main` のコミットIDを全taskworkerに渡します。taskworkerはfetchせず、そのコミットから作業ブランチを作ります。全員が同じコミットから作業を始めることにもなります。
- **確認コマンドも自分のworktreeで動く**：`node adr/build_index.mjs` などのスクリプトは、スクリプトが置かれた場所のファイルを扱います。taskworkerは自分のworktreeにあるスクリプトを実行するので、生成されるHTMLやMDも自分のworktreeの中だけで変わります。
- **無関係なファイルを入れない**：`test.json` のような未追跡のファイルは、新しいworktreeには複製されません。コミットするときも変更したファイルだけを `git add` で指定するので、ほかの変更がPRに混ざりません。
- **利用者の作業場所には触らない**：taskworkerは、利用者が使うメインの作業ツリー（`main`）では作業しません。メインの作業ツリーで起動されたと分かったら、何も変更せずに止まります。

### 2. GitHub：ブランチ・PR・Issueを1対1にする

1件のIssueに対して、ブランチ・PRもそれぞれ1つだけ作ります。

```text
Issue #12 ─ ブランチ issue-12-xxx ─ PR（Closes #12） ─ taskworker A
Issue #13 ─ ブランチ issue-13-yyy ─ PR（Closes #13） ─ taskworker B
```

| GitHubのもの | 衝突を防ぐ方法 |
| --- | --- |
| ブランチ（push先） | taskworkerはそれぞれ自分のブランチにだけpushします。`main` へのpushと強制pushはしません。dispatcherは起動前に `git ls-remote` でリモートのブランチを確認し、名前が重ならないようにします。taskworkerも、同名のブランチがすでにある場合は上書きせずに止まります。 |
| PR | 1つのブランチから1つのPRを作るので、PR同士が重なりません。PRのマージは利用者だけが行います。 |
| Issue | taskworkerは自分のIssueを読むだけで、ほかのIssueにはコメントもクローズもしません。Issueは、PRがマージされたときに本文の `Closes #番号` で自動的に閉じます。 |
| ADR番号 | dispatcherが実行前にIssueごとに番号を割り当てます。同時にADRを作っても番号が重なりません。 |

1件のIssueを渡すtaskworkerは1人だけで、1人のtaskworkerが扱うIssueも1件だけです。dispatcherが1件ずつ依頼文を作り、メインの会話がそのとおりに起動することで守ります。実行後の追加の依頼でも、担当のtaskworkerが動いている間は、同じIssueに別の作業を始めません。

## taskworkerの作業

taskworkerは、1件のIssueを次の順で処理します。

1. 専用のworktreeにいることを確かめ、依頼文のコミット（dispatcherが取得した `origin/main`）から作業ブランチを作る。taskworker自身は `git fetch` しない
2. Issueの本文とコメントから完了条件をまとめる
3. 変更するファイルを決める（dispatcherから渡された範囲の中だけ）
4. `AGENTS.md` のルールに従って実装する
5. 必要なら、dispatcherから割り当てられた番号で「提案中」のADRを作る
6. 変更に応じた確認コマンドを実行する（`node bases/sync_styles.mjs --check`、`node adr/build_index.mjs --check`、`node build_model_markdown.mjs --check` など）
7. 変更したファイルだけをコミットし、プッシュして、PRを作る（本文に `Closes #番号`）

途中で次のことが起きたら、推測で進めずに止まり、理由を報告します。

- 完了条件が不明確
- 渡された範囲の外のファイルを変更する必要がある
- 外部パッケージを追加する必要がある
- ADRが必要だが番号を受け取っていない、またはADRが必要か迷う
- 確認コマンドが、3回直しても通らない
- 依存するIssueがまだマージされていない

## 結果の見方

最後に、次のような報告が表示されます。

```markdown
## 実行結果

| Issue | 状態 | PR | 確認 | ADR |
| --- | --- | --- | --- | --- |
| #12 タイトル | done | https://github.com/... | pass | none |
| #13 タイトル | blocked | none | fail | none |

## 保留（次の回に回したIssue）

| Issue | 理由 | 再実行できる条件 |
| --- | --- | --- |
| #14 タイトル | #12 と同じ outline.html を変更する | #12 のPRをマージした後 |

## 利用者に確認したいこと

- #13：〜の扱いをどちらにするか
```

報告には、Issueごとの「追加の質問・依頼の送り先」（担当のエージェントID、ブランチ、worktree）も表示されます。

| 状態 | 意味 | 利用者がすること |
| --- | --- | --- |
| `done` | PRまで作成した | PRをレビューしてマージする。直してほしいところがあれば `/conversation-issue` で頼む |
| `blocked` | 途中で止まった | 理由を読み、`/conversation-issue` で対応を指示する。Issueや環境を直す必要があれば、直してから `/conversation-issue` で続きを頼む |
| `needs-confirmation` | 判断が必要で止まった | `/conversation-issue` で質問に答え、続きを頼む |

## 実行後の質問・追加依頼

`/run-issues` のあと、同じ会話でIssue番号を指定して、担当のtaskworkerと会話できます。メインの会話は依頼をそのまま担当へ送るだけで、自分では調べたり直したりしません。

```text
/conversation-issue [-plan] <Issue番号> <会話の内容>
```

```text
/conversation-issue 12 一覧の並び順を作成日の新しい順にしてください
/conversation-issue 13 needs-confirmation の質問には「Aの案」で進めてください
/conversation-issue -plan 12 一覧の並び順を作成日の新しい順にしたい
```

修正（request）か質問（question）かは、会話の内容から決まります。`-plan` を付けると、内容にかかわらず質問になり、ファイルは変更されません。

| 種類 | 決まり方 | 例 | taskworkerがすること |
| --- | --- | --- | --- |
| 修正（request） | `-plan` なしで、変更を頼む内容 | 「〜を直して」「〜を追加して」「Aの案で続けて」 | 同じブランチにコミットを積んでプッシュし、PRにコメントで対応内容を残す。PRがまだなければ作る |
| 質問（question） | `-plan` なしで、答えを聞く内容 | 「なぜこうしたか」「〜はどうなっているか」 | ファイルを変更せずに答える |
| 質問（question） | `-plan` あり（内容は問わない） | 「〜にしたい」「〜を直して」 | ファイルを変更せずに、直すならどう直すか（変更するファイル・方針・影響）を答える |

- 修正か質問か判断できないときは、送る前に確認されます。聞くだけなら `-plan` を付けて送り直します。
- `-plan` で直し方を聞き、内容に納得したら、`-plan` なしで「その方針で直してください」と送ると修正されます。

```mermaid
flowchart LR
  U["利用者<br>/conversation-issue 12 〜"] --> M["メインの会話"]
  M -->|担当に送れる| W["#12 の担当taskworker<br>（最初の作業の文脈あり）"]
  M -->|送れない| N["新しいtaskworker<br>ブランチ・PRを読み直して引き継ぐ"]
  W --> P["同じブランチ・PRを更新"]
  N --> P
```

- **担当に送る**：同じ会話の `/run-issues` で起動したtaskworkerには、メインの会話から直接メッセージが届きます。taskworkerは、読んだIssue、変更した理由、確認結果を覚えたまま対応します。
- **作業中は待つ**：担当のtaskworkerがまだ動いているときは、終わってから送ります。1つのブランチを同時に2つの作業で触らないためです。
- **送れないときは引き継ぐ**：セッションを終えた、エージェントが残っていないなどで担当に送れないときは、新しいtaskworkerが既存のブランチ・PRの続きとして作業します。Issue・PR・差分を読み直すので、最初の担当より時間がかかります。前回のworktreeは、ロックされておらず、未コミットの変更がなく、プッシュ済みのときだけ外して使います。
- **送れる範囲**：開いているPR（またはPRを作る前のブランチ）だけです。マージ・クローズしたPRへの追加の対応は、新しいIssueにします。
- `/conversation-issue` を使わずに「#12の〜を直して」と頼んでも、同じ手順で担当へ送られます。「変更せずに」「方針だけ」と頼んだときは、`-plan` と同じく質問になります。

## 動作確認：ブランチを取り出す

PRの差分を読むだけでなく、ブラウザでHTMLを開く、Electron版を起動するなど、実際に動かして確かめたいときは、`try_issue.mjs` でIssueのブランチをメインの作業ツリーに取り出します。

```text
node try_issue.mjs 12        # #12 のブランチの先端を取り出す（detached HEAD）
node try_issue.mjs --status  # 取り出し中のIssueと戻り先を表示する
node try_issue.mjs --back    # 取り出す前の場所（ブランチまたはコミット）に戻る
```

同じ会話のClaude Codeに「#12を動作確認したい」「戻して」と頼んでも、同じコマンドを実行します。メインの作業ツリーが切り替わるので、AIは頼まれたときだけ実行します。

### detached HEADで取り出す理由

```text
puzzles/.git
 ├─ メインの作業ツリー   ← HEAD を #12 の先端のコミットに置く（detached HEAD）。ブランチは使わない
 └─ worktree A          ← ブランチ issue-12-xxx をチェックアウト中（taskworker #12）
```

- Issueのブランチは、taskworkerのworktreeでチェックアウトされています。gitは同じブランチを2つの作業ツリーでチェックアウトできないので、メインの作業ツリーで `git switch issue-12-xxx` を実行すると失敗します。
- detached HEADは、ブランチを使わずにコミットを直接取り出す状態です。ブランチを奪わないので、taskworkerは同じブランチで追加の依頼の作業を続けられます。

### スクリプトがすること

| 操作 | 内容 |
| --- | --- |
| 取り出す（`node try_issue.mjs 12`） | `git fetch origin` のあと、`issue-12-*` のブランチの先端を取り出す。手元のブランチとリモートのうち新しいほうを使う。取り出す前の場所を `.git/try_issue.json` に記録する |
| 別のIssueに切り替える（`node try_issue.mjs 13`） | 取り出し中でも、そのまま切り替える。戻り先は最初の場所のまま |
| 最新にする（同じIssue番号でもう一度） | 追加の依頼でブランチが更新されたら、もう一度実行すると最新のコミットになる |
| 戻る（`--back`） | 記録した場所に戻り、記録を消す |
| fetchしない（`--no-fetch`） | 手元にある内容だけで取り出す |

- メインの作業ツリーでだけ動きます。taskworkerのworktreeでは、作業中のブランチを外さないように止まります。
- 変更しているファイルがあると、取り出し・戻りをしません（未追跡のファイルは対象外）。コミットするか元に戻してから実行します。
- 取り出している間に自分の作業を始めないでください。detached HEADでコミットすると、どのブランチにも残りません。`--back` で戻ってから作業します。
- `try_issue.mjs` を含まない古いブランチを取り出すと、`--back` が使えません。取り出したときに表示される `git switch <元のブランチ>` で戻ります。

## worktreeとブランチの片付け

PRをマージ・クローズしても、手元のworktreeとブランチは消えません。マージやクローズはGitHub上の操作で、手元の `.git` には何も起きないためです。

| もの | PRのマージ・クローズで消えるか | 片付け方 |
| --- | --- | --- |
| worktree（`.claude/worktrees/` の下） | 消えない | `node cleanup_worktrees.mjs`。放っておいても、Claude Codeが `cleanupPeriodDays` の日数が経ったものを定期的に片付ける |
| 手元のブランチ（`issue-<番号>-*`） | 消えない | `node cleanup_worktrees.mjs` |
| GitHub上のブランチ | 消えない | GitHubの設定「Automatically delete head branches」を有効にすると、マージ時に消える |
| 手元のリモート参照（`origin/issue-*`） | 消えない | `node cleanup_worktrees.mjs`（最後に `git fetch --prune` を実行する） |

PRをマージしたあとは、次の順で片付けます。

```text
node cleanup_worktrees.mjs --check   # 消す対象と、残す理由を確認する
node cleanup_worktrees.mjs           # 対象を削除する
```

スクリプトは、PRに含まれない作業を消しません。

| 消すもの | 残すもの |
| --- | --- |
| PRがマージ済み・クローズ済みで、手元のブランチの先端がPRの先端と同じ `issue-*` のworktreeとブランチ | PRがない、またはPRが開いている |
| Claude Codeがworktreeの作成時に作り、使われずに残った `worktree-*` ブランチ（リモートにないコミットがないもの） | PRに含まれない手元のコミットがある |
| | 未コミットの変更や未追跡のファイルがある |
| | ロックされている（実行中のtaskworkerの可能性がある） |

ロックされたworktreeは、taskworkerが実行中でないことを確かめてから、`node cleanup_worktrees.mjs --unlock` で削除します。`.claude/worktrees/` は `.gitignore` に入れているので、メインの作業ツリーで未追跡のファイルとして表示されません。

## うまく動かすためのIssueの書き方

- **完了条件を書く**：「何ができたら完了か」を箇条書きにすると、taskworkerが止まりにくくなります。
- **対象のファイルを書く**：分かっていれば、変更するHTMLやスクリプトを書きます。dispatcherの振り分けが正確になります。
- **依存を書く**：ほかのIssueの後でないとできない場合は、「#12 の後で」と本文に書きます。
- **1つのIssueに1つの目的**：目的が複数あると、変更範囲が広がって保留になりやすくなります。

## 困ったとき

| 起きたこと | 対応 |
| --- | --- |
| 実行中に、コマンドの許可を何度も求められる | 許可を待つ間、そのtaskworkerは止まります。`git push` や `gh pr create` など、よく使うコマンドの許可を設定しておくと止まりにくくなります |
| PR同士が衝突した | 先に1つをマージし、もう1つのPRのブランチを `main` に合わせて直します |
| ADRの一覧（`adr/README.md` など）が衝突した | `main` に合わせたあと `node adr/build_index.mjs` を実行し直します |
| 「ADR番号の割り当てが必要」と表示された | ADRにするかを決め、Issueに「ADRが必要」と書き足してから渡し直します |
| 「worktreeで起動されていない」と表示された | taskworkerを `/run-issues` 以外から直接起動していないか確認します |
| マージしたのに `git worktree list` にworktreeが残っている | `node cleanup_worktrees.mjs --check` で残す理由を確認し、問題なければ `node cleanup_worktrees.mjs` を実行します |
| `/conversation-issue` で「作業中なので、完了してから送ります」と表示された | 担当のtaskworkerが前の作業を終えるまで待ちます。終わると自動で送られます |
| 引き継ぎで「前回のworktreeを外せない」と表示された | 表示された理由（ロック・未コミットの変更・プッシュしていないコミット）を確かめます。前回の作業が動いていなければ、変更をコミット・プッシュするか片付けてから、もう一度頼みます |
| 追加の依頼で「プッシュが拒否された」と表示された | ほかの場所から同じブランチにプッシュされています。どちらの変更を残すかを決めてから、もう一度頼みます |
| `git switch issue-12-xxx` が「already used by worktree」で失敗する | ブランチはtaskworkerのworktreeでチェックアウト中です。`node try_issue.mjs 12` でdetached HEADとして取り出します |
| `try_issue.mjs` が「変更しているファイルがある」と止まる | 表示されたファイルをコミットするか元に戻してから、もう一度実行します |
| 取り出したあとに `node try_issue.mjs --back` が見つからない | 取り出したブランチに `try_issue.mjs` がありません。取り出したときに表示された `git switch <元のブランチ>` で戻ります |

## 注意

- 同時に複数のAIが動くので、1件ずつ依頼するより一度に使うトークンが多くなります。
- PRのレビューとマージは、必ず利用者が行います。AIはマージもIssueのクローズもしません。
- この仕組みはClaude Code専用です。Codexで作業するときは、これまでどおり1件ずつ依頼します。

## 関連ファイル

- [ADR-0014：複数のIssueをFableの振り分け担当とOpusの実行担当で並列に処理する](adr/adr-0014-parallelize-issues-with-subagents.md)
- [ADR-0017：/run-issues のtaskworkerはメインの会話から起動し、実行後の質問・依頼もメインの会話から直接送る](adr/adr-0017-message-taskworkers-from-main-conversation.md)
- [AGENTS.md](AGENTS.md) — dispatcherとtaskworkerが従うリポジトリのルール
- [.claude/skills/run-issues/SKILL.md](.claude/skills/run-issues/SKILL.md)
- [.claude/skills/conversation-issue/SKILL.md](.claude/skills/conversation-issue/SKILL.md)
- [try_issue.mjs](try_issue.mjs) — Issueのブランチを動作確認のために取り出す
- [.claude/agents/dispatcher.md](.claude/agents/dispatcher.md)
- [.claude/agents/taskworker.md](.claude/agents/taskworker.md)
- [cleanup_worktrees.mjs](cleanup_worktrees.mjs) — マージ・クローズ後のworktreeとブランチの片付け
