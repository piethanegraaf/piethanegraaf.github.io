// Shared helpers for the learning harness (leerharnas).
// Data lives in <project>/.learning/. No dependencies, Node >= 18.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { t, setLanguage, language } from "./i18n.mjs";
import { CAUSAL, sessionMarker } from "./patterns.mjs";
import { HOST, HOST_DIR, hostText, cliPath } from "./host.mjs";

export { t, setLanguage, language };
export { HOST, HOST_DIR, hostText, cliPath };

// The core lives in <project>/.claude/core/ (next to .claude/hooks/), so the project is two levels up.
// LEERHARNAS_ROOT names the project otherwise: in the tests (a temporary project), and in a folder with the shared
// install (review of 24 Dec 2026), whose stubs in .claude/hooks/ set it before they start the code in
// ~/.claude/leerharnas/harness/. LEERHARNAS_DATA only exists for testing. The guard refuses both in commands.
export const ROOT = process.env.LEERHARNAS_ROOT
  ? path.resolve(process.env.LEERHARNAS_ROOT)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
// One record for two folders (setup of 13 Nov, #53): the repo of a graded assignment can use the record of
// the practice folder, so a task there counts for the same skill. install.mjs --learning-dir writes it
// in .claude/leerharnas.local.json (not in git: it holds an absolute path). Only an absolute path counts.
export const LOCAL_CONFIG = path.join(ROOT, HOST_DIR, "leerharnas.local.json");
function learningDirOf() {
  try {
    const dir = JSON.parse(fs.readFileSync(LOCAL_CONFIG, "utf8"))?.learningDir;
    return typeof dir === "string" && path.isAbsolute(dir) ? path.resolve(dir) : null;
  } catch { return null; }
}
export const LEARN = process.env.LEERHARNAS_DATA ?? learningDirOf() ?? path.join(ROOT, ".learning");
// The record lives in another folder (learningDir).
export const LEARN_ELSEWHERE = path.relative(path.join(ROOT, ".learning"), LEARN) !== "";
export const SKILLS_FILE = path.join(LEARN, "skills.json");
export const STATE_DIR = path.join(LEARN, "state");
export const DIARY_DIR = path.join(LEARN, "diary");
const OVERRIDES_FILE = path.join(STATE_DIR, "overrides.json");
const EVENTS_FILE = path.join(STATE_DIR, "events.jsonl");
export const TESTS_FILE = path.join(STATE_DIR, "tests.json");

export const LEVELS = ["L0", "L1", "L2", "L3", "L4"];
// Level names in the learner's language (i18n: level.L0 ... level.L4).
export const levelName = (l) => (LEVELS.includes(l) ? t(`level.${l}`) : "");
// Levels at which the AI must not write or run the learner's code.
export const PROTECTED = new Set(["L1", "L2", "L3"]);
// Levels that get spaced reviews: only L4 (setup review 2.5). An L4 skill that is due is not
// practised separately: the next time it comes by in real work, the learner does it without the AI.
export const REVIEWED = new Set(["L4"]);

export async function readStdin() {
  let s = "";
  for await (const chunk of process.stdin) s += chunk;
  return s;
}

export function today(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toLocaleDateString("sv-SE"); // YYYY-MM-DD in local time
}

const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

// ---- Settings (in skills.json, changed by the learner with `skill.mjs setting`) ----
// The defaults fit a C#/.NET course. Another language sets codeExtensions and buildCommands.
export const DEFAULT_SETTINGS = {
  course: "",
  language: "nl",
  examDate: null,
  defaultLevel: "L2",
  stuckTimerMinutes: 12,
  // A break longer than this does not count as active time (session hour, task minutes, stuck timer).
  idleMinutes: 20,
  // Automatic demotion on evidence (setup review 2.2). Off until the logging has been reliable for a few sessions.
  autoDemote: false,
  // The clone of the repo with the dashboard (absolute path), "off" without a dashboard, or null:
  // not known yet. /diary asks to update the dashboard unless it is "off" (see dashboardAfterDiary).
  dashboardRepo: null,
  // Graded work (setup of 13 Nov, #49/#50/#54): { paths, aiLevel, maxRung, logDir } or null. See gradedOf().
  graded: null,
  // check.mjs also runs the security rules of the .NET SDK's own analyzers (research §2.13). Offline;
  // on in the junior-dotnet map. See securityWarnings().
  securityAnalyzer: false,
  targetSuccess: 0.85,
  // Files whose content belongs to the learner (the guard protects them at L1-L3).
  codeExtensions: ["cs", "csproj", "sln", "slnx"],
  // Files without a telling extension that are also the learner's work, by name (* = anything but /),
  // for example "Dockerfile" or "appsettings*.json".
  codeFiles: [],
  // Commands that build, run or test code (regular expressions, case-insensitive).
  buildCommands: [
    "\\bdotnet(\\.exe)?\\s+(build|test|run|watch|publish|pack|new|add|remove|restore|msbuild|vstest|format|exec|sln)\\b",
    "\\b(msbuild|csc|devenv|vstest(\\.console)?)\\b",
  ],
  // Words that point to tooling (environment, IDE): "it works" about these is not a solved task.
  toolingTerms: ["visual studio", "vs", "vs ?code", "rider", "sdk", "\\.net \\d", "dotnet --", "install", "ide",
    "extensie", "extension", "nuget", "git", "onedrive", "inlog", "login"],
};

export function settingsOf(data) {
  return { ...DEFAULT_SETTINGS, ...(data?.settings ?? {}) };
}

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A list setting; a wrong type falls back to the default (a hook that crashes lets everything through).
const listSetting = (data, key) => {
  const v = settingsOf(data)[key];
  return Array.isArray(v) ? v.map(String) : DEFAULT_SETTINGS[key];
};
// A regex from settings; an invalid pattern falls back to the default, so the guard never fails open.
const safeRe = (make, data, key) => {
  try { return make(listSetting(data, key)); } catch { return make(DEFAULT_SETTINGS[key]); }
};

// Pattern for learner code: an extension from codeExtensions, e.g. /\.(cs|csproj)$/i (end) or
// /\.(cs|csproj)\b/i (in a command), or a file name from codeFiles ("Dockerfile", "appsettings*.json").
export function codeExtRe(data, inCommand = false) {
  const ext = listSetting(data, "codeExtensions").map((e) => escapeRe(e.replace(/^\./, ""))).filter(Boolean);
  const names = listSetting(data, "codeFiles").map((n) => n.trim()).filter((n) => n && !/[\\/]/.test(n))
    .map((n) => n.split("*").map(escapeRe).join("[^\\\\/]*"));
  const end = inCommand ? "\\b" : "$";
  const byName = names.length ? `|(?:^|[\\\\/${inCommand ? "\\s\"'" : ""}])(?:${names.join("|")})${end}` : "";
  return new RegExp(`\\.(?:${ext.join("|") || "(?!)"})${end}${byName}`, "i");
}

// Commands that build, run or test code. check.mjs (the harness test runner) always counts.
// A loose match on the whole text; the guard itself uses buildRes() per command (see shell.mjs).
export function buildCmdRe(data) {
  return safeRe((list) => new RegExp([...list, "check\\.mjs"].map((s) => `(?:${s})`).join("|"), "i"), data, "buildCommands");
}

// The build patterns from settings, one RegExp each. The guard counts a command as a build only
// when a pattern matches at the START of the command (its program), not in its arguments.
export function buildRes(data) {
  return safeRe((list) => list.map((s) => new RegExp(s, "i")), data, "buildCommands");
}

export function toolingRe(data) {
  return safeRe((list) => new RegExp(`\\b(${list.join("|")})\\b`, "i"), data, "toolingTerms");
}

// Files of the harness itself. Only the learner changes them (by hand, with "!" or install.mjs),
// otherwise the AI could switch off its own guard. Only the real harness files of this project:
// .claude/leerharnas-backup/ or a "leerharnas" folder elsewhere are not (setup review 3.6).
export function isHarnessPath(r) {
  // Both hosts' harness files (opencode plan), whichever host runs: a folder can have both installed.
  return r !== null && (/^\.claude\/(hooks\/|core\/|skills\/(diary|update-dashboard)\/|agents\/demotie-analist\.md$|settings(\.local)?\.json$|leerharnas[^/]*\.(md|json)$)/i.test(r)
    // Every plugin and custom tool, not only the harness's own: opencode runs them as code at its next start, with
    // the same hooks as the harness, so a plugin the AI wrote could allow what the guard denies. It is opencode's
    // equivalent of the hooks in .claude/settings.json, which are closed as a whole.
    || /^\.opencode\/(hooks\/|core\/|plugins?\/|tools?\/|skills\/(diary|update-dashboard)\/|agents\/demotie-analist\.md$|opencode\.jsonc?$|leerharnas[^/]*\.(md|json)$)/i.test(r)
    || /^opencode\.jsonc?$/i.test(r));
}

// Reading the record also sets the language of all messages (settings.language).
export function loadSkills() {
  const data = JSON.parse(fs.readFileSync(SKILLS_FILE, "utf8"));
  setLanguage(settingsOf(data).language);
  return data;
}

export function saveSkills(data) {
  data.updated = today();
  // Reviews are only for L4: an older schedule on a lower level disappears (setup review S2).
  for (const s of data.skills ?? []) if (s.nextReview && !REVIEWED.has(s.level)) s.nextReview = null;
  fs.writeFileSync(SKILLS_FILE, JSON.stringify(data, null, 2) + "\n");
  keepGraded(data);
}
// The setting for graded work, once more in the state folder: when skills.json cannot be read, the guard still knows
// which folders are graded (guard.mjs). Without the record no skill is known, so nothing is delegated then. When a record
// in another folder is gone as a whole, this project counts as graded: that is what such a record is for (#53).
const GRADED_COPY = path.join(STATE_DIR, "graded.json");
export function keepGraded(data) {
  try {
    const text = JSON.stringify(data?.settings?.graded ?? null) + "\n";
    if (!fs.existsSync(GRADED_COPY) ? text === "null\n" : fs.readFileSync(GRADED_COPY, "utf8") === text) return;
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(GRADED_COPY, text);
  } catch { /* never break a hook */ }
}
export function keptGraded() {
  try { const g = JSON.parse(fs.readFileSync(GRADED_COPY, "utf8")); return g ? { ...g, aiLevel: String(g.aiLevel) === "0" ? 0 : 1 } : null; }
  catch { return LEARN_ELSEWHERE ? { paths: [ROOT], aiLevel: 1 } : null; }
}

export function findSkill(data, id) {
  return data.skills.find((s) => s.id.toLowerCase() === String(id).toLowerCase());
}

// Microskills: entries with "parent". They have their own level, keywords and reviews,
// but no paths: the guard keeps using the parent's level for files.
export const isMicro = (s) => Boolean(s?.parent);
// The family of a skill: the id of the parent skill.
export const familyOf = (s) => (s ? (s.parent ?? s.id) : null);
export const microsOf = (data, parentId) => data.skills.filter((s) => s.parent === parentId);
export const familyIds = (data, id) => [id, ...microsOf(data, id).map((m) => m.id)];

// A skill whose free texts stay out of the dashboard export (the security skills: an explanation can
// say where an employer's code is vulnerable). Its microskills inherit it.
export const isSensitive = (data, id) => {
  const s = id ? findSkill(data, id) : null;
  return Boolean(s?.sensitive || (s?.parent && findSkill(data, s.parent)?.sensitive));
};

