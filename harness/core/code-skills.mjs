// Which skills the learner's own new code uses (review of 24 December 2026, #84).
//
// A task in project work is rarely about one skill: a test that refuses an overlapping reservation also uses dates,
// loops and classes. Such a task counted for the skill of its folder only, so a skill that was used without help left
// no trace. This file finds the other skills, from what the learner typed since the last task:
//
//   baseline    .learning/state/code-<project>.json: per file a short hash of every line, at the moment of the last task.
//               Hashes only, never code. Lines Claude wrote are added to it (guard.mjs), so they are never the learner's.
//   codeDelta   the lines that are new since then, in the files that changed.
//   skillsIn    the skills whose pattern occurs in those lines.
//
// A hit only says that a skill was used. It is no evidence yet: it counts for that skill after an explanation that
// covers it (lib.mjs, evidenceTasks). No network, no shell, and git only by reading its log (git.mjs).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ROOT, LEARN, STATE_DIR, codeExtRe, skillForPath, isSensitive, isMicro, isOtherFamily, familyOf, findSkill, effectiveLevel, gradedOf, rel } from "./lib.mjs";
import { movedSince } from "./git.mjs";

// Files a learner works in, also without a pattern: a page, a setting, a script, a drawing.
const SOURCE = /\.(md|razor|cshtml|html?|s?css|[mc]?jsx?|tsx?|json|xml|xaml|sql|ya?ml|csv|txt|http|puml|drawio|props|targets|config|py|java|kt|go|rs|php|rb|vue|svelte)$|^Dockerfile$/i;
const SKIP_DIR = /^(bin|obj|\.vs|\.vscode|\.idea|\.git|\.claude|\.opencode|\.learning|node_modules|TestResults|packages|Migrations)$/i;
const MAX_ENTRIES = 6000, MAX_FILES = 800, MAX_BYTES = 512 * 1024;
// More new lines than this at once is not typing: a copied project, a generator. Then nothing is read from it.
export const MAX_DELTA = 400;

const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
export const baselineFile = (root = ROOT) => path.join(STATE_DIR, `code-${sha(path.resolve(root)).slice(0, 12)}.json`);

// ---------- Lines ----------
// A line without its spaces at the ends, or null when it says nothing (empty, only brackets).
const meaning = (line) => { const s = String(line).trim().replace(/\s+/g, " "); return s && !/^[{}()[\];,\s]*$/.test(s) ? s : null; };
const HASH = 8;
const hashLine = (s) => sha(s).slice(0, HASH);
export const linesOf = (text) => String(text ?? "").split(/\r?\n/).map(meaning).filter(Boolean);
const pack = (lines) => lines.map(hashLine).join("");
function unpack(s) {
  const n = new Map();
  for (let i = 0; i + HASH <= String(s ?? "").length; i += HASH) { const h = s.slice(i, i + HASH); n.set(h, (n.get(h) ?? 0) + 1); }
  return n;
}
const take = (known, h) => { const n = known.get(h) ?? 0; if (!n) return false; known.set(h, n - 1); return true; };

// ---------- Files ----------
// Is this file (relative to the project) work of a project: code, a page, a setting, a text? Not what a build or the harness makes.
export const isSource = (data, r) => Boolean(r) && (codeExtRe(data).test(r) || SOURCE.test(r.split("/").pop())) && !r.split("/").slice(0, -1).some((d) => SKIP_DIR.test(d));
// The learner's files in this project: code (settings.codeExtensions, codeFiles) and Markdown (a diagram).
function projectFiles(data, { source = false } = {}) {
  const code = codeExtRe(data), out = [];
  // The AI-use log in the repo of an assignment is written by the hooks, and can quote a diagram from the chat. So is the record.
  const byHooks = new Set([LEARN, ...(gradedOf(data)?.list ?? []).map((x) => x.logDir)].map((x) => rel(x)).filter(Boolean));
  let budget = MAX_ENTRIES;
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (budget-- <= 0 || out.length >= MAX_FILES) return;
      const f = (dir ? dir + "/" : "") + e.name;
      if (e.isDirectory()) { if (!SKIP_DIR.test(e.name) && !byHooks.has(f)) walk(f); continue; }
      if (!code.test(e.name) && !(source ? SOURCE : /\.md$/i).test(e.name)) continue;
      try { const s = fs.statSync(path.join(ROOT, f)); if (s.size <= MAX_BYTES) out.push({ file: f, mtime: s.mtimeMs }); } catch { /* gone */ }
    }
  };
  walk("");
  return out;
}
const read = (f) => { try { return fs.readFileSync(path.join(ROOT, f), "utf8"); } catch { return ""; } };
// The clock of a file system can lag a few ms behind the clock of the program.
const LAG = 50;
const unchangedSince = (f, at) => f.mtime <= at - LAG;

