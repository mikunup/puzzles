# AIワーカー：複数のIssueを並列で処理する仕組み

Claude Codeに複数のGitHub Issueをまとめて渡すと、AIがIssueを振り分け、Issueごとに別の作業場所で同時に実装し、それぞれPRを作ります。この資料では、仕組み、使い方、結果の見方、困ったときの対応を説明します。決定の理由は [ADR-0014](adr/adr-0014-parallelize-issues-with-subagents.md) にあります。

## 使い方

Claude Codeで、処理したいIssue番号を並べて実行します。

```text
/run-issues 12 13 14
```

同時に動かす数を減らしたいときは、指示を添えます。

```text
/run-issues 12 13 14 15 16 同時実行は2件まで
```

終わると、Issueごとの結果（PRのURL・確認結果）と、今回は実行しなかったIssue、確認したいことの一覧が表示されます。PRを確認して、問題がなければマージします。

## 全体の流れ

```mermaid
flowchart TD
  U["利用者<br>/run-issues 12 13 14"] --> D["dispatcher（Fable・medium）<br>Issueを読んで振り分ける"]
  D -->|実行| W1["taskworker（Opus・high）<br>#12 を実装"]
  D -->|実行| W2["taskworker（Opus・high）<br>#13 を実装"]
  D -->|保留| H["#14<br>次の回に回す"]
  W1 --> P1["PR（#12）"]
  W2 --> P2["PR（#13）"]
  P1 --> R["dispatcherが結果をまとめて<br>利用者に報告"]
  P2 --> R
  H --> R
```

1. `/run-issues` が、振り分け担当の **dispatcher** を起動します。
2. dispatcherがIssueを読み、変更するファイルや依存関係を調べて、「実行」「保留」「要確認」に分けます。
3. 実行するIssueごとに、実行担当の **taskworker** を同時に起動します。taskworkerはそれぞれ専用の作業場所（worktree）とブランチで実装し、確認コマンドを実行して、PRを作ります。
4. dispatcherが全員の報告をまとめて、利用者に返します。

## 役割

| 役割 | モデル | すること | しないこと | 定義ファイル |
| --- | --- | --- | --- | --- |
| `/run-issues` | 利用中の会話のモデル | dispatcherを起動し、結果を伝える | Issueを読む・振り分ける | [.claude/skills/run-issues/SKILL.md](.claude/skills/run-issues/SKILL.md) |
| dispatcher | Fable（effort medium） | Issueを読む、振り分ける、ブランチ名・変更範囲・ADR番号を決める、taskworkerを起動する、結果をまとめる | ファイルの変更、コミット、PRの作成 | [.claude/agents/dispatcher.md](.claude/agents/dispatcher.md) |
| taskworker | Opus（effort high） | Issue 1件を実装し、確認・コミット・プッシュ・PR作成まで行う | ほかのIssueの作業、マージ、Issueのクローズ | [.claude/agents/taskworker.md](.claude/agents/taskworker.md) |

振り分けは複数のIssueを見比べる判断なので、最も能力の高いFableに任せます。調べて振り分けるだけで実装はしないので、effortは標準的なmediumにします。実装は1件のIssueを深く進める作業なので、Opusを高いeffortで動かします。

## 振り分けのルール

dispatcherは、Issueを次の3つに分けます。

| 区分 | 当てはまるIssue | どうなるか |
| --- | --- | --- |
| 実行 | ほかの実行Issueと変更するファイルが重ならない | 今回taskworkerが実装し、PRを作る |
| 保留 | まだマージされていないIssueに依存する／ほかのIssueや作業中のPRと同じファイルを変更する | 今回は実行しない。前のPRをマージしてから、もう一度 `/run-issues` で渡す |
| 要確認 | 完了条件が読み取れない、内容が矛盾している | 実行しない。確認したいことが表示されるので、Issueに書き足してから渡し直す |

- 同時に動くtaskworkerは、標準で **4件まで** です。それより多いときは4件ずつ順番に動かします。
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

1件のIssueを渡すtaskworkerは1人だけで、1人のtaskworkerが扱うIssueも1件だけです。これはdispatcherが守ります。

## taskworkerの作業

taskworkerは、1件のIssueを次の順で処理します。

1. 専用のworktreeにいることを確かめ、dispatcherが渡したコミット（起動前に取得した `origin/main`）から作業ブランチを作る。taskworker自身は `git fetch` しない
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

| 状態 | 意味 | 利用者がすること |
| --- | --- | --- |
| `done` | PRまで作成した | PRをレビューしてマージする |
| `blocked` | 途中で止まった | 理由を読み、Issueや環境を直してから渡し直す |
| `needs-confirmation` | 判断が必要で止まった | 質問に答え、Issueに書き足してから渡し直す |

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

## 注意

- 同時に複数のAIが動くので、1件ずつ依頼するより一度に使うトークンが多くなります。
- PRのレビューとマージは、必ず利用者が行います。AIはマージもIssueのクローズもしません。
- この仕組みはClaude Code専用です。Codexで作業するときは、これまでどおり1件ずつ依頼します。

## 関連ファイル

- [ADR-0014：複数のIssueをFableの振り分け担当とOpusの実行担当で並列に処理する](adr/adr-0014-parallelize-issues-with-subagents.md)
- [AGENTS.md](AGENTS.md) — dispatcherとtaskworkerが従うリポジトリのルール
- [.claude/skills/run-issues/SKILL.md](.claude/skills/run-issues/SKILL.md)
- [.claude/agents/dispatcher.md](.claude/agents/dispatcher.md)
- [.claude/agents/taskworker.md](.claude/agents/taskworker.md)
- [cleanup_worktrees.mjs](cleanup_worktrees.mjs) — マージ・クローズ後のworktreeとブランチの片付け