// ---------- The security analyser (research §2.13) ----------
// check.mjs passes these to a full `dotnet build` and to `dotnet test` when securityAnalyzer is on: every
// security rule of the analyzers that come with the .NET SDK, as warnings, also in a project that treats
// warnings as errors. No network, and no change to the project's files.
export const SECURITY_ANALYZER_ARGS = ["-p:EnableNETAnalyzers=true", "-p:AnalysisModeSecurity=All", "-p:CodeAnalysisTreatWarningsAsErrors=false"];
// The rules of the Security category: CA2100, CA2109, CA2119, CA2153, CA2300-CA2362 (deserialization),
// CA3001-CA3147 (injection, XML) and CA5350-CA5405 (cryptography, certificates, tokens).
export const SECURITY_RULE = /^CA(2100|2109|2119|2153|23\d\d|3\d{3}|5[34]\d\d)$/;
// The security warnings in the output of dotnet: [{ file, line, rule, message }], once per place and rule.
// MSBuild prints a warning as "<file>(<line>,<col>): warning CA2100: <message> [<project>]", often twice.
export function securityWarnings(out) {
  const seen = new Set();
  const list = [];
  for (const raw of String(out ?? "").split(/\r?\n/)) {
    const m = raw.match(/^\s*(.+?)\((\d+),\d+(?:,\d+,\d+)?\):\s+warning\s+(CA\d{4}):\s+(.*?)(?:\s+\[[^\]]+\])?\s*$/);
    if (!m || !SECURITY_RULE.test(m[3])) continue;
    const key = `${m[1]}|${m[2]}|${m[3]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ file: m[1].trim(), line: Number(m[2]), rule: m[3], message: m[4].trim() });
  }
  return list;
}

// ---- Spaced reviews: Fibonacci intervals (1, 2, 3, 5, 8, 13, 21, 34, ...) ----
export function fib(i) {
  let a = 1, b = 2;
  for (let k = 0; k < i; k++) [a, b] = [b, a + b];
  return a;
}

// Next review date for interval index i, pulled forward so that a review before the exam remains.
export function reviewDate(data, i) {
  let days = fib(Math.max(0, i));
  const exam = data.settings?.examDate;
  if (exam) {
    const left = dayDiff(today(), exam);
    if (left > 1) days = Math.min(days, Math.max(1, left - 3));
  }
  return today(days);
}

// Called after `set`: L3/L4 get a review schedule, lower levels none.
export function scheduleOnLevel(data, s) {
  if (REVIEWED.has(s.level)) {
    s.intervalIndex = 0;
    s.failStreak = 0;
    s.nextReview = reviewDate(data, 0);
  } else {
    s.nextReview = null;
    s.intervalIndex = 0;
    s.failStreak = 0;
  }
}

// pass: one step up · shaky: same interval · fail: two steps back. Returns advice text or null.
export function scheduleOnReview(data, s, result) {
  let i = s.intervalIndex ?? 0;
  if (result === "pass") { i += 1; s.failStreak = 0; }
  else if (result === "shaky") { s.failStreak = 0; }
  else { i = Math.max(0, i - 2); s.failStreak = (s.failStreak ?? 0) + 1; }
  s.intervalIndex = i;
  s.nextReview = reviewDate(data, i);
  if (result === "fail" && s.failStreak >= 2) {
    const lower = LEVELS[Math.max(0, LEVELS.indexOf(s.level) - 1)];
    return t("review.twoFails", { cmd: `node ${cliPath()} set ${s.id} ${lower} "${t("note.twoReviewFails")}"` });
  }
  return null;
}

export const isReviewDue = (s, day = today()) => Boolean(s && s.kind !== "zone" && REVIEWED.has(s.level) && s.nextReview && s.nextReview <= day);
export const dueReviews = (data, day = today()) => data.skills.filter((s) => isReviewDue(s, day));

// Glob -> RegExp. Supports **, *, ?. Case-insensitive (Windows).
export function globToRegex(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      i++;
      if (glob[i + 1] === "/") { i++; re += "(?:.*/)?"; } else re += ".*";
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp("^" + re + "$", "i");
}

// The real path: links, junctions and Windows short (8.3) names resolved, for the part that exists (security
// review V7: `C:/Temp/jj` as a junction to the exercise, or `PIETHA~1.IO/...`, named a protected file by another
// name). The part that does not exist yet is kept as it is.
export function realPath(p) {
  const start = path.resolve(String(p));
  let cur = start;
  const rest = [];
  for (let i = 0; i < 64; i++) {
    try { const r = fs.realpathSync.native(cur); return rest.length ? path.join(r, ...rest.reverse()) : r; } catch { /* go up */ }
    const parent = path.dirname(cur);
    if (parent === cur) return start;
    rest.push(path.basename(cur));
    cur = parent;
  }
  return start;
}
let rootReal = null;
const ROOT_REAL = () => (rootReal ??= realPath(ROOT));

// Project-relative path with forward slashes, or null if outside the project. A path outside the project that
// really is inside it (through a link or a short name) counts as inside (V7).
export function rel(p) {
  if (!p) return null;
  let s = String(p);
  const m = s.match(/^\/([a-zA-Z])\/(.*)$/); // Git Bash style /c/path/to/...
  if (m) s = `${m[1]}:/${m[2]}`;
  const abs = path.resolve(ROOT, s);
  let r = path.relative(ROOT, abs);
  if (r.startsWith("..") || path.isAbsolute(r)) {
    r = path.relative(ROOT_REAL(), realPath(abs));
    if (r.startsWith("..") || path.isAbsolute(r)) return null;
  }
  return r.split(path.sep).join("/");
}

// Most specific skill for a project path: highest priority, then longest pattern.
export function skillForPath(data, p) {
  const r = rel(p);
  if (r === null) return null;
  let best = null;
  for (const s of data.skills) {
    for (const pat of s.paths ?? []) {
      if (!globToRegex(pat).test(r)) continue;
      const score = [s.priority ?? 0, pat.length];
      if (!best || score[0] > best.score[0] || (score[0] === best.score[0] && score[1] > best.score[1])) {
        best = { skill: s, score };
      }
    }
  }
  return best ? best.skill : null;
}

// { inProject, level, skill } for a path. Unmapped project files get settings.defaultLevel.
// The level is the effective one (see effectiveLevel): a skill whose placement is still open
// counts as L2, an L4 skill whose review is due counts as L3.
export function levelForPath(data, p) {
  if (rel(p) === null) return { inProject: false, level: null, skill: null };
  const skill = skillForPath(data, p);
  return { inProject: true, level: skill ? effectiveLevel(data, skill) : settingsOf(data).defaultLevel, skill };
}

// ---- The record, also when it lives in another folder (learningDir, #53) ----
const inside = (dir, abs) => { const r = path.relative(dir, abs); return !r.startsWith("..") && !path.isAbsolute(r); };
// The skill record or the state, in this project's .learning/ or in the record of learningDir.
export function isRecordFile(p, cwd = ROOT) {
  if (!p) return false;
  const r = rel(path.resolve(cwd, String(p).replace(/^\/([a-zA-Z])\//, "$1:/")));
  if (r !== null && (/^\.learning\/skills\.json$/i.test(r) || /^\.learning\/state(\/|$)/i.test(r))) return true;
  let abs = path.resolve(absPath(p, cwd));
  let learn = LEARN;
  if (!inside(learn, abs)) {
    // The record reached through a link or a short name (V7).
    abs = realPath(abs); learn = realPath(LEARN);
    if (!inside(learn, abs)) return false;
  }
  const inLearn = path.relative(learn, abs).split(path.sep).join("/");
  return /^skills\.json$/i.test(inLearn) || /^state(\/|$)/i.test(inLearn);
}

// ---- Whole folders of the harness and the record (security review of 13 Nov, V3) ----
// A write with one of these folders as its target (rm -rf .claude/hooks or .claude/core, mv .learning x, cp -r … .claude) reaches
// every file inside: the guard treats the folder like its files.
const PROTECTED_DIRS = new Set([".claude", ".claude/hooks", ".claude/core", ".claude/skills", ".claude/skills/diary",
  ".claude/skills/update-dashboard", ".claude/agents", ".learning", ".learning/state",
  ".opencode", ".opencode/hooks", ".opencode/core", ".opencode/plugins", ".opencode/plugins/leerharnas", ".opencode/skills", ".opencode/skills/diary",
  ".opencode/skills/update-dashboard", ".opencode/agents"]);
const sameDir = (a, b) => path.relative(path.resolve(a), path.resolve(b)) === "";
export function protectedDirOf(p) {
  if (!p) return null;
  const abs = path.resolve(String(p));
  const r = rel(abs);
  if (r !== null && PROTECTED_DIRS.has(r.replace(/\/+$/, "").toLowerCase())) return r.startsWith(".learning") ? "record" : "harness";
  if (sameDir(LEARN, abs) || sameDir(path.join(LEARN, "state"), abs)) return "record";
  return null;
}
// A folder that holds the harness or the record (the project itself, or a folder above it): deleting or moving it
// takes them along. "harness", "record" or null.
export function holdsProtected(p) {
  if (!p) return null;
  const abs = path.resolve(String(p));
  const holds = (t) => { const r = path.relative(abs, t); return r === "" || (!r.startsWith("..") && !path.isAbsolute(r)); };
  if (holds(path.join(ROOT, ".claude", "hooks")) || holds(path.join(ROOT, ".opencode", "hooks"))) return "harness";
  if (holds(LEARN)) return "record";
  return null;
}

// The user-level files of the harness (security review V5): the gate for graded work and its config in
// ~/.claude/leerharnas/ (install.mjs --user-guard), and ~/.claude/settings(.local).json that registers it (one
// "disableAllHooks" there switches every project hook off). Also ~/.claude or the home folder as a whole, when
// deleted or moved (`gone`).
export function isUserHarnessPath(p, { gone = false } = {}) {
  if (!p) return false;
  if (!gone && path.resolve(String(p)) !== realPath(p) && isUserHarnessPath(realPath(p))) return true;
  const abs = path.resolve(String(p));
  const claude = path.join(os.homedir(), ".claude");
  const under = (dir) => { const r = path.relative(dir, abs); return r === "" || (!r.startsWith("..") && !path.isAbsolute(r)); };
  if (under(path.join(claude, "leerharnas"))) return true;
  if (["settings.json", "settings.local.json"].some((f) => sameDir(path.join(claude, f), abs))) return true;
  if (gone) { const r = path.relative(abs, path.join(claude, "leerharnas")); return r === "" || (!r.startsWith("..") && !path.isAbsolute(r)); }
  return false;
}

// ---- Graded work (setup of 13 Nov, #49, #50, #54) ----
// OER art. 7.11, AI level 1: GenAI as an aid ("to generate ideas or bring structure"), never as the maker of
// the work. settings.graded = { paths, aiLevel, maxRung, logDir, teacher, planFiles, approvals }:
// - paths: absolute paths or globs; a relative one is relative to this project. A path without * or ? is a
//   folder (or file) with everything under it. The guard tests them always, also outside this project (#54).
// - aiLevel 1 (default): the hint ladder up to maxRung (default and at most 4, never a worked solution).
//   aiLevel 0: no help on this work at all.
// - logDir: where the AI-use log goes (#50). Default: <the assignment>/ai-verantwoording (en: ai-use).
// - teacher: the GitHub user name of the teacher (gray zone of 24 Dec 2026). When set, only an approval of this
//   teacher counts for Delegate (core/delegate.mjs).
// - planFiles: the planning files the student points out (paths or globs, relative to this project): with the rule
//   graded.order.planning Claude may write there.
// - approvals: another path for the approvals file of Delegate (default: goedkeuringen.json in logDir).
// - keys: the name of each path in the events and the parts of the work ("graded:makerlab"), given when the path was added.
//   Two assignments can have the same folder name, and a name is never given twice.
// With more than one assignment, the one this project is in comes first: its name and log count, and so do its approvals.
// One path can also cover several projects (a folder with the repos of a year): then each project is an assignment of its own.
// Claude writes nothing in these paths, at no level, except the gray zone of the settings page (core/grayzone.mjs) and
// Delegate (core/delegate.mjs). Only the hooks write the log.

// An absolute path with forward slashes, as a shell sees it: ~ and $HOME are the home folder, and on
// Windows /c/... is C:/...
export function absPath(p, base = ROOT) {
  let s = String(p ?? "").trim();
  if (process.platform === "win32") {
    const m = s.match(/^\/([a-zA-Z])(\/.*)?$/);
    if (m) s = `${m[1]}:${m[2] ?? "/"}`;
  }
  s = s.replace(/^~(?=$|[\\/])/, os.homedir()).replace(/^\$(HOME|env:USERPROFILE)(?=$|[\\/])/i, os.homedir());
  return path.resolve(base, s).split(path.sep).join("/");
}

const GLOB_CHAR = /[*?]/;
// The folder part of a pattern: everything before the first segment with * or ?.
const baseOf = (pattern) => {
  const parts = pattern.split("/");
  const i = parts.findIndex((x) => GLOB_CHAR.test(x));
  return i === -1 ? pattern : parts.slice(0, i).join("/") || "/";
};

// A path of the setting as it is compared: absolute, with forward slashes and no slash at the end.
export const gradedPath = (x) => absPath(x).replace(/(.)\/+$/, "$1");
// What a path of the setting matches: the folder with everything under it, or the glob. Also by its real path, when the
// setting names it by a link or a short 8.3 name (security review V7: a short home folder in the setting, the long one
// behind a junction).
function matchersOf(p) {
  if (GLOB_CHAR.test(p)) return [globToRegex(p)];
  const real = realPath(p).split(path.sep).join("/");
  return [...new Set([p, real])].map((x) => new RegExp(`^${escapeRe(x)}(?:/.*)?$`, "i"));
}

// The names of the paths: the ones that were given when they were added (keys), and for the others the folder name, with a
// number when it is taken. Also the names of paths that were removed stay taken.
export function gradedKeys(paths, known = {}) {
  const keys = { ...(known && typeof known === "object" ? known : {}) };
  for (const p of paths) {
    if (typeof keys[p] === "string" && keys[p]) continue;
    const name = slug(baseOf(gradedPath(p)).split("/").pop()), taken = new Set(Object.values(keys));
    let key = name;
    for (let n = 2; taken.has(key); n++) key = `${name}-${n}`;
    keys[p] = key;
  }
  return keys;
}
const lastPart = (p) => p.split("/").pop();
const samePath = (a, b) => a.toLowerCase() === b.toLowerCase();
// The project a folder belongs to, when it lies inside this path: its repo, or without any repo the folder itself. null:
// the path is the project (also when the harness is in a folder of that repo).
function projectIn(base, dir) {
  if (!dir.toLowerCase().startsWith(`${base.toLowerCase()}/`)) return null;
  for (let d = dir; d.length >= base.length; d = d.slice(0, d.lastIndexOf("/"))) {
    if (fs.existsSync(`${d}/.git`)) return samePath(d, base) ? null : d;
    if (samePath(d, base) || !d.includes("/")) break;
  }
  return dir;
}
// The graded setting, checked: null when it is off or has no paths. `list` has the assignments, the one of this project
// first: { path, base, key, name, logDir, res, project? }. logDir, bases[0] and paths[0] are those of the first one.
export function gradedOf(data, root = ROOT) {
  const g = settingsOf(data).graded;
  if (!g || typeof g !== "object" || Array.isArray(g)) return null;
  const typed = (Array.isArray(g.paths) ? g.paths : []).filter((x) => typeof x === "string" && x.trim());
  if (!typed.length) return null;
  const keys = gradedKeys(typed, g.keys);
  const list = typed.map((x) => { const p = gradedPath(x), base = baseOf(p); return { path: p, base, key: `graded:${keys[x]}`, name: lastPart(base), res: matchersOf(p) }; });
  // This project: the deepest path it is in.
  const at = [...new Set([absPath(root), realPath(root).split(path.sep).join("/")])];
  const fits = list.filter((x) => at.some((r) => x.res.some((re) => re.test(`${r}/__probe__`)))).sort((a, b) => b.base.length - a.base.length);
  const here = fits[0] ?? null;
  if (here) { list.splice(list.indexOf(here), 1); list.unshift(here); }
  const project = here ? at.map((r) => projectIn(here.base, r)).find(Boolean) ?? null : null;
  if (project) { here.key = `${here.key}/${slug(project.slice(here.base.length))}`; here.name = lastPart(project); here.project = project; }
  const logDir = typeof g.logDir === "string" && g.logDir.trim() ? gradedPath(g.logDir) : null;
  for (const x of list) x.logDir = logDir ?? `${x.base}/${t("graded.dirName")}`;
  const aiLevel = String(g.aiLevel) === "0" ? 0 : 1;
  const want = Number(g.maxRung);
  const maxRung = aiLevel === 0 ? 0 : g.maxRung != null && Number.isInteger(want) && want >= 0 && want <= 4 ? want : 4;
  const teacher = typeof g.teacher === "string" && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(g.teacher) ? g.teacher : null;
  const planFiles = (Array.isArray(g.planFiles) ? g.planFiles : []).filter((x) => typeof x === "string" && x.trim()).slice(0, 20).map((x) => gradedPath(x));
  const approvals = typeof g.approvals === "string" && g.approvals.trim() ? gradedPath(g.approvals) : null;
  const G = { list, paths: list.map((x) => x.path), bases: list.map((x) => x.base), here: Boolean(here), aiLevel, maxRung, logDir: list[0].logDir, teacher, planFiles, approvals };
  // The logs and the approvals are in it too, also when they are elsewhere: Claude may never approve a delegation itself.
  return { ...G, res: [...list.flatMap((x) => x.res), ...hooksOnly(G)] };
}
// The folders of the AI-use logs: where they are now, and where they were in the other language or before the setting
// named another folder. An old log is still a log.
export const LOG_DIRS = ["ai-verantwoording", "ai-use"];
const logDirsOf = (G) => [...new Set(G.list.flatMap((x) => [x.logDir, ...LOG_DIRS.map((d) => `${x.base}/${d}`)]))];
// What only the hooks and the student write: the AI-use logs (with the approvals of Delegate next to them), and the
// approvals file when the setting names another one.
const hooksOnly = (G) => logDirsOf(G).flatMap(matchersOf).concat(G.approvals ? matchersOf(G.approvals) : []);

// Is this file a planning file the student pointed out (settings.graded.planFiles)? Never the AI-use log.
export function isPlanFile(G, file, cwd = ROOT) {
  if (!G?.planFiles?.length || !file) return false;
  const a = absPath(file, cwd);
  const real = realPath(a).split(path.sep).join("/");
  if (hooksOnly(G).some((re) => re.test(a) || re.test(real))) return false;
  return G.planFiles.some((p) => (GLOB_CHAR.test(p) ? globToRegex(p).test(a) : samePath(a, p)));
}

// Only the AI-use log of graded work. The rules of graded work can be changed on the settings page (23 Dec 2026);
// with graded.no-write off Claude may write the work itself, but never the log (graded.ai-log is locked).
export function gradedLogOnly(G) {
  if (!G) return null;
  const dirs = logDirsOf(G);
  return { ...G, paths: dirs, bases: dirs, res: hooksOnly(G) };
}
// The setting with this assignment first: for a session elsewhere that is about another one than the first.
export function gradedFor(G, key) {
  const x = G?.list.find((y) => y.key === key);
  if (!x || x === G.list[0]) return G;
  const list = [x, ...G.list.filter((y) => y !== x)];
  return { ...G, list, paths: list.map((y) => y.path), bases: list.map((y) => y.base), logDir: x.logDir };
}
// The assignment a path is in: the deepest one, so a folder inside an assignment can be an assignment with its own approvals.
export function gradedAt(G, p, cwd = ROOT) {
  if (!G || !p) return null;
  const a = absPath(p, cwd), real = realPath(a).split(path.sep).join("/");
  return G.list.filter((x) => [a, `${a}/__probe__`, real, `${real}/__probe__`].some((s) => x.res.some((re) => re.test(s)))).sort((x, y) => y.base.length - x.base.length)[0] ?? null;
}

// Is p (relative to cwd) graded work, or the AI-use log? The record itself (learningDir, with the diary) is not.
export function isGradedPath(data, p, cwd = ROOT, G = gradedOf(data)) {
  if (!G || p === undefined || p === null || p === "") return false;
  const a = absPath(p, cwd);
  if (inside(LEARN, path.resolve(a))) return false;
  if (G.res.some((re) => re.test(a))) return true;
  // Graded work reached through a link, a junction or a short name (V7).
  const real = realPath(a).split(path.sep).join("/");
  return real !== a && !inside(LEARN, path.resolve(real)) && G.res.some((re) => re.test(real));
}
// A folder counts when something inside it would (C:/repo for the pattern C:/repo/**).
export const isGradedDir = (data, dir, cwd = ROOT, G = gradedOf(data)) => isGradedPath(data, `${absPath(dir, cwd)}/__probe__`, ROOT, G);

// Which graded folder does a text name? In a command or tool input: the full folder, and not another one that only starts
// the same ("C:/school/opdracht-oud" for "C:/school/opdracht"). In a prompt (names: true) also its last part, when that is at
// least 5 characters ("eindopdracht"). Returns the index in G.bases of the longest one, or -1.
function mentioned(G, text, names) {
  if (!G || !text) return -1;
  const home = os.homedir().split(path.sep).join("/").toLowerCase();
  let s = String(text).toLowerCase().replace(/\\+/g, "/").replace(/(^|[\s"'=(])~\//g, `$1${home}/`);
  if (process.platform === "win32") s = s.replace(/(^|[\s"'=(])\/([a-z])\//g, "$1$2:/");
  let best = -1;
  G.bases.forEach((b, i) => {
    const base = b.toLowerCase(), name = base.split("/").pop();
    const hit = (base.length > 3 && new RegExp(`${escapeRe(base)}(?![\\p{L}\\p{N}_-]|\\.[\\p{L}\\p{N}])`, "u").test(s))
      || (names && name.length >= 5 && new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(name)}($|[^\\p{L}\\p{N}])`, "u").test(s));
    if (hit && (best === -1 || base.length > G.bases[best].length)) best = i;
  });
  return best;
}
export const mentionsGraded = (G, text, { names = false } = {}) => mentioned(G, text, names) !== -1;
// The assignment a prompt or a working folder is about, or null.
export const gradedAbout = (G, { cwd = null, prompt = null, names = true } = {}) => (G && prompt ? G.list[mentioned(G, prompt, names)] : null) ?? (cwd ? gradedAt(G, `${absPath(cwd)}/__probe__`) : null) ?? null;