// ---------- The baseline ----------
// What Claude wrote since the baseline (guard.mjs): one line per write, { at, f: file, l: hashes of its lines, b and h: hash of
// the whole file before and after it }, or without l, b and h when the lines are not known (through the shell; f can be a
// folder, "src/", or "/" for the whole project). g: 1 when only the form changed (the gray zone of graded work): then the work
// stays whose it was. This file is only ever added to, because the guard runs several times at once when Claude writes
// several files.
const claudeFile = () => baselineFile().replace(/\.json$/, ".claude.jsonl");
const CLAUDE_LAG = 5000; // a write is noted just before it happens, so also one from right before the baseline
function claudeSince(at) {
  let text = "";
  try { text = fs.readFileSync(claudeFile(), "utf8"); } catch { return []; }
  return text.split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((x) => x && typeof x.f === "string" && Number(x.at) >= at - (typeof x.l === "string" ? CLAUDE_LAG : 0));
}
// A whole file, without its layout: an editor that indents again or adds an empty line changed nothing.
const wholeHash = (text) => sha(String(text).replace(/^\uFEFF/, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join("\n")).slice(0, 16);
function noteClaude(list) {
  if (!list.length) return;
  const at = Date.now();
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.appendFileSync(claudeFile(), list.map((x) => JSON.stringify({ at, ...x }) + "\n").join(""));
  } catch { /* never break a hook */ }
}
// The baseline: { at, files: { file: hashes of its lines }, whole: { file: hash of the file } }. With Claude's lines added to
// files, the files it had itself (known), the files Claude changed through the shell (claude), and everything Claude wrote
// since then, in any session (wrote).
export function loadBaseline() {
  let b = null;
  try { b = JSON.parse(fs.readFileSync(baselineFile(), "utf8")); } catch { return null; }
  if (!b || typeof b !== "object" || !b.files || !Number.isFinite(b.at)) return null;
  b.known = new Set(Object.keys(b.files));
  b.claude = [];
  b.wrote = claudeSince(b.at);
  for (const x of b.wrote) { if (typeof x.l === "string") b.files[x.f] = (b.files[x.f] ?? "") + x.l; else b.claude.push(x.f); }
  return b;
}
function store(b) {
  try { fs.mkdirSync(STATE_DIR, { recursive: true }); fs.writeFileSync(baselineFile(), JSON.stringify(b) + "\n"); } catch { /* never break a hook */ }
}
// Everything that is there now is known. Called after every logged task, and once when there is no baseline yet.
// `git`: only because other commits came in. Then lines the learner typed before that are no longer seen as new.
export function saveBaseline(data, now = Date.now(), { git = false } = {}) {
  const old = loadBaseline(), files = {}, whole = {};
  for (const f of projectFiles(data)) {
    const same = old && old.known.has(f.file) && old.whole?.[f.file] && unchangedSince(f, old.at), text = same ? "" : read(f.file);
    files[f.file] = same ? old.files[f.file] : pack(linesOf(text));
    whole[f.file] = same ? old.whole[f.file] : wholeHash(text);
  }
  store({ at: now, files, whole, ...(git ? { git } : {}) });
  // The lines Claude wrote before this are in the files now, so a long list can go.
  try {
    if (fs.statSync(claudeFile()).size > 512 * 1024) fs.writeFileSync(claudeFile(), claudeSince(now).map((x) => JSON.stringify(x) + "\n").join(""));
  } catch { /* no list yet */ }
}
// A baseline at the start of the work, and a new one after a pull, a merge or another branch: what came in with git may
// be someone else's work, so it never counts as typed by the learner.
export function ensureBaseline(data) {
  const b = loadBaseline();
  if (!b || movedSince(b.at)) saveBaseline(data, Date.now(), { git: Boolean(b) });
}
// The lines a write adds: what is in `after` and not yet in `before`.
export function addedLines(before, after) {
  const known = unpack(pack(linesOf(before)));
  return linesOf(after).filter((l) => !take(known, hashLine(l)));
}
// Lines Claude is allowed to write (guard.mjs): from now on known, so they never count as the learner's. `full`: the whole
// file, { before, after }, when the guard knows it.
const marks = (full) => (full ? { b: wholeHash(full.before), h: wholeHash(full.after) } : {});
export const noteClaudeLines = (file, lines, full = null) => noteClaude(lines.length || full ? [{ f: file, l: pack(lines), ...marks(full) }] : []);

