// What the harness reads from git, offline and without running git (review of 24 December 2026): the branch of this
// project, and whether other commits came in. Only files in .git/ are read, nothing is written.
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./lib.mjs";

const readText = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };

// The .git folder of a project (also for a worktree, where .git is a file that points to it), or null.
export function gitDir(root = ROOT) {
  for (let d = path.resolve(root), i = 0; i < 12; i++) {
    const p = path.join(d, ".git");
    try {
      const s = fs.statSync(p);
      if (s.isDirectory()) return p;
      const m = (readText(p) ?? "").match(/^gitdir:\s*(.+?)\s*$/m);
      return m ? path.resolve(d, m[1]) : null;
    } catch { /* go up */ }
    const up = path.dirname(d);
    if (up === d) return null;
    d = up;
  }
  return null;
}

// The name of the current branch, or null (no repo, or a detached HEAD).
export function branchOf(root = ROOT) {
  const dir = gitDir(root);
  const m = dir ? (readText(path.join(dir, "HEAD")) ?? "").match(/^ref:\s*refs\/heads\/(.+?)\s*$/m) : null;
  return m ? m[1] : null;
}

// Did the files change by git since `since` (ms): a pull, a merge, another branch, a reset? Then new lines may be
// someone else's. Read from the last part of .git/logs/HEAD. A commit of your own changes no files, and a new branch on
// the same commit does not either.
const MOVES = /^(pull|merge|rebase|checkout|reset|cherry-pick|am|clone|revert)\b/i;
export function movedSince(since, root = ROOT) {
  const dir = gitDir(root);
  const text = dir ? readText(path.join(dir, "logs", "HEAD")) : null;
  if (!text) return false;
  return text.slice(-20000).split("\n").some((l) => {
    const m = l.match(/^([0-9a-f]{7,64}) ([0-9a-f]{7,64}) .*?(\d{9,11}) [+-]\d{4}\t(.*)$/);
    // The log has whole seconds: a pull in the same second as `since` counts as after it.
    return Boolean(m && m[1] !== m[2] && (Number(m[3]) + 1) * 1000 > since && MOVES.test(m[4]));
  });
}
