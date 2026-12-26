// The guard as a host-neutral decision (opencode plan, core contract ToolRequested): may the AI write this file
// or run this command? It does not know the host. An adapter turns the host's tool call into a request:
//
//   { kind: "write", tool, file, todo: { before, after } | null, edits?: [{ old, new, all } | { whole, new }], sessionId }
//   { kind: "shell", tool, command, shell: "bash" | "powershell", cwd, sessionId }
//   { kind: "other", tool }                       (nothing to judge: allowed)
//
// `tool` is the host's own tool name, only for the event log. The result is { decision: "allow" },
// { decision: "deny", reason } or { decision: "ask", reason } (an action in the cloud of a delegated skill: the host
// asks the learner first). Deny events, overrides, graded tooling and the gray zone are logged in .learning/.
// `edits` is the whole change in order ({ whole, new }: a new file, Write): the guard applies it to the file on disk and judges
// the whole file, for the parts of the work and for the gray zone and Delegate in graded work.
// An unexpected error is thrown: the adapter fails closed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  loadSkills, levelForPath, skillForPath, isOverrideActive, logEvent, rel, isHarnessPath,
  codeExtRe, buildRes, levelName, t, ROOT, isRecordFile, gradedOf, isGradedPath, isGradedDir, mentionsGraded, protectedDirOf, holdsProtected, isUserHarnessPath,
  loadSession, readEvents, HOST_DIR, findSkill, effectiveLevel, isPlacementPending, gradedAt, gradedKey, claudeWritesOf, isExerciseDir, keptGraded, gradedLogOnly, isPlanFile,
} from "./lib.mjs";
import { parseCommand, commandName } from "./shell.mjs";
import { currentWork, openParts, partsOfFile, partsUnder, partLevel, buildLevel, shortTitle } from "./work.mjs";
import { addedLines, noteClaudeLines, noteClaudeFile, noteClaudeForm, skillsIn, isSource, diagramKinds, mermaidBlocks } from "./code-skills.mjs";
// The gray zone of graded work (24 Dec 2026): the kind of a change, and Delegate.
import { classify, declares, movedBody, containsRun, IDE_FILE } from "./grayzone.mjs";
import { delegatedFile, sessionDelegations, cloudAction, ghAction, gitDelegable } from "./delegate.mjs";
// The rules per mode from the settings page (core/config.mjs): which levels the guard protects, and the rules of
// graded work. Without a synced config every rule has its default, the behaviour from before the settings page.
import { ruleOn, skillMode, configRepoOf } from "./config.mjs";

const ALLOW = Object.freeze({ decision: "allow" });

// The settings of the harness live in the learner's private config repo (settings page of 23 Dec 2026). Only the
// learner changes them, on the page. A command that writes that repo, clones it, or shows the GitHub token that
// could write it is refused. A determined way around stays possible (the learner's own login); the diff at
// `skill.mjs sync`, the history of the repo and the AI-use log make a change visible.
const WEB_CLIENTS = new Set(["curl", "wget", "invoke-webrequest", "iwr", "invoke-restmethod", "irm"]);
function configRepoWrite(name, args, raw, repo) {
  const lower = String(raw).toLowerCase();
  const words = args.filter((a) => !/^-/.test(a)).map((a) => a.toLowerCase());
  if (name === "gh" && words[0] === "auth" && (words[1] === "token" || (words[1] === "status" && args.some((a) => /^(-t|--show-token)$/.test(a))))) return true;
  const [owner, rname] = repo.toLowerCase().split("/");
  const names = new RegExp(`(^|[^a-z0-9._-])${owner.replace(/[.-]/g, "\\$&")}/${rname.replace(/[.-]/g, "\\$&")}(\\.git)?($|[^a-z0-9._-])`).test(lower);
  if (!names) return false;
  if (name === "gh") {
    if (words[0] === "api") {
      const k = args.findIndex((a) => /^(-X|--method)$/.test(a));
      const eq = args.find((a) => /^--method=/.test(a));
      const method = k !== -1 ? args[k + 1] ?? "" : eq ? eq.slice(9) : null;
      const fields = args.some((a) => /^(-f|-F|--field|--raw-field|--input)$/.test(a) || /^--(field|raw-field|input)=/.test(a));
      return method !== null ? !/^get$/i.test(method) : fields;
    }
    return words[0] === "repo" && ["clone", "delete", "edit", "archive", "unarchive", "rename", "sync", "fork"].includes(words[1] ?? "");
  }
  if (name === "git") {
    // The subcommand comes after the global options; -C, -c, --git-dir and --work-tree take a value.
    let i = 0;
    while (i < args.length && /^-/.test(args[i])) i += /^(-C|-c|--git-dir|--work-tree|--namespace)$/.test(args[i]) ? 2 : 1;
    return ["clone", "push", "remote", "submodule", "fetch", "pull"].includes(String(args[i] ?? "").toLowerCase());
  }
  if (WEB_CLIENTS.has(name)) {
    return args.some((a, i) => (/^(-X|--request|-Method)$/i.test(a) && !/^get$/i.test(args[i + 1] ?? "")) || /^(-d|--data|--data-binary|--data-raw|--json|-T|--upload-file|-Body|-InFile|--post-data|--post-file|--method)/i.test(a));
  }
  return false;
}

// Learner code (settings.codeExtensions) and build commands (settings.buildCommands): see lib.mjs.
// Only commands that build, run or test code (or change the project) are blocked.
// Information commands such as `dotnet --list-sdks` or `dotnet --info` are tooling (L4) and allowed.
// A shell command is split into its simple commands first (shell.mjs), and each one is judged by
// the program it runs: "msbuild" in a grep pattern is not a build (setup review 3.4).
const WRITE_PROGRAMS = new Set(["cp", "mv", "rm", "del", "erase", "copy", "move", "ren", "rename", "tee", "touch", "truncate", "dd",
  "set-content", "sc", "add-content", "ac", "out-file", "new-item", "ni", "copy-item", "cpi", "move-item", "mi",
  "remove-item", "ri", "rename-item", "rni", "clear-content", "clc", "install", "rsync", "ln", "unzip", "tar",
  // A link makes a protected path reachable under another name (security review V7).
  "mklink"]);
// A program that find runs for every file, and that only shows something.
const onlyReads = ([prog, ...rest]) => HOOK_READERS.has(commandName(prog)) || /^(basename|dirname|echo|printf|realpath|readlink|sort|uniq)$/.test(commandName(prog))
  || (commandName(prog) === "sed" && !rest.some((a) => /^-[a-z]*i|^--in-place/i.test(a)));
