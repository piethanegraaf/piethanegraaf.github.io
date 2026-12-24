// Delegate (Uitbesteden) in graded work (decisions of 24 Dec 2026: items 40, 40a and 40b, and the line L1-L6).
// Claude builds the work of a skill the student showed in the project, and the student checks it. Per skill of the
// record, and only when all of these hold:
//   1. the rule graded.delegate is on (the student ticks it on the settings page), at AI level 1;
//   2. the skill is at L4, or at L3 with the rule graded.delegate-l3;
//   3. the student finished a task of the skill in the project without a hint (explained, rung 0);
//   4. the teacher approved it: an entry in the approvals file next to the AI-use log, which a pull request in the
//      repo of the assignment added (the teacher reviews and merges it; GitHub mails the request).
// And per session: the student says "uitbesteden" (or "delegate") with the skill and the files. prompt-gate keeps
// them in the session state; Claude writes only in those files, only the kind of work of that skill, never report
// text. An action in the cloud asks for the student's yes every time.
//
// The harness uses no network: it reads the file as it is in the folder, so it cannot see whether the teacher really
// approved. That is the trust model (SECURITY.md): the link to the pull request goes into every row of the AI-use log,
// and the settings page checks the review on GitHub, so the examiner and the student can both see it.
//
// The approvals file (goedkeuringen.json, en: approvals.json, in settings.graded.logDir; settings.graded.approvals
// names another path):
//   { "approvals": [ { "skill": "<id>", "teacher": "<GitHub user>", "pr": "https://github.com/<owner>/<repo>/pull/<n>",
//                      "until": "YYYY-MM-DD" (optional: the deadline), "revoked": true (optional) } ] }
import fs from "node:fs";
import path from "node:path";
import { ROOT, absPath, isGradedPath, isGradedDir, allTasks, isIndependent, effectiveLevel, loadSession, findSkill, today } from "./lib.mjs";
import { ruleOn } from "./config.mjs";

export const APPROVAL_FILES = ["goedkeuringen.json", "approvals.json"];
export const PR_RE = /^https:\/\/github\.com\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}\/pull\/\d{1,7}$/;
export const USER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const SKILL_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// The files that may hold approvals: the setting, or both names in the log folder.
export function approvalPaths(G) {
  if (!G) return [];
  if (G.approvals) return [G.approvals];
  return APPROVAL_FILES.map((f) => `${G.logDir}/${f}`);
}

// The approvals as the folder has them: { entries, problems }. An entry without a valid skill, pull request or
// teacher does not count; it is a problem that skill.mjs status shows. Never throws.
export function readApprovals(G) {
  const entries = [], problems = [];
  for (const file of approvalPaths(G)) {
    let raw;
    try { raw = fs.readFileSync(file, "utf8"); } catch { continue; }
    let json;
    try { json = JSON.parse(raw.replace(/^\uFEFF/, "")); } catch { problems.push({ file, code: "bad-json" }); continue; }
    const list = Array.isArray(json) ? json : json?.approvals;
    if (!Array.isArray(list)) { problems.push({ file, code: "no-list" }); continue; }
    list.slice(0, 200).forEach((e, index) => {
      const bad = (code) => problems.push({ file, index, code, skill: typeof e?.skill === "string" ? e.skill.slice(0, 80) : null });
      if (!e || typeof e !== "object") return bad("not-object");
      if (typeof e.skill !== "string" || !SKILL_RE.test(e.skill)) return bad("bad-skill");
      if (typeof e.pr !== "string" || !PR_RE.test(e.pr)) return bad("bad-pr");
      if (typeof e.teacher !== "string" || !USER_RE.test(e.teacher)) return bad("bad-teacher");
      if (e.until !== undefined && e.until !== null && (typeof e.until !== "string" || !DAY_RE.test(e.until))) return bad("bad-until");
      if (e.revoked === true) return;
      entries.push({ skill: e.skill, pr: e.pr, teacher: e.teacher, until: e.until ?? null, file });
    });
  }
  return { entries, problems };
}

// Was a task of this skill done in the graded project? The whole project is graded work, the task's folder is, or
// its session was about graded work.
function inProject(data, G, task) {
  if (isGradedDir(data, ROOT, ROOT, G)) return true;
  if (task.dir && isGradedPath(data, path.resolve(ROOT, String(task.dir)), ROOT, G)) return true;
  return Boolean(task.session && loadSession(task.session)?.graded);
}

