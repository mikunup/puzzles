---
name: conversation-issue
description: /run-issues で処理したIssueの担当taskworkerと会話する。会話の内容から、修正の依頼（request）か質問（question）かを決めて直接送る。-plan を付けると、修正せずに質問として送る。利用者が /conversation-issue で呼んだとき、または /run-issues の実行後に「#12に〜を聞いて」「#13の〜を直して」のように特定のIssueの担当へ質問・依頼したときに使う。
argument-hint: "[-plan] <Issue番号> <会話の内容>"
---

# /conversation-issue：Issueの担当taskworkerと会話する

メインの会話から、Issueを担当したtaskworkerへ直接メッセージを送ります（ADR-0017）。taskworkerは、最初の作業の文脈（読んだIssue、変更した理由、確認結果）を持ったまま答え、対応します。

```text
/conversation-issue 12 一覧の並び順を作成日の新しい順にしてください   # 修正（request）
/conversation-issue 12 scope を outline.html だけにした理由は？        # 質問（question）
/conversation-issue -plan 12 一覧の並び順を作成日の新しい順にしたい    # 修正せず、直し方を質問（question）
```

**自分では調べたり直したりしません。** 依頼はそのまま担当のtaskworkerに渡し、返ってきた答えを利用者に伝えます。

## 1. 依頼を読み取る

- 引数（または利用者の発言）から、Issue番号と、会話の内容を読み取ります。Issue番号がなければ、`/conversation-issue 12 〜` の形で指定するよう利用者に伝えます。複数のIssueへの依頼なら、Issueごとに分けます。
- 引数に `-plan`（`--plan` も同じ）があれば、取り除いてから内容を読み取ります。位置はどこでも構いません。
- 依頼の種類を決めます。
  - **`-plan` があるとき**：内容にかかわらず、必ず **question** にします。修正の依頼の形でも、taskworkerはファイルを変更せず、直すならどう直すか（変更するファイル・方針・影響）を答えます。
  - **`-plan` がないとき**：会話の内容から決めます。
    - **request**：変更・コミット・プッシュまでしてほしい内容（「〜を直して」「〜を追加して」「〜にして」）。`needs-confirmation`・`blocked` で止まったIssueへの回答と「続けて」も request です。
    - **question**：コードを変えずに答えてほしい内容（「なぜこうしたか」「〜はどうなっているか」「〜できる？」）
    - どちらか判断できないときは、送る前に利用者に確認します。「変更せずに聞くだけなら `-plan` を付けてください」と添えます。
- 利用者が自然な言葉で「変更せずに」「直さずに」「方針だけ」と頼んだときも、`-plan` と同じく question にします。

## 2. 送り先を決める

この会話の `/run-issues` で、そのIssueの担当taskworkerを起動していれば、その taskworker に送ります。

- 送り先は、`/run-issues` の報告「追加の質問・依頼の送り先」に控えたエージェントのID（名前）です。分からなければ `ListAgents` で探します。
- **担当のtaskworkerがまだ動いている（完了通知が届いていない）ときは、送りません。** 利用者に「#12 の担当は作業中なので、完了してから送ります」と伝え、完了通知が届いてから送ります。1つのブランチを同時に2つの作業で触らないためです。
- この会話で担当のtaskworkerを起動していない、または送れない（セッションをまたいだ、エージェントが残っていないなど）ときは、手順4の引き継ぎに進みます。

## 3. 担当のtaskworkerに送る

`SendMessage` で、次の形の文を送ります。利用者の言葉は要約せず、そのまま入れます。複数のIssueに送るときは、1つのメッセージでまとめて送ります。

```text
followup: question | request
issue: <番号>
content:
  <利用者の質問・依頼をそのまま>
```

- taskworkerの完了は通知で届きます。届く前に結果を推測して書きません。
- 届いたら、taskworkerの報告（答え、状態、PR、変更したファイル、確認結果、質問）を利用者に伝えます。
- request でブランチが更新されたら、「`node try_issue.mjs <Issue番号>` で最新を取り出して動作確認できます」と添えます。利用者が `node try_issue.mjs` でそのIssueを取り出し中のときは、同じコマンドをもう一度実行すると最新になることも伝えます。

## 4. 担当に送れないとき：新しいtaskworkerに引き継ぐ

前回の担当に送れないときは、既存のブランチ・PRの続きとして、新しいtaskworkerを1人起動します。

1. Issueの作業ブランチとPRを調べます。
   - `/opt/homebrew/bin/gh pr list --state open --json number,headRefName,url` で、`headRefName` が `issue-<番号>-` で始まるPRを探します（`gh` はPATHにないのでフルパスで呼びます）。
   - 開いているPRがなければ、`git ls-remote --heads origin "issue-<番号>-*"` でブランチを探します。
   - どちらもなければ、引き継ぐ作業がないので、`/run-issues <番号>` で処理するよう利用者に伝えて終わります。PRがマージ済み・クローズ済みのときも、新しいIssueにするよう伝えて終わります。
2. `git fetch origin` を1回実行し、`git rev-parse origin/<ブランチ>` でブランチの先端のコミットIDを控えます。失敗したら数秒待ってやり直し、3回まで試します。taskworker自身はfetchしません。
3. `Agent` ツールで `subagent_type: "taskworker"` を起動し、次の内容を渡します。起動したら、エージェントのID（名前）を控え、以後の質問・依頼はこのtaskworkerに送ります。

```text
mode: continue
issue: <番号>
branch: <既存のブランチ名>
base: <手順2で控えた origin/<ブランチ> のコミットID>
pr: <PRのURL。なければ none>
followup: question | request
content:
  <利用者の質問・依頼をそのまま>
```

4. 完了通知が届いたら、報告を利用者に伝えます。

## してはいけないこと

- 自分でコードを調べて答えたり、ファイルを変更したりすること（taskworkerの役目）
- 動いているtaskworkerと同じIssueに、別のtaskworkerを起動すること
- 1つのtaskworkerに、担当していないIssueの依頼を送ること
- PRのマージ、Issueのクローズ（利用者の役目）