// Claude only changed the form (the gray zone of graded work): a name, the layout, a line taken out, a file moved. The work stays
// whose it was: a line the learner typed since the last task is still new under its new name, every other line is known. With
// only a list of files: moved or taken out through the shell.
export function noteClaudeForm(file, full = null) {
  if (!full) return noteClaude(file.map((f) => ({ f, l: "", g: 1 })));
  const old = addedLines(full.after, full.before);
  let added = addedLines(full.before, full.after);
  if (full.exists) {
    const known = unpack(loadBaseline()?.files[file]);
    const typed = unpack(pack(linesOf(full.before).filter((l) => !take(known, hashLine(l)))));
    if (added.length === old.length) added = added.filter((l, i) => !take(typed, hashLine(old[i])));
    else if (old.length && old.every((l) => take(typed, hashLine(l)))) added = []; // a line of the learner, written out over more lines
  }
  // A new file with code that stood in another one (a split): what the learner typed since the last task is still new here.
  if (!full.exists) {
    const known = new Set(Object.values(loadBaseline()?.files ?? {}).flatMap((x) => [...unpack(x).keys()]));
    added = added.filter((l) => known.has(hashLine(l)));
  }
  noteClaude([{ f: file, l: pack(added), g: 1, ...marks(full) }]);
}

// Files Claude changed through the shell (guard.mjs): there the lines are not known, so until the next baseline nothing in
// them counts as typed by the learner. A name that ends in "/" is a folder ("" is the whole project).
export const noteClaudeFile = (files) => noteClaude(files.map((f) => ({ f: f || "/" })));

const covers = (x, f) => x.f === "/" || x.f === f || (x.f.endsWith("/") && f.startsWith(x.f));
// What Claude wrote since the baseline, in any session: { lines, files, since, form }, lines and files 0 when it wrote nothing or
// only changed the form (then `form` is true). since: the moment of the baseline.
export function claudeDelta() {
  const base = loadBaseline(), wrote = (base?.wrote ?? []).filter((x) => x.l !== "" && !x.g);
  return { since: base?.at ?? 0, form: !wrote.length && (base?.wrote ?? []).length > 0, lines: wrote.reduce((n, x) => n + (x.l?.length ?? 0) / HASH, 0), files: new Set(wrote.map((x) => x.f)).size };
}
// Did the learner change anything since the baseline? A file counts when it was different somewhere between the baseline, the
// writes of Claude and now; saving it again without a change does not count. So a line taken out or moved, a page or a setting
// counts too, which gives no new line of code. After a write through the shell nobody knows what the file was. null: nobody knows at all
// (no baseline, or git moved the files).
export function learnerChanged(data) {
  const base = loadBaseline();
  if (!base || base.git || movedSince(base.at)) return null;
  const now = projectFiles(data, { source: true }), tracked = codeExtRe(data);
  for (const f of now) {
    if (unchangedSince(f, base.at)) continue;
    const writes = base.wrote.filter((x) => covers(x, f.file));
    let was = base.whole?.[f.file] ?? (!base.known.has(f.file) && (tracked.test(f.file) || /\.md$/i.test(f.file)) ? wholeHash("") : null);
    if (!writes.length && !was) return true; // a page or a setting: only its date is known
    for (const x of writes) {
      if (x.at < base.at && x.b !== was) continue; // written just before the baseline, so in it already
      if (was && x.b && x.b !== was) return true;
      was = x.h ?? null;
    }
    if (was && wholeHash(read(f.file)) !== was) return true;
  }
  const present = new Set(now.map((f) => f.file));
  return [...base.known].some((f) => !present.has(f) && !base.wrote.some((x) => covers(x, f)));
}