// Why a session is about graded work, or null: this project is graded work, the working folder is,
// or the prompt names a graded folder.
export function gradedWhy(data, { cwd = null, prompt = null } = {}, G = gradedOf(data)) {
  if (!G) return null;
  if (isGradedDir(data, ROOT, ROOT, G)) return "project";
  if (cwd && isGradedDir(data, cwd, ROOT, G)) return "cwd";
  if (prompt && mentionsGraded(G, prompt, { names: true })) return "prompt";
  return null;
}

// Keywords per skill: .learning/keywords.json plus the "keywords" field of the skill itself (microskills).
export function keywordMap(data) {
  let kw = {};
  try { kw = JSON.parse(fs.readFileSync(path.join(LEARN, "keywords.json"), "utf8")); } catch { /* optional */ }
  const out = {};
  for (const s of data.skills) out[s.id] = [...(kw[s.id] ?? []), ...(s.keywords ?? [])].map((k) => String(k).toLowerCase());
  return out;
}

// The keywords of each skill that occur in a (lower-case) text: Map skill id -> number of keywords (setup
// review of 14 Nov, #67). A keyword that only occurs inside a longer keyword of another skill does not count:
// "class diagram" is not also the "class " of classes, and "klassendiagram" is not also "klasse". On
// 14 Nov "class diagrammen" picked ood.klassen-properties over uml.klassendiagram on a tie.
export function keywordHits(text, kw) {
  const found = [];
  for (const [id, list] of Object.entries(kw ?? {})) {
    for (const k of new Set(list ?? [])) {
      if (!k) continue;
      const at = [];
      for (let i = text.indexOf(k); i !== -1; i = text.indexOf(k, i + 1)) at.push(i);
      if (at.length) found.push({ id, k, at });
    }
  }
  const inside = (a, i) => found.some((o) => o.id !== a.id && o.k.length > a.k.length &&
    o.at.some((j) => j <= i && i + a.k.length <= j + o.k.length));
  const hits = new Map();
  for (const a of found) if (a.at.some((i) => !inside(a, i))) hits.set(a.id, (hits.get(a.id) ?? 0) + 1);
  return hits;
}

export function loadOverrides() {
  try {
    const all = JSON.parse(fs.readFileSync(OVERRIDES_FILE, "utf8"));
    const now = Date.now();
    return all.filter((o) => Date.parse(o.until) > now);
  } catch {
    return [];
  }
}

export function addOverride(skillId, minutes, reason) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const list = loadOverrides();
  const o = { skill: skillId, reason, from: new Date().toISOString(), until: new Date(Date.now() + minutes * 60000).toISOString() };
  list.push(o);
  fs.writeFileSync(OVERRIDES_FILE, JSON.stringify(list, null, 2) + "\n");
  return o;
}

export function isOverrideActive(skillId) {
  return loadOverrides().some((o) => o.skill === skillId || o.skill === "*");
}

// ---- Since the last dashboard export ----
// export.mjs writes .learning/state/last-export.json each time it writes the dashboard data: the moment
// and three totals. The session start and /diary (`skill.mjs since-export`) compare them with now, so
// the learner sees when an update of the dashboard is worth it. Only totals: no texts, no paths.
// Without the file the session start says nothing; /diary asks (see dashboardAfterDiary).
export const LAST_EXPORT_FILE = path.join(STATE_DIR, "last-export.json");
const EXPORT_KEYS = ["tasks", "diarySessions", "levelChanges"];

// Counted the same way as the dashboard: every task event, every "## " session in a diary file,
// and every entry in the level history (placements and automatic changes included), except changes
// without a difference such as L3 -> L3 (setup review of 12 Nov, #45: the dashboard leaves them out).
export function exportTotals(data, events = readEvents()) {
  let diarySessions = 0;
  try {
    for (const f of fs.readdirSync(DIARY_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f))) {
      diarySessions += (fs.readFileSync(path.join(DIARY_DIR, f), "utf8").match(/^## /gm) ?? []).length;
    }
  } catch { /* no diary yet */ }
  return {
    tasks: events.filter((e) => e.type === "task").length,
    diarySessions,
    levelChanges: (data?.skills ?? []).reduce((n, s) => n + (Array.isArray(s.history) ? s.history.filter((h) => !(h?.from && h.from === h.to)).length : 0), 0),
  };
}

export function writeLastExport(totals, exportedAt = new Date().toISOString()) {
  const mark = { exportedAt, ...Object.fromEntries(EXPORT_KEYS.map((k) => [k, totals[k]])) };
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(LAST_EXPORT_FILE, JSON.stringify(mark, null, 2) + "\n");
  return mark;
}

// null without a (valid) file; otherwise what is new since then, never below zero.
export function sinceExport(data, events = readEvents()) {
  let mark;
  try { mark = JSON.parse(fs.readFileSync(LAST_EXPORT_FILE, "utf8")); } catch { return null; }
  if (!mark || typeof mark !== "object" || !EXPORT_KEYS.every((k) => Number.isFinite(mark[k]))) return null;
  const now = exportTotals(data, events);
  return { exportedAt: mark.exportedAt ?? null, ...Object.fromEntries(EXPORT_KEYS.map((k) => [k, Math.max(0, now[k] - mark[k])])) };
}

export const hasNewSinceExport = (s) => Boolean(s && EXPORT_KEYS.some((k) => s[k] > 0));

// One line, in the learner's language: "Sinds de laatste export (11-11 13:50): 3 taken, ...".
export function sinceExportLine(s) {
  const d = new Date(s.exportedAt ?? NaN);
  const pad = (n) => String(n).padStart(2, "0");
  const at = Number.isNaN(d.getTime()) ? "?"
    : `${language() === "en" ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : `${d.getDate()}-${d.getMonth() + 1}`} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return t("ss.since", {
    at,
    tasks: s.tasks === 1 ? t("ss.since.task") : t("ss.since.tasks", { n: s.tasks }),
    diary: s.diarySessions === 1 ? t("ss.since.diarySession") : t("ss.since.diarySessions", { n: s.diarySessions }),
    levels: s.levelChanges === 1 ? t("ss.since.levelChange") : t("ss.since.levelChanges", { n: s.levelChanges }),
  });
}

// ---- After /diary: update the dashboard now? (second setup review of 11 Nov, S8) ----
// /diary asks "Update the dashboard now?" when something is new since the last export, and also when
// there is no (valid) mark: then nobody knows, so it asks. Nothing new since the mark: no question.
// settings.dashboardRepo "off" (a learner without a dashboard): no question, no line, no warning.
export const DASHBOARD_OFF = "off";
export const dashboardOff = (data) => settingsOf(data).dashboardRepo === DASHBOARD_OFF;

export function dashboardAfterDiary(data, events = readEvents()) {
  if (dashboardOff(data)) return { off: true, since: null, ask: false };
  const since = sinceExport(data, events);
  return { off: false, since, ask: since === null || hasNewSinceExport(since) };
}

// The value of `setting dashboardRepo`: "off", or an absolute path to a clone that has
// harness/export.mjs. Returns { value } or { error, vars } (an i18n key for the CLI).
export function parseDashboardRepo(raw) {
  let v = String(raw ?? "").trim();
  if (/^off$/i.test(v)) return { value: DASHBOARD_OFF };
  if (!v || v.length > 400 || /[\r\n<>|"*?]/.test(v)) return { error: "cli.setting.usage" };
  // Git Bash writes C:\x as /c/x.
  if (process.platform === "win32") v = v.replace(/^\/([a-zA-Z])(?=\/|$)/, "$1:");
  if (!path.isAbsolute(v) || (process.platform === "win32" && !/^([a-zA-Z]:|\\\\)/.test(v))) return { error: "cli.setting.repoAbsolute", vars: { dir: v } };
  const dir = path.resolve(v);
  if (!fs.existsSync(path.join(dir, "harness", "export.mjs"))) return { error: "cli.setting.noRepo", vars: { dir } };
  return { value: dir };
}

// ---- Whose words are these? ----
// Reports from subagents, task notifications and system reminders reach the UserPromptSubmit
// hook as if they were prompts, and sit in the transcript as user entries. They are not the
// learner's words, so they must not unlock hint rungs, log tasks or count as an explanation.
const HARNESS_START = [
  ["agent-message", /^\s*(Another Claude session sent a message|<agent-message\b|\[Subagent hand-back\])/i],
  ["task-notification", /^\s*(<task-notification\b|\[SYSTEM NOTIFICATION\b)/i],
];
const HARNESS_BLOCKS = [
  /<system-reminder\b[^>]*>[\s\S]*?<\/system-reminder\b[^>]*>/gi,
  /\[SYSTEM NOTIFICATION - NOT USER INPUT\][\s\S]*?<\/task-notification\s*>/gi,
  /<task-notification\b[^>]*>[\s\S]*?<\/task-notification\s*>/gi,
  /<agent-message\b[^>]*>[\s\S]*?<\/agent-message\s*>/gi,
];

// The learner's own text in a prompt: { own, why }. own === null means the learner wrote none of it;
// why then says what it was. A prompt that starts like an agent report or notification is ignored
// as a whole; reminder blocks inside a real message are stripped and the rest is kept.
export function learnerText(text, originKind = null) {
  if (originKind && originKind !== "human") return { own: null, why: `origin:${originKind}` };
  const raw = String(text ?? "");
  for (const [why, re] of HARNESS_START) if (re.test(raw)) return { own: null, why };
  let s = raw;
  for (const re of HARNESS_BLOCKS) s = s.replace(re, " ");
  s = s.trim();
  return s ? { own: s, why: null } : { own: null, why: raw.trim() ? "harness-only" : "empty" };
}

// ---- Transcripts ----
// The text blocks of a transcript entry (tool calls and results left out).
export function entryText(e) {
  const c = e?.message?.content;
  if (typeof c === "string") return c;
  return Array.isArray(c) ? c.filter((p) => p.type === "text").map((p) => p.text).join("\n") : "";
}
const originOf = (e) => (typeof e?.origin === "string" ? e.origin : e?.origin?.kind ?? null);

// A transcript entry the learner typed: not a tool result, agent report, notification or reminder.
export function isLearnerEntry(e) {
  if (e?.type !== "user" || e.isMeta || e.promptSource === "system") return false;
  const c = e.message?.content;
  if (Array.isArray(c) && c.some((p) => p.type === "tool_result")) return false;
  return learnerText(entryText(e), originOf(e)).own !== null;
}

// The learner's own words in a transcript entry, or null.
export const learnerEntryText = (e) => (isLearnerEntry(e) ? learnerText(entryText(e), originOf(e)).own : null);

export function readTranscript(p) {
  try {
    return fs.readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}

// ---- Per-session state (hint ladder, active time, end-of-session) ----
const sessionFile = (sid) => path.join(STATE_DIR, `session-${String(sid).replace(/[^\w-]/g, "_")}.json`);

// startedAt is set at the learner's first prompt (touch), not when a file happens to be created.
const newSession = () => ({
  startedAt: null, lastActiveAt: null, activeMs: 0, activeSkill: null, folderSkill: null, folderSkillAt: null,
  // famRung (#34) and bareRung (#83) are not set here: an older session file without them counts all help (see taskRung).
  rung: 0, maxRung: 0, lastRungAt: null, lastRungActive: null, taskStartedAt: null, taskStartedActive: null,
  endRequested: false, nudged: false, lastTask: null, reviewHelp: [], explainWords: {}, conceptHelp: [], labelled: [], openTid: null, microOffers: [],
});

export const sessionExists = (sid) => fs.existsSync(sessionFile(sid));

export function loadSession(sid) {
  try { return { ...newSession(), ...JSON.parse(fs.readFileSync(sessionFile(sid), "utf8")) }; }
  catch { return newSession(); }
}

export function saveSession(sid, st) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(sessionFile(sid), JSON.stringify(st, null, 2) + "\n");
}

// The learner is active now (a prompt, or a "!" run of check/skill). Active time only grows by
// breaks of at most settings.idleMinutes: a meal or a long break does not count (setup review 3.5).
// The session hour, the minutes per task and the stuck timer all use active time.
export function touch(st, now = Date.now(), data = null) {
  const idle = Math.max(1, Number(settingsOf(data).idleMinutes) || DEFAULT_SETTINGS.idleMinutes) * 60000;
  if (!st.startedAt) st.startedAt = now;
  if (typeof st.activeMs !== "number") st.activeMs = 0; // older session file: active time starts now
  else if (st.lastActiveAt && now >= st.lastActiveAt && now - st.lastActiveAt <= idle) st.activeMs += now - st.lastActiveAt;
  st.lastActiveAt = now;
  if (!st.taskStartedAt) st.taskStartedAt = now;
  if (typeof st.taskStartedActive !== "number") st.taskStartedActive = st.activeMs;
  return st;
}

// Active minutes since a mark (a value of st.activeMs taken earlier).
export const activeMinutesSince = (st, mark) => Math.max(0, Math.round(((st.activeMs ?? 0) - (mark ?? st.activeMs ?? 0)) / 60000));

// The ladder and the task clock start again. Help about another concept belongs to one task too
// (conceptHelp, with the task id it reserved: openTid).
function resetLadder(st, now) {
  Object.assign(st, {
    rung: 0, maxRung: 0, famRung: 0, bareRung: 0, labelled: [], lastRungAt: null, lastRungActive: null, taskStartedAt: now, taskStartedActive: st.activeMs ?? 0,
    attempted: false, lastErrorSig: null, conceptHelp: [], openTid: null,
  });
  return st;
}

// A task was just logged: the ladder and the task clock start again (lastTaskAt: a "solved" in the
// chat right after a logged task is not a second task).
export function startTask(st, now = Date.now()) {
  resetLadder(st, now);
  st.lastTaskAt = now;
  return st;
}

// ---- The start of a task, and help in a review (setup review of 11 Nov 2026, S3) ----
// The harness knows when a task ends (check.mjs, done, chat). A task BEGINS at a deterministic signal
// of new work. Help in an optional review after a task ([review-trede N #id]) does not raise
// st.maxRung: it is kept in st.reviewHelp and only counts for the next task when that task is about
// the same concept.

// After a logged task (check, done or chat): it is the last task, review help is used up, and the
// next task starts with a fresh ladder.
export function taskLogged(st, task, now = Date.now()) {
  st.lastTask = { tid: task.tid, skill: task.skill, dir: task.dir ?? null, at: now };
  st.reviewHelp = [];
  return startTask(st, now);
}

// The rung of a task that is being logged: all help since the last task (st.maxRung), and the help
// from the review of the previous task when it was about this task's family: the same id, the parent,
// or a microskill of that parent (15c-1). Returns { rung, reviewRung }.
// familyRung (setup review of 12 Nov, #34): the same without help about a concept of ANOTHER family
// ([trede N #id]). The task keeps its full rung (honest); the levels (demotion, placement, and since the
// review of 24 Dec also promotion, #83) use the family rung, because the evidence belongs to the part it was
// about. What the help was about is decided here, when the task is logged: st.bareRung is the help without an id
// (it counts for this task), st.labelled the help with one. Before, "another family" was judged against the skill of
// the session at that moment, so a hint about dates while the session was on dates counted for the unit test that was
// logged later. An older session file has only st.famRung, or nothing: then all help counts.
export function taskRung(data, st, skillId) {
  const base = Number(st?.maxRung) || 0;
  const s = findSkill(data, skillId);
  const family = new Set(s ? familyIds(data, familyOf(s)) : [skillId]);
  const fromReview = (st?.reviewHelp ?? []).filter((r) => family.has(r.skill)).map((r) => Number(r.rung) || 0);
  const reviewRung = fromReview.length ? Math.max(...fromReview) : 0;
  const named = (Array.isArray(st?.labelled) ? st.labelled : []).filter((h) => family.has(h.skill)).map((h) => Number(h.rung) || 0);
  const own = typeof st?.bareRung === "number" ? Math.max(st.bareRung, ...named) : typeof st?.famRung === "number" ? st.famRung : base;
  const fam = Math.min(own, base);
  return { rung: Math.max(base, reviewRung), reviewRung, familyRung: Math.max(fam, reviewRung) };
}

// Is this concept id a skill of another family than the task's? Then help about it is not help with
// the task's own skill (#34). Unknown ids, zones and the task's own family: false.
export function isOtherFamily(data, conceptId, taskSkill) {
  const concept = data && conceptId ? findSkill(data, conceptId) : null;
  const task = data && taskSkill ? findSkill(data, taskSkill) : null;
  return Boolean(concept && concept.kind !== "zone" && task && familyOf(task) !== familyOf(concept));
}

// ---- Help per concept (setup review of 11 Nov 2026, afternoon, #26) ----
// [trede N #id]: help during a task about the concept `id`. The task keeps its rung (the caller logs the
// ordinary rung-mark); this only adds what the concept gets. The family logic of the review marker
// (S3): a concept of the task's own family (the same id, the parent or a microskill of it) is the
// task's own concept, and its rung already says it. A concept of another family gets an event
// concept-help, once per rung and task, with the id this task will be logged under (openTid). It is
// not a task of that concept. Without a valid id: nothing (the caller logged the ordinary rung).
// Returns the event, or null.
export function noteConceptHelp(data, st, conceptId, rung, { taskSkill = null, session = null } = {}) {
  const concept = data && conceptId ? findSkill(data, conceptId) : null;
  if (!concept || concept.kind === "zone") return null;
  const task = taskSkill ? findSkill(data, taskSkill) : null;
  if (task && familyOf(task) === familyOf(concept)) return null;
  st.conceptHelp = Array.isArray(st.conceptHelp) ? st.conceptHelp : [];
  const before = st.conceptHelp.filter((c) => c.skill === concept.id).reduce((a, c) => Math.max(a, Number(c.rung) || 0), 0);
  if (rung <= before) return null;
  st.openTid = st.openTid || newTaskId();
  st.conceptHelp.push({ skill: concept.id, rung, at: Date.now() });
  const e = { type: "concept-help", skill: concept.id, rung, taskSkill: task?.id ?? taskSkill ?? null, taskTid: st.openTid, session };
  logEvent(e);
  return e;
}

// Help with an id that was about the skill of the session at that moment gets no concept-help then: it was no help
// about another concept. When the task is then logged for another skill (a hint about dates, and check.mjs logs the
// unit test), it was. Called right before a task is logged (#83).
export function settleHelp(data, st, skillId, { session = null } = {}) {
  for (const h of Array.isArray(st?.labelled) ? st.labelled : []) {
    if (isOtherFamily(data, h.skill, skillId)) noteConceptHelp(data, st, h.skill, Number(h.rung) || 0, { taskSkill: skillId, session });
  }
}

// For `status`: help about a skill given during tasks of another family, since its last level change.
// Shown only: since the review of 24 Dec it counts as evidence through task.uses (#84).
export function conceptHelpOf(data, s, events = readEvents()) {
  const since = lastLevelChange(s, events);
  const ids = new Set(familyIds(data, s.id));
  const list = events.filter((e) => e.type === "concept-help" && ids.has(e.skill) && (!since || String(e.at) > since));
  // A task that needed rung 1 and then rung 2 about the same concept counts once.
  return list.length ? { n: new Set(list.map((e) => e.taskTid ?? e.at)).size, max: Math.max(...list.map((e) => Number(e.rung) || 0)) } : null;
}

const sameFolder = (a, b) => a === b || a.startsWith(b + "/") || b.startsWith(a + "/");
const SKIP_DIR = /^(bin|obj|\.vs|\.idea|\.git|\.claude|\.opencode|\.learning|node_modules)$/i;

// Code files (settings.codeExtensions) changed after `since` (ms), without bin/obj. Relative paths.
export function changedCodeFiles(data, since, { under = "", limit = 50 } = {}) {
  const codeFile = codeExtRe(data);
  const out = [];
  let budget = 4000;
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (budget-- <= 0 || out.length >= limit) return;
      const f = (dir ? dir + "/" : "") + e.name;
      if (e.isDirectory()) { if (!SKIP_DIR.test(e.name)) walk(f); continue; }
      if (!codeFile.test(e.name)) continue;
      try { if (fs.statSync(path.join(ROOT, f)).mtimeMs > since) out.push(f); } catch { /* skip */ }
    }
  };
  walk(under);
  return out;
}

// ---- Work in graded folders between and during sessions (review of 13 Nov, night, #57) ----
// Files in the graded folders changed after `since` (ms): every kind of file, not only code (a class
// diagram is Markdown), without build output, IDE folders, git, the harness and the AI-use log.
// Absolute paths with forward slashes, newest first.
const GRADED_SKIP = /^(bin|obj|\.vs|\.idea|\.vscode|\.git|\.claude|\.opencode|\.learning|node_modules|TestResults)$/i;
export function gradedChangedFiles(G, since, { limit = 20, first = false } = {}) {
  if (!G) return [];
  const out = [];
  let budget = 6000;
  const log = path.resolve(G.logDir);
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (budget-- <= 0) return;
      const f = path.join(dir, e.name);
      if (e.isDirectory()) { if (!GRADED_SKIP.test(e.name) && path.resolve(f) !== log) walk(f); continue; }
      if (!e.isFile() || /^(CLAUDE\.md|\.gitignore|\.DS_Store)$/i.test(e.name)) continue;
      try { const m = fs.statSync(f).mtimeMs; if (m > since) out.push({ file: f.split(path.sep).join("/"), mtime: m }); } catch { /* skip */ }
    }
  };
  // In an assignment only its own files, elsewhere those of every assignment, or of the one the session is about (`first`).
  for (const b of G.here || first ? G.bases.slice(0, 1) : G.bases) {
    try { if (fs.statSync(b).isDirectory()) walk(b); } catch { /* a base that does not exist yet */ }
  }
  return out.sort((a, b) => b.mtime - a.mtime).slice(0, limit);
}

// The skill a file shows by its content: a Mermaid diagram in Markdown. Only skills that exist in the record.
const CONTENT_SKILLS = [
  [/```mermaid[^\n]*\n(?:\s*%%[^\n]*\n)*\s*classDiagram\b/i, "uml.klassendiagram"],
  [/```mermaid[^\n]*\n(?:\s*%%[^\n]*\n)*\s*stateDiagram/i, "uml.toestandsdiagram"],
  [/```mermaid[^\n]*\n(?:\s*%%[^\n]*\n)*\s*sequenceDiagram\b/i, "uml.sequentiediagram"],
];
export function skillsForContent(data, file) {
  if (!/\.(md|markdown)$/i.test(file)) return [];
  let text = "";
  try { if (fs.statSync(file).size > 512 * 1024) return []; text = fs.readFileSync(file, "utf8"); } catch { return []; }
  return CONTENT_SKILLS.filter(([re, id]) => re.test(text) && findSkill(data, id)).map(([, id]) => findSkill(data, id));
}

