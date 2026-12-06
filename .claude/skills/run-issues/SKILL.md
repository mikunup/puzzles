---
name: run-issues
description: 複数のGitHub Issueをdispatcherで振り分け、メインの会話からtaskworkerを並列に起動して処理する。利用者が /run-issues で呼んだときだけ使う。
argument-hint: "[Issue番号...] [任意の指示]"
disable-model-invocation: true
---

# /run-issues：Issueを並列で処理する

振り分けはdispatcher（Fable・medium）、実装はtaskworker（Opus・high）の役目です。メインの会話（このSkillを実行している会話）は、dispatcherの振り分け案に従ってtaskworkerを起動し、報告をまとめます。taskworkerをメインの会話から起動するのは、実行後に各taskworkerへ直接、追加の質問や対応依頼を送れるようにするためです（ADR-0017・`/conversation-issue`）。

- 引数が空なら、何も起動せずに、`/run-issues 12 13 14` の形でIssue番号を指定するよう利用者に伝えます。
- 自分でIssueを読んだり、振り分けを変えたり、実装したりはしません。

## 1. dispatcherで振り分ける

`Agent` ツールで `subagent_type: "dispatcher"` を1回だけ起動し、次の内容をプロンプトとしてそのまま渡します。

```text
処理するIssue：$ARGUMENTS
```

dispatcherの完了は通知で届きます。届く前に結果を推測して書きません。dispatcherは、実行するIssueごとのtaskworkerへの依頼文、起動する組、保留、要確認、気づいたことを返します。

## 2. taskworkerを並列で起動する

- dispatcherが返した **組の順に**、組ごとに起動します。同じ組のtaskworkerは、**1つのメッセージでまとめて** `Agent` ツール（`subagent_type: "taskworker"`）で起動します。1件ずつ起動して完了を待つと、並列になりません。
- 各taskworkerのプロンプトには、dispatcherが返した依頼文（`issue:` から `notes:` まで）を **書き換えずに** そのまま渡します。
- 前の組のtaskworkerの完了通知がすべて届いてから、次の組を起動します。
- 起動したら、`Agent` ツールの結果に表示されるエージェントのID（名前）を、Issue番号と対応づけて控えます。追加の質問・依頼の送り先になります。
- 実行するIssueがなければ、taskworkerを起動せずに手順3へ進みます。
- taskworkerの完了は通知で届きます。届く前に結果を推測して書きません。taskworkerが `blocked` や `needs-confirmation` で返っても、自分で代わりに直したり、条件を変えずに再起動したりしません。

## 3. 報告をまとめる

すべてのtaskworkerの報告が届いたら、次の形式で利用者に返します。

```markdown
## 実行結果

| Issue | 状態 | PR | 確認 | ADR |
| --- | --- | --- | --- | --- |
| #12 タイトル | done | URL | pass | none |

## 追加の質問・依頼の送り先

| Issue | エージェント | ブランチ | worktree | 動作確認 |
| --- | --- | --- | --- | --- |
| #12 | <エージェントのID> | issue-12-xxx | <worktreeのパス> | `node try_issue.mjs 12` |

## 保留（次の回に回したIssue）

| Issue | 理由 | 再実行できる条件 |
| --- | --- | --- |

## 利用者に確認したいこと

- #番号：確認したい内容

## 気づいたこと

- PR同士で衝突しそうな箇所、ほかのIssueへの影響など
```

- 「確認」は、taskworkerの報告の `checks` がすべて pass なら pass、1つでも fail なら fail、実行していなければ none にします。
- 「利用者に確認したいこと」には、dispatcherの要確認と、taskworkerの `blocked_reason`・`questions` をそのまま書きます。
- 「気づいたこと」には、dispatcherとtaskworkerの `notes` をまとめます。
- 最後に、「`/conversation-issue <Issue番号> <会話の内容>` で、各Issueの担当に修正や質問を送れます（`-plan` を付けると修正せずに質問になります）。`node try_issue.mjs <Issue番号>` で、ブランチをメインの作業ツリーに取り出して動作確認できます」と添えます。

## 4. 実行後の質問・依頼

この会話で利用者が「#12に〜を聞いて」「#13の〜を直して」のように頼んだら、`/conversation-issue` と同じ手順（`.claude/skills/conversation-issue/SKILL.md`）で、担当のtaskworkerに直接送ります。自分で調べたり直したりはしません。

## 5. 動作確認のための取り出し

利用者が「#12を動作確認したい」「#12を取り出して」のように頼んだときだけ、メインの作業ツリーで `node try_issue.mjs 12` を実行します。Issueのブランチの先端を、detached HEADで取り出します（ブランチはtaskworkerのworktreeでチェックアウト中なので、`git switch` では取り出せません）。

- メインの作業ツリーの中身が切り替わるので、頼まれていないときは実行しません。
- 変更しているファイルがあると、スクリプトは切り替えずに止まります。その場合は、出力をそのまま利用者に伝え、コミットや破棄を自分で判断しません。
- 取り出したら、スクリプトの出力（取り出したコミット、戻り先、戻り方）を利用者に伝えます。
- 「戻して」と頼まれたら `node try_issue.mjs --back` を実行します。取り出したブランチに `try_issue.mjs` がなければ、出力に表示された `git switch` のコマンドで戻ります。
- 追加の依頼でブランチが更新されたあとに確認したいと頼まれたら、同じIssue番号で `node try_issue.mjs 12` をもう一度実行すると最新になります。