// The state of delegation for one skill: { ok, code, skill, approval }. code: ok, rule-off, level0, no-skill,
// no-approval, expired, teacher, level, no-task.
export function delegationOf(data, G, skillId, { cfg, tasks = null, day = today() } = {}) {
  const skill = findSkill(data, skillId);
  const out = (code, approval = null) => ({ ok: code === "ok", code, skill: skill ?? null, approval });
  if (!G || !ruleOn("graded.delegate", "graded", cfg)) return out("rule-off");
  if (G.aiLevel !== 1) return out("level0");
  if (!skill || skill.kind === "zone") return out("no-skill");
  const mine = readApprovals(G).entries.filter((e) => e.skill.toLowerCase() === skill.id.toLowerCase());
  if (!mine.length) return out("no-approval");
  const byTeacher = G.teacher ? mine.filter((e) => e.teacher.toLowerCase() === G.teacher.toLowerCase()) : mine;
  if (!byTeacher.length) return out("teacher", mine[0]);
  const current = byTeacher.filter((e) => !e.until || e.until >= day);
  if (!current.length) return out("expired", byTeacher[0]);
  const approval = current[0];
  const levels = ruleOn("graded.delegate-l3", "graded", cfg) ? ["L3", "L4"] : ["L4"];
  if (!levels.includes(effectiveLevel(data, skill))) return out("level", approval);
  const list = tasks ?? allTasks();
  if (!list.some((x) => x.skill === skill.id && x.explained && isIndependent(x) && inProject(data, G, x))) return out("no-task", approval);
  return out("ok", approval);
}

// Every skill with an approval, and its state.
export function delegations(data, G, opts = {}) {
  if (!G) return [];
  const tasks = opts.tasks ?? allTasks();
  const ids = [...new Set(readApprovals(G).entries.map((e) => e.skill))];
  return ids.map((id) => ({ id, ...delegationOf(data, G, id, { ...opts, tasks }) }));
}

// ---- What a delegated skill covers (L6: code, diagrams and test products; never report text) ----
// The kind of work of a skill, from its id and title. A skill can be of several kinds.
export function familiesOf(skill) {
  const s = `${skill?.id ?? ""} ${skill?.title ?? ""}`;
  const out = new Set();
  if (/\bgit\b|github|versiebeheer|version control/i.test(s)) out.add("git");
  if (/docker|container|ci\s*\/\s*cd|\bci\b|\bcd\b|pipeline|deploy|cloud|azure|devops/i.test(s)) out.add("cloud");
  if (/testproces|test[ -]?process|testbasis|test[ -]?basis|testplan|testontwerp|test[ -]?design|traceer|traceab|issue/i.test(s)) out.add("testprocess");
  if (/diagram|\buml\b|\bc4\b|arc42/i.test(s)) out.add("diagram");
  if (/asp\.?net|ef ?core|entity ?framework|web ?api|\bmvc\b|razor|blazor/i.test(s)) out.add("web");
  if (/test/i.test(s) && !out.has("testprocess")) out.add("test");
  if (!out.size || out.has("web") || out.has("test")) out.add("code");
  return out;
}

