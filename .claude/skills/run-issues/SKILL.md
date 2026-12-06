---
name: run-issues
description: 複数のGitHub Issueをdispatcherで振り分け、メインの会話からtaskworkerを並列に起動して処理する。利用者が /run-issues で呼んだときだけ使う。
argument-hint: "[Issue番号...] [任意の指示]"
disable-model-invocation: true
---

# /run-issues：Issueを並列で処理する

振り分けはdispatcher（Fable・medium）、実装はtaskworker（Opus・high）の役目です。メインの会話（このSkillを実行している会話）は、dispatcherの振り分け案に従ってtaskworkerを起動し、報告をまとめます。taskworkerをメインの会話から起動するのは、実行後に各taskworkerへ直接、追加の質問や対応依頼を送れるようにするためです（ADR-0017・`/ask-issue`）。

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

| Issue | エージェント | ブランチ | worktree |
| --- | --- | --- | --- |
| #12 | <エージェントのID> | issue-12-xxx | <worktreeのパス> |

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
- 最後に、「`/ask-issue <Issue番号> <質問や依頼>` で、各Issueの担当に追加の質問・対応依頼を送れます」と1行添えます。

## 4. 実行後の質問・依頼

この会話で利用者が「#12に〜を聞いて」「#13の〜を直して」のように頼んだら、`/ask-issue` と同じ手順（`.claude/skills/ask-issue/SKILL.md`）で、担当のtaskworkerに直接送ります。自分で調べたり直したりはしません。