// A command that writes the files it names (not counting redirects, which have their own targets).
function writesFiles(argv, raw) {
  const name = commandName(argv[0]);
  if (WRITE_PROGRAMS.has(name)) return true;
  if (name === "sed" && argv.some((a) => /^-[a-z]*i/i.test(a) || a === "--in-place")) return true;
  if (name === "perl" && argv.some((a) => /^-[a-z]*i/.test(a))) return true;
  // find -delete, or find -exec with a program that does more than read.
  if (name === "find" && argv.some((a, i) => /^-(delete|fprintf?|fprint0|fls)$/.test(a) || (/^-(exec|execdir|ok|okdir)$/.test(a) && !onlyReads(argv.slice(i + 1))))) return true;
  // "git stash list" and "git stash show" only read (review of 13 Nov, night, #60).
  if (name === "git" && /^stash$/i.test(argv[1] ?? "") && /^(list|show)$/i.test(argv[2] ?? "")) return false;
  if (name === "git" && /^(checkout|restore|reset|stash|apply|rm|mv|clean)$/i.test(argv[1] ?? "")) return true;
  return /WriteAll(Text|Lines|Bytes)|\bAppendAll(Text|Lines)\b/i.test(raw);
}
// Everything except list/status changes the learner's record. RECORD_CMD is only a first, textual check; the
// decision is made on the parsed words (security review of 13 Nov, V1: a quoted subcommand passed the regex).
const RECORD_CMD = /skill\.mjs["']?\s+(set|review|override|untask|correct|add-micro|add|done|setting|paths|replay|sync)\b/i;
const CLI_READ = new Set(["list", "status", "work", "since-export"]);
// The scripts in .claude/hooks/ that Claude may run itself: the CLI (read commands only), the test runner (a
// build, judged below) and the scaffold of graded work. Every other hook script changes state when run by hand.
const HOOK_SCRIPTS_RUNNABLE = new Set(["skill.mjs", "check.mjs", "scaffold.mjs", "commit-log.mjs"]);
// The harness's own variables: the tests and the stubs of the shared install name the project with them. A command
// that sets one could start a hook script from outside .claude/hooks/ on this folder's record (review of 24 Dec 2026).
const HARNESS_ENV = /\bLEERHARNAS_(ROOT|DATA|HOST)\b/i;
// The shared code (review of 24 Dec 2026) runs only through the stubs in .claude/hooks/, which name the folder.
const SHARED_CODE = path.join(os.homedir(), ".claude", "leerharnas", "harness");
const inSharedCode = (abs) => { const r = path.relative(SHARED_CODE, abs); return r === "" || (!r.startsWith("..") && !path.isAbsolute(r)); };
// Programs that only read the files they name (#71): "grep -c export .claude/hooks/patterns.mjs" was refused
// as running a hook script. No sed or awk: both can run commands. Writes are still judged below.
const HOOK_READERS = new Set(["grep", "egrep", "fgrep", "rg", "cat", "head", "tail", "less", "more", "wc", "diff", "cmp",
  "ls", "dir", "stat", "file", "sha256sum", "md5sum", "findstr", "type", "get-content", "gc", "select-string", "sls",
  "get-item", "gi", "get-childitem", "gci", "test-path", "get-filehash"]);
// Programs that run code; with one of these anywhere in the line, a reader may be feeding it a hook script.
const CODE_RUNNERS = new Set(["node", "bun", "deno", "npx", "tsx", "sh", "bash", "zsh", "dash", "pwsh", "powershell", "cmd",
  "python", "python3", "py", "perl", "ruby", "xargs", "env", "invoke-expression", "iex", "start-process", "saps"]);
// Programs that delete or move the paths they name (security review V3): a folder that holds the harness or the
// record may not be one of them. For a move, only the sources count (the last word is where it goes).
const DELETES = new Set(["rm", "rmdir", "rd", "del", "erase", "remove-item", "ri", "unlink"]);
const MOVES = new Set(["mv", "move", "move-item", "mi", "ren", "rename", "rename-item", "rni"]);
const TODO = "TODO(human)";
const CD = new Set(["cd", "pushd", "set-location", "sl", "chdir", "push-location"]);
const COPIES = new Set(["cp", "copy", "copy-item", "cpi", "rsync", "install"]);
const NOWHERE = /^(\/dev\/null|\$null|nul)$/i;
// An allowed program (second setup review of 11 Nov, S8): the dashboard export of the harness repo,
// `node <repo or its worktree>/harness/export.mjs <practice folder> [--dry-run]`, run from a practice
// session after /diary (skill update-dashboard). It reads the record, writes the dashboard data in the
// repo, and here only the mark .learning/state/last-export.json (a moment and three totals). It changes
// no level, task or event. So it is no build of learner code (also not when settings.buildCommands has
// node) and no write to the record. Only a script outside this project counts, and never --out into it.
const EXPORT_SCRIPT = /(^|[\\/])harness[\\/]export\.mjs$/i;
// Graded work (setup of 13 Nov, #49, #54): in settings.graded.paths Claude writes nothing, at no level and
// with no override, also outside this project. Besides the programs above, these also change files there.
const GRADED_WRITE_PROGRAMS = new Set(["mkdir", "md", "rmdir", "rd", "patch", "unlink", "chmod", "attrib", "robocopy", "xcopy", "7z"]);
// git commands that only read. Every other git command (add, commit, push, switch, init ...) changes the repo.
const GIT_READ = new Set(["status", "log", "diff", "show", "blame", "grep", "ls-files", "ls-tree", "rev-parse", "describe",
  "shortlog", "reflog", "cat-file", "help", "version", "--version"]);
// Options of a build whose next word is a value: an output folder, a filter, a framework.
const BUILD_VALUE = /^(-o|--output|--results-directory|-r|--runtime|-l|--logger|-c|--configuration|-f|--framework|--filter|-s|--settings|--artifacts-path|--diag|-v|--verbosity|--collect|-a|--arch|--os|--launch-profile|--source|--test-adapter-path|-e|--environment|--blame-hang-timeout|--version-suffix|--property)$/;
// dotnet commands that write code, run a script of their own or show secrets: no fixed tooling, and no build either. In
// graded work the gray zone allows a few of them first (grayShell).
function dotnetWrites(args) {
  const w = args.filter((a) => !/^-/.test(a)).map((x) => x.toLowerCase());
  return /^(aspnet-codegenerator|script|fsi|csi|user-secrets)$/.test(w[0] ?? "") || (w[0] === "ef" && !efReads(w)) || (w[0] === "tool" && /^(run|execute|exec)$/.test(w[1] ?? ""));
}
// Subcommands that only read with some arguments (review of 13 Nov, night, #60): "git remote -v" was refused
// as a write in graded work. `rest` = the arguments after the subcommand.
function gitReadOnly(sub, rest) {
  if (GIT_READ.has(sub)) return true;
  const flagsIn = (allowed) => rest.every((a) => allowed.includes(a));
  if (sub === "remote") {
    const r = rest.filter((a) => a !== "-v" && a !== "--verbose");
    return !r.length || r[0] === "show" || r[0] === "get-url";
  }
  if (sub === "branch") {
    const flags = ["-a", "--all", "-r", "--remotes", "--list", "-l", "--show-current", "-v", "-vv", "--verbose", "--no-color"];
    // With --list a pattern may follow; without it, a name creates a branch.
    return flagsIn(flags) || (rest.some((a) => a === "--list" || a === "-l") && rest.every((a) => flags.includes(a) || !/^-/.test(a)));
  }
  if (sub === "config") return rest.some((a) => ["--get", "--get-all", "--get-regexp", "--list", "-l"].includes(a));
  if (sub === "stash") return rest[0] === "list" || rest[0] === "show";
  if (sub === "tag") return !rest.length || rest[0] === "-l" || rest[0] === "--list";
  return false;
}
// Deterministic tooling that graded work allows (review of 13 Nov, night, #55): a generator or a fixed command
// makes the content, not the AI. Only these; Write and Edit stay blocked there, and so do git commit and push
// (version control is graded) and the pipeline or Dockerfile (written by the student). Every allowed command
// becomes a row "tooling (no AI content)" in the AI-use log. Returns the command for the log, or null.
const TOOLING_TEMPLATES = new Set(["sln", "console", "classlib", "nunit", "xunit", "gitignore"]);
function gradedTooling(name, args, redirects, cwd) {
  if (redirects.length) return null;
  // --force overwrites files that already exist, so a generator with it is not plain scaffolding.
  if (args.some((a) => /^--force$/i.test(a))) return null;
  const words = args.filter((a) => !/^-/.test(a));
  if (name === "dotnet") {
    const sub = (args[0] ?? "").toLowerCase();
    if (sub === "new") return TOOLING_TEMPLATES.has((words[1] ?? "").toLowerCase()) ? "dotnet" : null;
    if (sub === "sln" && words.map((w) => w.toLowerCase()).includes("add")) return "dotnet";
    if (sub === "add" && words.some((w) => /^(reference|package)$/i.test(w))) return "dotnet";
    return null;
  }
  if (name === "git") {
    let k = 0;
    while (k < args.length && /^-/.test(args[k])) k += /^-(C|c)$/.test(args[k]) || /^--(git-dir|work-tree)$/.test(args[k]) ? 2 : 1;
    const sub = (args[k] ?? "").toLowerCase(), next = args[k + 1] ?? "";
    if (sub === "init") return "git";
    if (sub === "remote" && next === "add") return "git";
    if (sub === "branch" && ["-m", "-M", "--move"].includes(next)) return "git";
    return null;
  }
  if (name === "mkdir" || name === "md") return name;
  // The scaffold script of this harness only (.claude/hooks/scaffold.mjs, protected like every hook): a script
  // with that name elsewhere could be written by Claude itself.
  if (name === "node") {
    const script = args.find((a) => !/^-/.test(a));
    if (script && path.resolve(cwd, script).toLowerCase() === path.join(ROOT, HOST_DIR, "hooks", "scaffold.mjs").toLowerCase()) return "scaffold";
    // The commit of the AI-use log (#64): only the log folder, with a fixed message, never the student's work.
    if (script && path.resolve(cwd, script).toLowerCase() === path.join(ROOT, HOST_DIR, "hooks", "commit-log.mjs").toLowerCase()) return "commit-log";
  }
  return null;
}
// Programs that run code given inline (node -e, python -c ...): the guard cannot see which files it writes.
const INLINE_CODE = [["node", /^(-e|--eval|-p|--print)$/], ["deno", /^eval$/], ["python", /^-c$/], ["python3", /^-c$/], ["py", /^-c$/],
  ["ruby", /^-e$/], ["perl", /^-e$/], ["php", /^-r$/]];

// ---- The gray zone of graded work (decisions of 24 Dec 2026) ----
// Organise and Manual work: a write in graded paths is allowed when its kind of change (core/grayzone.mjs) belongs to
// a rule that is on. Delegate (core/delegate.mjs): when a skill is approved and the student named the file. Only at
// AI level 1, only while graded.no-write blocks the path, never in the AI-use log. Every allowed act becomes a row
// in the AI-use log ("grijze zone: ..." or "uitbesteed: ...").

// The whole file before and after a write, { before, after, exists }, with line endings as \n: the edits applied to the file on
// disk. An edit can be a piece of a line ("IPersoon" -> "Persoon") or every place at once: what it does shows only in the
// whole file. Null when the guard cannot know (no edits, a text that is not in the file, a file over 512 KB): then no check of
// the gray zone passes.
const GRAY_MAX = 512 * 1024;
function wholeText(req) {
  if (!Array.isArray(req.edits) || !req.edits.length) return null;
  const nl = (x) => String(x ?? "").replace(/\r\n/g, "\n");
  let before = null;
  try {
    const p = path.resolve(ROOT, String(req.file).replace(/^\/([a-zA-Z])\//, "$1:/"));
    if (fs.statSync(p).size > GRAY_MAX) return null;
    before = nl(fs.readFileSync(p, "utf8"));
  } catch { before = null; }
  let text = before ?? "";
  for (const e of req.edits) {
    if (e?.whole) { text = nl(e.new); continue; }
    const o = nl(e?.old), n = nl(e?.new);
    if (!o) { if (text) return null; text = n; continue; } // an edit without an old text makes a new file
    if (!text.includes(o)) return null;
    text = e.all ? text.split(o).join(n) : text.replace(o, () => n);
  }
  return text.length > GRAY_MAX ? null : { before: before ?? "", after: text, exists: before !== null };
}

// Does a file of this assignment with this extension pass the test? At most 2000 files are read, none over 512 KB.
const SKIP_DIRS = new Set(["bin", "obj", "node_modules", ".git", ".vs", ".idea", ".vscode", "packages", "testresults"]);
function someFile(G, file, test) {
  const at = gradedAt(G, file);
  if (!at) return false;
  const ext = path.extname(String(file)).toLowerCase();
  const target = path.resolve(ROOT, String(file)).split(path.sep).join("/").toLowerCase();
  const fwd = (p) => p.split(path.sep).join("/");
  const closed = gradedLogOnly(G).res;
  const stack = [at.base];
  let seen = 0;
  while (stack.length && seen < 2000) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name.toLowerCase())) stack.push(p); continue; }
      if (!e.isFile() || path.extname(e.name).toLowerCase() !== ext || fwd(p).toLowerCase() === target || closed.some((re) => re.test(fwd(p)))) continue;
      if (++seen > 2000) break;
      try {
        // Another assignment can lie in a folder of this one.
        if (fs.statSync(p).size <= GRAY_MAX && test(fs.readFileSync(p, "utf8"), p) && gradedAt(G, p)?.key === at.key) return true;
      } catch { /* unreadable: skip */ }
    }
  }
  return false;
}
// A new file whose code already stands, literally, in another file of the same assignment: a split into one class per file, or
// a move by writing the file anew. Not out of a file Claude wrote in: that is no code of the student.
function movedFromGraded(G, file, after) {
  const body = movedBody(after);
  if (body.length < 2) return false;
  let mine = null;
  const wrote = (p) => { mine = mine ?? new Set(readEvents().filter((e) => e.type === "claude-write").map((e) => path.resolve(ROOT, String(e.file)))); return mine.has(path.resolve(p)); };
  return someFile(G, file, (text, p) => containsRun(text, body) && !wrote(p));
}
// Is this name one of the student: declared in this file, or in another file of the assignment under its old or its new name
// (a rename goes file by file)? A name of a library ("Floor", "GreaterThan") is not, and another one there is other code.
const isOwnName = (G, file, before, [from, to]) => declares(before, from) || someFile(G, file, (text) => declares(text, from) || declares(text, to));
// The same for a name that only stands in a comment here: the code declares it, or it got this new name a moment ago.
const isOwnNameInText = (G, file, before, [from, to]) => declares(before, from) || someFile(G, file, (text) => declares(text, from))
  || readEvents().some((e) => e.type === "graded-gray" && Array.isArray(e.names) && e.names.some(([o, n]) => o === from && n === to));

