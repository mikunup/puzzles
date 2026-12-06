#!/usr/bin/env node
// taskworkerが作業しているIssueのブランチを、メインの作業ツリーにdetached HEADで取り出して動作確認する。
// ブランチはtaskworkerのworktreeでチェックアウト中なので、メインの作業ツリーでは git switch できない。
// detached HEADならブランチを使わずに同じコミットを取り出せるので、taskworkerの作業と衝突しない。

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const HELP = `使い方: node try_issue.mjs <Issue番号> [--no-fetch]
        node try_issue.mjs --back
        node try_issue.mjs --status

taskworkerが作業しているIssueのブランチ（issue-<番号>-*）を、メインの作業ツリーに
detached HEADで取り出します。ブラウザでHTMLを開く、Electron版を起動するなどの
動作確認に使います。ブランチ自体は切り替えないので、taskworkerの作業と衝突しません。

  <Issue番号>  そのIssueのブランチの先端を取り出す。取り出し中に別のIssueを
               指定すると、そのIssueに切り替える（戻り先は最初の場所のまま）
  --no-fetch   取り出す前に git fetch origin を実行しない
  --back       取り出す前の場所（ブランチまたはコミット）に戻る
  --status     取り出し中かどうかと、戻り先を表示する

追加の依頼でブランチが更新されたら、同じIssue番号でもう一度実行すると最新になります。
変更していないファイル（未追跡のファイルを除く）があると、取り出し・戻りはしません。`;

function git(args, options = {}) {
  return execFileSync("git", args, { cwd: SCRIPT_DIR, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options }).trim();
}

function tryGit(args) {
  try {
    return git(args);
  } catch {
    return null;
  }
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

// メインの作業ツリーでだけ動かす。taskworkerのworktreeで動かすと、作業中のブランチを外してしまうため。
function mainWorktree() {
  const gitDir = git(["rev-parse", "--path-format=absolute", "--git-dir"]);
  const commonDir = git(["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (resolve(gitDir) !== resolve(commonDir)) {
    fail("メインの作業ツリーで実行してください。taskworkerのworktreeでは実行しません。");
  }
  return { top: git(["rev-parse", "--show-toplevel"]), stateFile: join(commonDir, "try_issue.json") };
}

function readState(stateFile) {
  if (!existsSync(stateFile)) return null;
  return JSON.parse(readFileSync(stateFile, "utf8"));
}

function currentPosition() {
  const branch = tryGit(["symbolic-ref", "--quiet", "--short", "HEAD"]);
  return branch ? { branch } : { commit: git(["rev-parse", "HEAD"]) };
}

function describe(position) {
  return position.branch ? `ブランチ ${position.branch}` : `コミット ${position.commit.slice(0, 7)}`;
}

function switchCommand(position) {
  return position.branch ? `git switch ${position.branch}` : `git switch --detach ${position.commit}`;
}

function ensureClean() {
  const changes = git(["status", "--porcelain", "--untracked-files=no"]);
  if (changes) {
    fail(`変更しているファイルがあるので、切り替えません。コミットするか元に戻してから、もう一度実行してください。\n${changes}`);
  }
}

function fetchOrigin() {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      git(["fetch", "origin"]);
      return;
    } catch (error) {
      if (attempt === 3) fail(`git fetch origin に3回失敗しました。--no-fetch で手元の内容を取り出せます。\n${error.stderr || error.message}`);
      execFileSync("sleep", ["3"]);
    }
  }
}

function refsMatching(prefix, issue) {
  const output = git(["for-each-ref", "--format=%(refname:short) %(objectname)", `${prefix}issue-${issue}-*`]);
  return output ? output.split("\n").map((line) => line.split(" ")) : [];
}

function isAncestor(older, newer) {
  try {
    git(["merge-base", "--is-ancestor", older, newer]);
    return true;
  } catch {
    return false;
  }
}

