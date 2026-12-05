#!/usr/bin/env node
// taskworkerが残したworktreeとブランチのうち、PRがマージ済み・クローズ済みのものを片付ける。
// PRに含まれていない作業（未コミットの変更・PRにないコミット）は消さない。

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ISSUE_BRANCH = /^issue-\d+-/;
const CLAUDE_BRANCH = /^worktree-/;
const HELP = `使い方: node cleanup_worktrees.mjs [--check] [--unlock]

taskworkerが作ったworktreeとブランチ（issue-<番号>-*）のうち、PRがマージ済み・
クローズ済みで、手元の内容がすべてPRに含まれているものを削除します。
Claude Codeがworktreeの作成時に作り、使われずに残ったブランチ（worktree-*）も、
リモートにない作業を含まなければ削除します。

  --check   削除せずに、対象と残す理由を表示する（対象があれば終了コード1）
  --unlock  ロックされたworktreeも、ロックを外して削除する
            （taskworkerが実行中でないことを確かめてから使う）`;

function run(command, args, options = {}) {
  return execFileSync(command, args, { cwd: SCRIPT_DIR, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options }).trim();
}

function git(args, cwd = SCRIPT_DIR) {
  return run("git", args, { cwd });
}

function gh(args) {
  const candidates = [process.env.GH, "gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh"].filter(Boolean);
  for (const command of candidates) {
    try {
      return run(command, args);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  throw new Error("gh が見つかりません。GitHub CLIをインストールするか、環境変数 GH にパスを指定してください。");
}

function worktrees() {
  const result = [];
  let current = null;
  for (const line of git(["worktree", "list", "--porcelain"]).split("\n")) {
    if (line.startsWith("worktree ")) {
      current = { path: resolve(line.slice(9)), branch: null, locked: false, prunable: false };
      result.push(current);
    } else if (current && line.startsWith("branch refs/heads/")) {
      current.branch = line.slice("branch refs/heads/".length);
    } else if (current && (line === "locked" || line.startsWith("locked "))) {
      current.locked = true;
    } else if (current && (line === "prunable" || line.startsWith("prunable "))) {
      current.prunable = true;
    }
  }
  return result;
}

function localBranches() {
  const output = git(["for-each-ref", "--format=%(refname:short) %(objectname)", "refs/heads/"]);
  return new Map(output ? output.split("\n").map((line) => line.split(" ")) : []);
}

function pullRequests() {
  const list = JSON.parse(gh(["pr", "list", "--state", "all", "--limit", "500", "--json", "number,state,headRefName,headRefOid,url"]));
  const byBranch = new Map();
  for (const pr of list) {
    const known = byBranch.get(pr.headRefName);
    if (!known || pr.number > known.number) byBranch.set(pr.headRefName, pr);
  }
  return byBranch;
}

// PRがマージ済み・クローズ済みで、手元のブランチの先端がPRの先端と同じなら、消しても作業は失われない。
function judgeIssueBranch(branch, tip, prs) {
  const pr = prs.get(branch);
  if (!pr) return { remove: false, reason: "PRがない" };
  if (pr.state === "OPEN") return { remove: false, reason: `PR #${pr.number} が開いている` };
  if (tip !== pr.headRefOid) return { remove: false, reason: `PR #${pr.number} に含まれない手元のコミットがある` };
  return { remove: true, reason: `PR #${pr.number} が${pr.state === "MERGED" ? "マージ済み" : "クローズ済み"}` };
}

function unpushedCount(branch) {
  return Number(git(["rev-list", "--count", branch, "--not", "--remotes"]));
}

function plan() {
  const all = worktrees();
  const here = resolve(git(["rev-parse", "--show-toplevel"]));
  const main = all[0];
  const branches = localBranches();
  const prs = pullRequests();
  const checkedOut = new Set(all.map((tree) => tree.branch).filter(Boolean));
  const targets = [];
  const kept = [];

  for (const tree of all.slice(1)) {
    if (!tree.branch || !ISSUE_BRANCH.test(tree.branch)) continue;
    const label = `${tree.branch}（${tree.path}）`;
    if (tree.path === here) {
      kept.push({ label, reason: "このスクリプトを実行しているworktree" });
      continue;
    }
    const judged = judgeIssueBranch(tree.branch, branches.get(tree.branch), prs);
    if (!judged.remove) {
      kept.push({ label, reason: judged.reason });
      continue;
    }
    if (tree.prunable || !existsSync(tree.path)) {
      targets.push({ kind: "branch", label, branch: tree.branch, reason: `${judged.reason}・フォルダーは削除済み`, prune: true });
      continue;
    }
    if (git(["status", "--porcelain"], tree.path)) {
      kept.push({ label, reason: "未コミットの変更か未追跡のファイルがある" });
      continue;
    }
    if (tree.locked && !unlock) {
      kept.push({ label, reason: `${judged.reason}だが、ロックされている（実行中でなければ --unlock で削除）` });
      continue;
    }
    targets.push({ kind: "worktree", label, path: tree.path, branch: tree.branch, locked: tree.locked, reason: judged.reason });
  }

  for (const [branch, tip] of branches) {
    if (checkedOut.has(branch)) {
      if (ISSUE_BRANCH.test(branch) && main.branch === branch) kept.push({ label: branch, reason: "メインの作業ツリーでチェックアウト中" });
      continue;
    }
    if (ISSUE_BRANCH.test(branch)) {
      const judged = judgeIssueBranch(branch, tip, prs);
      if (judged.remove) targets.push({ kind: "branch", label: branch, branch, reason: judged.reason });
      else kept.push({ label: branch, reason: judged.reason });
    } else if (CLAUDE_BRANCH.test(branch)) {
      if (unpushedCount(branch) === 0) targets.push({ kind: "branch", label: branch, branch, reason: "Claude Codeが作り、使われずに残ったブランチ" });
      else kept.push({ label: branch, reason: "リモートにないコミットがある" });
    }
  }
  return { targets, kept };
}

function apply(targets) {
  let failed = 0;
  for (const target of targets) {
    try {
      if (target.kind === "worktree") {
        if (target.locked) git(["worktree", "unlock", target.path]);
        git(["worktree", "remove", target.path]);
      }
      if (target.prune) git(["worktree", "prune"]);
      git(["branch", "-D", target.branch]);
      console.log(`削除: ${target.label} — ${target.reason}`);
    } catch (error) {
      failed += 1;
      console.log(`失敗: ${target.label} — ${(error.stderr || error.message).trim()}`);
    }
  }
  git(["worktree", "prune"]);
  try {
    git(["fetch", "--prune", "origin"]);
    console.log("GitHubで削除されたブランチの参照を整理しました（git fetch --prune）。");
  } catch (error) {
    failed += 1;
    console.log(`失敗: git fetch --prune — ${(error.stderr || error.message).trim()}`);
  }
  return failed;
}

const args = process.argv.slice(2);
if (args.includes("-h") || args.includes("--help")) {
  console.log(HELP);
  process.exit(0);
}
const unknown = args.filter((arg) => arg !== "--check" && arg !== "--unlock");
if (unknown.length) {
  console.error(`エラー: 不明な引数です：${unknown.join(" ")}\n\n${HELP}`);
  process.exit(2);
}
const check = args.includes("--check");
const unlock = args.includes("--unlock");

try {
  const { targets, kept } = plan();
  for (const item of kept) console.log(`残す: ${item.label} — ${item.reason}`);
  if (!targets.length) {
    console.log("片付けるworktree・ブランチはありません。");
    process.exit(0);
  }
  if (check) {
    for (const target of targets) console.log(`対象: ${target.label} — ${target.reason}`);
    console.log(`片付けの対象が ${targets.length} 件あります。削除するには --check を外して実行します。`);
    process.exit(1);
  }
  process.exit(apply(targets) ? 1 : 0);
} catch (error) {
  console.error(`エラー: ${(error.stderr || error.message).trim()}`);
  process.exit(2);
}