// The skill of a (changed) file: its folder through `paths` first, then its content. { skill, by } or null.
export function skillForFile(data, file) {
  const s = skillForPath(data, file);
  if (s && s.kind !== "zone") return { skill: s, by: "paths" };
  const c = skillsForContent(data, file)[0];
  return c ? { skill: c, by: "content" } : null;
}

// The exercise folders of a skill: the folders in the project that match its paths.
export function exerciseDirs(skill) {
  const dirs = [];
  for (const pat of skill?.paths ?? []) {
    if (pat.startsWith("**")) continue;
    const literal = pat.split(/[*?]/)[0];
    const parent = literal.includes("/") ? literal.slice(0, literal.lastIndexOf("/")) : "";
    let entries = [];
    try { entries = fs.readdirSync(path.join(ROOT, parent), { withFileTypes: true }); } catch { continue; }
    const re = globToRegex(pat);
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const r = (parent ? parent + "/" : "") + e.name;
      if (re.test(r + "/x.cs")) dirs.push(r);
    }
  }
  return dirs;
}

// A deterministic signal that the learner started new work since the last logged task (15c-2), or
// null. Never a keyword: only another exercise folder with changed code (scanCode), check.mjs in
// another folder (dir), or the learner's own prompt with the FULL name of another exercise folder or
// a #id of another family (prompt). Without a last task there is nothing to compare with.
export function newWorkSignal(data, st, { dir = null, prompt = null, scanCode = false } = {}) {
  const last = st?.lastTask;
  if (!data || !last) return null;
  const lastFamily = familyOf(findSkill(data, last.skill)) ?? last.skill;
  const mappedFamily = (p) => { const s = skillForPath(data, p); return s && s.kind !== "zone" ? familyOf(s) : null; };
  // Another place than the last task: another folder when the task had one, else another family.
  const elsewhere = (folder) => (last.dir ? !sameFolder(folder, last.dir) : mappedFamily(path.join(ROOT, folder, "__probe__", "x.cs")) !== lastFamily);
  if (dir !== null && elsewhere(dir)) return "check-elsewhere";
  if (prompt) {
    const p = String(prompt).toLowerCase();
    for (const m of p.matchAll(/#([a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+)/g)) {
      const s = findSkill(data, m[1]);
      if (s && s.kind !== "zone" && familyOf(s) !== lastFamily) return "prompt-id";
    }
    for (const s of data.skills) {
      if (s.kind === "zone") continue;
      for (const d of exerciseDirs(s)) {
        const name = d.split("/").pop().toLowerCase();
        const re = new RegExp(`(^|[^a-z0-9-])${escapeRe(name)}($|[^a-z0-9-])`);
        if (re.test(p) && elsewhere(d)) return "prompt-exercise";
      }
    }
  }
  if (scanCode) {
    for (const f of changedCodeFiles(data, last.at)) {
      if (mappedFamily(path.join(ROOT, f)) === null) continue; // not an exercise folder (a zone, or unmapped)
      if (last.dir ? !sameFolder(f, last.dir) : mappedFamily(path.join(ROOT, f)) !== lastFamily) return "code-elsewhere";
    }
  }
  return null;
}

// New work begins (15c-3): the last task is closed for review help, and the ladder and the clock start
// again. Ordinary help given since the last task was for work that was not finished: it does not count
// for the new task, and is logged as help-dropped so it stays visible. Review help stays in
// st.reviewHelp: it still counts when the new task is about the same concept.
export function beginNewWork(st, reason, { session = null, now = Date.now() } = {}) {
  const dropped = Number(st.maxRung) || 0;
  // taskTid: the id a concept-help event reserved for this task, which now never gets logged (#26).
  if (dropped > 0) logEvent({ type: "help-dropped", skill: st.activeSkill ?? st.folderSkill ?? null, rung: dropped, after: st.lastTask?.tid ?? null,
    ...(st.openTid ? { taskTid: st.openTid } : {}), session });
  logEvent({ type: "task-start", reason, after: st.lastTask?.tid ?? null, session });
  st.lastTask = null;
  return resetLadder(st, now);
}

// ---- The learner's own words per open task (setup review of 11 Nov 2026, S1) ----
// prompt-gate keeps every own message since a task was logged; the explanation check judges them
// together, so an answer in three short messages counts as one. A message from before the task was
// logged never counts.
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
export function noteExplanationWords(st, text, openTids) {
  const out = {};
  const msg = String(text ?? "").slice(0, 2000);
  for (const tid of openTids) out[tid] = [...(st.explainWords?.[tid] ?? []), msg].slice(-8);
  st.explainWords = out;
  return st;
}
// The text to judge for one task: the kept messages plus the learner's current message (once).
export function explanationText(st, tid, current = "") {
  const list = [...(st?.explainWords?.[tid] ?? [])];
  if (norm(current) && !list.some((m) => norm(m) === norm(current))) list.push(String(current));
  return list.join("\n");
}

function sessionsOnDisk() {
  let files = [];
  try { files = fs.readdirSync(STATE_DIR).filter((f) => /^session-.*\.json$/.test(f)); } catch { return []; }
  return files.map((f) => {
    const sid = f.replace(/^session-|\.json$/g, "");
    try {
      const st = JSON.parse(fs.readFileSync(path.join(STATE_DIR, f), "utf8"));
      const seen = st.lastActiveAt ?? st.lastPromptAt ?? fs.statSync(path.join(STATE_DIR, f)).mtimeMs;
      return { sid, st, seen };
    } catch { return null; }
  }).filter(Boolean).sort((a, b) => b.seen - a.seen);
}

// The session a "!" command belongs to: "!" commands get no session id, and two sessions can be
// open in one project (setup review 3.6). Among the sessions where the learner was active in the
// last idleMinutes, prefer one that works on this family (activeSkill or folderSkill); otherwise
// the session where the learner was active most recently.
export function pickSession(family = null, data = null) {
  const all = sessionsOnDisk();
  if (!all.length) return null;
  const idle = Math.max(1, Number(settingsOf(data).idleMinutes) || DEFAULT_SETTINGS.idleMinutes) * 60000;
  const fam = family ? new Set(family) : null;
  const recent = all.filter((x) => Date.now() - x.seen <= idle);
  const match = fam ? recent.find((x) => fam.has(x.st.activeSkill) || fam.has(x.st.folderSkill)) : null;
  return (match ?? recent[0] ?? all[0]).sid;
}

// Kept for older callers: the session where the learner was active most recently.
export const latestSessionId = () => pickSession();

// One line that cannot be read (a half line after a crash or a full disk) must not hide all the other ones.
// The same file is read many times in one hook: it is parsed again only after it changed.
let eventsMemo = null;
export const eventsStamp = () => { try { const s = fs.statSync(EVENTS_FILE); return `${s.size}:${s.mtimeMs}`; } catch { return ""; } };
export function readEvents() {
  const key = eventsStamp();
  if (key && eventsMemo?.key === key) return [...eventsMemo.list];
  let text = "";
  try { text = fs.readFileSync(EVENTS_FILE, "utf8"); } catch { return []; }
  const out = [];
  for (const l of text.split("\n")) {
    if (!l.trim()) continue;
    try { const e = JSON.parse(l); if (e && typeof e === "object") out.push(e); } catch { /* skip this line */ }
  }
  eventsMemo = { key, list: out };
  return [...out];
}

// Returns whether the event was written. Logging must never break a hook. A half line at the end of the file is closed
// first, so it does not take the new event with it.
export function logEvent(event) {
  try {
    // A record in another folder that is gone (renamed, not mounted): do not make an empty one in its place.
    if (LEARN_ELSEWHERE && !fs.existsSync(LEARN)) return false;
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.appendFileSync(EVENTS_FILE, `${endsHalfway(EVENTS_FILE) ? "\n" : ""}${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`);
    return true;
  } catch { return false; }
}
// One hook at a time for a file that is read, changed and written again: two sessions can answer at the same moment. The
// lock is a file in the state folder. Without it after 3 seconds the work goes on: a lock must never stop a hook.
export function withLock(name, fn) {
  const file = path.join(STATE_DIR, `${name}.lock`), end = Date.now() + 3000;
  let fd = null;
  try { fs.mkdirSync(STATE_DIR, { recursive: true }); } catch { /* no record: no lock */ }
  while (fd === null) {
    try { fd = fs.openSync(file, "wx"); } catch (e) {
      if (e?.code !== "EEXIST" && e?.code !== "EPERM" && e?.code !== "EBUSY") break;
      // Left behind by a hook that was stopped.
      try { if (Date.now() - fs.statSync(file).mtimeMs > 10000) fs.rmSync(file, { force: true }); } catch { /* gone already */ }
      if (Date.now() > end) break;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15);
    }
  }
  try { return fn(); } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch { /* closed */ } try { fs.rmSync(file, { force: true }); } catch { /* the next one waits it out */ } }
  }
}
// Writes a file as a whole: nobody ever reads a half one. Windows refuses the rename while another program has the file
// open; then it is written directly.
export function writeWhole(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); }
  catch { try { fs.rmSync(tmp, { force: true }); } catch { /* not made */ } fs.writeFileSync(file, text); }
}
function endsHalfway(file) {
  let fd = null;
  try {
    const { size } = fs.statSync(file);
    if (!size) return false;
    fd = fs.openSync(file, "r");
    const last = Buffer.alloc(1);
    fs.readSync(fd, last, 0, 1, size - 1);
    return last[0] !== 10;
  } catch { return false; } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* closed */ } }
}