// { known, sinceTask, big, files: [{ file, lines }], n }: the lines that are new since the baseline. known: false without a
// baseline, or when git moved the files since (then nobody knows what the learner typed). sinceTask: false when git moved
// them before, since the last task: there may have been more. Lines of a file that is gone
// are not new when they turn up elsewhere: a file that was renamed or split is no new code.
export function codeDelta(data) {
  const base = loadBaseline();
  if (!base || movedSince(base.at)) return { known: false, sinceTask: false, big: false, files: [], n: 0 };
  const now = projectFiles(data);
  const present = new Set(now.map((f) => f.file));
  const gone = new Map();
  for (const [f, packed] of Object.entries(base.files)) if (!present.has(f)) for (const [h, n] of unpack(packed)) gone.set(h, (gone.get(h) ?? 0) + n);
  const byClaude = (f) => base.claude.some((c) => covers({ f: c }, f));
  const files = [];
  let n = 0;
  for (const f of now) {
    if (unchangedSince(f, base.at) || byClaude(f.file)) continue;
    const known = unpack(base.files[f.file]);
    const lines = linesOf(read(f.file)).filter((l) => { const h = hashLine(l); return !take(known, h) && !take(gone, h); });
    if (lines.length) { files.push({ file: f.file, lines }); n += lines.length; }
  }
  return { known: true, sinceTask: !base.git, big: n > MAX_DELTA, files, n };
}