// 手元のブランチとリモートのブランチのうち、新しいほうの先端を選ぶ。
function resolveTarget(issue) {
  const local = new Map(refsMatching("refs/heads/", issue));
  const remote = new Map(refsMatching("refs/remotes/origin/", issue).map(([name, commit]) => [name.replace(/^origin\//, ""), commit]));
  const names = [...new Set([...local.keys(), ...remote.keys()])];
  if (names.length === 0) fail(`#${issue} のブランチ（issue-${issue}-*）が、手元にもリモートにもありません。`);
  if (names.length > 1) fail(`#${issue} のブランチが複数あります。どれを取り出すか決められません。\n${names.map((name) => `  ${name}`).join("\n")}`);

  const branch = names[0];
  const localCommit = local.get(branch);
  const remoteCommit = remote.get(branch);
  if (!localCommit) return { branch, commit: remoteCommit, source: `origin/${branch}` };
  if (!remoteCommit) return { branch, commit: localCommit, source: `${branch}（まだプッシュしていない）` };
  if (localCommit === remoteCommit || isAncestor(localCommit, remoteCommit)) return { branch, commit: remoteCommit, source: `origin/${branch}` };
  if (isAncestor(remoteCommit, localCommit)) return { branch, commit: localCommit, source: `${branch}（プッシュしていないコミットを含む）` };
  fail(`${branch} の手元とリモートが分かれています。taskworkerの報告を確かめてください。`);
}

function tryIssue(issue, { fetch }) {
  const { stateFile } = mainWorktree();
  ensureClean();
  if (fetch) fetchOrigin();
  const target = resolveTarget(issue);

  // 記録があっても、今ブランチにいるなら、手で戻ったあとの古い記録なので使わない。
  const state = readState(stateFile);
  const here = currentPosition();
  const back = state && !here.branch ? state.back : here;
  git(["switch", "--detach", target.commit], { stdio: ["ignore", "pipe", "inherit"] });
  writeFileSync(stateFile, `${JSON.stringify({ issue, branch: target.branch, commit: target.commit, back }, null, 2)}\n`);

  console.log(`#${issue} を取り出しました: ${target.source} の ${target.commit.slice(0, 7)}（detached HEAD）`);
  console.log(`戻り先: ${describe(back)}`);
  console.log("");
  if (hasScript(target.commit)) {
    console.log("戻るとき: node try_issue.mjs --back");
  } else {
    console.log("このコミットには try_issue.mjs がないので、--back は使えません。");
    console.log(`戻るとき: ${switchCommand(back)}`);
  }
}

function hasScript(commit) {
  return tryGit(["cat-file", "-e", `${commit}:try_issue.mjs`]) !== null;
}

function goBack() {
  const { stateFile } = mainWorktree();
  const state = readState(stateFile);
  if (!state) fail("取り出し中ではありません。");
  const here = currentPosition();
  if (here.branch) {
    rmSync(stateFile);
    console.log(`すでに ${describe(here)} にいます。手で戻ったあとの古い記録を消しました。`);
    return;
  }
  ensureClean();
  const args = state.back.branch ? ["switch", state.back.branch] : ["switch", "--detach", state.back.commit];
  git(args, { stdio: ["ignore", "pipe", "inherit"] });
  rmSync(stateFile);
  console.log(`${describe(state.back)} に戻りました。`);
}

function showStatus() {
  const { stateFile } = mainWorktree();
  const state = readState(stateFile);
  if (!state) {
    console.log(`取り出し中ではありません（今の場所: ${describe(currentPosition())}）。`);
    return;
  }
  const here = currentPosition();
  if (here.branch) {
    rmSync(stateFile);
    console.log(`取り出し中ではありません（今の場所: ${describe(here)}）。手で戻ったあとの古い記録を消しました。`);
    return;
  }
  const head = here.commit;
  console.log(`取り出し中: #${state.issue}（${state.branch} の ${state.commit.slice(0, 7)}）`);
  if (head !== state.commit) console.log(`注意: 今のHEADは ${head.slice(0, 7)} で、取り出したコミットと違います。`);
  console.log(`戻り先: ${describe(state.back)}（node try_issue.mjs --back）`);
}

const args = process.argv.slice(2);
if (args.includes("-h") || args.includes("--help")) {
  console.log(HELP);
} else if (args.includes("--back")) {
  goBack();
} else if (args.includes("--status")) {
  showStatus();
} else {
  const issue = args.find((arg) => /^#?\d+$/.test(arg))?.replace(/^#/, "");
  if (!issue) fail(HELP);
  tryIssue(issue, { fetch: !args.includes("--no-fetch") });
}