// The commands of the gray zone: { rule }, { deny: <message key> } (never in graded work) or null. `ctx.allGraded()`:
// every path the command names is in one assignment, and none is the AI-use log, protected, or a file Claude may write freely
// (the IDE, the planning): a move from there would bring content in. `ctx.existingFiles()`: every path is a file that exists (a
// delete of a folder is not "code you point out"). `ctx.converts()`: does the converter only turn a file of the assignment
// into another one there (null: it writes nothing there)?
// The verb of dotnet ef, wherever options such as --project stand: [noun, verb], for example ["migrations", "add"].
const efVerb = (w) => { const i = w.findIndex((x) => ["migrations", "database", "dbcontext"].includes(x)); return i < 0 ? [] : w.slice(i, i + 2); };
// Reading stays free: dotnet ef --version, dbcontext info|list.
const efReads = (w) => { const [n, v] = efVerb(w); return w.length === 1 || (n === "dbcontext" && ["info", "list"].includes(v)) || (n === "migrations" && v === "has-pending-model-changes"); };
const DOTNET_EF = (w) => { const [n, v] = efVerb(w); return (n === "migrations" && ["add", "remove", "script", "list"].includes(v)) || (n === "database" && v === "update"); };
function grayShell(name, args, ctx) {
  const w = args.filter((a) => !/^-/.test(a)).map((x) => x.toLowerCase());
  if (name === "dotnet") {
    if (w[0] === "format") return { rule: "graded.order.format" };
    if (w[0] === "ef") {
      if (DOTNET_EF(w)) return { rule: "graded.order.migrations" };
      // Any other ef command writes in the graded work, such as dbcontext scaffold, which generates code: not in the gray zone.
      return efReads(w) ? null : { deny: "guard.what.gradedShell" };
    }
    if (w[0] === "tool" && w[1] === "install") return { rule: "graded.order.tools" };
    if (w[0] === "remove" && w.includes("package")) return { rule: "graded.order.tools" };
    if (w[0] === "user-secrets") return w[1] === "init" ? { rule: "graded.order.tools" } : { deny: "guard.what.gradedSecrets" };
    return null;
  }
  const convert = name === "pandoc" ? "graded.order.text-layout" : name === "mmdc" || name === "plantuml" || (name === "java" && args.some((a) => /plantuml[^\\/]*\.jar$/i.test(a))) ? "graded.hand.diagram" : null;
  if (convert) { const ok = ctx.converts(); return ok === null ? null : ok ? { rule: convert } : { deny: "guard.what.gradedConvert" }; }
  let k = 0;
  if (name === "git") while (k < args.length && /^-/.test(args[k])) k += /^-(C|c)$/.test(args[k]) || /^--(git-dir|work-tree)$/.test(args[k]) ? 2 : 1;
  const sub = name === "git" ? (args[k] ?? "").toLowerCase() : "";
  const words = (name === "git" ? args.slice(k + 1) : args).filter((a) => !/^-/.test(a));
  if (MOVES.has(name) || sub === "mv") return ctx.allGraded(words) ? { rule: "graded.order.move" } : null;
  if ((DELETES.has(name) && !["rmdir", "rd"].includes(name)) || sub === "rm") {
    if (args.some((a) => /^-(-recursive|[a-z]*r[a-z]*)$/i.test(a) || /^-recurse$/i.test(a))) return null;
    return ctx.allGraded(words) && ctx.existingFiles(words) ? { rule: "graded.order.remove" } : null;
  }
  return null;
}

// The templates of item 10 (dotnet new): only for a delegated skill of ASP.NET Core and EF Core.
const WEB_TEMPLATES = new Set(["webapi", "mvc", "webapp", "worker", "editorconfig", "tool-manifest"]);

// The acts of the gray zone and of Delegate, for the AI-use log: an event each, with `row`, the assignment it belongs to. The
// hooks turn them into rows (core/graded.mjs), like the graded tooling: only events, because the guard runs several times at
// once when Claude writes several files, and would overwrite the session of another one. A command or path shows the home
// folder as ~. Returns whether every event was written.
function recordGray(sid, acts) {
  const home = os.homedir();
  return acts.map(({ rule, what, kind = null, names, skill, skills, pr, part, lines, ask, row }) => logEvent({
    type: rule === "graded.delegate" ? "graded-delegate" : "graded-gray", rule, what: String(what ?? "").split(home).join("~").slice(0, 200), kind,
    ...(names ? { names } : {}), ...(skill ? { skill, pr } : {}), ...(skills?.length > 1 ? { skills } : {}), ...(part ? { part } : {}), ...(lines ? { lines } : {}),
    ...(ask ? { ask: true } : {}), row, session: sid })).every(Boolean);
}

// A deny is logged and ends the judgement: guard() catches it and returns the decision.
class Deny { constructor(reason) { this.reason = reason; } }
function deny(reason, event) {
  logEvent({ type: "deny", ...event, reason });
  throw new Deny(reason);
}

const count = (s, sub) => (s ? String(s).split(sub).length - 1 : 0);

function describe(level, skill) {
  const name = skill ? `'${skill.title}' (${skill.id})` : t("guard.unmapped");
  return t("guard.describe", { name, level, levelName: levelName(level) });
}

// ---- The parts of the work (review of 24 Dec, #86) ----
// The other skills Claude's lines show, that Claude may not build: that piece is the learner's. `at`: the assignment, for
// graded work, where a skill must be delegated.
function notYet(data, file, lines, at = null) {
  return skillsIn(data, [{ file, lines }]).map((x) => findSkill(data, x.id)).filter((s) => s && buildLevel(data, s, { at }) !== "L4");
}
const listed = (data, skills) => skills.map((s) => `${shortTitle(s)} (#${s.id}, ${effectiveLevel(data, s)})`).join(", ");
// Claude's lines are never the learner's work: they go in the baseline of the code (code-skills.mjs), in the events and,
// for a part of the work, with that part. `built`: Claude builds this part itself. `graded`: { skills, pr } when it was
// delegated. `n`: the number of lines for the log (a write that only removes lines has no new ones). The guard only ever adds
// to a file, and never writes the session or the work: it runs several times at once when Claude writes several files, and
// would overwrite what another one just wrote.
function noteWrite(req, file, lines, { n = lines.length, workKey = null, parts = [], built = false, graded = null, full = null } = {}) {
  if (n) {
    const part = parts[0]?.name ?? null;
    logEvent({ type: "claude-write", file, lines: n, ...(part ? { part, work: workKey } : {}), ...(built ? { built: true } : {}), ...(graded ? { graded } : {}), session: req.sessionId ?? null });
  }
  noteClaudeLines(file, lines, full);
}
// The confirmed part Claude built in this session since the last task, or null. Then it may also build, test and run that work
// (not check.mjs: that one is the learner's test run and logs tasks). In graded work only for a part of that work.
const claudeBuilds = (sid, { graded = false, here = () => true } = {}) => (sid ? claudeWritesOf(loadSession(sid), sid).findLast((x) => x.part && x.built && (!graded || (x.graded && here(x.file)))) ?? null : null);
// Building, testing and running only looks. A command that rewrites code (dotnet format) or changes the project (new,
// add, remove) reaches the learner's files too, so for those the files themselves decide.
const REWRITES = /^(format|fmt|fix|new|add|remove|rm|sln|exec|publish|pack|init|install|uninstall|update|upgrade|generate)$/i;
function onlyLooks(name, args) {
  const [sub, next] = args.filter((a) => !/^-/.test(a));
  if (args.some((a) => /^--(fix|write)$/i.test(a))) return false;
  return !REWRITES.test(sub ?? "") && !(name !== "dotnet" && /^run$/i.test(sub ?? "") && REWRITES.test(next ?? ""));
}
// A diagram in a Markdown file is no report text: the change only touches the ```mermaid blocks. In a new file a diagram may
// have a short title.
const besideDiagrams = (s) => String(s).replace(/```mermaid[\s\S]*?```/g, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
// The kinds of diagrams in a change: of a text file only the blocks that change.
function changedDiagrams(file, full) {
  if (!full) return [];
  if (!/\.(md|markdown)$/i.test(String(file))) return [...new Set([...diagramKinds(file, full.after), ...(full.exists ? diagramKinds(file, full.before) : [])])];
  const was = mermaidBlocks(full.before), now = mermaidBlocks(full.after);
  return diagramKinds(file, [...now.filter((b) => !was.includes(b)), ...was.filter((b) => !now.includes(b))].join("\n"));
}
function onlyDiagram(file, full) {
  if (!/\.(md|markdown)$/i.test(String(file)) || !full || !/```mermaid/.test(full.after) || (full.after.match(/```/g) ?? []).length % 2) return false;
  const beside = besideDiagrams(full.after);
  if (!full.before.trim()) return beside.every((l) => /^#{1,6}\s/.test(l) && l.split(/\s+/).length <= 7);
  return beside.join("\n") === besideDiagrams(full.before).join("\n");
}

