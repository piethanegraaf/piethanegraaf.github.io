// Delegate (Uitbesteden) in graded work (decisions of 24 Dec 2026: items 40, 40a and 40b, and the line L1-L6).
// Claude builds the work of a skill the student showed in the project, and the student checks it. Per skill of the
// record, and only when all of these hold:
//   1. the rule graded.delegate is on (the student ticks it on the settings page), at AI level 1;
//   2. the skill is at L4, or at L3 with the rule graded.delegate-l3;
//   3. the student finished a task of the skill in the project without a hint (explained, rung 0);
//   4. the teacher approved it: an entry in the approvals file next to the AI-use log, which a pull request in the
//      repo of the assignment added (the teacher reviews and merges it; GitHub mails the request).
// And the student asks for it, in one of two ways:
//   - in the session: "uitbesteden" (or "delegate") with the skill and the files. prompt-gate keeps them in the session state;
//   - for a part of the work (core/work.mjs, #86): Claude named the part with its skills and its files, the harness showed
//     "Claude bouwt: ...", and the student confirmed it with "ja, klopt". Then every skill of the part must be approved.
// Claude writes only in those files, only the kind of work of the skill, no line that shows another skill that is not
// delegated (core/guard.mjs), and never report text. An action in the cloud asks for the student's yes every time.
//
// With more than one assignment each has its own approvals: the file next to its own log.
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
import { ROOT, absPath, gradedAt, soloTasks, familyIds, workKeyOf, gradedSessionsOf, readEvents, eventsStamp, effectiveLevel, loadSession, findSkill, today } from "./lib.mjs";
import { ruleOn } from "./config.mjs";
import { hasCsharpPattern } from "./code-skills.mjs";

export const APPROVAL_FILES = ["goedkeuringen.json", "approvals.json"];
export const PR_RE = /^https:\/\/github\.com\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}\/pull\/\d{1,7}$/;
export const USER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const SKILL_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// The files that may hold the approvals of an assignment (`at`, one of G.list): the setting, or both names in its log folder.
export function approvalPaths(G, at = G?.list[0]) {
  if (!G) return [];
  if (G.approvals) return [G.approvals];
  return APPROVAL_FILES.map((f) => `${at.logDir}/${f}`);
}