// ---------- Patterns ----------
// C#, on one line at a time, without comments and the contents of strings. Only what a pattern can show with
// confidence: polymorphism, SOLID, refactoring or debugging are not here. Those count through [trede N #id], through
// the part of the plan (work.mjs), or as a task of their own ("af: <what> #<id>").
const TYPE = String.raw`[A-Z]\w*`;
const FRAMEWORK_BASE = /(?:Exception|Controller|ControllerBase|DbContext|ComponentBase|Attribute|Fact|TestFixture)$/;
const basesOf = (l) => {
  const m = l.match(/\b(?:class|record)\s+\w+(?:<[^>]*>)?(?:\([^)]*\))?\s*:\s*([^{]+)/);
  return m ? m[1].split(",").map((x) => x.trim().replace(/[<(].*$/, "")).filter(Boolean) : [];
};
const isInterfaceName = (n) => /^I[A-Z]/.test(n);
const RE = {
  ctor: new RegExp(String.raw`^(?:public|internal|protected)\s+${TYPE}\s*\([^)]*\)\s*(?::\s*(?:base|this)\s*\(.*|\{.*|=>.*)?$`),
  field: new RegExp(String.raw`^(?:public|private|protected|internal)\s+(?:readonly\s+)?(${TYPE})\??\s+\w+\s*(?:\{|;|=)`),
  cast: new RegExp(String.raw`\bis\s+(?:not\s+)?${TYPE}\s+\w+|\bas\s+${TYPE}\b`),
  value: new RegExp(String.raw`\brecord\s+(?:struct\s+|class\s+)?${TYPE}|\bstruct\s+${TYPE}|\bwith\s*\{`),
};
export const CODE_PATTERNS = {
  "cs.basis": (l) => /\b(?:for|foreach|while)\s*\(/.test(l),
  "cs.basis.datum-tijd": (l) => /\b(?:DateTime|DateTimeOffset|DateOnly|TimeOnly|TimeSpan)\b/.test(l),
  "cs.basis.decimal-afronden": (l) => /\bMath\.(?:Round|Ceiling|Floor)\(|\bdecimal\.Round\(/.test(l),
  "cs.basis.linq-groupby": (l) => /\.GroupBy\(/.test(l),
  "cs.basis.strings": (l) => /\bStringBuilder\b/.test(l),
  "ood.klassen-properties": (l) => /\{\s*get\b/.test(l) || RE.ctor.test(l),
  "ood.overerving": (l) => basesOf(l).some((b) => !isInterfaceName(b) && !FRAMEWORK_BASE.test(b)) || /\)\s*:\s*base\s*\(/.test(l)
    || /\b(?:abstract|virtual)\b/.test(l) || /\boverride\b(?!\s+(?:string\s+ToString|bool\s+Equals|int\s+GetHashCode)\b)/.test(l),
  "ood.interfaces": (l) => /\binterface\s+I[A-Z]\w*/.test(l) || basesOf(l).some((b) => isInterfaceName(b)),
  "ood.encapsulatie": (l) => /\bprivate\s+set\b/.test(l) || /\bprivate\s+(?:readonly\s+)?[\w<>[\],?]+\s+_\w+\s*(?:=|;)/.test(l) || /\bIReadOnly(?:List|Collection|Dictionary)<|\.AsReadOnly\(/.test(l),
  "ood.associaties": (l, types) => [...l.matchAll(/\b(?:List|IList|ICollection|IReadOnlyList|IReadOnlyCollection|IEnumerable|HashSet)<(\w+)>/g)].some((m) => types.has(m[1])),
  "ood.aggregatie-compositie": (l, types) => { const m = l.match(RE.field); return Boolean(m && types.has(m[1])); },
  "ood.exceptions": (l) => /\bthrow\s+new\b/.test(l) || /\bclass\s+\w+Exception\b/.test(l) || /\bcatch\s*(?:\(|$)/.test(l),
  "ood.generics-dictionary": (l) => /\b(?:class|interface|record)\s+\w+<\w+/.test(l) || /\bwhere\s+T\w*\s*:/.test(l) || /\bI?(?:ReadOnly)?Dictionary</.test(l),
  "ood.casting": (l) => RE.cast.test(l),
  "ood.object-methodes": (l) => /\boverride\s+(?:string\s+ToString|bool\s+Equals|int\s+GetHashCode)\b/.test(l),
  "ood.logging": (l) => /\bILogger<|\.Log(?:Trace|Debug|Information|Warning|Error|Critical)\(/.test(l),
  "cs.static": (l) => /\bstatic\b/.test(l) && !/\bstatic\s+(?:async\s+)?(?:void|int|Task(?:<int>)?)\s+Main\b|\busing\s+static\b/.test(l),
  "cs.records-structs": (l) => RE.value.test(l),
  "cs.extra": (l) => /\bsealed\s|\bthis\s*\[|\boperator\s*[-+*/%=<>!]/.test(l),
  "cs.async": (l) => /\bawait\s/.test(l),
  "cs.csv-import": (l) => /\bCsvReader\b|\bCsvHelper\b/.test(l),
  "arch.lagen": (l) => /\[ApiController\]|\bServices\.Add(?:Scoped|Transient|Singleton)\b/.test(l),
  "web.aspnet-efcore": (l) => /\bDbSet<|\bDbContext\b|\.Map(?:Get|Post|Put|Delete)\(|\[Http(?:Get|Post|Put|Delete)\b/.test(l),
  "web.api": (l) => /\[ApiController\]|\.Map(?:Get|Post|Put|Delete)\(|\[Http(?:Get|Post|Put|Delete)\b/.test(l),
  "data.ef-core": (l) => /\bDbSet<|\bDbContext\b|\.Include\(|\.AsNoTracking\(/.test(l),
  "pattern.strategy": (l) => /\b(?:interface\s+I\w*Strateg(?:y|ie)|class\s+\w+Strateg(?:y|ie))\b/.test(l),
  "pattern.factory": (l) => /\b(?:interface\s+I\w*Factory|class\s+\w+Factory)\b/.test(l),
  "pattern.observer": (l) => /\bevent\s+\w|\bIObserv(?:er|able)</.test(l),
  "test.unit-tests": (l) => /^\[(?:Test|TestCase|Fact|Theory|TestMethod)\b|\bAssert\./.test(l),
  "test.unit": (l) => /^\[(?:Test|TestCase|Fact|Theory|TestMethod)\b|\bAssert\./.test(l),
  "test.integratie": (l) => /\bWebApplicationFactory\b/.test(l),
};
// A diagram in Markdown, and a file whose name says it.
const DIAGRAMS = [[/^classDiagram\b/, "uml.klassendiagram"], [/^stateDiagram/, "uml.toestandsdiagram"], [/^sequenceDiagram\b/, "uml.sequentiediagram"]];
// The kinds of diagrams in a text: "class", "sequence", "state", "component", "er", "flow", "c4", "usecase". Mermaid says it on its
// first line; PlantUML shows it by its words. An empty list: nobody can tell (a drawing in XML).
const MERMAID_KINDS = [[/^classDiagram/, "class"], [/^sequenceDiagram/, "sequence"], [/^stateDiagram/, "state"], [/^erDiagram/, "er"], [/^(flowchart|graph)\b/, "flow"], [/^C4/, "c4"], [/^(journey|gantt|pie|mindmap|timeline|gitGraph|quadrantChart|requirementDiagram|sankey|xychart|block|packet|architecture|kanban)/, "other"]];
const PLANT_KINDS = [[/^\s*(?:abstract\s+class|abstract|class|interface|enum|annotation)\s+["\w]/m, "class"], [/^\s*(?:participant|autonumber|activate|deactivate)\b/m, "sequence"], [/\[\*\]/, "state"],
  [/^\s*(?:component|node|artifact|cloud)\b|^\s*\[[^\]\n]+\]/m, "component"], [/^\s*(?:usecase\b|\(.+\))/m, "usecase"], [/^\s*entity\s+["\w]+.*\{/m, "er"], [/^\s*["\w]+\s*<?-{1,2}>{1,2}\s*["\w]+\s*:/m, "sequence"]];
export const mermaidBlocks = (text) => (String(text ?? "").replace(/\r\n?/g, "\n").match(/^\s*```mermaid[\s\S]*?^\s*```\s*$/gm) ?? []);
export function diagramKinds(file, text) {
  const mermaid = (s) => { const l = String(s).split("\n").map((x) => x.trim()).find((x) => x && !/^(```|%%|---|title:|config:)/.test(x)) ?? ""; return MERMAID_KINDS.find(([re]) => re.test(l))?.[1] ?? null; };
  if (/\.(md|markdown)$/i.test(file)) return [...new Set(mermaidBlocks(text).map(mermaid).filter(Boolean))];
  if (/\.(mmd|mermaid)$/i.test(file)) return [mermaid(text)].filter(Boolean);
  if (/\.(puml|plantuml|pu|iuml)$/i.test(file)) { const body = String(text ?? "").replace(/^\s*'.*$/gm, ""); const kind = PLANT_KINDS.find(([re]) => re.test(body))?.[1]; return kind ? [kind] : []; }
  return [];
}
const BY_FILE = [[/(^|\/)Dockerfile$|(^|\/)\.github\/workflows\/[^/]+\.ya?ml$|(^|\/)azure-pipelines[^/]*\.ya?ml$/i, "devops.container-cicd"]];
const CSHARP = /\.(cs|razor|cshtml)$/i;
const isTestSkill = (id) => /^test\./.test(id);
export const hasCsharpPattern = (s) => Boolean(s && CODE_PATTERNS[s.id]);
// The skills a pattern can see. For the others only a hint with an id, the plan or "af:" says that they were used.
export const hasPattern = (s) => Boolean(s && (CODE_PATTERNS[s.id] || [...DIAGRAMS, ...BY_FILE].some(([, id]) => id === s.id) || ownWords(s).length));

// A line without its comment and with empty strings: a word in a text or a comment is no use of a skill.
export const codeOnly = (l) => String(l).replace(/@?\$?@?"(?:[^"\\]|\\.)*"/g, '""').replace(/\/\/.*$/, "").replace(/\/\*.*?\*\//g, " ").trim();
// A microskill or a skill the learner added has no pattern here. Its own keywords that can be a name in code
// (one word of at least 4 characters) are its pattern: "groupby", "timespan".
const ownWords = (s) => (CODE_PATTERNS[s.id] ? [] : (s.keywords ?? []).map((k) => String(k).trim().toLowerCase()).filter((k) => /^[a-z_]\w{3,}$/.test(k)));

// The classes of this project (for "has a" and "one to many"): names after class, record or struct.
function projectTypes(data, extra) {
  const names = new Set();
  const add = (text) => { for (const m of String(text).matchAll(/\b(?:class|record|struct)\s+(?:struct\s+|class\s+)?([A-Z]\w*)/g)) names.add(m[1]); };
  for (const f of projectFiles(data)) if (CSHARP.test(f.file)) add(read(f.file));
  add(extra);
  return names;
}
const TEST_ATTRIBUTE = /^\s*\[(?:Test|TestCase|TestCaseSource|Fact|Theory|TestFixture|TestMethod|TestClass)\b/m;
const isTestFile = (data, file, lines) => {
  const s = skillForPath(data, path.join(ROOT, file));
  return Boolean(s && isTestSkill(s.id)) || TEST_ATTRIBUTE.test(lines.join("\n")) || TEST_ATTRIBUTE.test(read(file));
};

// The skills in these lines: [{ id, files }]. A skill of a test only in a test file, every other skill only outside
// it. A sensitive skill (security) is never read from code: that it was used says nothing about whether it was safe.
export function skillsIn(data, files) {
  const hits = new Map();
  const hit = (id, file) => { if (!hits.has(id)) hits.set(id, new Set()); hits.get(id).add(file); };
  const skills = (data.skills ?? []).filter((s) => s.kind !== "zone" && !isSensitive(data, s.id));
  const needTypes = skills.some((s) => s.id === "ood.associaties" || s.id === "ood.aggregatie-compositie");
  let names = null;
  for (const { file, lines } of files) {
    if (/\.md$/i.test(file)) {
      const text = [...lines, ...read(file).split(/\r?\n/)];
      for (const [re, id] of DIAGRAMS) if (findSkill(data, id) && text.some((l) => re.test(l.trim()))) hit(id, file);
      continue;
    }
    for (const [re, id] of BY_FILE) if (re.test(file) && findSkill(data, id)) hit(id, file);
    const code = lines.map(codeOnly).filter(Boolean);
    if (!code.length) continue;
    const csharp = CSHARP.test(file);
    const test = isTestFile(data, file, lines);
    if (csharp && needTypes && !names) names = projectTypes(data, files.flatMap((f) => f.lines).join("\n"));
    const low = code.map((l) => l.toLowerCase());
    for (const s of skills) {
      if (isTestSkill(s.id) !== test) continue;
      const pattern = csharp ? CODE_PATTERNS[s.id] : null;
      const seen = pattern ? code.some((l) => pattern(l, names ?? new Set()))
        : ownWords(s).some((w) => { const r = new RegExp(`(^|[^a-z0-9_])${w}([^a-z0-9_]|$)`); return low.some((l) => r.test(l)); });
      if (seen) hit(s.id, file);
    }
  }
  return [...hits].map(([id, f]) => ({ id, files: [...f] }));
}

// ---------- The other skills of a task ----------
// The skills a task used besides its own: [{ skill, rung, by, level }]. by: "hint" (help with an id), "code" (seen in
// the learner's new lines) or "part" (in the plan of this work, and no pattern can see it). rung: the help about that
// skill in this task. After a sketch or an example without an id (rung 3 or higher) nobody can say that the rest was
// done alone, so then only the skills with an own hint are named.
export function taskUses(data, st, skillId, { delta = null, part = null, familyRung = null } = {}) {
  const task = findSkill(data, skillId);
  if (!task) return [];
  const help = new Map();
  for (const c of [...(st?.conceptHelp ?? []), ...(st?.labelled ?? [])]) if (isOtherFamily(data, c.skill, skillId)) help.set(c.skill, Math.max(help.get(c.skill) ?? 0, Number(c.rung) || 0));
  // Help about this skill, its main skill, or (for a main skill) one of its microskills.
  const rungOf = (id) => {
    const s = findSkill(data, id);
    let r = help.get(id) ?? 0;
    for (const [h, n] of help) { const o = findSkill(data, h); if (o && s && ((isMicro(s) && o.id === s.parent) || (!isMicro(s) && o.parent === s.id))) r = Math.max(r, n); }
    return r;
  };
  const uses = new Map([...help].map(([id, rung]) => [id, { skill: id, rung, by: "hint" }]));
  if ((familyRung ?? (Number(st?.maxRung) || 0)) <= 2) {
    const d = delta ?? { known: false, big: false, files: [] };
    const seen = d.known && !d.big ? skillsIn(data, d.files).map((x) => x.id) : [];
    for (const id of seen) if (isOtherFamily(data, id, skillId) && !uses.has(id)) uses.set(id, { skill: id, rung: rungOf(id), by: "code" });
    for (const id of part?.skills ?? []) {
      const s = findSkill(data, id);
      if (s && isOtherFamily(data, id, skillId) && !uses.has(id) && !hasPattern(s)) uses.set(id, { skill: id, rung: rungOf(id), by: "part" });
    }
  }
  // One entry per family when both the main skill and a microskill were seen: the microskill, which also counts for it.
  const fams = new Set([...uses.values()].filter((u) => isMicro(findSkill(data, u.skill))).map((u) => familyOf(findSkill(data, u.skill))));
  return [...uses.values()].filter((u) => isMicro(findSkill(data, u.skill)) || !fams.has(u.skill))
    .map((u) => ({ ...u, level: effectiveLevel(data, findSkill(data, u.skill)) }));
}