// The kind of a file: pipeline, git, diagram, test (a test product), code, report (text of the student) or other.
export function fileKind(file, codeRe) {
  const f = String(file ?? "").replace(/\\/g, "/");
  const base = f.split("/").pop() ?? "";
  if (/(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/i.test(f) || /^(dockerfile|containerfile)(\.[\w-]+)?$/i.test(base) || /\.dockerfile$/i.test(base)
    || /^(docker-)?compose(\.[\w-]+)?\.ya?ml$/i.test(base) || /^\.dockerignore$/i.test(base) || /^azure-pipelines.*\.ya?ml$/i.test(base)
    || /^\.gitlab-ci\.ya?ml$/i.test(base)) return "pipeline";
  if (/^\.git(ignore|attributes)$/i.test(base)) return "git";
  if (/\.(puml|plantuml|pu|iuml|mmd|mermaid|drawio|dio)$/i.test(base)) return "diagram";
  if (/\.(feature|csv|runsettings|http)$/i.test(base)) return "test";
  if (/\.(md|markdown|txt|adoc|json|xlsx?)$/i.test(base) && /test|traceer|traceab|matrix/i.test(base) && !/rapport|report|verslag/i.test(base)) return "test";
  if (codeRe?.test(f)) return "code";
  if (/\.(md|markdown|txt|adoc|asciidoc|rst|tex|docx?|odt|rtf|pdf)$/i.test(base)) return "report";
  return "other";
}

const KINDS = { code: ["code", "other"], test: ["code", "other", "test"], testprocess: ["test"], diagram: ["diagram"], git: ["git"], cloud: ["pipeline"], web: ["code", "other"] };
export const kindsOf = (families) => new Set([...families].flatMap((f) => KINDS[f] ?? []));

// ---- What the student named ----
const DELEGATE_WORD = /(^|[^\p{L}])(uitbested\p{L}*|uitbesteed\p{L}*|delegat\p{L}*)/iu;
const escapeRe = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A prompt that delegates: the skills it names (by id, or by a title of at least 4 letters) among `candidates`, and
// the paths it names (a word with a slash, or a file name with an extension). Null without the word "uitbesteden".
export function parseDelegation(prompt, candidates = []) {
  const text = String(prompt ?? "").slice(0, 20000);
  if (!DELEGATE_WORD.test(text)) return null;
  const lower = text.toLowerCase();
  const skills = candidates.filter((c) => {
    const id = String(c.id ?? "").toLowerCase();
    if (id && new RegExp(`(^|[^\\w.-])${escapeRe(id)}($|[^\\w-]|\\.(?!\\w))`).test(lower)) return true;
    const title = String(c.title ?? "").toLowerCase().trim();
    return title.length >= 4 && lower.includes(title);
  }).map((c) => c.id);
  const ids = new Set(candidates.map((c) => String(c.id ?? "").toLowerCase()));
  const paths = [];
  for (let w of text.split(/[\s"'`]+/)) {
    w = w.replace(/^[([{<]+/, "").replace(/[)\]}>,;:!?]+$/, "").replace(/\.+$/, "");
    if (!w || w.length > 260 || /:\/\//.test(w) || ids.has(w.toLowerCase())) continue;
    if (/[\\/]/.test(w) || /^[\w.-]*[\w-]\.[A-Za-z0-9]{1,10}$/.test(w)) paths.push(w);
  }
  return { skills, paths: [...new Set(paths)].slice(0, 40) };
}

// Did the student name this file? A path that ends in / names a folder (everything in it). A relative path matches
// the end of the file's path, a bare name the file name. Case does not matter (Windows).
export function isNamed(file, named, cwd = ROOT) {
  const f = absPath(file, cwd).toLowerCase();
  for (const w of Array.isArray(named) ? named : []) {
    const p = String(w).replace(/\\/g, "/").toLowerCase();
    const folder = p.endsWith("/");
    const q = p.replace(/\/+$/, "");
    if (!q) continue;
    const absolute = /^([a-z]:)?\//.test(q) || q.startsWith("~");
    if (absolute || q.includes("/")) {
      const a = absPath(q, cwd).toLowerCase();
      if (f === a || f.startsWith(a + "/") && folder) return true;
      if (!absolute && (f.endsWith("/" + q) || (folder && f.includes("/" + q + "/")))) return true;
    } else if (folder ? f.includes("/" + q + "/") : f.endsWith("/" + q)) return true;
  }
  return false;
}

// The delegation of this session that covers a file: the student named the file and a skill whose approval is in
// force, and the file is of a kind that skill covers. The file may not belong (by the paths of the map) to another
// skill. Returns { skill, approval, kind } or a { why } that says what is missing.
export function delegatedFile(data, G, file, st, { cfg, codeRe, cwd = ROOT, skillOfPath = () => null } = {}) {
  const d = st?.delegate;
  if (!d || !Array.isArray(d.skills) || !d.skills.length) return { why: "not-named" };
  if (!isNamed(file, d.paths, cwd)) return { why: "file-not-named" };
  const kind = fileKind(file, codeRe);
  if (kind === "report") return { why: "report" };
  const owner = skillOfPath(file);
  const tasks = allTasks();
  let last = { why: "kind" };
  for (const id of d.skills) {
    const s = delegationOf(data, G, id, { cfg, tasks });
    if (!s.ok) { last = { why: s.code, skill: id }; continue; }
    if (owner && owner.kind !== "zone" && owner.id !== s.skill.id) { last = { why: "other-skill", skill: id }; continue; }
    if (!kindsOf(familiesOf(s.skill)).has(kind)) { last = { why: "kind", skill: id }; continue; }
    return { skill: s.skill, approval: s.approval, kind };
  }
  return last;
}

// The delegations of this session that are in force, for commands: [{ skill, approval, families }].
export function sessionDelegations(data, G, st, { cfg } = {}) {
  const d = st?.delegate;
  if (!d || !Array.isArray(d.skills)) return [];
  const tasks = allTasks();
  return d.skills.map((id) => delegationOf(data, G, id, { cfg, tasks })).filter((s) => s.ok)
    .map((s) => ({ skill: s.skill, approval: s.approval, families: familiesOf(s.skill) }));
}

// ---- Commands in the cloud and on GitHub ----
const CLOUD_LAST = new Set(["az", "azd", "gcloud", "doctl"]); // the verb is the last word before the options
const CLOUD_FIRST = new Set(["kubectl", "helm", "terraform", "tofu", "pulumi", "flyctl", "fly", "heroku", "vercel", "netlify", "railway"]);
const READ_VERB = /^(list|ls|show|get|describe|status|tail|logs?|view|version|help|whoami|plan|output|validate|fmt|exists|check|check-name|query|history|top|events|explain|search|info|inspect|diff|login|logout|browse|watch)$/i;
// null (not a cloud command), "read" or "write".
export function cloudAction(name, args) {
  const words = [];
  for (const a of args) { if (/^-/.test(a)) break; words.push(a); }
  if (name === "docker" || name === "podman") {
    const sub = args.find((a) => !/^-/.test(a)) ?? "";
    return /^(push|manifest|buildx)$/i.test(sub) ? "write" : null;
  }
  let verb;
  if (CLOUD_LAST.has(name)) verb = words[words.length - 1];
  else if (name === "aws") verb = words[1] ?? words[0];
  else if (CLOUD_FIRST.has(name)) verb = words[0];
  else return null;
  if (verb === undefined) return "read";
  return READ_VERB.test(verb) || /^(list|get|describe|show)-/i.test(verb) ? "read" : "write";
}

// gh: null (not gh), { action: "read" } or { action: "write", family } with the kind of skill that may do it
// (null: never in graded work, such as secrets and raw API writes).
const GH_READ = {
  run: /^(list|view|watch)$/, pr: /^(list|view|status|checks|diff)$/, issue: /^(list|view|status)$/, repo: /^(view|list)$/,
  workflow: /^(list|view)$/, release: /^(list|view)$/, label: /^list$/, cache: /^list$/, secret: /^list$/, variable: /^list$/,
  gist: /^(list|view)$/, auth: /^status$/, ruleset: /^(list|view|check)$/,
  // Local settings and extensions: only reading (an extension is code from the network).
  config: /^(get|list)$/, alias: /^list$/, extension: /^(list|search|browse)$/,
};
export function ghAction(args) {
  const [group, sub] = args.filter((a) => !/^-/.test(a));
  if (!group) return { action: "read" };
  if (["search", "browse", "status", "help", "version", "completion"].includes(group)) return { action: "read" };
  if (group === "api") {
    const method = args.findIndex((a) => a === "-X" || a === "--method");
    const m = method !== -1 ? String(args[method + 1] ?? "").toUpperCase() : (args.find((a) => /^--method=/.test(a)) ?? "").split("=")[1]?.toUpperCase();
    const fields = args.some((a) => /^(-f|-F|--field|--raw-field|--input)(=|$)/.test(a));
    return (!m || m === "GET") && !fields ? { action: "read" } : { action: "write", family: null };
  }
  if (GH_READ[group]?.test(sub ?? "")) return { action: "read" };
  // Issues and labels belong to the test process (findings as issues; decision 20), the rest of the repo to Git.
  if (["issue", "label"].includes(group)) return { action: "write", family: "testprocess" };
  if (["pr", "repo", "release", "gist"].includes(group)) return { action: "write", family: "git" };
  if (["workflow", "run", "cache"].includes(group)) return { action: "write", family: "cloud" };
  return { action: "write", family: null };
}