// Why a part is the learner's: its skills that are not on L4, with their level.
const aboutPart = (data, parts, skill, level) => t("guard.describe.part", { part: parts[0].name, list: parts.flatMap((p) => p.skills).map((id) => findSkill(data, id)).filter((s) => s && effectiveLevel(data, s) !== "L4")
  .map((s) => `${shortTitle(s)} ${effectiveLevel(data, s)}`).join(", ") || `${skill ? shortTitle(skill) : t("guard.unmapped")} ${level}` });
function protectedReason(level, skill, what, about = describe(level, skill)) {
  // L0 and L4 are only protected when the learner switched it on (settings page); at L1 without skeletons
  // (guard.l1-todo off) the advice of L2 holds.
  const advice = level === "L1" && !ruleOn("guard.l1-todo", "L1") ? "guard.advice.L2" : `guard.advice.${level}`;
  return t("guard.protected", { what, describe: about, advice: t(advice), id: skill ? skill.id : "*" });
}

function judge(req) {
  const tool = req.tool ?? "";
  let data;
  try {
    data = loadSkills();
  } catch {
    // Fail closed for code: if the record is unreadable, all project code counts as L2, and graded work stays graded.
    data = { settings: { defaultLevel: "L2", graded: keptGraded() }, skills: [] };
  }
  const CODE_EXT = codeExtRe(data);
  const BUILD_RES = buildRes(data);
  const GRADED = gradedOf(data);
  // Where Claude may not write (rule graded.no-write): graded work and its AI-use log. With the rule off only the
  // log: graded.ai-log is locked, so the log stays the hooks' alone.
  const LOG_ONLY = gradedLogOnly(GRADED);
  const GW = GRADED && (ruleOn("graded.no-write", "graded") ? GRADED : LOG_ONLY);
  // A path for the log: project-relative, or with ~ for the home folder (never the full home path).
  const shown = (p) => rel(p) ?? String(p).split(os.homedir()).join("~");
  // `why`: what a delegation still misses, if the student asked for one.
  const gradedDeny = (what, event, why = "") => deny(t("guard.graded", { what, why: why && ` ${why}`, max: GRADED.maxRung, level: GRADED.aiLevel }), { ...event, graded: true });
  // The mode of the settings page for a level: "placement" when a skill in it has no level yet.
  const modeOf = (skill, level, parts = []) => skillMode(data, [skill, ...parts.flatMap((p) => p.skills).map((id) => findSkill(data, id))].find((s) => s && isPlacementPending(data, s)) ?? skill, level);
  // The gray zone (24 Dec 2026): only at AI level 1 and while graded.no-write blocks graded work.
  const grayLive = Boolean(GRADED && GRADED.aiLevel === 1 && GW === GRADED);
  const grayOn = (id) => grayLive && ruleOn(id, "graded");
  const sid = req.sessionId ?? null;
  let stMemo;
  const session = () => (stMemo !== undefined ? stMemo : (stMemo = sid ? loadSession(sid) : null));
  // The delegated skills of this session that are in force in an assignment, and the first one of a kind (git, cloud, code, web ...).
  const inForce = new Map();
  const delegatedOf = (family, at) => {
    const x = at ?? GRADED?.list[0];
    if (!x || !grayOn("graded.delegate")) return null;
    if (!inForce.has(x.key)) {
      const w = currentWork(data);
      inForce.set(x.key, sessionDelegations(data, GRADED, session(), { at: x, parts: w.graded && w.at?.key === x.key ? openParts(w.item) : [] }));
    }
    return inForce.get(x.key).find((d) => d.families.has(family) && !(family === "code" && d.part)) ?? null;
  };
  // A write in graded work that the gray zone or Delegate allows: { rule, what, ... }; { why, skill } when a delegation misses
  // something (the deny says what); or null. A change the guard cannot follow in the file is never allowed.
  const grayWrite = ({ file, full, lines, removed, changed, parts }) => {
    if (!grayLive || isGradedPath(data, file, ROOT, LOG_ONLY)) return null;
    const what = shown(file), fwd = String(file).replace(/\\/g, "/");
    if (grayOn("graded.order.planning") && isPlanFile(GRADED, file)) return { rule: "graded.order.planning", what };
    // Settings of the IDE are data. A class or a text in that folder is no setting.
    if (grayOn("graded.order.project-settings") && IDE_FILE.test(fwd) && /\.(json|xml|iml)$/i.test(fwd)) return { rule: "graded.order.project-settings", what, kind: "ide" };
    if (!full) return null;
    let why = null;
    if (grayOn("graded.delegate") && (parts.length || session()?.delegate?.skills?.length)) {
      const d = delegatedFile(data, GRADED, file, session(), { codeRe: CODE_EXT, skillOfPath: (p) => skillForPath(data, p), parts, diagram: onlyDiagram(file, full), diagrams: changedDiagrams(file, full) });
      const here = rel(file) ?? path.relative(ROOT, path.resolve(ROOT, file)).split(path.sep).join("/");
      // A page has code in it as well, also when settings.codeExtensions does not name it.
      const open = d.skills && (CODE_EXT.test(fwd) || /\.(razor|cshtml)$/i.test(fwd)) ? notYet(data, here, [...lines, ...removed], gradedAt(GRADED, file) ?? GRADED.list[0]) : [];
      if (d.skills && !open.length) return { rule: "graded.delegate", what, skill: d.skills[0].id, skills: d.skills.map((s) => s.id), pr: d.pr, kind: d.kind, part: d.part, lines: changed };
      why = open.length ? { why: "lines", skill: listed(data, open) } : { why: d.why, skill: d.skill ?? "" };
    }
    const isCode = CODE_EXT.test(fwd);
    if (!full.exists || !full.before.trim()) {
      if (isCode && grayOn("graded.order.move") && movedFromGraded(GRADED, file, full.after)) return { rule: "graded.order.move", what, kind: "split" };
      return why;
    }
    for (const k of classify({ file: fwd, before: full.before, after: full.after, code: isCode })) {
      if (!grayOn(k.rule)) continue;
      if (k.kind === "rename" && !k.detail.every((x) => (k.text ? isOwnNameInText : isOwnName)(GRADED, file, full.before, x))) continue;
      const act = { rule: k.rule, what, kind: k.kind };
      // A name the student did not type in the last prompt is a suggestion of Claude (decision 1).
      if (k.detail) { const said = String(session()?.lastPrompt ?? ""); act.names = k.detail.map(([o, n]) => [o, n, said.includes(n) ? "student" : "claude"]); }
      return act;
    }
    return why;
  };
  const grayActs = [], asks = [];

  // MCP tools (opencode plan, Security model): the guard cannot see which files they touch, so they are denied unless
  // settings.allowedMcp names the tool, its server (Claude Code: mcp__<server>__*) or "*".
  if (req.kind === "mcp") {
    const name = String(req.name ?? tool);
    const allowed = (Array.isArray(data.settings?.allowedMcp) ? data.settings.allowedMcp : []).map(String);
    const server = (name.match(/^mcp__([^_]+(?:_[^_]+)*?)__/) ?? [])[1];
    if (allowed.includes("*") || allowed.includes(name) || (server && (allowed.includes(server) || allowed.includes(`mcp__${server}__*`)))) return ALLOW;
    deny(t("guard.mcp", { tool: name }), { tool, mcp: name });
  }

  // 1) The skill record and state belong to the learner (also a record in another folder, learningDir #53).
  if (req.kind === "write") {
    const file = req.file;
    if (isRecordFile(file)) {
      deny(t("guard.recordFile"), { tool, file: shown(file) });
    }
    if (isHarnessPath(rel(file))) deny(t("guard.harness"), { tool, file: rel(file) });
    if (isUserHarnessPath(file)) deny(t("guard.userHarness"), { tool, file: shown(file) });
    // `todo`: the changed text only, for the TODO(human) rule at L1. The lines are judged in the whole file.
    const before = req.todo?.before, after = req.todo?.after;
    const full = file ? wholeText(req) : null;
    const r = file ? rel(file) : null;
    const [was, now] = full ? [full.before, full.after] : [before, after];
    const lines = typeof now === "string" ? addedLines(was ?? "", now) : [];
    const removed = typeof was === "string" && typeof now === "string" ? addedLines(now, was) : [];
    const changed = lines.length || (typeof was === "string" && typeof now === "string" && was !== now ? Math.max(1, removed.length) : 0);
    // The confirmed parts of the work this file belongs to (#86).
    const work = r !== null && r !== "" ? currentWork(data) : null;
    const parts = work?.item ? partsOfFile(work.item, r) : [];
    // 2) Graded work: every file, inside or outside this project (#54), whatever the level (rule graded.no-write),
    //    except the gray zone of the settings page and Delegate (24 Dec 2026).
    if (file && isGradedPath(data, file, ROOT, GW)) {
      const act = grayWrite({ file, full, lines, removed, changed, parts });
      if (!act?.rule) gradedDeny(t("guard.what.gradedWrite", { file: shown(file) }), { tool, file: shown(file) }, act?.why ? t(`guard.delegate.why.${act.why}`, { skill: act.why === "diagram" ? act.skill.split(", ").map((k) => t(`diagram.${k}`)).join(", ") : act.skill }) : "");
      // Without a line in the AI-use log it may not happen.
      if (!recordGray(sid, [{ ...act, row: gradedKey(GRADED, file) }])) gradedDeny(t("guard.what.gradedNoLog"), { tool, file: shown(file) });
      if (r && act.rule === "graded.delegate") noteWrite(req, r, lines, { n: changed, workKey: work.key, parts, built: true, graded: { skills: act.skills, pr: act.pr }, full });
      else if (r && full) noteClaudeForm(r, full);
      return ALLOW;
    }
    // graded.no-write is off: what Claude writes there still gets its row, whatever kind of file it is.
    const free = Boolean(file && GRADED && isGradedPath(data, file, ROOT, GRADED));
    const row = () => { if (free && !recordGray(sid, [{ rule: "graded.no-write", what: shown(file), lines: changed, row: gradedKey(GRADED, file) }])) gradedDeny(t("guard.what.gradedNoLog"), { tool, file: shown(file) }); };
    if (!file || !CODE_EXT.test(file)) {
      row();
      // A page, a setting or a text of Claude is no change of the learner.
      if (r && isSource(data, r)) noteClaudeLines(r, lines, full);
      return ALLOW;
    }

    const { inProject, level: mapped, skill } = levelForPath(data, file);
    const own = skill && skill.kind !== "zone" ? skill : null;
    const level = inProject && parts.length && skill?.kind !== "zone" ? partLevel(data, own ? [...parts, { skills: [own.id] }] : parts) : mapped;
    const note = (extra = {}) => {
      row();
      if (inProject) noteWrite(req, r, lines, { workKey: work?.key ?? null, parts, full, ...extra });
      return ALLOW;
    };
    // The levels the guard protects (rule guard.write-code; by default L1-L3 and an open placement).
    if (!inProject || !ruleOn("guard.write-code", modeOf(skill, level, parts))) {
      // Claude builds a part itself only when every skill of it is on L4, and only lines that show nothing else. That also
      // holds for lines it takes away: a line with a skill that is not on L4 was written by the learner.
      const open = inProject && parts.length && level === "L4" ? notYet(data, r, [...lines, ...removed]) : [];
      if (open.length) deny(t("guard.partSkill", { file: r, part: parts[0].name, list: listed(data, open) }), { tool, file: r, skill: open[0].id, level: effectiveLevel(data, open[0]), part: parts[0].name });
      return note({ built: level === "L4" });
    }
    if (isOverrideActive(skill ? skill.id : "*")) { logEvent({ type: "override-used", tool, file: r, skill: skill?.id ?? "*" }); return note(); }

    if (level === "L1" && ruleOn("guard.l1-todo", "L1")) {
      // Allowed: scaffolding that leaves TODO(human) gaps. Not allowed: filling or removing gaps. The adapter gives
      // the text before and after (Write: the file and the new content; Edit: old and new strings; opencode: the
      // removed and added lines of the diff). Without that text, an edit at L1 is denied.
      if (typeof before === "string" && typeof after === "string" && count(after, TODO) > 0 && count(after, TODO) >= count(before, TODO)) {
        noteWrite(req, r, lines, { workKey: work?.key ?? null, parts, full });
        return ALLOW;
      }
    }
    const about = parts.length ? aboutPart(data, parts, own, level) : undefined;
    const reason = protectedReason(level, skill, t("guard.what.write", { file: r }), about);
    // Work that belongs to no skill and no part: the way to have Claude build it is a part with every skill on L4.
    deny(parts.length || skill || work?.kind === "exercise" ? reason : `${reason} ${t("guard.advice.part")}`, { tool, file: r, skill: skill?.id ?? null, level, ...(parts.length ? { part: parts[0].name } : {}) });
  }

  if (req.kind === "shell") {
    const cmd = String(req.command ?? "");
    const short = cmd.slice(0, 200);
    if (RECORD_CMD.test(cmd)) deny(t("guard.recordCmd"), { tool, cmd: short });
    // Bash removes quotes and backslash escapes before it runs a word; PowerShell does not (V1, V2, V3).
    const parsed = parseCommand(cmd, { shell: req.shell === "powershell" ? "powershell" : "bash" });
    // eval, iex, Invoke-Expression, powershell -EncodedCommand: the guard cannot see what runs.
    if (parsed.opaque) deny(t("guard.opaque"), { tool, cmd: short });
    // The harness's own variables, except in a line of programs that only read (grep -rn LEERHARNAS_ROOT, #71).
    if (HARNESS_ENV.test(cmd) && !parsed.commands.every(({ argv }) => argv.length > 0 && HOOK_READERS.has(commandName(argv[0])))) {
      deny(t("guard.harnessEnv"), { tool, cmd: short });
    }

    // A path as the shell sees it: ~ and variables expanded, /c/... is C:/..., relative to cwd (security review V2:
    // `${HOME}/eindopdracht` and `$USERPROFILE/...` hid graded work). HOME and USERPROFILE are the home folder, PWD
    // the working folder, any other variable its value in this environment.
    const home = os.homedir();
    const envGet = (n) => {
      const k = n.toUpperCase();
      if (k === "HOME" || k === "USERPROFILE") return home;
      const hit = Object.keys(process.env).find((e) => e.toUpperCase() === k);
      return hit ? process.env[hit] : undefined;
    };
    // { text, unknown }: the word expanded, and the index where something starts that the guard cannot know (an
    // unknown variable, a command substitution, brace expansion), or -1.
    const expand = (word, cwd) => {
      let s = String(word).replace(/^~(?=$|[\\/])/, home);
      s = s.replace(/\$\{(?:env:)?([A-Za-z_][A-Za-z0-9_]*)\}|\$(?:env:)?([A-Za-z_][A-Za-z0-9_]*)/gi, (m, a, b) => {
        const n = a ?? b;
        const v = n.toUpperCase() === "PWD" ? cwd : envGet(n);
        return v === undefined ? m : v;
      });
      const u = s.match(/\$[{(A-Za-z_']|``|\{[^{}]*(,|\.\.)[^{}]*\}/);
      return { text: s, unknown: u ? u.index : -1 };
    };
    const unresolvedWordAt = (cwd, w) => expand(w, cwd).unknown !== -1;
    // PowerShell takes \ as a folder separator on every platform (Remove-Item .claude\hooks on Linux too).
    const sep = (s) => (req.shell === "powershell" ? s.replace(/\\/g, "/") : s);
    const resolvePath = (cwd, p) => path.resolve(cwd, sep(expand(p, cwd).text).replace(/^\/([a-zA-Z])\//, "$1:/"));
    // Could this word point into graded work? A word the guard cannot resolve counts when its known part (the folder
    // before the unknown part) is graded, or when nothing of it is known.
    // Brace expansion {a,b}: every alternative is a path of its own (at most 32).
    const braces = (s) => {
      const m = s.match(/\{([^{}]*,[^{}]*)\}/);
      if (!m) return [s];
      return m[1].split(",").slice(0, 32).flatMap((alt) => braces(s.slice(0, m.index) + alt + s.slice(m.index + m[0].length))).slice(0, 32);
    };
    const mayBeGraded = (cwd, w, G = GRADED) => {
      const variants = braces(String(w));
      if (variants.length > 1) return variants.some((v) => mayBeGraded(cwd, v, G));
      const e = expand(w, cwd);
      if (e.unknown === -1) return isGradedPath(data, resolvePath(cwd, w), ROOT, G);
      const prefix = e.text.slice(0, e.unknown);
      if (!prefix) return true;
      const dir = /[\\/]/.test(prefix) ? path.resolve(cwd, prefix.replace(/[^\\/]*$/, "").replace(/^\/([a-zA-Z])\//, "$1:/")) : cwd;
      return isGradedDir(data, dir, ROOT, G) || isGradedPath(data, dir, ROOT, G);
    };
    const looksLikePath = (w) => /[\\/]/.test(w) || CODE_EXT.test(w) || /^\.\.?$/.test(w);
    // A word that is, or stands for, a folder: it ends in / or is ".", it has a glob, it exists as a folder, or it
    // does not exist and has no extension (V4).
    const folderish = (abs, w) => {
      if (/[\\/]$|(^|[\\/])\.\.?$|[*?]/.test(w)) return true;
      try { return fs.statSync(abs).isDirectory(); } catch { return !/\.[A-Za-z0-9]{1,8}$/.test(w); }
    };

    // The projects a build names: a word that looks like a path or exists here ("dotnet test Shop.Tests"), and --project.
    // Not the subcommand, not the value of another option ("--results-directory /tmp/r" is no project), and not what
    // comes after "--" (that is for the program).
    const buildPaths = (name, args, cwd) => {
      const end = args.indexOf("--"), words = [];
      const list = end === -1 ? args : args.slice(0, end);
      for (let i = 0; i < list.length; i++) {
        const project = /^--project=(.+)$/.exec(list[i]);
        if (project) words.push(project[1]);
        else if (BUILD_VALUE.test(list[i])) i++;
        else if (!/^-/.test(list[i]) && !/^https?:/i.test(list[i])) words.push(list[i]);
      }
      const exists = (a) => { try { return fs.existsSync(resolvePath(cwd, a)); } catch { return false; } };
      return words.slice(name === "dotnet" ? 1 : 0).filter((a) => looksLikePath(a) || exists(a));
    };
    // Which skills does this command touch? Per simple command: the working directory at that point
    // (cd, pushd, Set-Location) plus the paths in its arguments. A directory gets a probe file inside it.
    // Writing and building are two rules (guard.write-code, guard.build), so both are kept per skill.
    const hits = new Map(); // skill id (and parts) -> { level, skill, parts, building, writing, byTool }
    // The confirmed parts (#86) decide here too: a file of the learner's part stays closed through the shell, also in a
    // folder whose skill is on L4. New code in Claude's own part goes through Edit or Write (byTool): only there the guard
    // sees the lines.
    const work = currentWork(data);
    const written = new Set(); // the code files this command changes ("src/" for a folder), for the baseline of the learner's own code
    const addPath = (p, building, { gone = false, folder = false } = {}) => {
      const r = rel(p);
      if (r !== null && /^\.(claude|opencode|learning)\//i.test(r)) return; // harness scripts/data are not learner code
      const { inProject, level: mapped, skill } = levelForPath(data, p);
      if (!inProject) return;
      const zone = skill?.kind === "zone";
      const parts = work.item && !zone ? partsOfFile(work.item, r) : [];
      const level = parts.length ? partLevel(data, skill ? [...parts, { skills: [skill.id] }] : parts) : mapped;
      const byTool = Boolean(parts.length && level === "L4" && !building && !gone);
      if (!building) written.add(folder ? r.replace(/[^/]*$/, "") : r);
      const key = [skill?.id ?? "(standaard)", ...parts.map((x) => x.name)].join("|"), prev = hits.get(key);
      hits.set(key, { level, skill, parts, byTool: byTool || prev?.byTool || false, building: building || prev?.building || false, writing: !building || prev?.writing || false });
    };
    // A file of an assignment that the gray zone may move or convert: not the AI-use log, not the harness or the record, and not a
    // file where Claude may write what it likes (settings of the IDE, the planning).
    const isWork = (p) => isGradedPath(data, p, ROOT, GRADED) && !isGradedPath(data, p, ROOT, LOG_ONLY) && !IDE_FILE.test(`${p.split(path.sep).join("/")}/`)
      && !isPlanFile(GRADED, p) && !LOG_ONLY.bases.some((b) => b.toLowerCase().startsWith(`${p.split(path.sep).join("/").toLowerCase()}/`)) && !holdsProtected(p) && !isRecordFile(p) && !isHarnessPath(rel(p)) && !isUserHarnessPath(p) && !protectedDirOf(p);
    const sameAssignment = (paths) => new Set(paths.map((p) => gradedAt(GRADED, p)?.key)).size === 1;
    // pandoc, mmdc and plantuml: true when they only turn files of an assignment into another file of it, false when they would
    // bring in something else (text in the command, a file from elsewhere) or write code or the log, null when nothing they write
    // is in graded work.
    const converts = (name, args, cwd) => {
      const from = [], to = [];
      let stdin = false;
      // The options whose next word is a value and no file. Any other word is a file that has to be in the assignment already.
      const value = name === "pandoc" ? /^(-t|-f|-r|-w|--to|--from|--read|--write|-M|-V|--metadata|--variable|--toc-depth|--wrap|--columns|--highlight-style|--pdf-engine|--slide-level|--shift-heading-level-by|--dpi|--top-level-division|--number-offset)$/
        : name === "mmdc" ? /^(-t|-b|-w|-H|-s|--theme|--backgroundColor|--width|--height|--scale)$/ : /^-(charset|nbthread|timeout)$/;
      for (let i = 0; i < args.length; i++) {
        const a = args[i], eq = /^--?([\w-]+)=(.+)$/.exec(a);
        if (/^(-o|--output|-output)$/.test(a)) to.push(args[++i] ?? "");
        else if (eq && /^(output|extract-media)$/.test(eq[1])) to.push(eq[2]);
        else if (name === "pandoc" && /^-o./.test(a)) to.push(a.slice(2));
        else if (a === "-" || /^-?-p(ipe)?$/.test(a) && name !== "mmdc" || a === "/dev/stdin") stdin = true;
        else if (value.test(a)) i++;
        else if (eq) { if (looksLikePath(eq[2]) || /\.[a-z0-9]{1,8}$/i.test(eq[2])) from.push(eq[2]); }
        else if (!/^-/.test(a) && !/\.jar$/i.test(a)) from.push(a);
      }
      const at = (a) => resolvePath(cwd, a), graded = (a) => mayBeGraded(cwd, a);
      // Without an output of their own mmdc and plantuml write next to the file, and pandoc to the screen.
      const out = to.length ? to : name === "pandoc" ? [] : from;
      if (!out.some(graded)) return null;
      const inputs = from.filter((a) => { try { return fs.statSync(at(a)).isFile(); } catch { return false; } });
      if (stdin || !inputs.length || inputs.length !== from.length || [...from, ...to].some((a) => unresolvedWordAt(cwd, a))) return false;
      return inputs.every((a) => isWork(at(a))) && to.every((a) => isWork(at(a)) && !CODE_EXT.test(a)) && sameAssignment([...inputs, ...to].map(at));
    };
    const CONFIG_REPO = configRepoOf(data);
    let cwd = req.cwd ?? process.cwd();
    // false after a cd to a folder the guard cannot resolve ($X, $(...)): from then on graded work fails closed (V2).
    let cwdKnown = true;
    const allowedTooling = [], organised = [];
    const runsCode = parsed.commands.some(({ argv }) => CODE_RUNNERS.has(commandName(argv[0])));
    for (const { argv, redirects, raw } of parsed.commands) {
      // The global tool "dotnet-ef" is "dotnet ef".
      const ef = commandName(argv[0]) === "dotnet-ef";
      const name = ef ? "dotnet" : commandName(argv[0]);
      const args = ef ? ["ef", ...argv.slice(1)] : argv.slice(1);
      // The learner's CLI and the other hook scripts, decided on the parsed words (V1): skill.mjs only with a
      // read command, and no hook script that changes state when run by hand (prompt-gate, reflect-gate ...).
      {
        const k = argv.findIndex((w) => /\.mjs$/i.test(w) && /^\.(claude|opencode)\/hooks\//.test(rel(resolvePath(cwd, w))?.toLowerCase() ?? ""));
        // A program that only reads (grep, cat ...) does not run the script (#71), unless the line also has a
        // program that runs code: "cat .claude/hooks/x.mjs | node" still runs it.
        const readsOnly = HOOK_READERS.has(name) && !runsCode;
        if (k !== -1 && !readsOnly && !HOOK_SCRIPTS_RUNNABLE.has(commandName(argv[k]))) deny(t("guard.harness"), { tool, cmd: short });
        // The shared code (review of 24 Dec 2026) in a line that runs code: it would run without its folder. A program
        // that writes there meets isUserHarnessPath below.
        if (runsCode && argv.some((w) => /\.mjs$/i.test(w) && inSharedCode(resolvePath(cwd, w)))) deny(t("guard.sharedDirect"), { tool, cmd: short });
        // skill.mjs by name, wherever it is (a copy outside .claude/hooks/ writes the same record).
        const s = argv.findIndex((w) => commandName(w) === "skill.mjs");
        if (s !== -1) {
          const sub = argv.slice(s + 1).find((a) => !/^-/.test(a));
          if (sub !== undefined && !CLI_READ.has(sub.toLowerCase())) deny(t("guard.recordCmd"), { tool, cmd: short });
        }
      }
      // The config repo of the settings page is the learner's (see configRepoWrite).
      if (CONFIG_REPO && configRepoWrite(name, args, raw, CONFIG_REPO)) deny(t("guard.configRepo", { repo: CONFIG_REPO }), { tool, cmd: short });
      if (CD.has(name)) {
        const target = args.find((a) => !/^-/.test(a));
        if (target) {
          const e = expand(target, cwd);
          if (e.unknown !== -1) cwdKnown = false;
          else if (path.isAbsolute(e.text) || /^\/[a-zA-Z]\//.test(e.text)) cwdKnown = true;
          cwd = resolvePath(cwd, target);
        }
        continue;
      }
      // Graded work: deterministic tooling is allowed and logged (#55). Only when it is about graded work;
      // elsewhere the same command is judged as before (dotnet new is a build at L1-L3). Rule graded.tooling; the
      // commit of the AI-use log (#64) belongs to the log itself (graded.ai-log, always on).
      const oneLine = raw.trim().replace(/\s+/g, " ").slice(0, 200);
      // The folder that says which assignment a command is about: the working folder, or the first graded path it names.
      const assignmentDir = GRADED ? [cwd, ...args.filter((a) => !/^-/.test(a)).map((a) => resolvePath(cwd, a))].find((p) => isGradedDir(data, p, ROOT, GRADED)) ?? null : null;
      if (GRADED) {
        const kind = gradedTooling(name, args, redirects, cwd);
        const aboutGraded = kind && (kind === "commit-log" || isGradedDir(data, cwd, ROOT, GRADED) || mentionsGraded(GRADED, raw)
          || args.some((a) => !/^-/.test(a) && isGradedPath(data, resolvePath(cwd, a), ROOT, GRADED)));
        if (aboutGraded && (kind === "commit-log" || ruleOn("graded.tooling", "graded"))) { allowedTooling.push({ cmd: oneLine, row: gradedKey(GRADED, assignmentDir) }); continue; }
      }
      // The gray zone (24 Dec 2026): a command of Organise or Manual work about graded work. With its rule off it is
      // denied (dotnet ef and pandoc wrote in graded work unseen before).
      let grayCmd = null;
      if (grayLive) {
        const about = isGradedDir(data, cwd, ROOT, GRADED) || mentionsGraded(GRADED, raw)
          || args.some((a) => !/^-/.test(a) && isGradedPath(data, resolvePath(cwd, a), ROOT, GRADED));
        const g = about ? grayShell(name, args, {
          allGraded: (words) => words.length > 0 && words.every((a) => !unresolvedWordAt(cwd, a) && isWork(resolvePath(cwd, a))) && sameAssignment(words.map((a) => resolvePath(cwd, a))),
          converts: () => converts(name, args, cwd),
          existingFiles: (words) => words.every((a) => { if (/[*?]/.test(a)) return false; try { return fs.statSync(resolvePath(cwd, a)).isFile(); } catch { return false; } }),
        }) : null;
        if (g?.deny) gradedDeny(t(g.deny, { name }), { tool, cmd: short });
        // No option of it may point at the AI-use log either ("dotnet ef migrations script -o ai-verantwoording/...").
        if (g?.rule && args.some((a) => isGradedPath(data, resolvePath(cwd, a.replace(/^--?[\w-]+[=:]/, "")), ROOT, LOG_ONLY))) gradedDeny(t("guard.what.gradedShell"), { tool, cmd: short });
        if (g?.rule) {
          if (!ruleOn(g.rule, "graded")) gradedDeny(t("guard.what.grayOff", { rule: g.rule }), { tool, cmd: short, gray: g.rule });
          grayCmd = { rule: g.rule, what: oneLine, row: gradedKey(GRADED, assignmentDir) };
          grayActs.push(grayCmd);
          // Moved and removed files are the learner's work in another place: they say nothing about who made it.
          if (/^graded\.order\.(move|remove)$/.test(g.rule)) for (const a of args) { const f = /^-/.test(a) ? null : rel(resolvePath(cwd, a)); if (f && CODE_EXT.test(f)) organised.push(f); }
        }
      }
      // Writes: redirect targets, plus the files named by a command that writes (cp, sed -i, Set-Content ...).
      const targets = redirects.filter((r) => !NOWHERE.test(r)).map((r) => resolvePath(cwd, r));
      const writes = argv.length > 0 && writesFiles(argv, raw);
      // Every word of a program that writes, also a bare name after cd ("cd .learning && tee skills.json", V3).
      if (writes) for (const a of args) if (!/^-/.test(a)) targets.push(resolvePath(cwd, a));
      // Deleting or moving a folder that holds the harness or the record (rm -rf ., mv <project> x), V3.
      {
        const words = args.filter((a) => !/^-/.test(a));
        const gone = DELETES.has(name) ? words : MOVES.has(name) ? words.slice(0, -1) : [];
        for (const a of gone) {
          const kind = holdsProtected(resolvePath(cwd, a));
          if (kind) deny(t(kind === "record" ? "guard.recordCmd" : "guard.harness"), { tool, cmd: short });
          if (isUserHarnessPath(resolvePath(cwd, a), { gone: true })) deny(t("guard.userHarness"), { tool, cmd: short });
        }
      }
      // A download names its output with an option, or lands in the working folder (review of 13 Nov, night:
      // the arc42 zip is fetched with curl, and must never land in graded work this way).
      if (name === "curl" || name === "wget") {
        let named = false;
        for (let k = 0; k < args.length; k++) {
          if (/^(-o|--output|--output-document)$/.test(args[k]) || (name === "wget" && args[k] === "-O")) {
            if (args[k + 1]) { targets.push(resolvePath(cwd, args[k + 1])); named = true; }
          } else if (name === "wget" && /^(-P|--directory-prefix)$/.test(args[k]) && args[k + 1]) { targets.push(path.join(resolvePath(cwd, args[k + 1]), "__download__")); named = true; }
        }
        const remoteName = name === "curl" && args.some((a) => /^(-O|--remote-name|--remote-name-all)$/.test(a) || /^-[a-zA-Z]*O[a-zA-Z]*$/.test(a));
        if (remoteName || (name === "wget" && !named)) targets.push(path.join(cwd, "__download__"));
      }
      // Content that is in the project already and only goes, moves, is copied or comes back (rm, mv, git restore) is no
      // new code of Claude.
      const given = args.filter((a) => !/^-/.test(a)).slice(0, -1);
      const gone = DELETES.has(name) || name === "ln" || name === "mklink" || (name === "git" && !/^(apply|am)$/i.test(args[0] ?? ""))
        || ((MOVES.has(name) || COPIES.has(name)) && given.length > 0 && given.every((a) => rel(resolvePath(cwd, a)) !== null));
      for (const p of targets) {
        const r = rel(p);
        if (isRecordFile(p)) deny(t("guard.recordCmd"), { tool, cmd: short });
        if (isHarnessPath(r)) deny(t("guard.harness"), { tool, cmd: short });
        const dir = protectedDirOf(p);
        if (dir) deny(t(dir === "record" ? "guard.recordCmd" : "guard.harness"), { tool, cmd: short });
        if (isUserHarnessPath(p)) deny(t("guard.userHarness"), { tool, cmd: short });
        if (CODE_EXT.test(p) && !grayCmd) addPath(p, false, { gone });
        else if (r && !grayCmd && isSource(data, r)) written.add(r); // a page or a setting: not the learner's either
      }
      // Folders as the target (security review V4): rm -rf <exercise>, cp -r … <exercise>, tar -C, unzip -d and
      // git checkout -- <folder> reach every code file inside. Only a folder of a skill of the map counts, not
      // an unmapped one (rm -rf build, bin, obj stay free).
      if ((writes || name === "git") && !grayCmd) {
        const words = args.filter((a) => !/^-/.test(a));
        const folders = [];
        if (DELETES.has(name)) folders.push(...words.filter((w) => !CODE_EXT.test(w)));
        if (MOVES.has(name) || COPIES.has(name) || name === "ln") {
          const dest = words.at(-1), sources = words.slice(0, -1);
          const carriesCode = sources.some((s) => CODE_EXT.test(s) || /[*?]/.test(s) || /\.(zip|tar|tgz|gz|7z)$/i.test(s) || folderish(resolvePath(cwd, s), s));
          if (dest !== undefined && sources.length && carriesCode && !CODE_EXT.test(dest)) folders.push(dest);
          if (MOVES.has(name)) folders.push(...sources.filter((w) => !CODE_EXT.test(w)));
        }
        // A link to a folder of protected code (ln -s <exercise> /tmp/x, mklink /J C:/Temp/x <exercise>), V7.
        if (name === "ln" || name === "mklink") {
          folders.push(...words.filter((w) => !CODE_EXT.test(w) && !/^\/[a-z]$/i.test(w)));
          for (const w of words) if (CODE_EXT.test(w)) addPath(resolvePath(cwd, w), false, { gone });
        }
        if (name === "tar" && args.some((a) => /^-?[a-zA-Z]*x/.test(a) || a === "--extract")) {
          const k = args.findIndex((a) => a === "-C" || a === "--directory");
          const eq = args.find((a) => /^--directory=/.test(a));
          folders.push(k !== -1 && args[k + 1] ? args[k + 1] : eq ? eq.slice(12) : ".");
        }
        if (name === "unzip") {
          const k = args.indexOf("-d");
          folders.push(k !== -1 && args[k + 1] ? args[k + 1] : ".");
        }
        if (name === "git") {
          const sub = (args[0] ?? "").toLowerCase();
          const dd = args.indexOf("--");
          if (sub === "checkout" || sub === "restore") {
            const paths = dd !== -1 ? args.slice(dd + 1) : sub === "restore" ? words.slice(1) : [];
            folders.push(...paths.filter((w) => !CODE_EXT.test(w)));
            for (const w of paths) if (CODE_EXT.test(w)) addPath(resolvePath(cwd, w), false, { gone });
          }
          if (sub === "clean") folders.push(...(words.length > 1 ? words.slice(1) : ["."]));
        }
        if (name === "find" && writes) { const k = args.findIndex((a) => /^[-(!]/.test(a)); folders.push(...(k === -1 ? args : args.slice(0, k))); }
        for (const w of folders) {
          const abs = resolvePath(cwd, w);
          if (!folderish(abs, w)) continue;
          const dir = /[*?]/.test(w) ? abs.replace(/[\\/][^\\/]*[*?].*$/, "") : abs;
          const probe = path.join(dir, "__probe__.cs"), r = rel(probe);
          // Of an unmapped folder only one in a confirmed part, and never what a build makes (rm -rf Domain/bin).
          const inPart = r !== null && work.item && partsOfFile(work.item, r).length && !/(^|\/)(bin|obj|TestResults|node_modules|\.vs)\//i.test(r);
          if (skillForPath(data, probe) || inPart) addPath(probe, false, { gone, folder: true });
          // The files of a confirmed part somewhere inside that folder ("git checkout -- src").
          for (const file of partsUnder(work.item, rel(dir))) addPath(path.join(ROOT, file), false, { gone, folder: true });
        }
      }
      // Graded work (#49, #54): any write there, by any program, also outside this project (GW: see above).
      if (GW) {
        // The words as the shell will see them, for a graded folder named through a variable (V2).
        const seen = [name, ...args.map((a) => expand(a, cwd).text)].join(" ");
        const named = (G) => mentionsGraded(G, raw) || mentionsGraded(G, seen);
        // Why: a path the guard could not resolve gets its own message (write the path out in full).
        const unresolvedWord = (w) => expand(w, cwd).unknown !== -1;
        let unresolved = false, gitWrite = null, gitSub = null; // gitWrite: the folder of a git command that changes the repo
        const redirected = redirects.some((r) => !NOWHERE.test(r) && mayBeGraded(cwd, r, GW));
        // An output that any program names itself: "sort -o Domain/A.cs", "git show --output=Domain/A.cs", awk with > "file". A
        // name without a slash or an extension is a format ("az webapp list -o table"). What dotnet writes is judged as a build.
        const outputs = HOOK_READERS.has(name) || /^(ssh|scp|sftp|dotnet)$/.test(name) ? [] : args.flatMap((a, i) => {
          const eq = /^--?(?:o|out|output|output-file|target-directory)=(.+)$/.exec(a);
          return eq ? [eq[1]] : /^(-o|-out|--out|--output|--output-file|--target-directory)$/.test(a) && args[i + 1] !== undefined ? [args[i + 1]] : [];
        }).filter((w) => looksLikePath(w) || /\.[a-z0-9]{1,8}$/i.test(w));
        const awkWrites = /^[gmn]?awk$/.test(name) && args.some((a) => />\s*"/.test(a));
        // Does this command write in graded work (G: all of it, or only the log)?
        const writesIn = (G) => {
          const names = named(G);
          if (outputs.some((w) => mayBeGraded(cwd, w, G)) || (awkWrites && (isGradedDir(data, cwd, ROOT, G) || names))) return true;
          if (targets.some((p) => isGradedPath(data, p, ROOT, G))) return true;
          if (redirects.some((r) => !NOWHERE.test(r) && mayBeGraded(cwd, r, G))) { unresolved = redirects.some(unresolvedWord); return true; }
          const wide = writes || GRADED_WRITE_PROGRAMS.has(name);
          // Every argument of a program that writes, also one without a slash ("touch Bank.cs", "mkdir Domain"), and
          // one the guard cannot resolve.
          if (wide && args.some((a) => !/^-/.test(a) && mayBeGraded(cwd, a, G))) { unresolved = args.some((a) => !/^-/.test(a) && unresolvedWord(a)); return true; }
          // A write the arguments do not show ([IO.File]::WriteAllText(...), a program without paths): the folder decides.
          if (wide && (isGradedDir(data, cwd, ROOT, G) || names)) return true;
          // After a cd the guard could not follow, any write may land in graded work: fail closed (V2).
          if (!cwdKnown && (wide || redirects.some((r) => !NOWHERE.test(r)))) { unresolved = true; return true; }
          // git: a command that changes the repo, in a graded folder (git -C <dir> or the working folder).
          if (name === "git") {
            let k = 0, dir = cwd, dirUnknown = !cwdKnown;
            const others = []; // --git-dir and --work-tree: the repo can be another folder than this one
            while (k < args.length && /^-/.test(args[k])) {
              const eq = /^--(?:git-dir|work-tree)=(.*)$/.exec(args[k]);
              if (/^-C$/.test(args[k])) {
                const w = args[k + 1] ?? ".";
                dirUnknown = expand(w, cwd).unknown !== -1 && mayBeGraded(cwd, w, G);
                dir = resolvePath(cwd, w);
              } else if (eq || /^--(git-dir|work-tree)$/.test(args[k])) others.push(eq ? eq[1] : args[k + 1] ?? ".");
              k += /^-(C|c)$/.test(args[k]) || /^--(git-dir|work-tree)$/.test(args[k]) ? 2 : 1;
            }
            const sub = (args[k] ?? "").toLowerCase();
            if (sub && !gitReadOnly(sub, args.slice(k + 1)) && (dirUnknown || isGradedDir(data, dir, ROOT, G) || others.some((w) => mayBeGraded(dir, w, G)) || names)) { unresolved = dirUnknown; gitWrite = dirUnknown ? null : dir; gitSub = [sub, args.slice(k + 1)]; return true; }
          }
          if (name === "dotnet" && dotnetWrites(args) && (!cwdKnown || isGradedDir(data, cwd, ROOT, G) || names)) return true;
          // Inline code (node -e, python -c ...): in a graded folder, or naming one.
          const inline = INLINE_CODE.find(([prog]) => prog === name);
          if (inline && args.some((a) => inline[1].test(a)) && (!cwdKnown || isGradedDir(data, cwd, ROOT, G) || names)) return true;
          return false;
        };
        // A command of the gray zone covers what it does itself, never where its output is sent.
        if (writesIn(GW) && (!grayCmd || redirected)) {
          // Never on the AI-use log or the approvals, also not by a name inside a longer word ("100644,abc,ai-verantwoording/...").
          const onLog = gitWrite && !/^(add|commit|push|pull|fetch|merge|tag|branch|switch)$/.test(gitSub[0]) && gitSub[1].some((a) => a.split(/[,:=]/).some((w) => w && isGradedPath(data, path.resolve(gitWrite, w), ROOT, LOG_ONLY)));
          const dg = gitWrite && !onLog && gitDelegable(...gitSub) ? delegatedOf("git", gradedAt(GRADED, gitWrite)) : null;
          if (dg) grayActs.push({ rule: "graded.delegate", what: oneLine, skill: dg.skill.id, pr: dg.approval.pr, kind: "git", row: gradedKey(GRADED, gitWrite) });
          else gradedDeny(t(unresolved ? "guard.what.gradedUnresolved" : "guard.what.gradedShell"), { tool, cmd: short });
        } else if (GW !== GRADED && writesIn(GRADED)) grayActs.push({ rule: "graded.no-write", what: oneLine, row: gradedKey(GRADED, assignmentDir) });
      }
      // Actions in the cloud and on GitHub in a session about graded work belong to Delegate (decisions 20 and 22):
      // reading (status, logs) stays free; a write needs a delegated skill of that kind, and in the cloud the student's
      // yes every time. Secrets and raw API writes never.
      if (GRADED && GW === GRADED && (name === "gh" || cloudAction(name, args))) {
        const inSession = !cwdKnown || isGradedDir(data, cwd, ROOT, GRADED) || mentionsGraded(GRADED, raw) || Boolean(session()?.graded);
        const gh = name === "gh" ? ghAction(args) : null;
        if (inSession && (gh ? gh.action : cloudAction(name, args)) === "write") {
          const family = gh ? gh.family : "cloud";
          const dg = family ? delegatedOf(family, gradedAt(GRADED, assignmentDir)) : null;
          if (!dg) gradedDeny(t("guard.what.gradedRemote"), { tool, cmd: short, remote: true });
          const ask = family === "cloud" || Boolean(gh?.ask);
          grayActs.push({ rule: "graded.delegate", what: oneLine, skill: dg.skill.id, pr: dg.approval.pr, kind: family, row: gradedKey(GRADED, assignmentDir), ...(ask ? { ask: true } : {}) });
          if (ask) asks.push(t("guard.delegate.ask", { skill: dg.skill.id, pr: dg.approval.pr, cmd: oneLine }));
        }
      }
      // The dashboard export (see EXPORT_SCRIPT): allowed, unless --out points into this project.
      const script = name === "node" ? args.find((a) => !/^-/.test(a)) : null;
      if (script && EXPORT_SCRIPT.test(script) && rel(resolvePath(cwd, script)) === null) {
        const k = args.indexOf("--out");
        if (k !== -1 && args[k + 1] !== undefined && rel(resolvePath(cwd, args[k + 1])) !== null) deny(t("guard.exportOut"), { tool, cmd: short });
        // A session that only updated the dashboard needs no catch-up diary (#65): sessionWork reads this event.
        if (!args.includes("--dry-run") && !args.includes("--check")) logEvent({ type: "dashboard-export", session: req.sessionId ?? null });
        continue;
      }
      // Builds: a build pattern that matches at the START of the command (the program itself), or check.mjs run by node.
      // Also with options in between: "dotnet -d test".
      const isCheck = name === "node" && args.some((a) => !/^-/.test(a) && commandName(a) === "check.mjs");
      const isBuild = isCheck || [args, args.filter((a) => !/^-/.test(a))].some((list) => BUILD_RES.some((re) => re.exec([name, ...list].join(" "))?.index === 0));
      if (!isBuild) continue;
      // What it builds: the folder after check.mjs, the paths the build names, or else the working directory.
      const k = args.findIndex((a) => commandName(a) === "check.mjs");
      const named = isCheck ? [args[k + 1] && !/^-/.test(args[k + 1]) ? args[k + 1] : "."] : buildPaths(name, args, cwd);
      const all = named.length ? named.map((a) => resolvePath(cwd, a)) : [cwd];
      // On what Claude builds itself (#86, #87): the project of its part, not an exercise and not another repo.
      const ownProject = all.every((abs) => { const r = rel(abs); return r !== null && ![r, path.posix.dirname(r)].some((d) => isExerciseDir(data, d)); });
      // Graded work: building or testing it is the student's own step too, as at L2 (#49).
      if (GRADED && ruleOn("graded.no-build", "graded") && !grayCmd) {
        const unknown = named.length ? named.some((a) => unresolvedWordAt(cwd, a) && mayBeGraded(cwd, a)) : !cwdKnown;
        const dir = [...all, cwd].find((d) => isGradedPath(data, d, ROOT, GRADED) || isGradedDir(data, d, ROOT, GRADED));
        if (unknown || dir) {
          const at = gradedAt(GRADED, dir), row = gradedKey(GRADED, dir ?? null);
          const tpl = name === "dotnet" && (args[0] ?? "").toLowerCase() === "new" ? (args.filter((a) => !/^-/.test(a))[1] ?? "").toLowerCase() : null;
          const dg = unknown || isCheck ? null : tpl !== null ? (WEB_TEMPLATES.has(tpl) ? delegatedOf("web", at) : null) : delegatedOf("code", at) ?? delegatedOf("cloud", at);
          // A delegated part of the work (#86) is built and tested by the one who builds it.
          const part = !dg && !unknown && !isCheck && ownProject && onlyLooks(name, args) ? claudeBuilds(sid, { graded: true, here: (f) => gradedAt(GRADED, f)?.key === at?.key }) : null;
          if (!dg && !part) gradedDeny(t("guard.what.gradedBuild"), { tool, cmd: short, building: true });
          grayActs.push({ rule: "graded.delegate", what: oneLine, kind: "build", row, ...(dg ? { skill: dg.skill.id, pr: dg.approval.pr } : { skill: part.graded.skills[0], skills: part.graded.skills, pr: part.graded.pr }) });
          continue;
        }
      }
      if (grayCmd) continue;
      // Claude builds a confirmed part of this work (#86): then it also builds and tests it.
      if (!isCheck && ownProject && onlyLooks(name, args) && claudeBuilds(sid)) continue;
      all.forEach((abs, i) => addPath(named[i] !== undefined && CODE_EXT.test(named[i]) ? abs : path.join(abs, "__probe__.cs"), true));
    }
    for (const [, { level, skill, parts, byTool, building, writing }] of hits) {
      const part = parts[0] ? { part: parts[0].name } : {};
      if (byTool) deny(t("guard.partShell", part), { tool, cmd: short, skill: skill?.id ?? null, level, ...part });
      // Two rules per mode (settings page): building (guard.build) and writing (guard.write-code). By default both
      // hold at L1-L3 and for an open placement, so this is the check of before.
      const mode = modeOf(skill, level, parts);
      const blockBuild = building && ruleOn("guard.build", mode);
      const blockWrite = writing && ruleOn("guard.write-code", mode);
      if (!blockBuild && !blockWrite) continue;
      if (isOverrideActive(skill ? skill.id : "*")) { logEvent({ type: "override-used", tool, skill: skill?.id ?? "*", cmd: short }); continue; }
      deny(protectedReason(level, skill, t(blockBuild ? "guard.what.build" : "guard.what.shellWrite"), parts.length ? aboutPart(data, parts, skill, level) : undefined) + (blockBuild ? " " + t("guard.buildAsk") : ""),
        { tool, cmd: short, skill: skill?.id ?? null, level, ...part });
    }
    // Allowed tooling in graded work (#55), the gray zone and Delegate: every command gets a row in the AI-use log of its
    // assignment. Without that line it may not happen.
    const logged = allowedTooling.map((x) => logEvent({ type: "graded-tooling", cmd: x.cmd.split(home).join("~"), row: x.row, session: sid }));
    if (!recordGray(sid, grayActs) || logged.includes(false)) gradedDeny(t("guard.what.gradedNoLog"), { tool, cmd: short });
    // Code this command writes is Claude's, and the guard does not see its lines: nothing in those files counts as typed by
    // the learner until the next task.
    noteClaudeFile([...written]);
    noteClaudeForm(organised);
    // An action in the cloud asks the learner first.
    if (asks.length) return { decision: "ask", reason: asks.join(" ") };
  }
  return ALLOW;
}

export function guard(req) {
  try {
    return judge(req ?? {});
  } catch (e) {
    if (e instanceof Deny) return { decision: "deny", reason: e.reason };
    throw e;
  }
}
