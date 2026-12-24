// The guard as a host-neutral decision (opencode plan, core contract ToolRequested): may the AI write this file
// or run this command? It does not know the host. An adapter turns the host's tool call into a request:
//
//   { kind: "write", tool, file, todo: { before, after } | null, sessionId }
//   { kind: "shell", tool, command, shell: "bash" | "powershell", cwd, sessionId }
//   { kind: "other", tool }                       (nothing to judge: allowed)
//
// `tool` is the host's own tool name, only for the event log. The result is { decision: "allow" } or
// { decision: "deny", reason }. Deny events, overrides and graded tooling are logged in .learning/ as before.
// An unexpected error is thrown: the adapter fails closed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  loadSkills, levelForPath, skillForPath, isOverrideActive, logEvent, rel, isHarnessPath,
  codeExtRe, buildRes, PROTECTED, levelName, t, ROOT, isRecordFile, gradedOf, isGradedPath, isGradedDir, mentionsGraded, protectedDirOf, holdsProtected, isUserHarnessPath,
  loadSession, HOST_DIR, findSkill, effectiveLevel, realPath, aiLevelAt, gradedKey, claudeWritesOf, isExerciseDir, keptGraded,
} from "./lib.mjs";
import { parseCommand, commandName } from "./shell.mjs";
import { currentWork, partsOfFile, partsUnder, partLevel, buildLevel, shortTitle } from "./work.mjs";
import { addedLines, noteClaudeLines, noteClaudeFile, skillsIn } from "./code-skills.mjs";