// The files Claude wrote in this session since its last task (guard.mjs, "claude-write"). From the events: the guard runs
// several times at once when Claude writes several files, and must not write the session file.
export function claudeWritesOf(st, session) {
  const since = Math.max(Number(st?.lastTaskAt) || 0, Number(st?.startedAt) || 0);
  return session ? readEvents().filter((e) => e.type === "claude-write" && e.session === session && Date.parse(e.at) >= since) : [];
}

// ---- Tasks ----
// A task event: { type:"task", tid, skill, success, maxRung, minutes, source, what }.
// It only counts once it is explained in the learner's own words (event "task-explained" with that tid).
// Older tasks without tid count as explained.
// A task is open for an explanation from the moment it is logged. It lapses (event "task-lapsed")
// at the end of the session or when the learner starts another exercise (setup review S1): a lapsed
// task does not count, is not "open" any more, and the dashboard shows it as skipped. `replay` may
// still explain it, with both keys. "task-retag" moves a task to a microskill (demotion analyst).
// A task the learner took back (void) is left out, unless `voided` asks for it: the export has to know its work too.
export function allTasks({ voided = false } = {}) {
  const tasks = [];
  const explained = new Map();
  const lapsed = new Map();
  const covered = new Map(); // tid -> the other skills an explanation covered (#84)
  const cover = (e) => { for (const id of Array.isArray(e.skills) ? e.skills : []) covered.set(e.tid, (covered.get(e.tid) ?? new Set()).add(id)); };
  for (const e of readEvents()) {
    if (e.type === "task") tasks.push({ ...e });
    else if (e.type === "task-void") {
      for (let i = tasks.length - 1; i >= 0; i--) {
        if (!tasks[i].void && (e.tid ? tasks[i].tid === e.tid : tasks[i].skill === e.skill)) { tasks[i].void = true; break; }
      }
    } else if (e.type === "task-explained") { explained.set(e.tid, e); cover(e); }
    else if (e.type === "use-explained") cover(e);
    else if (e.type === "task-lapsed") lapsed.set(e.tid, e);
    else if (e.type === "task-retag") {
      const task = tasks.find((x) => x.tid === e.tid);
      if (task && e.to) { task.retaggedFrom = task.retaggedFrom ?? task.skill; task.skill = e.to; }
    } else if (e.type === "task-correct") {
      // Correction by the learner (skill.mjs correct): only ever more help than logged, never less.
      const task = tasks.find((x) => x.tid === e.tid);
      if (task && Number(e.maxRung) > (task.maxRung ?? 0)) {
        task.maxRung = Number(e.maxRung);
        if (task.maxRung >= 5) task.success = false;
        task.corrected = true;
        // Nobody knows what the extra help was about: it counts for the family too (#34), and for every skill in it (#84).
        delete task.familyRung;
        if (Array.isArray(task.uses)) task.uses = task.uses.map((u) => ({ ...u, rung: Math.max(Number(u.rung) || 0, task.maxRung) }));
      }
    }
  }
  return tasks.filter((t) => voided || !t.void).map((t) => {
    const ex = t.tid ? explained.get(t.tid) : null;
    const isExplained = !t.tid || Boolean(ex);
    const lp = !isExplained ? lapsed.get(t.tid) : null;
    const uses = Array.isArray(t.uses) && t.uses.length ? { uses: t.uses.map((u) => ({ ...u, explained: covered.get(t.tid)?.has(u.skill) ?? false })) } : {};
    return { ...t, ...uses, explained: isExplained, explainedBy: ex?.source ?? null, lapsed: Boolean(lp), lapseReason: lp?.reason ?? null };
  });
}

export const pendingTasks = () => allTasks().filter((t) => !t.explained && !t.lapsed);

// Two separate words (setup review of 14 Nov, #63): "solved" is rung 0-2 on every level, "independent" is
// rung 0 only. A task on L3 with a Socratic question (rung 1) is solved, but not independently, so it does not
// count towards L4; the harness shows both numbers, so "L3 Independent" with "solved 3/3" no longer hides help.
export const isSolved = (x) => Boolean(x) && Boolean(x.success) && (x.maxRung ?? 0) <= 2;
export const isIndependent = (x) => Boolean(x) && Boolean(x.success) && (x.maxRung ?? 0) === 0;
// The i18n key of the honest verdict on a freshly logged task (#27, #63): independent only at rung 0.
export const verdictKey = (x) => (!x.success ? "pg.verdict.fail" : (x.maxRung ?? 0) === 0 ? "pg.verdict.solo"
  : isSolved(x) ? "pg.verdict.ok" : "pg.verdict.help");

// The rung that counts for the task's own family (#34), and "solved" by that rung (rung <= 2). A task
// that failed only because of a worked example about another concept (rung 5 with #id) is solved here.
export const familyRungOf = (x) => Number(x?.familyRung ?? x?.maxRung ?? 0) || 0;
export const solvedInFamily = (x) => Boolean(x) && (x.success || x.familyRung != null) && familyRungOf(x) <= 2;
// The same for "at most one hint" and "without a hint", as the promotion rules ask it (#83).
const withRung = (x, max) => Boolean(x) && (x.success || x.familyRung != null) && familyRungOf(x) <= max;

// ---- A task counts for every skill in it (review of 24 Dec, #84) ----
// task.uses = [{ skill, rung, by, level }]: the skills a task used besides its own (code-skills.mjs, taskUses), with the
// help about that skill in this task. A use is evidence for its skill when the explanation covered it:
//   - Claude names it in the marker, [uitleg-ok <tid> #id], and the harness saw the skill in the task (two keys);
//   - or it was the concept of the highest hint, because the explanation after help is about that concept (#28).
// Help at rung 3 or higher about it always counts, as "not solved". A use never lowers a level by itself (automatic
// demotion still looks at a skill's own tasks): that a skill occurs in a task is weaker evidence than a task about it.
function useOf(x, ids, assumed) {
  const mine = (x.uses ?? []).filter((u) => ids.has(u.skill));
  if (!mine.length) return null;
  const top = mine.reduce((a, u) => ((Number(u.rung) || 0) > (Number(a.rung) || 0) ? u : a));
  const rung = Number(top.rung) || 0;
  if (rung < 3 && !assumed && !mine.some((u) => u.explained)) return null;
  const { familyRung, reviewRung, uses, ...rest } = x;
  return { ...rest, skill: top.skill, maxRung: rung, success: rung < 5, level: top.level ?? null, usedIn: x.skill };
}
// The evidence for a family: its own explained tasks, and the explained tasks of other skills that used it.
export function evidenceTasks(ids, { assume = [] } = {}) {
  const extra = new Set(assume);
  const out = [];
  for (const x of allTasks()) {
    if (x.lapsed || !(x.explained || extra.has(x.tid))) continue;
    const y = ids.has(x.skill) ? x : useOf(x, ids, extra.has(x.tid));
    if (y) out.push(y);
  }
  return out;
}
// The explained tasks of this skill that were done without any help about it (#83): also a task about something else that
// used it (#84).
export const soloTasks = (ids) => evidenceTasks(new Set(ids)).filter((x) => withRung(x, 0));
// The concept of the highest hint, when it is another skill than the task's own: the explanation is about it (#28),
// so an approved explanation covers it too.
export const hintConcepts = (task) => (Number(task?.maxRung) > familyRungOf(task)
  ? (task.uses ?? []).filter((u) => u.by === "hint" && Number(u.rung) === Number(task.maxRung)).map((u) => u.skill) : []);

// ---- Which work a task belongs to (#85, #86) ----
// task.work: "exercises" (every exercise folder together), "graded:<name>", "pbi:<repo>/<number>", "design:<repo>/<name>",
// "own:<repo>/<name>", or "repo:<repo>" when the harness did not know more than the project (work.mjs). Older tasks have
// none: an exercise folder or a session about graded work says it; otherwise it is unknown and says nothing about transfer.
export const EXERCISES = "exercises";
export const slug = (s) => String(s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "x";
// An exercise folder is a numbered one: "ood-opdrachten-01/09-*/**", "oefeningen/01-*/**", "week 3/**". A folder of real
// work can have a path of a skill too ("Webshop.Tests/**"), so a path alone does not make it an exercise.
const EXERCISE_SEGMENT = /^(?:(?:week|les|lesson|opdracht|assignment|oefening|exercise|lab|hoofdstuk|chapter|deel|part)[-_ ]?)?\d{1,3}(?:[-_ ]|\*|$)/i;
export const isExercisePattern = (p) => typeof p === "string" && !p.startsWith("**") && p.split("/").some((x) => EXERCISE_SEGMENT.test(x));
export const isExerciseDir = (data, dir) => Boolean(dir) && data.skills.some((s) => s.kind !== "zone" && (s.paths ?? []).some((p) => isExercisePattern(p) && globToRegex(p).test(`${dir}/x.cs`)));
// The name of the assignment of this project, or of the one a path is in.
export const gradedKey = (G, p = null) => (G ? ((p === null ? null : gradedAt(G, p)) ?? G.list[0]).key : "graded");
export function workKeyOf(data, x, gradedSessions, G = gradedOf(data)) {
  if (typeof x?.work === "string" && x.work) return x.work;
  // A session in the graded project itself: every task is about it, also in a folder with a path of a skill.
  const why = x?.session ? gradedSessions.get(x.session) : undefined;
  if (why === "project") return gradedKey(G);
  if (isExerciseDir(data, x?.dir)) return EXERCISES;
  return why !== undefined ? gradedKey(G) : null;
}
export const gradedSessionsOf = (events) => new Map(events.filter((e) => e.type === "graded-session").map((e) => [e.session, e.why ?? "tool"]));
// The different kinds of work these keys are (#85). "repo:<repo>" is the project without a known piece of work, so next
// to a known piece of work from the same repo it is not a second one.
export const repoOf = (key) => { const m = String(key).match(/^(?:repo|graded|pbi|design|own):([^/]+)/); return m ? m[1] : null; };
export function distinctWorks(keys) {
  const set = new Set([...keys].filter(Boolean));
  for (const k of [...set]) if (k.startsWith("repo:") && [...set].some((o) => o !== k && repoOf(o) === repoOf(k))) set.delete(k);
  // An older task only knows the path of the assignment, not which project inside it.
  for (const k of [...set]) if (k.startsWith("graded:") && [...set].some((o) => o.startsWith(`${k}/`))) set.delete(k);
  return set;
}
// The situations these tasks were in (transfer, #89): [{ work, part }]. A situation is another part of the same work, or
// another kind of work. The harness reads it from the tasks, so nobody has to do a separate exercise for it. All exercises
// together are one situation: they are too much alike. A task without a part (part: null) only says which work it was for,
// so next to a task of that work with a part it is no second situation.
export function situationsOf(tasks) {
  const parts = new Map(), keyOf = (x) => `${x.work}#${slug(x.part)}`;
  for (const x of tasks) if (x.work && x.part && x.work !== EXERCISES && !parts.has(keyOf(x))) parts.set(keyOf(x), { work: x.work, part: x.part });
  const divided = new Set([...parts.values()].map((p) => p.work));
  return [...parts.values(), ...[...distinctWorks(tasks.map((x) => x.work))].filter((w) => !divided.has(w)).map((work) => ({ work, part: null }))];
}

// Let open tasks lapse. keep(task) says which ones stay open. Returns the lapsed tasks.
export function lapseTasks(reason, keep = () => false, session = null) {
  const out = [];
  for (const task of pendingTasks()) {
    if (keep(task)) continue;
    logEvent({ type: "task-lapsed", tid: task.tid, skill: task.skill, reason, session });
    out.push(task);
  }
  return out;
}

export function newTaskId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// Log a task (pending until explained) and return it. `level` is the level of the skill at that
// moment (setup review §9.3): evidence for a promotion only counts on the level it was gathered at.
// `reviewRung`: the part of maxRung that came from the review of the previous task (S3), if any.
// `tid`: the id this task reserved when help about another concept was logged for it (#26).
// `familyRung`: the rung without help about a concept of another family (#34); only stored when lower.
// `uses`: the other skills in this task (#84). `work` and `part`: what it was for (#86).
export function logTask({ skill, success = true, maxRung = 0, minutes = null, source, what, session, dir, level, reviewRung = 0, tid = null, familyRung = null, uses = [], work = null, part = null }) {
  const t = { type: "task", tid: tid || newTaskId(), skill, success, maxRung, minutes, source, what, session, ...(dir ? { dir } : {}), ...(level ? { level } : {}),
    ...(reviewRung > 0 ? { reviewRung } : {}), ...(familyRung !== null && familyRung < maxRung ? { familyRung } : {}),
    ...(uses.length ? { uses: uses.map(({ skill: id, rung, by, level: lv }) => ({ skill: id, rung, by, ...(lv ? { level: lv } : {}) })) } : {}),
    ...(work ? { work } : {}), ...(part ? { part } : {}) };
  logEvent(t);
  return t;
}

// ---- Placement of a new skill (setup review S4) ----
// A skill below L4 without any history and without own explained tasks has an open placement: the
// learner tries first, with the L2 hint ladder, and the highest rung of the first task sets the level.
// The placement happens at the approved explanation of that task, not when it is logged (setup review
// of 12 Nov, #44): a task whose explanation lapses places nothing, and the placement stays open.
const PLACE = ["L3", "L2", "L2", "L1", "L1", "L0"]; // by highest rung 0..5
export function isPlacementPending(data, s, tasks = null) {
  if (!s || s.kind === "zone" || s.placement === "done" || s.level === "L4") return false;
  if (s.placement === "pending") return true;
  if ((s.history ?? []).length) return false;
  return !(tasks ?? allTasks()).some((x) => x.skill === s.id && x.explained);
}

// Called right after a task is explained (reflect-gate, replay): the placement of a new skill, with
// its own message that names the evidence (#31: up is loud). The rung is the family rung (#34).
// Returns the message, or null when there was nothing to place.
export function placeAfterExplanation(data, skillId, task) {
  const s = findSkill(data, skillId);
  if (!s || !task) return null;
  if (!isPlacementPending(data, s, allTasks().filter((x) => x.tid !== task.tid))) return null;
  const rung = Math.min(5, Math.max(0, familyRungOf(task)));
  const from = s.level, to = PLACE[rung];
  s.level = to;
  s.placement = "done";
  scheduleOnLevel(data, s);
  s.history = [...(s.history ?? []), { at: today(), atIso: new Date().toISOString(), from, to, note: t("note.placement", { rung }), placement: true, tid: task.tid }];
  saveSkills(data);
  logEvent({ type: "placement", skill: s.id, rung, from, to, tid: task.tid });
  const key = rung === 0 ? "advice.placement.solo" : rung <= 2 ? "advice.placement.help" : "advice.placement.support";
  return t(key, { id: s.id, rung, to, name: levelName(to), tid: task.tid });
}

// The level that counts now: an open placement counts as L2, an L4 skill with a due review as L3.
export function effectiveLevel(data, s, tasks = null) {
  if (!s) return settingsOf(data).defaultLevel;
  if (isReviewDue(s)) return "L3";
  if (isPlacementPending(data, s, tasks)) return "L2";
  return s.level;
}

// Called right after a task is logged (check.mjs, done, chat): the outcome of a due review, or a note
// that this task will place a new skill once it is explained (#44). Returns { messages, pending }
// (pending: the demotion analyst is needed).
// A due review also gets its outcome when the skill was used in a task about something else (#84): in project work a
// task is rarely about an L4 skill, so its review stayed due for ever and Claude could not take that part over again.
export function afterTask(data, skillId, task) {
  const s = findSkill(data, skillId);
  if (!s) return { messages: [], pending: null };
  const msgs = [];
  let pending = null;
  // The review is the next time this skill comes by in real work: rung 0 pass, 1-2 shaky, else fail.
  const review = (sk, rung, success) => {
    const result = success === false || rung >= 3 ? "fail" : rung === 0 ? "pass" : "shaky";
    const advice = scheduleOnReview(data, sk, result);
    sk.lastReview = { at: today(), result, tid: task.tid };
    saveSkills(data);
    logEvent({ type: "review", skill: sk.id, result, nextReview: sk.nextReview, auto: true, tid: task.tid });
    msgs.push(t(`cli.review.${result}`, { id: sk.id, date: sk.nextReview }));
    if (advice && !settingsOf(data).autoDemote) msgs.push(advice);
    // Two failed reviews in a row: the rule of automatic demotion applies (S2 -> S3).
    if (result === "fail") {
      const r = autoDemote(data, sk.id);
      if (r?.messages) msgs.push(...r.messages);
      if (r?.pending) pending = pending ?? r.pending;
    }
  };
  const rung = Math.min(5, Math.max(0, Number(task.maxRung) || 0));
  const earlier = allTasks().filter((x) => x.skill === s.id && x.tid !== task.tid);
  if (isPlacementPending(data, s, earlier)) {
    msgs.push(t("advice.placementNext", { id: s.id, to: PLACE[Math.min(5, familyRungOf(task))] }));
  } else if (isReviewDue(s)) review(s, rung, task.success);
  for (const u of task.uses ?? []) {
    if (u.by === "part") continue; // named in the plan, not seen
    const used = findSkill(data, u.skill);
    for (const sk of [used, used?.parent ? findSkill(data, used.parent) : null]) if (sk && sk.id !== s.id && isReviewDue(sk)) review(sk, Number(u.rung) || 0, true);
  }
  return { messages: msgs, pending };
}

// ---- Automatic demotion (setup review S3, S3a) ----
// The moment of a level change. Newer history entries have atIso. An older entry only has the day
// (local time), so "since the last level change" also counted the tasks of that whole day; its time
// then comes from the matching event in the log (level, placement or micro-add). Only without one,
// the day itself. The record is not changed.
const localDay = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("sv-SE"); };
export function levelChangeAt(s, h, events = null) {
  if (!h) return null;
  if (h.atIso) return h.atIso;
  const match = (events ?? readEvents()).filter((e) => e.skill === s.id && ["level", "placement", "micro-add"].includes(e.type) &&
    (e.to ?? e.level) === h.to && localDay(e.at) === h.at);
  return match.length ? match[match.length - 1].at : h.at ?? null;
}