// The approvals as the folder has them: { entries, problems }. An entry without a valid skill, pull request or
// teacher does not count; it is a problem that skill.mjs status shows. Never throws.
export function readApprovals(G, at = G?.list[0]) {
  const entries = [], problems = [];
  for (const file of approvalPaths(G, at)) {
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

// Was this task done in this assignment? Its work says so (#85): an exercise of the practice folder, in the same record, does
// not count. An older task has no work: then its folder says it, or a session about graded work when there is one assignment.
function inAssignment(data, G, at, task, sessions) {
  const key = workKeyOf(data, task, sessions, G);
  if (key !== null) return key === at.key;
  if (task.dir && gradedAt(G, path.resolve(ROOT, String(task.dir)))?.key === at.key) return true;
  return G.list.length === 1 && Boolean(task.session && loadSession(task.session)?.graded);
}
// Did the student do this skill alone in this assignment: an explained task without help about it (#83), also when the task was
// about something else that used it (#84)? Like the promotions, a task of a microskill counts for its main skill. Asked for
// many times in one hook, so kept until the events change.
let solo = { stamp: null, known: new Map() };
function doneAlone(data, G, at, skill) {
  const stamp = eventsStamp(), id = `${at.key}|${skill.id}`;
  if (solo.stamp !== stamp) solo = { stamp, known: new Map() };
  if (!solo.known.has(id)) {
    const sessions = gradedSessionsOf(readEvents());
    solo.known.set(id, soloTasks(familyIds(data, skill.id)).some((x) => inAssignment(data, G, at, x, sessions)));
  }
  return solo.known.get(id);
}

// The state of delegation for one skill in an assignment: { ok, code, skill, approval }. code: ok, rule-off, level0, broad,
// no-skill, no-approval, expired, teacher, level, no-task, shared (more assignments with one approvals file). broad: the path of the assignment covers several projects, so nobody
// knows for which one the teacher approved it; then the student adds the folder of this one.
export function delegationOf(data, G, skillId, { cfg, at = G?.list[0] ?? null, day = today() } = {}) {
  const skill = findSkill(data, skillId);
  const out = (code, approval = null) => ({ ok: code === "ok", code, skill: skill ?? null, approval });
  if (!G || !at || !ruleOn("graded.delegate", "graded", cfg)) return out("rule-off");
  if (G.aiLevel !== 1) return out("level0");
  if (at.project) return out("broad");
  // One approvals file for more than one assignment (settings.graded.logDir or approvals): then nobody knows either.
  if (G.list.some((x) => x !== at && x.key !== at.key && approvalPaths(G, x).some((p) => approvalPaths(G, at).includes(p)))) return out("shared");
  if (!skill || skill.kind === "zone") return out("no-skill");
  const mine = readApprovals(G, at).entries.filter((e) => e.skill.toLowerCase() === skill.id.toLowerCase());
  if (!mine.length) return out("no-approval");
  const byTeacher = G.teacher ? mine.filter((e) => e.teacher.toLowerCase() === G.teacher.toLowerCase()) : mine;
  if (!byTeacher.length) return out("teacher", mine[0]);
  const current = byTeacher.filter((e) => !e.until || e.until >= day);
  if (!current.length) return out("expired", byTeacher[0]);
  const approval = current[0];
  const levels = ruleOn("graded.delegate-l3", "graded", cfg) ? ["L3", "L4"] : ["L4"];
  if (!levels.includes(effectiveLevel(data, skill))) return out("level", approval);
  return out(doneAlone(data, G, at, skill) ? "ok" : "no-task", approval);
}

// Every skill with an approval in an assignment, and its state.
export function delegations(data, G, { cfg, at = G?.list[0], day } = {}) {
  if (!G) return [];
  const ids = [...new Set(readApprovals(G, at).entries.map((e) => e.skill))];
  return ids.map((id) => ({ id, ...delegationOf(data, G, id, { cfg, at, ...(day ? { day } : {}) }) }));
}

// ---- What a delegated skill covers (L6: code, diagrams and test products; never report text) ----
// The kind of work of a skill, from its id and title. A skill can be of several kinds.
export function familiesOf(skill) {
  const s = `${skill?.id ?? ""} ${skill?.title ?? ""}`;
  const out = new Set();
  if (/\bgit\b|github|versiebeheer|version control/i.test(s)) out.add("git");
  if (/docker|container|ci\s*\/\s*cd|\bci\b|\bcd\b|pipeline|deploy|cloud|azure/i.test(s) || (/devops/i.test(s) && !out.has("git"))) out.add("cloud");
  // Tests in code, also when the title names the test plan too ("Unit tests (NUnit): grenswaarden, TDD, testplan").
  if (/unit[ -]?tests?\b|integratie|integration|system ?tests?\b|\b[nx]unit\b/i.test(s)) out.add("test");
  else if (/testproces|test[ -]?process|testbasis|test[ -]?basis|testplan|testontwerp|test[ -]?design|traceer|traceab|issue/i.test(s)) out.add("testprocess");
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

// Which of these kinds of diagrams (code-skills.mjs, diagramKinds) do the delegated skills not cover? A skill whose title names
// no kind ("UML-diagrammen") covers them all.
const DIAGRAM_WORDS = { class: /klass|class/i, sequence: /sequen/i, state: /toestand|state/i, component: /component/i, er: /\ber[dm]?\b|entit|datamodel/i, flow: /flow|activit|stroom/i, c4: /\bc4\b|arc42|context/i, usecase: /use ?case/i };
export function uncoveredDiagrams(skills, kinds) {
  const named = skills.filter((s) => familiesOf(s).has("diagram")).map((s) => Object.keys(DIAGRAM_WORDS).filter((k) => DIAGRAM_WORDS[k].test(`${s.id} ${s.title ?? ""}`)));
  return kinds.filter((k) => !named.some((n) => !n.length || n.includes(k)));
}

const KINDS = { code: ["code", "other"], test: ["code", "other", "test"], testprocess: ["test"], diagram: ["diagram"], git: ["git"], cloud: ["pipeline"], web: ["code", "other"] };
export const kindsOf = (families) => new Set([...families].flatMap((f) => KINDS[f] ?? []));

// ---- What the student named ----
// A request starts with the word, or has only words like "ik wil", "graag" and the skill in front of it. In "waarom compileert
// mijn delegate niet?" it is a word of C#, and "dat wil ik niet uitbesteden" is the opposite.
const DELEGATE_WORD = /(?<![\p{L}\p{N}])(uitbested\p{L}*|uitbesteed\p{L}*|besteed(?=.{0,120}?\buit\b)|delegate|delegating)(?![\p{L}\p{N}])/iu;
const LEAD = /^[\s,:;.()#-]*(?:(?:ik|wil|we|ga|gaan|graag|nu|mag|kun|kan|je|even|ook|dan|en|de|het|dit|voor|van|vaardigheid|please|i|want|to|would|like|now|also|and|then|the|this|for|skill)[\s,:;.()#-]+)*$/iu;
const NOT = /(?<![\p{L}\p{N}])(niet|geen|nooit|stop|stoppen|zelf|not|don['\u2019]?t|never|no longer|myself)(?![\p{L}\p{N}])/iu;
const escapeRe = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A prompt that delegates ("uitbesteden ood.klassen-properties: Domain/Bank.cs"): the skills it names (by id, or by a title of
// at least 4 letters) among `candidates`, and the paths it names (a word with a slash, or a file name with an extension).
// { stop: true, skills } when the student takes it back: those skills, or everything when it names none. A question and any
// other use of the word is null.
export function parseDelegation(prompt, candidates = []) {
  const text = String(prompt ?? "").slice(0, 20000);
  const word = DELEGATE_WORD.exec(text);
  if (!word || /\?/.test(text)) return null;
  const lower = text.toLowerCase();
  const skills = candidates.filter((c) => {
    const id = String(c.id ?? "").toLowerCase();
    if (id && new RegExp(`(^|[^\\w.-])${escapeRe(id)}($|[^\\w-]|\\.(?!\\w))`).test(lower)) return true;
    const title = String(c.title ?? "").toLowerCase().trim();
    return title.length >= 4 && lower.includes(title);
  }).map((c) => c.id);
  // The words of the student, without the names of skills and files.
  const names = candidates.flatMap((c) => [c.id, c.title]).map((x) => String(x ?? "").toLowerCase().trim()).filter((x) => x.length >= 4).sort((a, b) => b.length - a.length);
  const plain = (s) => names.reduce((x, n) => x.split(n).join(" "), s).replace(/\S*[\\/]\S*|\S+\.[a-z0-9]\S*/g, " ");
  // "delegate" is a word of C# too, so there the "not" has to stand right in front of it ("don't delegate").
  const before = plain(lower.slice(0, word.index));
  if (NOT.test(/^delegat/i.test(word[0]) ? before.split(/\s+/).slice(-4).join(" ") : plain(lower))) return { stop: true, skills, paths: [] };
  if (!LEAD.test(before)) return null;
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

// A skill about C# covers no other programming language: the guard cannot see there what the lines show.
const OTHER_LANGUAGE = /\.([mc]?[jt]sx?|vue|svelte|py|java|kt|go|rs|php|rb|sql|ps1|sh|vb|fsx?|cpp|cc|h|swift|dart|r|lua)$/i;
const speaks = (skill, file) => !(hasCsharpPattern(skill) && OTHER_LANGUAGE.test(String(file)));
const links = (approvals) => [...new Set(approvals.map((a) => a.pr))].join(", ");
// May Claude build in this file? { skills, pr, kind, part } or { why, skill } with what is missing.
// - The student named the file and a skill in this session (st.delegate). The file may not belong (by the paths of the map) to
//   another skill.
// - Or the file is in confirmed parts of the work (`parts`): then every skill of those parts, and the skill of the file itself,
//   is delegated.
// The file is of a kind the skill covers. `diagram`: the change only touches the diagrams in a text file, so for a skill about
// diagrams that is no report text. `diagrams`: the kinds of diagrams in the change, each of which must be delegated.
export function delegatedFile(data, G, file, st, { cfg, codeRe, cwd = ROOT, skillOfPath = () => null, parts = [], diagram = false, diagrams = [] } = {}) {
  const at = gradedAt(G, file, cwd) ?? G.list[0];
  const owner = skillOfPath(file), own = owner && owner.kind !== "zone" ? owner : null;
  const kind = diagram ? "diagram" : fileKind(file, codeRe);
  const covers = (skills) => skills.some((s) => kindsOf(familiesOf(s)).has(kind) && speaks(s, file));
  const other = (skills) => (kind === "diagram" ? uncoveredDiagrams(skills, diagrams) : []);
  let last = { why: "not-named" };
  const d = st?.delegate;
  if (Array.isArray(d?.skills) && d.skills.length) {
    if (!isNamed(file, d.paths, cwd)) last = { why: "file-not-named" };
    else if (kind === "report") return { why: "report" };
    else for (const id of d.skills) {
      const s = delegationOf(data, G, id, { cfg, at });
      if (!s.ok) last = { why: s.code, skill: id };
      else if (own && own.id !== s.skill.id) last = { why: "other-skill", skill: id };
      else if (!covers([s.skill])) last = { why: "kind", skill: id };
      else if (other([s.skill]).length) last = { why: "diagram", skill: other([s.skill]).join(", ") };
      else return { skills: [s.skill], pr: s.approval.pr, kind, part: null };
    }
  }
  if (!parts.length) return last;
  if (kind === "report") return { why: "report" };
  const ids = [...new Set([...parts.flatMap((p) => p.skills), ...(own ? [own.id] : [])])];
  const all = ids.map((id) => ({ id, ...delegationOf(data, G, id, { cfg, at }) }));
  const open = all.find((s) => !s.ok);
  if (open) return { why: open.code, skill: open.id };
  const skills = all.map((s) => s.skill);
  if (covers(skills) && other(skills).length) return { why: "diagram", skill: other(skills).join(", ") };
  return covers(skills) ? { skills, pr: links(all.map((s) => s.approval)), kind, part: parts[0].name } : { why: "kind", skill: ids.join(", ") };
}

// The delegations that are in force, for commands: [{ skill, approval, families }]. The skills the student named in this
// session, and those of the confirmed parts of this work (`parts`) that Claude builds: every skill of the part is delegated.
// `part`: only by a part, so what it covers is the work of that part (building waits until Claude wrote in it, guard.mjs).
export function sessionDelegations(data, G, st, { cfg, at = G?.list[0], parts = [] } = {}) {
  const state = (id) => delegationOf(data, G, id, { cfg, at });
  const named = Array.isArray(st?.delegate?.skills) ? st.delegate.skills : [];
  const built = parts.filter((p) => p.skills.length && p.skills.every((id) => state(id).ok)).flatMap((p) => p.skills);
  return [...new Set([...named, ...built])].map(state).filter((s) => s.ok)
    .map((s) => ({ skill: s.skill, approval: s.approval, families: familiesOf(s.skill), part: !named.includes(s.skill.id) }));
}

// ---- Commands in the cloud and on GitHub ----
const CLOUD_LAST = new Set(["az", "azd", "gcloud", "doctl"]); // the verb is the last word before the options
const CLOUD_FIRST = new Set(["kubectl", "helm", "terraform", "tofu", "pulumi", "flyctl", "fly", "heroku", "vercel", "netlify", "railway"]);
const READ_VERB = /^(list|ls|show|get|describe|status|tail|logs?|view|version|help|whoami|plan|output|validate|fmt|exists|check|check-name|query|history|top|events|explain|search|info|inspect|diff|login|logout|browse|watch)$/i;
const WRITE_VERB = /^(apply|create|delete|destroy|deploy|rm|rb|mb|cp|mv|sync|patch|edit|replace|scale|rollout|run|exec|set|unset|add|remove|install|upgrade|uninstall|rollback|push|up|down|import|taint|untaint|update|start|stop|restart|promote|publish|label|annotate|drain|cordon|expose|env|secrets?|config|put|invoke|assign|enable|disable|reset|link)$|^(put|create|delete|update|start|stop|run|terminate|attach|detach|modify)-/i;
const HELP = /^(--?version|-v|--?help|-h)$/i;
// null (not a cloud command), "read" or "write". An option in front of the verb can have a value ("kubectl -n prod apply"), so
// then every word counts: one that writes makes it a write, and without a word that reads nobody knows, so it writes too.
export function cloudAction(name, args) {
  const words = [];
  for (const a of args) { if (/^-/.test(a)) break; words.push(a); }
  const all = args.filter((a) => !/^-/.test(a));
  if (name === "docker" || name === "podman") {
    const sub = all[0] ?? "", rest = all.slice(1);
    if (/^(push|manifest|buildx)$/i.test(sub)) return "write";
    // An option with a value in front ("docker --context az push x").
    if (/^-/.test(args[0] ?? "") && all.some((w) => /^push$/i.test(w))) return "write";
    if (/^(compose|image)$/i.test(sub)) return rest.some((w) => /^push$/i.test(w)) ? "write" : null;
    return /^(stack|service|swarm)$/i.test(sub) && !rest.some((w) => READ_VERB.test(w) || /^ps$/i.test(w)) ? "write" : null;
  }
  let verb;
  if (CLOUD_LAST.has(name)) verb = words[words.length - 1];
  else if (name === "aws") verb = words[1] ?? words[0];
  else if (CLOUD_FIRST.has(name)) verb = words[0];
  else return null;
  if (verb === undefined) {
    if (args.some((a) => HELP.test(a))) return "read";
    if (!args.length) return name === "vercel" ? "write" : "read"; // only "vercel" deploys without a word
    return all.some((w) => READ_VERB.test(w) || /^(list|get|describe|show)-/i.test(w)) && !all.some((w) => WRITE_VERB.test(w)) ? "read" : "write";
  }
  return READ_VERB.test(verb) || /^(list|get|describe|show)-/i.test(verb) ? "read" : "write";
}

// git with a delegated Git skill: commit, push, branches and what belongs to them. Not what brings in content from outside the repo
// (a patch, another folder), hides something in it, turns checks off, or overwrites the history: that is the student's proof.
export function gitDelegable(sub, rest) {
  if (/^(am|apply|update-index|update-ref|hash-object|fast-import|filter-branch|filter-repo|replace|submodule|bundle|config)$/.test(sub)) return false;
  if (rest.some((a) => /^--no-verify$/.test(a)) || (sub === "commit" && rest.some((a) => /^-[a-z]*n[a-z]*$/.test(a)))) return false;
  if (sub === "push") return !rest.some((a) => /^(-f|--force.*|--mirror|--delete|-d|--prune)$/.test(a) || /^-[a-z]*f/.test(a) || /^[+:]/.test(a));
  if (/^(pull|fetch|remote|merge)$/.test(sub)) return !rest.some((a) => /^(\.{0,2}[\\/]|~|[a-z]:|file:)/i.test(a));
  return true;
}

// gh: null (not gh), { action: "read" } or { action: "write", family, ask } with the kind of skill that may do it
// (null: never in graded work, such as secrets and raw API writes), and `ask` when the student says yes every time.
const GH_READ = {
  run: /^(list|view|watch)$/, pr: /^(list|view|status|checks|diff)$/, issue: /^(list|view|status)$/, repo: /^(view|list)$/,
  workflow: /^(list|view)$/, release: /^(list|view)$/, label: /^list$/, cache: /^list$/, secret: /^list$/, variable: /^list$/,
  gist: /^(list|view)$/, auth: /^status$/, ruleset: /^(list|view|check)$/,
  // Local settings and extensions: only reading (an extension is code from the network).
  config: /^(get|list)$/, alias: /^list$/, extension: /^(list|search|browse)$/,
};
export function ghAction(all) {
  // -R owner/repo can stand anywhere, also in front of the command.
  const args = all.filter((a, i) => !/^(-R|--repo)$/.test(a) && !/^(-R|--repo)$/.test(all[i - 1] ?? ""));
  const [group, sub] = args.filter((a) => !/^-/.test(a));
  if (!group) return { action: "read" };
  if (["search", "browse", "status", "help", "version", "completion"].includes(group)) return { action: "read" };
  if (group === "api") {
    // A GraphQL query is sent like a change; only a mutation is one.
    if (sub === "graphql") return args.some((a) => /\bmutation\b|^--input/i.test(a)) ? { action: "write", family: null } : { action: "read" };
    const method = args.findIndex((a) => a === "-X" || a === "--method");
    const m = method !== -1 ? String(args[method + 1] ?? "").toUpperCase() : (args.find((a) => /^--method=/.test(a)) ?? "").split("=")[1]?.toUpperCase();
    const fields = args.some((a) => /^(-f|-F|--field|--raw-field|--input)(=|$)/.test(a));
    return (!m || m === "GET") && !fields ? { action: "read" } : { action: "write", family: null };
  }
  if (GH_READ[group]?.test(sub ?? "")) return { action: "read" };
  // Issues and labels belong to the test process (findings as issues; decision 20), the rest of the repo to Git.
  if (["issue", "label"].includes(group)) return { action: "write", family: "testprocess" };
  // A review is a verdict of a person. Merging a pull request (that is also how a teacher approves a delegation) and changing the
  // repo itself (who may see it) ask for the student's yes every time, like the cloud.
  if (group === "pr" && sub === "review") return { action: "write", family: null };
  if ((group === "pr" && sub === "merge") || ["repo", "gist"].includes(group)) return { action: "write", family: "git", ask: true };
  if (["pr", "release"].includes(group)) return { action: "write", family: "git" };
  if (["workflow", "run", "cache"].includes(group)) return { action: "write", family: "cloud" };
  return { action: "write", family: null };
}