const ALLOW = Object.freeze({ decision: "allow" });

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
const RECORD_CMD = /skill\.mjs["']?\s+(set|review|override|untask|correct|add-micro|add|done|setting|paths|replay)\b/i;
const CLI_READ = new Set(["list", "status", "work", "since-export"]);
// The scripts in .claude/hooks/ that Claude may run itself: the CLI (read commands only), the test runner (a
// build, judged below) and the scaffold of graded work. Every other hook script changes state when run by hand.
const HOOK_SCRIPTS_RUNNABLE = new Set(["skill.mjs", "check.mjs", "scaffold.mjs", "commit-log.mjs"]);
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
// The GitHub CLI: only looking is reading. A pull request, a merge or an API call that sends something is the student's.
function ghReadOnly(all) {
  // -R owner/repo can stand anywhere, also in front of the command.
  const args = all.filter((a, i) => !/^(-R|--repo)$/.test(a) && !/^(-R|--repo)$/.test(all[i - 1] ?? ""));
  const words = args.filter((a) => !/^-/.test(a));
  // A GraphQL query is sent like a change; only a mutation is one.
  if (words[0] === "api" && words[1] === "graphql") return !args.some((a) => /\bmutation\b|^--input/i.test(a));
  if (words[0] === "api") return !args.some((a, i) => /^(-f|-F|--field|--raw-field|--input)(=|$)/.test(a) || (/^(-X|--method)$/.test(a) && !/^get$/i.test(args[i + 1] ?? "")) || /^(-X|--method=)(?!get$)./i.test(a));
  return !words.length || /^(view|list|status|diff|checks|watch|browse)$/.test(words[1] ?? words[0]) || /^(search|status|browse|version|help)$/.test(words[0]);
}
// Options of a build whose next word is a value: an output folder, a filter, a framework.
const BUILD_VALUE = /^(-o|--output|--results-directory|-r|--runtime|-l|--logger|-c|--configuration|-f|--framework|--filter|-s|--settings|--artifacts-path|--diag|-v|--verbosity|--collect|-a|--arch|--os|--launch-profile|--source|--test-adapter-path|-e|--environment|--blame-hang-timeout|--version-suffix|--property)$/;
// dotnet commands that write code or run a script of their own: no fixed tooling, and no build either.
const DOTNET_WRITES = /^(ef|aspnet-codegenerator|script|fsi|csi|tool|user-secrets)$/i;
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

// ---- The parts of the work (review of 24 Dec, #86, #87) ----
// The other skills Claude's new lines show, that the learner does not have on L4: that piece is the learner's.
function notYet(data, file, lines, graded) {
  return skillsIn(data, [{ file, lines }]).map((x) => findSkill(data, x.id)).filter((s) => s && buildLevel(data, s, { graded }) !== "L4");
}
// Claude's lines are never the learner's work: they go in the baseline of the code (code-skills.mjs), in the events and,
// for a part of the work, with that part. `built`: Claude builds this part itself (every skill on L4). `row`: the
// assignment whose AI-use log needs a row for it (graded.mjs). `n`: the number of lines for the log (a write that only
// removes lines has no new ones). The guard only ever adds to a file, and never writes the session or the work: it runs
// several times at once when Claude writes several files, and would overwrite what another one just wrote. Returns
// whether the event was written.
function noteWrite(req, file, lines, { n = lines.length, workKey = null, parts = [], built = false, row = null, after = null } = {}) {
  if (!n) { if (after !== null) noteClaudeLines(file, [], after); return true; }
  const part = parts[0]?.name ?? null;
  const ok = logEvent({ type: "claude-write", file, lines: n, ...(part ? { part, work: workKey } : {}), ...(built ? { built: true } : {}),
    ...(row ? { row, skills: [...new Set(parts.flatMap((p) => p.skills))] } : {}), session: req.sessionId ?? null });
  noteClaudeLines(file, lines, after);
  return ok;
}
// Does Claude build a confirmed part in this session, since the last task? Then it may also build, test and run that work
// (not check.mjs: that one is the learner's test run and logs tasks). In graded work only for a part of that work.
const claudeBuilds = (sid, { graded = false } = {}) => Boolean(sid) && claudeWritesOf(loadSession(sid), sid).some((x) => x.part && x.built && (!graded || x.row));
// Building, testing and running only looks. A command that rewrites code (dotnet format) or changes the project (new,
// add, remove) reaches the learner's files too, so for those the files themselves decide.
const REWRITES = /^(format|fmt|fix|new|add|remove|rm|sln|exec|publish|pack|init|install|uninstall|update|upgrade|generate)$/i;
function onlyLooks(name, args) {
  const [sub, next] = args.filter((a) => !/^-/.test(a));
  if (args.some((a) => /^--(fix|write)$/i.test(a))) return false;
  return !REWRITES.test(sub ?? "") && !(name !== "dotnet" && /^run$/i.test(sub ?? "") && REWRITES.test(next ?? ""));
}
// A Markdown file in graded work: Claude may only change its diagrams (```mermaid blocks), never a text. In a new file a
// diagram may have a short title.
const besideDiagrams = (s) => String(s).replace(/```mermaid[\s\S]*?```/g, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
function onlyDiagram(full) {
  if (!full || !/```mermaid/.test(full.after) || (full.after.match(/```/g) ?? []).length % 2) return false;
  const beside = besideDiagrams(full.after);
  if (!full.before.trim()) return beside.every((l) => /^#{1,6}\s/.test(l) && l.split(/\s+/).length <= 7);
  return beside.join("\n") === besideDiagrams(full.before).join("\n");
}
// The file before and after an edit, { before, after }, or null when the old text is not in it. An edit can be a piece of a
// line ("IPersoon" -> "Persoon") or every place at once: what it does shows only in the whole file. The adapter gives the
// edits in order; a file with Windows line ends is edited with \n in the old and new text.
function wholeText(file, edits) {
  if (!Array.isArray(edits) || !edits.length) return null;
  const lf = (s) => String(s ?? "").replace(/\r\n/g, "\n");
  let before = "";
  try { before = lf(fs.readFileSync(path.resolve(ROOT, file), "utf8")); } catch { /* a new file */ }
  let after = before;
  for (const e of edits) {
    if (e.whole) { after = lf(e.new); continue; }
    const old = lf(e.old);
    if (!old) { if (after) return null; after = lf(e.new); continue; }
    if (!after.includes(old)) return null;
    after = e.all ? after.split(old).join(lf(e.new)) : after.replace(old, () => lf(e.new));
  }
  return { before, after };
}

// Why a part is the learner's: its skills that are not on L4, with their level.
const aboutPart = (data, parts, skill, level) => t("guard.describe.part", { part: parts[0].name, list: parts.flatMap((p) => p.skills).map((id) => findSkill(data, id)).filter((s) => s && effectiveLevel(data, s) !== "L4")
  .map((s) => `${shortTitle(s)} ${effectiveLevel(data, s)}`).join(", ") || `${skill ? shortTitle(skill) : t("guard.unmapped")} ${level}` });
function protectedReason(level, skill, what, about = describe(level, skill)) {
  return t("guard.protected", { what, describe: about, advice: t(`guard.advice.${level}`), id: skill ? skill.id : "*" });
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
  // A path for the log: project-relative, or with ~ for the home folder (never the full home path).
  const shown = (p) => rel(p) ?? String(p).split(os.homedir()).join("~");
  const gradedDeny = (what, event) => deny(t(GRADED.aiLevel === 2 ? "guard.graded2" : "guard.graded", { what, max: GRADED.maxRung, level: GRADED.aiLevel }), { ...event, graded: true });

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
    const full = file ? wholeText(file, req.edits) : null;
    const r = file ? rel(file) : null;
    const [was, now] = full ? [full.before, full.after] : [before, after];
    const lines = typeof now === "string" ? addedLines(was ?? "", now) : [];
    const removed = typeof was === "string" && typeof now === "string" ? addedLines(now, was) : [];
    const changed = lines.length || (typeof was === "string" && typeof now === "string" && was !== now ? Math.max(1, removed.length) : 0);
    // The confirmed parts of the work this file belongs to (#86).
    const work = r !== null && r !== "" ? currentWork(data) : null;
    const parts = work?.item ? partsOfFile(work.item, r) : [];
    const mapped = file ? levelForPath(data, file) : { inProject: false, level: null, skill: null };
    const own = mapped.skill && mapped.skill.kind !== "zone" ? mapped.skill : null;
    const isGraded = Boolean(file && isGradedPath(data, file, ROOT, GRADED));
    const level = parts.length && mapped.skill?.kind !== "zone" ? partLevel(data, own ? [...parts, { skills: [own.id] }] : parts, { graded: isGraded }) : mapped.level;
    // Claude builds a part itself only when every skill of it is on L4, and only lines that show nothing else. That also
    // holds for lines it takes away: a line with a skill that is not on L4 was written by the learner.
    const denyNotYet = () => {
      const open = notYet(data, r, [...lines, ...removed], isGraded);
      if (!open.length) return;
      deny(t("guard.partSkill", { file: r, part: parts[0].name, list: open.map((s) => `${shortTitle(s)} (#${s.id}, ${buildLevel(data, s, { graded: isGraded })})`).join(", ") }),
        { tool, file: r, skill: open[0].id, level: buildLevel(data, open[0], { graded: isGraded }), part: parts[0].name });
    };
    // 2) Graded work: every file, inside or outside this project (#54), whatever the level. On AI level 2 (#87) Claude may
    // write the code of a confirmed part with every skill on L4, or its diagram; never the AI-use log or another text.
    if (isGraded) {
      // An edit whose old text is not in the file cannot be judged there (opencode gives whole lines and no edits).
      if (aiLevelAt(GRADED, file) === 2 && parts.length && level === "L4" && changed && (full || !req.edits)) {
        const log = realPath(GRADED.logDir), inLog = path.relative(log, realPath(path.resolve(ROOT, r)));
        const outside = inLog.startsWith("..") || path.isAbsolute(inLog);
        const kindOk = CODE_EXT.test(file) || (/\.md$/i.test(file) && parts.some((p) => p.skills.some((id) => /^uml\./.test(id))) && onlyDiagram(full));
        if (outside && kindOk) {
          denyNotYet();
          // Without a line in the AI-use log it may not happen.
          if (!noteWrite(req, r, lines, { n: changed, workKey: work.key, parts, built: true, row: gradedKey(GRADED, file), after: full?.after })) gradedDeny(t("guard.what.gradedNoLog"), { tool, file: shown(file) });
          return ALLOW;
        }
      }
      gradedDeny(t("guard.what.gradedWrite", { file: shown(file) }), { tool, file: shown(file) });
    }
    if (!file || !CODE_EXT.test(file)) return ALLOW;

    const { inProject, skill } = mapped;
    if (!inProject) return ALLOW;
    if (!PROTECTED.has(level)) {
      if (parts.length && level === "L4") denyNotYet();
      noteWrite(req, r, lines, { workKey: work?.key ?? null, parts, built: level === "L4", after: full?.after });
      return ALLOW;
    }
    if (isOverrideActive(skill ? skill.id : "*")) {
      logEvent({ type: "override-used", tool, file: r, skill: skill?.id ?? "*" });
      noteWrite(req, r, lines, { workKey: work?.key ?? null, parts, after: full?.after });
      return ALLOW;
    }

    if (level === "L1") {
      // Allowed: scaffolding that leaves TODO(human) gaps. Not allowed: filling or removing gaps. The adapter gives
      // the text before and after (Write: the file and the new content; Edit: old and new strings; opencode: the
      // removed and added lines of the diff). Without that text, an edit at L1 is denied.
      if (typeof before === "string" && typeof after === "string" && count(after, TODO) > 0 && count(after, TODO) >= count(before, TODO)) {
        noteWrite(req, r, lines, { workKey: work?.key ?? null, parts, after: full?.after });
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
    const mayBeGraded = (cwd, w) => {
      const variants = braces(String(w));
      if (variants.length > 1) return variants.some((v) => mayBeGraded(cwd, v));
      const e = expand(w, cwd);
      if (e.unknown === -1) return isGradedPath(data, resolvePath(cwd, w), ROOT, GRADED);
      const prefix = e.text.slice(0, e.unknown);
      if (!prefix) return true;
      const dir = /[\\/]/.test(prefix) ? path.resolve(cwd, prefix.replace(/[^\\/]*$/, "").replace(/^\/([a-zA-Z])\//, "$1:/")) : cwd;
      return isGradedDir(data, dir, ROOT, GRADED) || isGradedPath(data, dir, ROOT, GRADED);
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
    const hits = new Map(); // skill id (and parts) -> { level, skill, parts, building, byTool }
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
      const key = [skill?.id ?? "(standaard)", ...parts.map((x) => x.name)].join("|");
      hits.set(key, { level, skill, parts, byTool: byTool || hits.get(key)?.byTool || false, building: building || hits.get(key)?.building || false });
    };
    let cwd = req.cwd ?? process.cwd();
    // false after a cd to a folder the guard cannot resolve ($X, $(...)): from then on graded work fails closed (V2).
    let cwdKnown = true;
    const allowedTooling = [];
    const runsCode = parsed.commands.some(({ argv }) => CODE_RUNNERS.has(commandName(argv[0])));
    for (const { argv, redirects, raw } of parsed.commands) {
      const name = commandName(argv[0]);
      const args = argv.slice(1);
      // The learner's CLI and the other hook scripts, decided on the parsed words (V1): skill.mjs only with a
      // read command, and no hook script that changes state when run by hand (prompt-gate, reflect-gate ...).
      {
        const k = argv.findIndex((w) => /\.mjs$/i.test(w) && /^\.(claude|opencode)\/hooks\//.test(rel(resolvePath(cwd, w))?.toLowerCase() ?? ""));
        // A program that only reads (grep, cat ...) does not run the script (#71), unless the line also has a
        // program that runs code: "cat .claude/hooks/x.mjs | node" still runs it.
        const readsOnly = HOOK_READERS.has(name) && !runsCode;
        if (k !== -1 && !readsOnly && !HOOK_SCRIPTS_RUNNABLE.has(commandName(argv[k]))) deny(t("guard.harness"), { tool, cmd: short });
        // skill.mjs by name, wherever it is (a copy outside .claude/hooks/ writes the same record).
        const s = argv.findIndex((w) => commandName(w) === "skill.mjs");
        if (s !== -1) {
          const sub = argv.slice(s + 1).find((a) => !/^-/.test(a));
          if (sub !== undefined && !CLI_READ.has(sub.toLowerCase())) deny(t("guard.recordCmd"), { tool, cmd: short });
        }
      }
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
      // elsewhere the same command is judged as before (dotnet new is a build at L1-L3).
      if (GRADED) {
        const kind = gradedTooling(name, args, redirects, cwd);
        const aboutGraded = kind && (kind === "commit-log" || isGradedDir(data, cwd, ROOT, GRADED) || mentionsGraded(GRADED, raw)
          || args.some((a) => !/^-/.test(a) && isGradedPath(data, resolvePath(cwd, a), ROOT, GRADED)));
        if (aboutGraded) {
          const at = [cwd, ...args.filter((a) => !/^-/.test(a)).map((a) => resolvePath(cwd, a))].find((p) => isGradedDir(data, p, ROOT, GRADED));
          allowedTooling.push({ cmd: raw.trim().replace(/\s+/g, " ").slice(0, 200), row: gradedKey(GRADED, at ?? null) });
          continue;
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
        if (CODE_EXT.test(p)) addPath(p, false, { gone });
      }
      // Folders as the target (security review V4): rm -rf <exercise>, cp -r … <exercise>, tar -C, unzip -d and
      // git checkout -- <folder> reach every code file inside. Only a folder of a skill of the map counts, not
      // an unmapped one (rm -rf build, bin, obj stay free).
      if (writes || name === "git") {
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
      // Graded work (#49, #54): any write there, by any program, also outside this project.
      if (GRADED) {
        // The words as the shell will see them, for a graded folder named through a variable (V2).
        const seen = [name, ...args.map((a) => expand(a, cwd).text)].join(" ");
        const names = mentionsGraded(GRADED, raw) || mentionsGraded(GRADED, seen);
        // Why: a path the guard could not resolve gets its own message (write the path out in full).
        const unresolvedWord = (w) => expand(w, cwd).unknown !== -1;
        let unresolved = false;
        const gradedWrite = (() => {
          if (targets.some((p) => isGradedPath(data, p, ROOT, GRADED))) return true;
          if (redirects.some((r) => !NOWHERE.test(r) && mayBeGraded(cwd, r))) { unresolved = redirects.some(unresolvedWord); return true; }
          const wide = writes || GRADED_WRITE_PROGRAMS.has(name);
          // Every argument of a program that writes, also one without a slash ("touch Bank.cs", "mkdir Domain"), and
          // one the guard cannot resolve.
          if (wide && args.some((a) => !/^-/.test(a) && mayBeGraded(cwd, a))) { unresolved = args.some((a) => !/^-/.test(a) && unresolvedWord(a)); return true; }
          // A write the arguments do not show ([IO.File]::WriteAllText(...), a program without paths): the folder decides.
          if (wide && (isGradedDir(data, cwd, ROOT, GRADED) || names)) return true;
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
                dirUnknown = expand(w, cwd).unknown !== -1 && mayBeGraded(cwd, w);
                dir = resolvePath(cwd, w);
              } else if (eq || /^--(git-dir|work-tree)$/.test(args[k])) others.push(eq ? eq[1] : args[k + 1] ?? ".");
              k += /^-(C|c)$/.test(args[k]) || /^--(git-dir|work-tree)$/.test(args[k]) ? 2 : 1;
            }
            const sub = (args[k] ?? "").toLowerCase();
            if (sub && !gitReadOnly(sub, args.slice(k + 1)) && (dirUnknown || isGradedDir(data, dir, ROOT, GRADED) || others.some((w) => mayBeGraded(dir, w)) || names)) { unresolved = dirUnknown; return true; }
          }
          if (name === "gh" && !ghReadOnly(args) && (!cwdKnown || isGradedDir(data, cwd, ROOT, GRADED) || names)) return true;
          if (name === "dotnet" && DOTNET_WRITES.test(args.find((a) => !/^-/.test(a)) ?? "") && (!cwdKnown || isGradedDir(data, cwd, ROOT, GRADED) || names)) return true;
          // Inline code (node -e, python -c ...): in a graded folder, or naming one.
          const inline = INLINE_CODE.find(([prog]) => prog === name);
          if (inline && args.some((a) => inline[1].test(a)) && (!cwdKnown || isGradedDir(data, cwd, ROOT, GRADED) || names)) return true;
          return false;
        })();
        if (gradedWrite) gradedDeny(t(unresolved ? "guard.what.gradedUnresolved" : "guard.what.gradedShell"), { tool, cmd: short });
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
      if (GRADED) {
        const unknown = named.length ? named.some((a) => unresolvedWordAt(cwd, a) && mayBeGraded(cwd, a)) : !cwdKnown;
        if (unknown || [...all, cwd].some((d) => isGradedPath(data, d, ROOT, GRADED) || isGradedDir(data, d, ROOT, GRADED))) {
          // On AI level 2 Claude tests the part it builds itself (#87).
          if (!unknown && !isCheck && ownProject && all.every((d) => aiLevelAt(GRADED, d) === 2) && onlyLooks(name, args) && claudeBuilds(req.sessionId, { graded: true })) continue;
          gradedDeny(t("guard.what.gradedBuild"), { tool, cmd: short, building: true });
        }
      }
      // Claude builds a confirmed part of this work (#86): then it also builds and tests it.
      if (!isCheck && ownProject && onlyLooks(name, args) && claudeBuilds(req.sessionId)) continue;
      all.forEach((abs, i) => addPath(named[i] !== undefined && CODE_EXT.test(named[i]) ? abs : path.join(abs, "__probe__.cs"), true));
    }
    for (const [, { level, skill, parts, byTool, building }] of hits) {
      const part = parts[0] ? { part: parts[0].name } : {};
      if (byTool) deny(t("guard.partShell", part), { tool, cmd: short, skill: skill?.id ?? null, level, ...part });
      if (!PROTECTED.has(level)) continue;
      if (isOverrideActive(skill ? skill.id : "*")) { logEvent({ type: "override-used", tool, skill: skill?.id ?? "*", cmd: short }); continue; }
      deny(protectedReason(level, skill, t(building ? "guard.what.build" : "guard.what.shellWrite"), parts.length ? aboutPart(data, parts, skill, level) : undefined) + (building ? " " + t("guard.buildAsk") : ""),
        { tool, cmd: short, skill: skill?.id ?? null, level, ...part });
    }
    // Code this command writes is Claude's, and the guard does not see its lines: nothing in those files counts as typed by
    // the learner until the next task.
    noteClaudeFile([...written]);
    // Allowed tooling in graded work (#55): every command gets a row in the AI-use log of that assignment.
    for (const x of allowedTooling) logEvent({ type: "graded-tooling", cmd: x.cmd.split(os.homedir()).join("~"), row: x.row, session: req.sessionId ?? null });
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