// Only the tasks after the last level change of this skill count, so it goes down one step at a time.
export const lastLevelChange = (s, events = null) => {
  const entries = (s.history ?? []).filter((x) => x.to);
  if (!entries.length) return null;
  const evs = entries.some((x) => !x.atIso) ? events ?? readEvents() : events;
  const h = entries.map((x) => levelChangeAt(s, x, evs)).filter(Boolean).sort();
  return h.length ? h[h.length - 1] : null;
};

// The last level change itself (the history entry), or null.
export function lastChangeEntry(s, events = null) {
  const entries = (s?.history ?? []).filter((x) => x.to);
  if (!entries.length) return null;
  const evs = entries.some((x) => !x.atIso) ? events ?? readEvents() : events;
  return entries.map((x) => ({ x, at: levelChangeAt(s, x, evs) })).filter((e) => e.at).sort((a, b) => String(a.at).localeCompare(String(b.at))).pop()?.x ?? null;
}

// The task that placed a skill, when the placement is its last level change (#36 a): that task counts
// as evidence after the placement. Older placements have no tid in the history: then the placement event.
export function placementTaskId(s, events = null) {
  const h = lastChangeEntry(s, events);
  if (!h?.placement) return null;
  return h.tid ?? (events ?? readEvents()).filter((e) => e.type === "placement" && e.skill === s.id && (e.to ?? h.to) === h.to).pop()?.tid ?? null;
}

// Automatic demotion needs at least this many explained tasks (setup review of 12 Nov, #33). With 3,
// one hard task in the first three after a level change was enough: at exactly the target of 85%
// success that happens in 39% of the cases; with 4 it takes two failures (about 11%).
export const DEMOTE_MIN_TASKS = 4;

// The criterion: at least 4 explained tasks in the last 10 (own tasks, since the last level change),
// and under 70% solved or the last 2 not solved; or 2 reviews in a row failed. "Solved" counts the
// rung within the family (#34): help about a concept of another family is no failure of this skill.
export function demotionCriterion(data, s) {
  if (!s || s.kind === "zone" || s.level === "L0") return null;
  const since = lastLevelChange(s);
  const own = allTasks().filter((x) => x.skill === s.id && x.explained && (!since || String(x.at) > since));
  const last = own.slice(-10);
  const nOk = last.filter(solvedInFamily).length;
  const lastTwoFailed = last.length >= 2 && last.slice(-2).every((x) => !solvedInFamily(x));
  if (last.length >= DEMOTE_MIN_TASKS && (nOk / last.length < 0.7 || lastTwoFailed)) {
    const pct = Math.round((nOk / last.length) * 100);
    return { reason: t(lastTwoFailed ? "advice.auto.reasonLast2" : "advice.auto.reason", { ok: nOk, n: last.length, pct }), tids: last.map((x) => x.tid) };
  }
  if ((s.failStreak ?? 0) >= 2) return { reason: t("advice.auto.reasonReviews"), tids: [] };
  return null;
}

// Open explanations of a skill's family. Down waits for them, just like up (#32): an open
// explanation may be a success.
export const openOfFamily = (data, s) => {
  const ids = new Set(familyIds(data, familyOf(s)));
  return pendingTasks().filter((x) => ids.has(x.skill));
};

// A pending demotion is judged on the evidence of NOW, not on that of the moment it was set (#32):
// returns the refreshed pending, or null when the criterion no longer holds (then it is cancelled
// and logged as demotion-cancelled).
export function recheckDemotion(data, pending, session = null) {
  const s = pending ? findSkill(data, pending.skill) : null;
  const crit = s ? demotionCriterion(data, s) : null;
  if (!crit) {
    if (pending) logEvent({ type: "demotion-cancelled", skill: pending.skill, why: "criterion", session });
    return null;
  }
  return { ...pending, tids: crit.tids, reason: crit.reason };
}

export const lowerLevel = (l) => LEVELS[Math.max(0, LEVELS.indexOf(l) - 1)];

// Lowers one skill one step, logs it and returns the message for the learner: one quiet line with the
// way back (#31: down is quiet). The reason is in the history and the log.
export function demote(data, s, reason, by = "harnas") {
  const from = s.level, to = lowerLevel(from);
  if (to === from) return null;
  s.level = to;
  scheduleOnLevel(data, s);
  s.history = [...(s.history ?? []), { at: today(), atIso: new Date().toISOString(), from, to, note: t("note.auto", { reason }), auto: true, by }];
  saveSkills(data);
  logEvent({ type: "level", skill: s.id, from, to, auto: true, by, reason });
  const parent = s.parent ? findSkill(data, s.parent) : null;
  return t("advice.auto.demoted", {
    id: s.id, from, to, name: levelName(to), reason,
    parent: parent ? t("advice.auto.parentStays", { parent: parent.id, level: parent.level }) : "",
    cmd: `! node ${cliPath()} set ${s.id} ${from} "${t("note.revert")}"`,
  });
}

// Backstop: two different microskills of one parent demoted automatically within 14 days means the
// problem is broad, whatever the analyst decided each time: the parent goes down too (once).
export function backstop(data, parentId) {
  const parent = findSkill(data, parentId);
  if (!parent || parent.level === "L0") return null;
  const since = Date.now() - 14 * 86400000;
  // A microskill that went down, or that the analyst created below the parent, counts as demoted.
  const recent = readEvents().filter((e) => (e.type === "level" || e.type === "micro-add") && e.auto && Date.parse(e.at) >= since);
  const micros = new Set(recent.filter((e) => microsOf(data, parentId).some((m) => m.id === e.skill)).map((e) => e.skill));
  if (micros.size < 2 || recent.some((e) => e.type === "level" && e.skill === parentId)) return null;
  return demote(data, parent, t("advice.auto.reasonBackstop", { n: micros.size }), "achtervang");
}

// After an explained task (or a failed review): a microskill goes down right away; for a parent
// the demotion analyst decides first (returns { pending }). Nothing happens without autoDemote, and
// nothing while an explanation of that family is still open (#32).
export function autoDemote(data, skillId) {
  if (!settingsOf(data).autoDemote) return null;
  const s = findSkill(data, skillId);
  if (!s || openOfFamily(data, s).length) return null;
  const crit = demotionCriterion(data, s);
  if (!crit) return null;
  if (isMicro(s)) {
    const msgs = [demote(data, s, crit.reason)];
    const b = backstop(data, s.parent);
    if (b) msgs.push(b);
    return { messages: msgs.filter(Boolean) };
  }
  return { pending: { skill: s.id, tids: crit.tids, reason: crit.reason, at: Date.now() } };
}

// The verdict of the demotion analyst (JSON from its report, or from the marker [demotie {...}]),
// checked before anything changes (setup review S3a). The criterion is checked again first (#32): when
// it no longer holds, the demotion is cancelled and nothing changes. The target may also be an existing
// microskill of ANOTHER family (#34): the help was about that concept. Returns { ok, error } or
// { ok, messages, cancelled }.
export function applyVerdict(data, pending, v) {
  const fail = (error) => ({ ok: false, error, messages: [] });
  if (!v || typeof v !== "object" || Array.isArray(v)) return fail("no JSON object");
  const parent = findSkill(data, pending?.skill);
  if (!parent || isMicro(parent)) return fail("unknown parent skill");
  if (v.ouder !== parent.id) return fail(`"ouder" must be ${parent.id}`);
  if (!["micro", "ouder"].includes(v.oordeel)) return fail(`"oordeel" must be micro or ouder`);
  const now = recheckDemotion(data, pending);
  if (!now) return { ok: true, cancelled: true, messages: [t("advice.auto.cancelled", { id: parent.id, level: parent.level })] };
  const tasks = new Map(allTasks().map((x) => [x.tid, x]));
  const failed = new Set([...(pending.tids ?? []), ...now.tids].filter((tid) => tasks.has(tid) && !solvedInFamily(tasks.get(tid))));
  const listed = Array.isArray(v.taken) ? v.taken : [];
  for (const x of listed) if (!failed.has(x?.tid)) return fail(`task ${x?.tid} is not a failed task of ${parent.id}`);
  const fresh = Array.isArray(v.nieuweMicro) ? v.nieuweMicro : [];
  // The own family, plus existing microskills of other families (#34).
  const otherMicro = (id) => { const m = findSkill(data, id); return Boolean(m && isMicro(m) && m.parent !== parent.id); };
  const family = new Set([...familyIds(data, parent.id), ...data.skills.filter((m) => isMicro(m) && otherMicro(m.id)).map((m) => m.id)]);
  const keywordsOf = (m) => (Array.isArray(m.trefwoorden) ? m.trefwoorden : []).filter((k) => typeof k === "string" && k.trim()).map((k) => k.trim().toLowerCase());
  for (const m of fresh) {
    if (typeof m?.id !== "string" || !m.id.startsWith(parent.id + ".") || !/^[a-z0-9.-]+$/.test(m.id)) return fail(`invalid id ${m?.id}`);
    if (findSkill(data, m.id)) return fail(`${m.id} already exists`);
    if (typeof m.titel !== "string" || !m.titel.trim() || m.titel.length > 80) return fail(`${m.id}: title missing`);
    if (keywordsOf(m).length < 1 || keywordsOf(m).length > 6) return fail(`${m.id}: 2-4 keywords`);
  }
  const freshIds = new Set(fresh.map((m) => m.id));
  for (const x of listed) if (x.micro != null && !family.has(x.micro) && !freshIds.has(x.micro)) return fail(`${x.micro} is not a microskill of ${parent.id}`);
  if (v.oordeel === "micro" && (v.doel === parent.id || (!family.has(v.doel) && !freshIds.has(v.doel)))) return fail(`"doel" must be a microskill of ${parent.id}`);
  if (v.oordeel === "ouder" && v.doel !== parent.id) return fail(`"doel" must be ${parent.id}`);

  // Valid: apply. A new microskill gets the level of the parent minus 1, never what the agent says.
  const below = lowerLevel(parent.level);
  for (const m of fresh) {
    const micro = { id: m.id, parent: parent.id, title: m.titel.trim(), level: below, keywords: keywordsOf(m), placement: "done",
      // auto and by also in the record (#45): the dashboard shows how the change was decided.
      history: [{ at: today(), atIso: new Date().toISOString(), to: below, note: t("note.byAnalyst"), auto: true, by: "demotie-analist" }] };
    scheduleOnLevel(data, micro);
    data.skills.splice(data.skills.indexOf(parent) + 1 + microsOf(data, parent.id).length, 0, micro);
    logEvent({ type: "micro-add", skill: m.id, parent: parent.id, level: below, auto: true, by: "demotie-analist" });
  }
  if (fresh.length) saveSkills(data);
  for (const x of listed) {
    if (x.micro) logEvent({ type: "task-retag", tid: x.tid, from: tasks.get(x.tid).skill, to: x.micro, by: "demotie-analist", pattern: String(x.deelpatroon ?? "").slice(0, 200) });
  }
  logEvent({ type: "demotion-verdict", skill: parent.id, verdict: v.oordeel, target: v.doel, reason: String(v.reden ?? "").slice(0, 600), doubt: v.twijfel === true });
  // Down is quiet (#31): one line with the way back. The analyst's reason stays in the log (and the diary).
  const msgs = [];
  const doubt = v.twijfel === true ? t("advice.auto.doubt") : "";
  if (v.oordeel === "ouder") msgs.push(demote(data, parent, now.reason, "demotie-analist"));
  else if (freshIds.has(v.doel)) {
    msgs.push(t("advice.auto.newMicro", { id: v.doel, level: below, name: levelName(below), reason: now.reason, parent: parent.id, plevel: parent.level,
      cmd: `! node ${cliPath()} set ${v.doel} ${parent.level} "${t("note.revert")}"` }));
  } else msgs.push(demote(data, findSkill(data, v.doel), now.reason, "demotie-analist"));
  if (v.oordeel === "micro") { const b = backstop(data, familyOf(findSkill(data, v.doel)) ?? parent.id); if (b) msgs.push(b); }
  const out = msgs.filter(Boolean);
  if (doubt && out.length) out[0] += doubt;
  return { ok: true, messages: out };
}

