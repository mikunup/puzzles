---
name: run-issues
description: 複数のGitHub Issueをdispatcherに渡し、taskworkerで並列に処理する。利用者が /run-issues で呼んだときだけ使う。
argument-hint: "[Issue番号...] [任意の指示]"
disable-model-invocation: true
---

# /run-issues：Issueを並列で処理する

`Agent` ツールで `subagent_type: "dispatcher"` を1回だけ起動し、次の内容をプロンプトとしてそのまま渡します。

```text
処理するIssue：$ARGUMENTS
```

- 引数が空なら、dispatcherを起動せずに、`/run-issues 12 13 14` の形でIssue番号を指定するよう利用者に伝えます。
- 自分でIssueを読んだり、振り分けたり、taskworkerを直接起動したりはしません。振り分けはdispatcher（Fable・medium）、実装はtaskworker（Opus・high）の役目です。
- dispatcherの完了は通知で届きます。届いたら、dispatcherの報告（実行結果・保留・確認したいこと・気づいたこと）を利用者に伝えます。届く前に結果を推測して書きません。