// The verdict in the report of the demotion analyst itself (#31: no JSON in the chat). The agent runs
// after the pending was set; its report is either the result of the Agent call (a synchronous agent)
// or a later message from that agent (a background agent hands back its report). Returns
// { json } / { error } from the latest report, or null when there is none (yet).
export function verdictFromAgent(entries, sinceMs = 0) {
  const ts = (e) => Date.parse(e?.timestamp ?? "") || 0;
  const calls = new Map(); // tool_use id -> agent id (when known)
  for (const e of entries) {
    if (e?.type !== "assistant" || (sinceMs && ts(e) && ts(e) < sinceMs) || !Array.isArray(e.message?.content)) continue;
    for (const p of e.message.content) {
      if (p.type === "tool_use" && ["Task", "Agent"].includes(p.name) && p.input?.subagent_type === "demotie-analist") calls.set(p.id, null);
    }
  }
  if (!calls.size) return null;
  const reports = [];
  for (const e of entries) {
    if (e?.type !== "user" || (sinceMs && ts(e) && ts(e) < sinceMs)) continue;
    const c = e.message?.content;
    if (Array.isArray(c)) {
      for (const p of c) {
        if (p.type !== "tool_result" || !calls.has(p.tool_use_id)) continue;
        const agentId = e.toolUseResult?.agentId ?? (String(entryResultText(p)).match(/agentId:\s*([\w-]+)/) ?? [])[1] ?? null;
        if (agentId) calls.set(p.tool_use_id, agentId);
        if (!e.toolUseResult?.isAsync) reports.push(entryResultText(p));
      }
    }
    const o = e.origin && typeof e.origin === "object" ? e.origin : null;
    if (o?.kind === "peer" && (o.name === "demotie-analist" || [...calls.values()].includes(o.from))) reports.push(o.handbackReportText ?? o.body ?? entryText(e));
  }
  for (const r of reports.reverse()) {
    const found = findJsonVerdict(r);
    if (found) return found;
  }
  return null;
}
const entryResultText = (p) => (typeof p.content === "string" ? p.content : Array.isArray(p.content) ? p.content.map((x) => x?.text ?? "").join("\n") : "");

// The first JSON object in a text that has "oordeel" (balanced braces, strings respected).
export function findJsonVerdict(text) {
  const s = String(text ?? "");
  for (let start = s.indexOf("{"); start >= 0; start = s.indexOf("{", start + 1)) {
    let depth = 0, q = false;
    for (let i = start; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === "\\") i++; else if (c === '"') q = false; continue; }
      if (c === '"') q = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) {
        try { const j = JSON.parse(s.slice(start, i + 1)); if (j && typeof j === "object" && "oordeel" in j) return { json: j }; } catch { /* try the next one */ }
        break;
      }
    }
  }
  return null;
}

// Finds [demotie {...}] / [demotion {...}] in a text and parses the JSON (balanced braces).
export function findVerdict(text) {
  const m = /\[(?:demotie|demotion)\s+\{/i.exec(String(text ?? ""));
  if (!m) return null;
  const s = String(text), start = m.index + m[0].length - 1;
  let depth = 0, q = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === "\\") i++; else if (c === '"') q = false; continue; }
    if (c === '"') q = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      try { return { json: JSON.parse(s.slice(start, i + 1)) }; } catch (e) { return { error: e.message }; }
    }
  }
  return { error: "unbalanced braces" };
}

// Success rate over the last n explained tasks. Success = solved with hint rung <= 2; `solo` = of those,
// solved independently, at rung 0 (#63). A parent skill also counts the tasks of its microskills.
export function taskStats(skillId, n = 10, data = null) {
  const ids = new Set(data ? familyIds(data, skillId) : [skillId]);
  const fam = allTasks().filter((t) => ids.has(t.skill));
  const done = fam.filter((t) => t.explained);
  const last = done.slice(-n);
  const ok = last.filter(isSolved).length;
  const solo = last.filter(isIndependent).length;
  return {
    n: last.length, ok, solo, rate: last.length ? ok / last.length : null, tasks: last,
    pending: fam.filter((t) => !t.explained && !t.lapsed).length, lapsed: fam.filter((t) => t.lapsed).length,
  };
}

// Advisory check of the demotion criteria (only without autoDemote) and the promotion criteria.
// Returns { dir: "down" | "up" | "transfer", text, cmd, ... } or null. `assume` lists task ids that
// count as explained already: check.mjs shows what will be possible after the explanation (§9.2).
export function levelAdvice(data, s, { assume = [] } = {}) {
  const st = taskStats(s.id, 10, data);
  const recent = st.tasks;
  const lastTwo = recent.slice(-2);
  // With autoDemote the harness goes down by itself (S3): no advice to do it by hand.
  const auto = settingsOf(data).autoDemote === true;
  if (!auto && lastTwo.length === 2 && lastTwo.every((x) => !x.success)) {
    const lower = LEVELS[Math.max(0, LEVELS.indexOf(s.level) - 1)];
    return { dir: "down", text: t("advice.twoFailed", { id: s.id }), cmd: `set ${s.id} ${lower} "${t("note.twoFailed")}"` };
  }
  if (!auto && st.n >= DEMOTE_MIN_TASKS && st.rate < 0.7) {
    const lower = LEVELS[Math.max(0, LEVELS.indexOf(s.level) - 1)];
    return { dir: "down", text: t("advice.below70", { id: s.id, ok: st.ok, n: st.n }), cmd: `set ${s.id} ${lower} "${t("note.below70")}"` };
  }
  return promotionAdvice(data, s, { assume });
}

// ---- Promotion (setup review §9) ----
// The evidence for a promotion: the last 10 explained tasks of the family since the last level
// change of this skill, just like automatic demotion. The same tasks never carry two promotions (§9.3).
// The task that placed the skill counts too (setup review of 12 Nov, #36 a): it is evidence of what the
// learner could do on this level, and without it L4 took one exercise folder more than there are.
// Since the review of 24 Dec a task of another skill that used this one counts too (#84), and every task knows its work (#85).
export function promotionWindow(data, s, assume = []) {
  const events = readEvents();
  const since = lastLevelChange(s, events);
  const placed = placementTaskId(s, events);
  const graded = gradedSessionsOf(events), G = gradedOf(data);
  return evidenceTasks(new Set(familyIds(data, s.id)), { assume })
    .filter((x) => !since || String(x.at) > since || (placed && x.tid === placed)).slice(-10)
    .map((x) => ({ ...x, work: workKeyOf(data, x, graded, G) }));
}

// The evidence for L3 -> L4 on the tasks of the window: { solo, days, situations, transfer }. transfer: the skill also worked
// without a hint in a new situation (#89), for example first in one part of the assignment and later in another part.
export function soloEvidence(tasks) {
  const solo = tasks.filter((x) => withRung(x, 0));
  const days = new Set(solo.map((x) => String(x.at).slice(0, 10))).size;
  const situations = situationsOf(solo);
  return { solo: solo.length, days, situations, transfer: situations.length >= 2 };
}
// Where the next time without a hint has to be, when there is no second situation yet:
//   "outside"  only exercises so far: outside them.
//   "part"     one part so far: another part, or other work.
//   "parts"    one piece of work, but not known which part: two of its parts, or other work.
//   "two"      nothing known yet: two different situations.
export function whereNext(ev) {
  if (ev.transfer) return null;
  const [one] = ev.situations;
  return !one ? "two" : one.work === EXERCISES ? "outside" : one.part ? "part" : "parts";
}

// The tasks that were just explained (tids) gave this skill its second situation: the list of situations, or null. Only at L3,
// where it counts. The harness then says that this step to L4 is checked off (reflect-gate).
export function newSituation(data, s, tids) {
  if (!s || s.kind === "zone" || s.level !== "L3" || isPlacementPending(data, s)) return null;
  const tasks = promotionWindow(data, s), now = soloEvidence(tasks);
  return now.transfer && !soloEvidence(tasks.filter((x) => !tids.has(x.tid))).transfer ? now.situations : null;
}

const nextLevel = (l) => LEVELS[Math.min(LEVELS.length - 1, LEVELS.indexOf(l) + 1)];
// Every promotion rule counts the help about the skill itself (#83), like demotion and placement (#34). With all help,
// one hard task about dates took away the proposal for unit tests (2 December), although the test was made alone.
const solvedTask = solvedInFamily;

// The criterion for one step up from `from`, on the tasks of the window. { ok, text, note } or
// { ok: false, needsTransfer, text } when only a new situation is missing (L3 -> L4).
function stepUp(data, s, from, tasks) {
  const id = s.id;
  if (from === "L0") {
    // Explained and correctly predicted: Claude gives [uitleg-ok] only when the prediction was right too.
    const n = tasks.filter((x) => x.success || x.familyRung != null).length;
    return n >= 2 ? { ok: true, text: t("advice.examples", { id, n }), note: t("note.examples", { n }) } : { ok: false };
  }
  if (from === "L1") {
    const gaps = tasks.filter((x) => withRung(x, 1)).length;
    return gaps >= 3 ? { ok: true, text: t("advice.gapsFilled", { id, n: gaps }), note: t("note.gapsFilled") } : { ok: false };
  }
  if (from === "L2") {
    // About 85% solved (rung <= 2) over at least 5 tasks, and mostly with hint 0-1: at least half (§9.5).
    const n = tasks.length, ok = tasks.filter(solvedTask).length;
    const low = tasks.filter((x) => withRung(x, 1)).length;
    const target = settingsOf(data).targetSuccess;
    return n >= 5 && ok / n >= target && low * 2 >= n
      ? { ok: true, text: t("advice.target", { id, ok, n, pct: Math.round(target * 100), low }), note: t("note.solved", { ok, n }) }
      : { ok: false };
  }
  if (from === "L3") {
    // Three times without a hint, on at least 2 days (#36) and in at least 2 situations (#85, #89).
    const ev = soloEvidence(tasks), vars = { id, n: ev.solo, days: ev.days, places: ev.situations.length };
    if (ev.transfer) return ev.solo >= 3 && ev.days >= 2 ? { ok: true, text: t("advice.solo", vars), note: t("note.solo", vars) } : { ok: false };
    // After two tasks without a hint the next one can be the last, when it is in a new situation (and on another day, if
    // they were on one day).
    if (ev.solo < 2) return { ok: false };
    const next = t(`advice.next.${whereNext(ev)}`) + (ev.days < 2 ? t("advice.next.otherDay") : "");
    return { ok: false, needsTransfer: true, next, text: t("advice.almost", { ...vars, next }) };
  }
  return { ok: false };
}

// Promotion advice for one skill. From L2 up the evidence may carry a jump: the walk goes on as long
// as the next criterion also holds on the same tasks (§9.6). From L0 and L1 it is one step at a time:
// a worked example or a skeleton was help given up front, and that is not in the rung.
// Returns { dir: "up", from, to, jump, text, cmd, note, next, situations, tasks, lastTid },
// { dir: "transfer", text } when only a new situation is missing, or null. next: what L4 still needs, when that is only a new
// situation: then the learner can also wait with this step and go on to L4 in one go.
export function promotionAdvice(data, s, { assume = [] } = {}) {
  if (!s || s.kind === "zone" || s.level === "L4" || !LEVELS.includes(s.level) || isPlacementPending(data, s)) return null;
  const tasks = promotionWindow(data, s, assume);
  if (!tasks.length) return null;
  // A task of a microskill on L0/L1 also had help up front, even when the parent is higher.
  const helpUpFront = tasks.some((x) => x.level && LEVELS.indexOf(x.level) < 2);
  const canJump = LEVELS.indexOf(s.level) >= 2 && !helpUpFront;
  let lvl = s.level, to = null, almost = null;
  const texts = [], notes = [];
  while (lvl !== "L4") {
    const r = stepUp(data, s, lvl, tasks);
    if (!r.ok) { if (r.needsTransfer) almost = r; break; }
    to = nextLevel(lvl); texts.push(r.text); notes.push(r.note);
    if (!canJump) break;
    lvl = to;
  }
  const lastTid = tasks[tasks.length - 1].tid;
  if (!to) return almost ? { dir: "transfer", id: s.id, text: almost.text, lastTid } : null;
  return {
    dir: "up", id: s.id, from: s.level, to, jump: LEVELS.indexOf(to) - LEVELS.indexOf(s.level) > 1,
    text: texts.join("; "), note: notes.join("; "), cmd: `set ${s.id} ${to} "${notes.join("; ")}"`,
    next: almost?.next ?? null, situations: to === "L4" ? soloEvidence(tasks).situations : [], tasks, lastTid,
  };
}

// The skill.mjs command of a piece of advice (up or down).
export const adviceCommand = (a) => `! node ${cliPath()} ${a.cmd}`;

// The promotion events of one skill since its last level change.
function offerEvents(s) {
  const since = lastLevelChange(s);
  return readEvents().filter((e) => e.skill === s.id && ["promotion-offered", "promotion-declined"].includes(e.type) && (!since || String(e.at) > since));
}

// An open promotion proposal the learner can confirm with "ja, doorzetten" (§9.6), or null.
// `declined`: true when the learner said no to this evidence; the proposal only comes back (as a
// notice) after a new task that meets the criterion again. Confirming stays possible.
export function openOffer(data, s) {
  const a = promotionAdvice(data, s);
  if (a?.dir !== "up") return null;
  const ev = offerEvents(s);
  const decline = ev.filter((e) => e.type === "promotion-declined").pop();
  return { ...a, declined: Boolean(decline && decline.lastTid === a.lastTid) };
}

// Should the harness show this proposal now? At most once per skill, level and target level; after a "nee" only again when
// there is new evidence.
export function offerIsNew(s, a) {
  const ev = offerEvents(s);
  const decline = ev.filter((e) => e.type === "promotion-declined").pop();
  if (decline && decline.lastTid === a.lastTid) return false;
  const shown = ev.filter((e) => e.type === "promotion-offered" && e.to === a.to).pop();
  return !shown || Boolean(decline && decline.at > shown.at);
}

// The text of a proposal: what, the evidence, what changes, and how to answer. `places`: the names of the situations it
// worked in without a hint (work.mjs), for a proposal to L4.
export function offerText(a, places = []) {
  const tasks = a.tasks ?? [];
  const days = new Set(tasks.map((x) => String(x.at).slice(0, 10))).size;
  const dirs = [...new Set(tasks.map((x) => x.dir).filter(Boolean).map((d) => String(d).split("/").pop()))];
  const evidence = a.from === "L0"
    ? t("offer.evidenceL0", { n: tasks.filter((x) => x.success).length })
    : t("offer.evidence", {
      ok: tasks.filter(solvedTask).length, n: tasks.length, rungs: tasks.map(familyRungOf).join(", "), days,
      dirs: dirs.length ? t("offer.dirs", { list: dirs.join(", ") }) : "",
    }) + (places.length ? t("offer.places", { list: places.join(", ") }) : "");
  return t("offer.block", {
    id: a.id, from: a.from, to: a.to, jump: a.jump ? t("offer.jump") : "", evidence, change: t(`offer.change.${a.to}`),
    wait: a.next ? t("offer.wait", { next: a.next }) : "",
  });
}

// Promote a skill after the learner confirmed (prompt-gate, "ja, doorzetten"). The learner decides:
// this only runs on the learner's own prompt, never on Claude's text. Returns { ok, message }.
export function promote(data, s, a, via = "voorstel") {
  const open = pendingTasks().filter((x) => familyIds(data, s.id).includes(x.skill));
  if (open.length) return { ok: false, message: t("cli.set.pending", { n: open.length, id: s.id, tids: open.map((x) => x.tid).join(", ") }) };
  const from = s.level, to = a.to;
  s.level = to;
  scheduleOnLevel(data, s);
  s.history = [...(s.history ?? []), { at: today(), atIso: new Date().toISOString(), from, to, note: a.note, by: "learner", via }];
  if (s.placement === "pending") s.placement = "done";
  saveSkills(data);
  logEvent({ type: "level", skill: s.id, from, to, note: a.note, by: "learner", via });
  return { ok: true, message: t("offer.promoted", { id: s.id, from, to, name: levelName(to), evidence: a.text ?? "", review: s.nextReview ? t("cli.set.firstReview", { date: s.nextReview }) : "" }) };
}

// ---- Progress towards the next level (setup review of 12 Nov, #35) ----
// What the window already has and what is still missing, in steps, never as a percentage (a bar that
// starts slowly makes people give up). Uses the same window and rules as promotionAdvice.
// Returns { id, from, to, items: [{ key, have, need, done }], close } or null (L4, zone, open placement).
export function progressOf(data, s, { assume = [] } = {}) {
  if (!s || s.kind === "zone" || !LEVELS.includes(s.level) || s.level === "L4" || isPlacementPending(data, s)) return null;
  const tasks = promotionWindow(data, s, assume);
  const to = nextLevel(s.level);
  const items = [];
  if (s.level === "L0") items.push({ key: "examples", have: tasks.filter((x) => x.success || x.familyRung != null).length, need: 2 });
  else if (s.level === "L1") items.push({ key: "gaps", have: tasks.filter((x) => withRung(x, 1)).length, need: 3 });
  else if (s.level === "L2") {
    const n = tasks.length, ok = tasks.filter(solvedTask).length, low = tasks.filter((x) => withRung(x, 1)).length;
    const target = settingsOf(data).targetSuccess;
    items.push({ key: "tasks", have: n, need: 5 });
    items.push({ key: "solved", have: ok, need: Math.max(1, Math.ceil(target * Math.max(n, 5))) });
    items.push({ key: "low", have: low, need: Math.ceil(Math.max(n, 5) / 2) });
  } else {
    const ev = soloEvidence(tasks);
    items.push({ key: "solo", have: ev.solo, need: 3 });
    items.push({ key: "days", have: ev.days, need: 2 });
    items.push({ key: "transfer", have: ev.transfer ? 1 : 0, need: 1 });
  }
  for (const it of items) it.done = it.have >= it.need;
  return { id: s.id, from: s.level, to, items, close: tasks.length > 0 || items.some((x) => x.have > 0) };
}

// One line for the learner: "↗ ood.encapsulatie L3 → L4: zonder hint 2/3 · dagen 1/2 · nieuwe situatie ○".
export function progressLine(p) {
  if (!p) return "";
  const part = (it) => (it.key === "transfer" ? t("progress.transfer", { mark: it.done ? "✓" : "○" })
    : t(`progress.${it.key}`, { have: it.have, need: it.need }) + (it.done ? " ✓" : ""));
  return t("progress.line", { id: p.id, from: p.from, to: p.to, items: p.items.map(part).join(" · ") });
}

// The progress of the skills that are on their way (at least one task since the last level change), main skills and
// microskills.
export const progressAll = (data) => data.skills.map((s) => progressOf(data, s)).filter((p) => p?.close);

// ---- A next exercise when the folders run out (#36) ----
// The exercise folders of a skill (of its parent, for a microskill) where no task was logged and no
// test was measured yet. On L3 with none left, and without other work (needsNextExercise in work.mjs), Claude names an
// existing next exercise: another exercise of the course, a question of a practice test (logged with `done`), never an
// exercise it makes up.
export function foldersLeft(data, s) {
  const owner = isMicro(s) ? findSkill(data, s.parent) : s;
  const dirs = exerciseDirs(owner);
  if (!dirs.length) return null;
  let tested = {};
  try { tested = JSON.parse(fs.readFileSync(TESTS_FILE, "utf8")); } catch { /* none yet */ }
  const usedDirs = new Set([...allTasks().map((x) => x.dir).filter(Boolean), ...Object.keys(tested).map((k) => k.split("::")[0])]);
  return dirs.filter((d) => !usedDirs.has(d)).length;
}

// Recent level changes upwards (placement out of the start, a promotion), for the session start and
// `status` (#31: up is loud). [{ id, from, to, at, placement }].
export function recentUps(data, days = 7) {
  const since = today(-days);
  const out = [];
  for (const s of data.skills) {
    for (const h of s.history ?? []) {
      // A new microskill (no "from") is no step up; neither is anything automatic.
      if (!h.to || !h.at || h.at < since || h.auto || (!h.from && !h.placement)) continue;
      const up = h.placement ? ["L3", "L4"].includes(h.to) : LEVELS.indexOf(h.to) > LEVELS.indexOf(h.from);
      if (up) out.push({ id: s.id, from: h.from ?? null, to: h.to, at: h.at, placement: Boolean(h.placement) });
    }
  }
  return out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

// ---- A proposal for a microskill (setup review of 11 Nov 2026, afternoon, #22) ----
// Like a promotion, the harness shows the proposal itself, and only the learner's own "ja, toevoegen"
// adds the microskill. Claude names it with [micro-voorstel <id> "titel" "trefwoorden"]; the harness
// checks the marker and that there is evidence in this session that the learner needed real help with
// that family. No automatic demotion: one hard moment is weak evidence, so the learner decides.

// Adds a microskill below `parent` (also used by `skill.mjs add-micro`). Returns the new entry.
export function addMicro(data, parent, { id, title, level, keywords = [], note = null, by = null, via = null }) {
  const m = { id, parent: parent.id, title, level, keywords,
    history: [{ at: today(), atIso: new Date().toISOString(), to: level, note: note ?? t("note.created"), ...(by ? { by } : {}), ...(via ? { via } : {}) }] };
  scheduleOnLevel(data, m);
  data.skills.splice(data.skills.indexOf(parent) + 1 + microsOf(data, parent.id).length, 0, m);
  saveSkills(data);
  logEvent({ type: "micro-add", skill: id, parent: parent.id, level, ...(by ? { by } : {}), ...(via ? { via } : {}) });
  return m;
}

// The evidence for a proposal below `parentId`, from this session: help at rung >= 2 in a review
// (review-help), about a concept during another task (concept-help), or a logged task of that family
// that cost rung >= 2 (the learner's choice of 11 Nov: then no review, only this proposal, #29).
// Returns the latest piece of evidence { kind, rung, skill, tid, taskSkill }, or null.
export function microEvidence(data, session, parentId, events = readEvents()) {
  const fam = (id) => familyOf(findSkill(data, id) ?? null);
  const found = [];
  for (const e of events) {
    if (e.session !== session || (Number(e.rung) || 0) < 2 || fam(e.skill) !== parentId) continue;
    if (e.type === "review-help") found.push({ kind: "review", rung: e.rung, skill: e.skill, tid: e.reviewOf ?? null, at: e.at });
    else if (e.type === "concept-help") found.push({ kind: "concept", rung: e.rung, skill: e.skill, taskSkill: e.taskSkill ?? null, at: e.at });
  }
  for (const x of allTasks()) {
    if (x.session === session && (Number(x.maxRung) || 0) >= 2 && fam(x.skill) === parentId) found.push({ kind: "task", rung: x.maxRung, skill: x.skill, tid: x.tid, at: x.at });
  }
  return found.sort((a, b) => String(a.at).localeCompare(String(b.at))).pop() ?? null;
}

// Checks a proposal from the marker. Returns { ok: true, offer } or { ok: false, error } (an i18n text).
export function checkMicroProposal(data, session, p) {
  if (!p) return { ok: false, error: t("micro.err.format") };
  if (findSkill(data, p.id)) return { ok: false, error: t("micro.err.exists", { id: p.id }) };
  const micro = data.skills.find((s) => isMicro(s) && p.id.startsWith(s.id + "."));
  if (micro) return { ok: false, error: t("micro.err.nested", { id: p.id, micro: micro.id }) };
  // The main skill: the longest id that is a prefix ("ood.associaties" for "ood.associaties.stop").
  const parent = data.skills.filter((s) => !isMicro(s) && s.kind !== "zone" && p.id.startsWith(s.id + ".")).sort((a, b) => b.id.length - a.id.length)[0];
  if (!parent) return { ok: false, error: t("micro.err.parent", { id: p.id }) };
  if (!p.title || p.title.length > 80 || /[<>\r\n]/.test(p.title)) return { ok: false, error: t("micro.err.title") };
  if (p.keywords.length < 1 || p.keywords.length > 6) return { ok: false, error: t("micro.err.keywords") };
  const why = microEvidence(data, session, parent.id);
  if (!why) return { ok: false, error: t("micro.err.evidence", { parent: parent.id }) };
  return { ok: true, offer: { id: p.id, parent: parent.id, level: lowerLevel(parent.level), title: p.title, keywords: p.keywords, why } };
}

// The text of the proposal: what, why (the evidence), what changes, and how to answer.
export function microOfferText(data, o) {
  const parent = findSkill(data, o.parent);
  const w = o.why ?? {};
  const why = w.kind === "review" ? t("micro.why.review", { rung: w.rung, skill: w.skill, tid: w.tid ?? "-" })
    : w.kind === "concept" ? t("micro.why.concept", { rung: w.rung, skill: w.skill, task: w.taskSkill ?? "-" })
      : t("micro.why.task", { rung: w.rung, skill: w.skill, tid: w.tid ?? "-" });
  return t("micro.offer", { id: o.id, title: o.title, parent: o.parent, level: o.level, name: levelName(o.level), why,
    keywords: o.keywords.join(", "), plevel: parent?.level ?? "?" });
}

// Skills with recent independent successes (rung 0, explained), for positive signals.
export function recentWins(data, days = 7) {
  const since = Date.now() - days * 86400000;
  const wins = new Map();
  for (const t of allTasks()) {
    if (!t.explained || !t.success || (t.maxRung ?? 0) > 0 || Date.parse(t.at) < since) continue;
    wins.set(t.skill, (wins.get(t.skill) ?? 0) + 1);
  }
  return [...wins.entries()].map(([id, n]) => ({ id, n }));
}

// ---- Explanation check (hard part of consolidation) ----
// A task only counts after an explanation in the learner's OWN words. Two keys are needed:
// (1) Claude judges the content and writes the marker [uitleg-ok <tid>], and
// (2) this deterministic check on the learner's own message passes.
const words = (s) => String(s).toLowerCase().replace(/```[\s\S]*?```/g, " ").replace(/`[^`]*`/g, " x ")
  .split(/[^\p{L}\p{N}_]+/u).filter(Boolean);

export const wordCount = (text) => words(text).length;

export function checkExplanation(text, assistantTexts = []) {
  const reasons = [];
  const raw = String(text ?? "");
  const w = words(raw);
  if (/<bash-(input|stdout)>|<pasted_content/i.test(raw)) reasons.push(t("explain.pasted"));
  if (w.length < 12) reasons.push(t("explain.tooShort", { n: w.length }));
  if (!CAUSAL.test(raw)) reasons.push(t("explain.noWhy"));
  // Copied from Claude? Share of 5-word sequences that also occur in Claude's messages.
  const hay = " " + assistantTexts.map((t) => words(t).join(" ")).join(" | ") + " ";
  const sh = [];
  for (let i = 0; i + 5 <= w.length; i++) sh.push(w.slice(i, i + 5).join(" "));
  if (sh.length) {
    const copied = sh.filter((x) => hay.includes(" " + x + " ")).length / sh.length;
    if (copied > 0.4) reasons.push(t("explain.copied", { pct: Math.round(copied * 100) }));
  }
  return { ok: reasons.length === 0, reasons };
}

// `all`: every diary file instead of the last three (a catch-up diary can be days later, #56).
export function diaryHasSession(sid, { all = false } = {}) {
  try {
    const files = fs.readdirSync(DIARY_DIR).filter((f) => f.endsWith(".md")).sort();
    return (all ? files : files.slice(-3))
      .some((f) => fs.readFileSync(path.join(DIARY_DIR, f), "utf8").match(sessionMarker(sid)) !== null);
  } catch { return false; }
}

// Was there work in a session that a diary entry should cover (review of 13 Nov, night, #56)? A task, help,
// graded work, a refused "af:", or at least 10 active minutes.
const WORK_EVENTS = new Set(["task", "rung-mark", "hint-unlock", "review-help", "concept-help", "task-explained", "graded-session",
  "af-refused", "graded-tooling", "graded-gray", "graded-delegate"]);
export function sessionWork(sid, st = null, events = readEvents()) {
  const kinds = [...new Set(events.filter((e) => e.session === sid && WORK_EVENTS.has(e.type)).map((e) => e.type))];
  const minutes = Math.round((Number(st?.activeMs) || 0) / 60000);
  // A session that only updated the dashboard needs no diary (setup review of 14 Nov, #65): it ran the export
  // (the guard logs "dashboard-export") and has no learning work, so neither its minutes nor the mere fact
  // that it ran in graded work ("graded-session") count. Real work (a hint, a task, an explanation) still does.
  const exported = events.some((e) => e.session === sid && e.type === "dashboard-export");
  const learning = kinds.filter((k) => k !== "graded-session");
  return { has: learning.length > 0 || (!exported && (kinds.length > 0 || minutes >= 10)), kinds, minutes };
}

// Earlier sessions with work but without a diary entry, newest first (#56): of the last `days` days, not the
// current session, not one that is still active in parallel (within idleMinutes), and not one whose catch-up
// was offered before. [{ sid, last, minutes, kinds }]
export function catchUpSessions(data, currentSid, { days = 7, limit = 1, now = Date.now() } = {}) {
  // A session without an end (opencode has no end event for a live session) counts as closed after this quiet spell:
  // settings.sessionGapMinutes, or else idleMinutes as before (opencode plan, revision 2).
  const gap = Number(settingsOf(data).sessionGapMinutes) || Number(settingsOf(data).idleMinutes) || DEFAULT_SETTINGS.idleMinutes;
  const idle = Math.max(1, gap) * 60000;
  const events = readEvents();
  // An offer only counts as made in a session where the learner wrote something (review of 17 Nov, #75: a session that
  // was opened and closed without a prompt used up the offer, and the learner never saw it).
  const replied = new Set(events.filter((e) => e.type === "plan").map((e) => e.session));
  const offered = new Set(events.filter((e) => e.type === "catchup-offered" && (replied.has(e.session) || e.session === currentSid)).map((e) => e.of));
  let files = [];
  try { files = fs.readdirSync(STATE_DIR).filter((f) => /^session-.+\.json$/.test(f)); } catch { return []; }
  const out = [];
  for (const f of files) {
    const sid = f.slice("session-".length, -".json".length);
    if (sid === currentSid || offered.has(sid)) continue;
    let st;
    try { st = JSON.parse(fs.readFileSync(path.join(STATE_DIR, f), "utf8")); } catch { continue; }
    const last = Number(st.endedAt) || Number(st.lastActiveAt) || 0;
    if (!last || now - last > days * 86400000 || (!st.endedAt && now - last < idle)) continue;
    const w = sessionWork(sid, st, events);
    if (!w.has || diaryHasSession(sid, { all: true })) continue;
    out.push({ sid, last, minutes: w.minutes, kinds: w.kinds, graded: Boolean(st.graded) });
  }
  return out.sort((a, b) => b.last - a.last).slice(0, limit);
}
