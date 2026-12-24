// export.mjs: whitelist only, privacy filters, private.json, --dry-run, translations.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { HARNESS, makeProject, fakeSkills, run } from "./helpers.mjs";
import { fixedFilters, privateFilters, makeScrubber, parseDiary, translatableTexts, missingTranslations } from "../export.mjs";

const EXPORT = path.join(HARNESS, "export.mjs");
const SID = "1b8a483e-bd12-4b28-b493-d351e79a6c31";

const scrubWith = (filters) => makeScrubber(filters).scrub;

test("fixed filters: e-mail, paths, session ids, transcripts, HTML comments, user name", () => {
  const scrub = scrubWith(fixedFilters({ userNames: ["jdoe"] }));
  assert.equal(scrub("mail me: jan.doe@example.com", "f"), "mail me: [e-mail]");
  assert.equal(scrub("zie C:\\Users\\jdoe\\Documents\\x.cs", "f"), "zie [pad]");
  assert.equal(scrub("zie C:/Users/jdoe/x.cs en /c/Users/jdoe/y.cs", "f"), "zie [pad] en [pad]");
  assert.equal(scrub("in /home/jdoe/project", "f"), "in [pad]");
  assert.equal(scrub(`sessie ${SID} klaar`, "f"), "sessie [sessie] klaar");
  // Built from pieces, so the security check does not see a real transcript path in this file.
  assert.equal(scrub("log in ~/.claude/" + "projects/abc/x.jsonl", "f"), "log in [transcript]");
  assert.equal(scrub("tekst <!-- sessie: x --> verder", "f"), "tekst verder");
  assert.equal(scrub("groeten van jdoe", "f"), "groeten van [gebruiker]");
});

test("fixed filters leave normal text alone", () => {
  const scrub = scrubWith(fixedFilters({ userNames: ["jdoe"] }));
  for (const s of ["trede 1/2 en/of 3", "L2 → L3: 4/5 gelukt", "voorbeelden/<vaardigheid>/", "Stap 1: lees de test", "list.Count() == 0"]) {
    assert.equal(scrub(s, "f"), s);
  }
});

test("private.json: terms and replacements, longest first, whole words only, case-insensitive", () => {
  const scrub = scrubWith(privateFilters({ terms: ["Jan", "Acme BV"], replace: { "Jan de Vries": "een medestudent" } }));
  assert.equal(scrub("Jan de Vries hielp, en jan ook", "f"), "een medestudent hielp, en [privé] ook");
  assert.equal(scrub("bij ACME bv gewerkt", "f"), "bij [privé] gewerkt");
  assert.equal(scrub("Janssen en januari blijven", "f"), "Janssen en januari blijven");
});

test("the scrubber reports what it filtered, per field", () => {
  const { scrub, report } = makeScrubber([...privateFilters({ terms: ["Geheim"] }), ...fixedFilters()]);
  scrub("Geheim: a@b.nl", "task.explanation");
  scrub("geheim", "diary.plan");
  assert.equal(report.get("private: Geheim").n, 2);
  assert.deepEqual([...report.get("private: Geheim").fields].sort(), ["diary.plan", "task.explanation"]);
  assert.equal(report.get("email").n, 1);
});

const DIARY = `# Dagboek 2026-11-10

## Sessie 1 · ±12:35–14:20 · demo.l2 (L2)
<!-- sessie: ${SID} -->

**Plan (student):** opdracht 02 afmaken · zelfvertrouwen vooraf: 3

**Feiten (gelogd):**
- Tooling: geheime werkgever-laptop van Acme BV

**Wat ging goed (zelfstandig):**
- de lus zelf gerepareerd

**Reflectie (eigen woorden):**
1. *Geleerd:* lussen, samen met Jan
2. *Verwarrend / anders:* niets
3. *Zelfvertrouwen nu:* 4 · *Volgende stap:* overerving

**Kalibratie:** vooraf 3 → lukte met trede ≤1 → onderschat

**Harnastijd (na de oefensessie):** ±14:20–15:10, product-owner-plan
`;

test("parseDiary: only the whitelisted labelled fields", () => {
  const [s] = parseDiary(DIARY, "2026-11-10");
  assert.equal(s.n, 1);
  assert.equal(s.time, "±12:35–14:20");
  assert.equal(s.plan, "opdracht 02 afmaken");
  assert.equal(s.confidenceBefore, "3");
  assert.equal(s.wentWell, "de lus zelf gerepareerd");
  assert.deepEqual(s.reflection, { learned: "lussen, samen met Jan", confusing: "niets", confidenceAfter: "4", nextStep: "overerving" });
  assert.equal(s.calibration, "vooraf 3 → lukte met trede ≤1 → onderschat");
  const all = JSON.stringify(s);
  for (const leak of ["Tooling", "werkgever", "Harnastijd", "product-owner", SID]) assert.ok(!all.includes(leak), leak);
});

test("parseDiary: the English diary format", () => {
  const [s] = parseDiary(`## Session 2 · 10:00–11:00 · demo.l3 (L3)
**Plan (learner):** finish 03 · confidence before: 2
**Reflection (own words):**
1. *Learned:* inheritance
2. *Confusing / different:* base()
3. *Confidence now:* 3 · *Next step:* interfaces
**Calibration:** before 2 → rung 0 → underestimated
`, "2026-11-11");
  assert.equal(s.plan, "finish 03");
  assert.equal(s.confidenceBefore, "2");
  assert.equal(s.reflection.nextStep, "interfaces");
  assert.match(s.calibration, /underestimated/);
});

function exportProject() {
  const skills = { ...fakeSkills(), learner: "Pietje Puk" };
  skills.skills[2].history = [{ at: "2026-11-07", from: "L3", to: "L2", note: "vast, zie C:\\Users\\pietje\\x.cs" }];
  const p = makeProject({
    skills,
    events: [
      { at: "2026-11-10T10:00:00.000Z", type: "hint-unlock", skill: "demo.l2", rung: 1, reason: "eerste hint", session: SID },
      { at: "2026-11-10T10:05:00.000Z", type: "deny", tool: "Write", file: "opdrachten/02-lijst/Lijst.cs", cmd: "dotnet test geheim-pad", session: SID },
      { at: "2026-11-10T10:10:00.000Z", type: "task", tid: "t1", skill: "demo.l2", success: true, maxRung: 1, source: "check", what: "TestEen", session: SID },
      { at: "2026-11-10T10:11:00.000Z", type: "test-green", skill: "demo.l2", tid: "t1", tests: ["Geheim.Namespace.TestEen"], dir: "opdrachten/02-lijst" },
      { at: "2026-11-10T10:12:00.000Z", type: "explain-rejected", tid: "t1", by: "hook", reasons: ["te kort"], session: SID },
      { at: "2026-11-10T10:15:00.000Z", type: "task-explained", tid: "t1", skill: "demo.l2", text: "Pietje dacht: het werkt omdat de lus bij nul begint; mail pietje@example.com", session: SID },
      { at: "2026-11-10T10:20:00.000Z", type: "task-correct", tid: "t1", skill: "demo.l2", from: 1, maxRung: 2, reason: "hulp van Jan" },
      { at: "2026-11-10T10:30:00.000Z", type: "regression", tests: ["Geheim.Namespace.TestEen"], dir: "opdrachten/02-lijst", session: SID },
      { at: "2026-11-10T10:31:00.000Z", type: "task", tid: "t2", skill: "demo.l2", success: true, maxRung: 0, source: "check", session: SID },
      { at: "2026-11-10T10:32:00.000Z", type: "task-void", tid: "t2", skill: "demo.l2", reason: "herstel" },
      { at: "2026-11-10T10:40:00.000Z", type: "override", skill: "demo.l2", minutes: 30, reason: "tooling" },
    ],
    files: { ".learning/diary/2026-11-10.md": DIARY, ".learning/private.json": JSON.stringify({ terms: ["Jan", "Acme BV"] }) },
  });
  return p;
}

test("export: whitelist, filters and task details", () => {
  const p = exportProject();
  try {
    const out = path.join(p.root, "progress.json");
    const r = run(EXPORT, [p.root, "--out", out, "--allow-untranslated"]);
    assert.equal(r.code, 0, r.stderr);
    const json = JSON.parse(fs.readFileSync(out, "utf8"));
    const text = JSON.stringify(json);
    for (const leak of [SID, "\"session\":", "geheim-pad", "Geheim.Namespace", "opdrachten/02-lijst", "Pietje", "pietje", "example.com", "Jan", "C:\\\\Users", "Acme"]) {
      assert.ok(!text.includes(leak), `leak: ${leak}`);
    }
    const t1 = json.tasks.find((x) => x.id === "t1");
    assert.deepEqual([t1.maxRung, t1.explained, t1.rejections.length, t1.corrections.length], [2, true, 1, 1]);
    assert.match(t1.explanation, /^\[gebruiker\] dacht: het werkt omdat de lus bij nul begint; mail \[e-mail\]$/);
    assert.equal(t1.corrections[0].reason, "hulp van [privé]");
    assert.equal(json.tasks.find((x) => x.id === "t2").void, true);
    assert.deepEqual(json.regressions, [{ at: "2026-11-10T10:30:00.000Z", skill: "demo.l2", tests: 1, fixed: false }]);
    assert.deepEqual(json.activity, [{ date: "2026-11-10", sessions: 1, hints: 1, holds: 0, denials: 1, overridesUsed: 0, reviewHelp: 0, helpDropped: 0 }]);
    assert.equal(json.skills.find((s) => s.id === "demo.l2").history[0].note, "vast, zie [pad]");
    assert.equal(json.diary.length, 1);
    assert.match(r.stdout, /private: Jan/);
  } finally { p.cleanup(); }
});

test("export --dry-run writes nothing and reports the filters", () => {
  const p = exportProject();
  try {
    const out = path.join(p.root, "progress.json");
    const r = run(EXPORT, [p.root, "--out", out, "--dry-run"]);
    assert.equal(r.code, 0, r.stderr);
    assert.ok(!fs.existsSync(out));
    assert.match(r.stdout, /Weggefilterd:/);
    assert.match(r.stdout, /email\s+1x/);
    assert.match(r.stdout, /niets geschreven/);
  } finally { p.cleanup(); }
});

test("export refuses a folder without data and an invalid private.json", () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), "leerharnas-export-"));
  try {
    assert.match(run(EXPORT, [empty]).stderr, /geen \.learning\/skills\.json/);
  } finally { fs.rmSync(empty, { recursive: true, force: true }); }
  const p = makeProject({ files: { ".learning/private.json": "{ kapot" } });
  try {
    assert.match(run(EXPORT, [p.root, "--dry-run"]).stderr, /private\.json is geen geldige JSON/);
  } finally { p.cleanup(); }
});

// ---------- Setup review S1-S4 in the export ----------
test("export: skipped and replayed tasks, retags, placement, last seen, no review below L4", () => {
  const at = "2026-11-10T12:00:00.000Z";
  const s = fakeSkills();
  Object.assign(s.skills.find((x) => x.id === "demo.l3"), { nextReview: "2026-01-01" });
  Object.assign(s.skills.find((x) => x.id === "demo.l4"), { nextReview: "2026-11-20" });
  s.skills.push({ id: "demo.nieuw", title: "Nieuw", level: "L2", paths: ["opdrachten/05-*/**"] });
  // Placed by its first task on the level where it started: not a change in the history, but the dashboard shows it (#88).
  Object.assign(s.skills.find((x) => x.id === "demo.l2"), { history: [{ at: "2026-11-10", atIso: at, from: "L2", to: "L2", placement: true, tid: "b" }] });
  const p = makeProject({ skills: s, events: [
    { at, type: "task", tid: "a", skill: "demo.l2", success: true, maxRung: 1, source: "check" },
    { at, type: "task-lapsed", tid: "a", skill: "demo.l2", reason: "other-exercise" },
    { at, type: "task", tid: "b", skill: "demo.l2", success: true, maxRung: 0, source: "check" },
    { at, type: "task-explained", tid: "b", skill: "demo.l2", text: "uitleg", source: "replay" },
    { at, type: "task-retag", tid: "b", from: "demo.l2", to: "demo.l2.micro", by: "demotie-analist" },
  ] });
  try {
    const out = path.join(p.root, "out.json");
    const r = run(EXPORT, [p.root, "--out", out, "--allow-untranslated"]);
    assert.equal(r.code, 0, r.stderr);
    const j = JSON.parse(fs.readFileSync(out, "utf8"));
    const task = (id) => j.tasks.find((x) => x.id === id);
    assert.deepEqual([task("a").lapsed, task("a").lapseReason, task("a").explained], [true, "other-exercise", false]);
    assert.deepEqual([task("b").explainedBy, task("b").skill, task("b").retaggedFrom], ["replay", "demo.l2.micro", "demo.l2"]);
    const skill = (id) => j.skills.find((x) => x.id === id);
    assert.equal(skill("demo.l3").nextReview, null, "no review below L4");
    assert.equal(skill("demo.l4").nextReview, "2026-11-20");
    assert.equal(skill("demo.nieuw").placement, "pending");
    assert.equal(skill("demo.l2").placement, "done");
    assert.deepEqual([skill("demo.l2").placed, skill("demo.l2").history, skill("demo.l3").placed], [{ at, to: "L2", task: "b" }, [], null]);
    assert.equal(skill("demo.l2").lastSeen, "2026-11-10");
  } finally { p.cleanup(); }
});

test("export: concept help and proposals for a microskill, with ids and numbers only (11 Nov, afternoon, #26, #22)", () => {
  const at = (m) => `2026-11-11T21:${String(m).padStart(2, "0")}:00.000Z`;
  const p = makeProject({
    events: [
      { at: at(0), type: "concept-help", skill: "demo.l3", rung: 2, taskSkill: "demo.l2", taskTid: "x1abc", session: SID },
      { at: at(1), type: "concept-help", skill: "bestaat.niet", rung: 1, taskSkill: "demo.l2", taskTid: "../pad", session: SID },
      { at: at(2), type: "micro-offered", skill: "demo.l3.lussen", parent: "demo.l3", level: "L2", title: "Lussen van Jan", keywords: ["lus"], evidence: "concept", rung: 2, session: SID },
      { at: at(3), type: "micro-add", skill: "demo.l3.lussen", parent: "demo.l3", level: "L2", by: "learner", via: "voorstel" },
      { at: at(4), type: "micro-offered", skill: "demo.l2.jan", parent: "demo.l2", level: "L1", evidence: "task", rung: 3, session: SID },
      { at: at(5), type: "micro-declined", skill: "demo.l2.jan", parent: "demo.l2", session: SID },
      { at: at(6), type: "micro-offered", skill: "demo.l2.open", parent: "demo.l2", level: "L1", evidence: "review", rung: 2, session: SID },
      { at: at(7), type: "micro-offered", skill: "elders.x", parent: "demo.l2", level: "L1", evidence: "raar", rung: 2, session: SID },
    ],
    files: { ".learning/private.json": JSON.stringify({ terms: ["Jan"] }) },
  });
  try {
    const out = path.join(p.root, "out.json");
    const r = run(EXPORT, [p.root, "--out", out, "--allow-untranslated"]);
    assert.equal(r.code, 0, r.stderr);
    const j = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.deepEqual(j.conceptHelp, [
      { at: at(0), skill: "demo.l3", rung: 2, taskSkill: "demo.l2", task: "x1abc" },
      { at: at(1), skill: null, rung: 1, taskSkill: "demo.l2", task: null },
    ]);
    assert.deepEqual(j.microProposals.map((x) => [x.parent, x.id, x.level, x.evidence, x.rung, x.outcome]), [
      ["demo.l3", "demo.l3.lussen", "L2", "concept", 2, "added"],
      ["demo.l2", null, "L1", "task", 3, "declined"], // a private term in the id: no id
      ["demo.l2", "demo.l2.open", "L1", "review", 2, "noAnswer"],
      ["demo.l2", null, "L1", null, 2, "noAnswer"], // not below its parent, and an unknown kind of evidence
    ]);
    const text = JSON.stringify(j);
    for (const leak of ["Jan", "Lussen van", SID, "../pad"]) assert.ok(!text.includes(leak), `leak: ${leak}`);
  } finally { p.cleanup(); }
});

// ---------- The dashboard is bilingual; a cached older app.js must keep working ----------
test("export: generatedAt stays a date, exportedAt is the moment; both languages for map titles, signals and fixed notes", () => {
  const s = fakeSkills();
  s.skills.push({ id: "ood.interfaces", title: "Interfaces ontwerpen en implementeren", level: "L2", paths: ["opdrachten/06-*/**"],
    history: [{ at: "2026-11-01", to: "L2", note: "aangemaakt" }, { at: "2026-11-02", from: "L1", to: "L2", note: "eigen notitie" },
      { at: "2026-11-03", from: "L2", to: "L2", note: "zonder verschil" }] });
  const at = "2026-11-10T12:00:00.000Z";
  const events = [];
  for (const tid of ["a", "b", "c", "d", "e"]) {
    events.push({ at, type: "task", tid, skill: "ood.interfaces", success: true, maxRung: 0, source: "check" });
    events.push({ at, type: "task-explained", tid, skill: "ood.interfaces", text: "uitleg" });
  }
  const p = makeProject({ skills: s, events });
  try {
    const out = path.join(p.root, "out.json");
    assert.equal(run(EXPORT, [p.root, "--out", out, "--allow-untranslated"]).code, 0);
    const j = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.match(j.generatedAt, /^\d{4}-\d{2}-\d{2}$/, "a date: older dashboards compute days from it");
    assert.ok(!Number.isNaN(Date.parse(j.exportedAt)) && j.exportedAt.length > 10);
    const sk = j.skills.find((x) => x.id === "ood.interfaces");
    assert.deepEqual(sk.titles, { nl: "Interfaces ontwerpen en implementeren", en: "Designing and implementing interfaces" });
    assert.equal(j.skills.find((x) => x.id === "demo.l2").titles, null, "not in the map: only the record's title");
    assert.deepEqual(sk.history[0].notes, { nl: "aangemaakt", en: "created" });
    assert.equal(sk.history[1].notes, null, "the learner's own note is not translated");
    assert.equal(sk.history.length, 2, "a change without a difference (L2 -> L2) is left out (12 Nov, #45)");
    assert.deepEqual(sk.history.map((h) => h.kind), ["manual", "manual"]);
    const sig = j.signals.find((x) => x.skill === "ood.interfaces");
    assert.match(sig.texts.nl, /5\/5 gelukt/);
    assert.match(sig.texts.en, /5\/5 succeeded/);
    assert.equal(sig.text, sig.texts.nl, "the old field stays, in the record's language");
  } finally { p.cleanup(); }
});

// ---------- Translations: every free text in every language of the dashboard ----------
test("translatableTexts: the free texts, not what already has both languages or has no words", () => {
  const texts = translatableTexts({
    course: null,
    skills: [
      { title: "Eigen titel", titles: null, history: [{ note: "eigen notitie", notes: null }, { note: "aangemaakt", notes: { nl: "aangemaakt", en: "created" } }] },
      { title: "Uit de kaart", titles: { nl: "Uit de kaart", en: "From the map" }, history: [] },
    ],
    tasks: [{ what: "TestEen", explanation: "omdat het klopt", voidReason: null, rejections: [{ reasons: ["te kort"] }], corrections: [{ reason: "hulp" }] }],
    overrides: [{ reason: "tooling" }],
    signals: [{ text: "5/5 gelukt", texts: { nl: "5/5 gelukt", en: "5/5 solved" } }],
    diary: [{ time: "±12:35–14:20", skills: "demo.l2 (L2)", plan: "opdracht 02", confidenceBefore: "3", wentWell: null, signals: null, calibration: "onderschat",
      reflection: { learned: "lussen", confusing: "niets", confidenceAfter: "4", nextStep: "omdat het klopt" } }],
  });
  assert.deepEqual([...texts.keys()], ["Eigen titel", "eigen notitie", "TestEen", "omdat het klopt", "te kort", "hulp", "tooling", "demo.l2 (L2)", "opdracht 02", "onderschat", "lussen", "niets"]);
  assert.deepEqual([...texts.get("omdat het klopt")].sort(), ["diary.reflection.nextStep", "task.explanation"]);
});

const EXPLANATION = "het werkt omdat de lus bij nul begint";
function translationProject({ language = "nl", files = {} } = {}) {
  const s = fakeSkills({ language });
  s.skills[2].history = [{ at: "2026-11-07", from: "L3", to: "L2", note: "vast op lussen" }];
  return makeProject({
    skills: s,
    events: [
      { at: "2026-11-10T10:10:00.000Z", type: "task", tid: "t1", skill: "demo.l2", success: true, maxRung: 1, source: "check", what: "TestEen" },
      { at: "2026-11-10T10:15:00.000Z", type: "task-explained", tid: "t1", skill: "demo.l2", text: EXPLANATION },
      { at: "2026-11-10T10:40:00.000Z", type: "override", skill: "demo.l2", minutes: 30, reason: "tooling" },
    ],
    files: { ".learning/diary/2026-11-10.md": DIARY, ...files },
  });
}
const paths = (p) => ({ out: path.join(p.root, "data", "progress.json"), todo: path.join(p.root, "data", "translations.todo.json") });
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const fill = (file, fn) => { const todo = readJson(file); for (const x of todo.items) for (const l of todo.languages) x[l] = fn(x.text, l); fs.writeFileSync(file, JSON.stringify(todo)); };

test("export: missing translations give a todo file and no output; filled in, the next run takes them over", () => {
  const p = translationProject();
  const { out, todo } = paths(p);
  try {
    const first = run(EXPORT, [p.root, "--out", out]);
    assert.equal(first.code, 2, first.stdout + first.stderr);
    assert.ok(!fs.existsSync(out), "no output while translations are missing");
    assert.match(first.stderr, /ontbreken vertalingen/);
    const work = readJson(todo);
    assert.deepEqual([work.source, work.languages], ["nl", ["en"]]);
    assert.ok(work.about.join(" ").includes("Translate faithfully"));
    assert.deepEqual(work.items.find((x) => x.text === EXPLANATION), { text: EXPLANATION, fields: ["task.explanation"], en: "" });
    for (const f of ["skill.title", "skill.history", "task.what", "override.reason", "diary.plan", "diary.reflection.learned", "diary.reflection.nextStep", "diary.calibration"]) {
      assert.ok(work.items.some((x) => x.fields.includes(f)), f);
    }

    // Half filled in: still no output, and the translations already written stay in the todo file.
    fill(todo, (text) => (text === EXPLANATION ? "" : `EN ${text}`));
    assert.equal(run(EXPORT, [p.root, "--out", out]).code, 2);
    const again = readJson(todo);
    assert.equal(again.items.find((x) => x.text === "tooling").en, "EN tooling");
    assert.equal(again.items.find((x) => x.text === EXPLANATION).en, "");

    // Everything filled in: output with the translations, and the todo file is gone.
    fill(todo, (text) => `EN ${text}`);
    const done = run(EXPORT, [p.root, "--out", out]);
    assert.equal(done.code, 0, done.stdout + done.stderr);
    assert.ok(!fs.existsSync(todo), "the todo file is removed once everything is taken over");
    const j = readJson(out);
    assert.equal(j.translations.en[EXPLANATION], `EN ${EXPLANATION}`);
    assert.equal(j.tasks[0].explanation, EXPLANATION, "the original stays where it was");
    assert.deepEqual(missingTranslations(j), []);

    // The next export reuses the translations of the previous one.
    assert.equal(run(EXPORT, [p.root, "--out", out]).code, 0);
    assert.equal(readJson(out).translations.en[EXPLANATION], `EN ${EXPLANATION}`);

    // A changed text: only that one is asked for, and the old one drops out of the table.
    fs.appendFileSync(path.join(p.state, "events.jsonl"), JSON.stringify({ at: "2026-11-10T11:00:00.000Z", type: "task-explained", tid: "t1", skill: "demo.l2", text: "nieuwe uitleg omdat de grens klopt" }) + "\n");
    assert.equal(run(EXPORT, [p.root, "--out", out]).code, 2);
    assert.deepEqual(readJson(todo).items.map((x) => x.text), ["nieuwe uitleg omdat de grens klopt"]);
    fill(todo, () => "new explanation because the boundary is right");
    assert.equal(run(EXPORT, [p.root, "--out", out]).code, 0);
    const k = readJson(out);
    assert.equal(k.translations.en["nieuwe uitleg omdat de grens klopt"], "new explanation because the boundary is right");
    assert.ok(!(EXPLANATION in k.translations.en), "a text that is gone takes its translation with it");
  } finally { p.cleanup(); }
});

test("export: translations pass the privacy filters too", () => {
  const p = translationProject({ files: { ".learning/private.json": JSON.stringify({ terms: ["Jan"] }) } });
  const { out, todo } = paths(p);
  try {
    run(EXPORT, [p.root, "--out", out]);
    assert.ok(readJson(todo).items.some((x) => x.text === "lussen, samen met [privé]"), "the source text is filtered first");
    fill(todo, (text) => (text === "lussen, samen met [privé]" ? "loops, together with Jan (mail@example.com)" : `EN ${text}`));
    assert.equal(run(EXPORT, [p.root, "--out", out]).code, 0);
    assert.equal(readJson(out).translations.en["lussen, samen met [privé]"], "loops, together with [privé] ([e-mail])");
  } finally { p.cleanup(); }
});

test("export: an English record gets Dutch translations", () => {
  const p = translationProject({ language: "en" });
  const { out, todo } = paths(p);
  try {
    assert.equal(run(EXPORT, [p.root, "--out", out]).code, 2);
    const work = readJson(todo);
    assert.deepEqual([work.source, work.languages], ["en", ["nl"]]);
    assert.ok(work.items.every((x) => x.nl === "" && !("en" in x)));
    fill(todo, (text) => `NL ${text}`);
    assert.equal(run(EXPORT, [p.root, "--out", out]).code, 0);
    const j = readJson(out);
    assert.deepEqual(Object.keys(j.translations), ["nl"]);
    assert.equal(j.translations.nl.tooling, "NL tooling");
  } finally { p.cleanup(); }
});

test("export --allow-untranslated writes the output and the todo file; --check refuses it", () => {
  const p = translationProject();
  const { out, todo } = paths(p);
  try {
    const r = run(EXPORT, [p.root, "--out", out, "--allow-untranslated"]);
    assert.equal(r.code, 0, r.stderr);
    assert.ok(fs.existsSync(out) && fs.existsSync(todo));
    const bad = run(EXPORT, ["--check", out]);
    assert.equal(bad.code, 1);
    assert.match(bad.stderr, /vertaling\(en\) ontbreken \(en\)/);
    assert.match(bad.stderr, /\[en\] task\.explanation: "het werkt omdat/);
    fill(todo, (text) => `EN ${text}`);
    assert.equal(run(EXPORT, [p.root, "--out", out]).code, 0);
    const good = run(EXPORT, ["--check", out]);
    assert.equal(good.code, 0, good.stderr);
    assert.match(good.stdout, /Vertalingen compleet \(en\)/);
  } finally { p.cleanup(); }
});

test("export --dry-run counts the missing translations and writes neither file; a broken todo file stops the export", () => {
  const p = translationProject();
  const { out, todo } = paths(p);
  try {
    const r = run(EXPORT, [p.root, "--out", out, "--dry-run"]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /Vertalingen \(en\): \d+ tekst\(en\) nog niet vertaald/);
    assert.ok(!fs.existsSync(out) && !fs.existsSync(todo));
    fs.mkdirSync(path.dirname(todo), { recursive: true });
    fs.writeFileSync(todo, "{ kapot");
    const broken = run(EXPORT, [p.root, "--out", out]);
    assert.equal(broken.code, 1);
    assert.match(broken.stderr, /geen geldige JSON/);
    assert.equal(fs.readFileSync(todo, "utf8"), "{ kapot", "the todo file is left alone");
  } finally { p.cleanup(); }
});

// ---------- What the tasks were for (review of 24 December, #83-#88) ----------
const at = (d) => `2026-12-0${d}T10:00:00.000Z`;
function workProject() {
  const skills = fakeSkills({ language: "nl", graded: { paths: ["/tmp/opleiding/Makerlab"], aiLevel: 1 } });
  const p = makeProject({ skills, events: [
    { at: at(1), type: "task", tid: "zz", skill: "demo.l4", success: true, maxRung: 0, source: "check", what: "Alleen", session: SID, work: "graded:makerlab" },
    { at: at(1), type: "task-explained", tid: "zz", skill: "demo.l4", text: "omdat het klopt", session: SID },
    { at: at(1), type: "task", tid: "aa", skill: "demo.l2", success: true, maxRung: 4, familyRung: 0, source: "check", what: "Overlap", session: SID, work: "graded:makerlab", part: "Overlap weigeren",
      uses: [{ skill: "demo.l3", rung: 4, by: "hint", level: "L3" }, { skill: "weg.vaardigheid", rung: 0, by: "code" }] },
    { at: at(1), type: "task-explained", tid: "aa", skill: "demo.l2", text: "omdat het klopt", skills: ["demo.l3"], session: SID },
    { at: at(2), type: "task", tid: "bb", skill: "demo.l3", success: true, maxRung: 0, source: "af", what: "UT_AcmeKlantknop", session: SID, work: "pbi:acme-webshop/4127", part: "Geheime klantknop" },
    { at: at(2), type: "explain-rejected", tid: "bb", by: "claude", reasons: ["noem de klantknop"], session: SID },
    { at: at(2), type: "task-explained", tid: "bb", skill: "demo.l3", text: "omdat Acme de webshop zo wil", session: SID },
    { at: at(3), type: "task", tid: "cc", skill: "demo.l3", success: true, maxRung: 0, source: "check", what: "Oud", session: SID, dir: "opdrachten/03-x" },
    { at: at(4), type: "claude-write", file: "Web/Acme/Knop.cs", lines: 25, part: "Geheime klantknop", work: "pbi:acme-webshop/4127", built: true, session: SID },
    { at: at(4), type: "claude-write", file: "Web/Acme/Knop.cs", lines: 15, part: "Geheime klantknop", work: "pbi:acme-webshop/4127", built: true, session: SID },
    { at: at(4), type: "delegated", skill: "demo.l4", part: "Geheime klantknop", skills: ["demo.l4"], work: "pbi:acme-webshop/4127", what: "Geheime klantknop", lines: 40, files: 2, session: SID },
  ] });
  // Delegate: the rule, and the teacher's approval of one skill of two (the file is elsewhere here: the setting `approvals`).
  fs.writeFileSync(path.join(p.state, "config.json"), JSON.stringify({ schemaVersion: 1, rules: { "graded.delegate": { graded: true } } }));
  const approvals = path.join(p.root, "ok.json");
  fs.writeFileSync(approvals, JSON.stringify({ approvals: ["demo.l4", "demo.l3"].map((skill) => ({ skill, teacher: "janjansen", pr: "https://github.com/school/geheime-repo/pull/7" })) }));
  const data = p.skills();
  data.settings.graded.approvals = approvals;
  fs.writeFileSync(path.join(p.learn, "skills.json"), JSON.stringify(data));
  fs.writeFileSync(path.join(p.state, "work.json"), JSON.stringify({ current: {}, asked: {}, items: [
    { key: "graded:makerlab", kind: "graded", title: "Makerlab", parts: [{ name: "Overlap weigeren", skills: ["demo.l2"], files: ["Domain/**"], state: "done", doneAt: Date.parse(at(1)) },
      { name: "Lijst", skills: ["demo.l4"], files: ["Web/**"], state: "open" }, { name: "Prijs", skills: ["demo.l3", "demo.l4"], files: ["Prijs/**"], state: "open" }] },
    { key: "graded:oude-opdracht", kind: "graded", title: "Oude opdracht", parts: [{ name: "Oud", skills: ["demo.l4"], files: ["Oud/**"], state: "open" }] },
    { key: "pbi:acme-webshop/4127", kind: "pbi", title: "PBI 4127 Acme klantknop", parts: [{ name: "Geheime klantknop", skills: ["demo.l4"], files: ["Web/Acme/**"], state: "open" }] },
  ] }));
  return p;
}

test("the works: kinds, skills and numbers go along; titles, parts and folders of work outside the course stay home", () => {
  const p = workProject();
  try {
    const out = path.join(p.root, "out", "progress.json");
    const r = run(EXPORT, [p.root, "--out", out, "--allow-untranslated"], { env: p.env });
    assert.equal(r.code, 0, r.stderr);
    const raw = fs.readFileSync(out, "utf8");
    assert.doesNotMatch(raw, /acme|webshop|4127|klantknop|janjansen|geheime-repo|Domain\//i, "no name, number, file, teacher or link");
    const json = JSON.parse(raw);
    assert.deepEqual(json.works.map((w) => [w.id, w.kind, w.repo, w.title]), [["w1", "graded", "r1", "Makerlab"], ["w2", "pbi", "r2", null], ["w3", "exercises", null, null]]);
    assert.deepEqual([json.works[0].parts[0].name, json.works[0].parts[0].state, json.works[1].parts[0].name, json.works[1].parts[0].builder, json.works[1].parts[0].claudeLines],
      ["Overlap weigeren", "done", null, "claude", 40]);
    // In graded work only a delegated skill may be built by Claude, whatever its level.
    assert.deepEqual([json.works[0].delegated, json.works[0].parts.map((x) => x.builder), json.works[1].delegated], [["demo.l4"], ["learner", "claude", "learner"], undefined]);
    const [a, b, c] = json.tasks.filter((x) => x.id !== "zz");
    assert.deepEqual([a.work, a.part, a.maxRung, a.familyRung, a.uses], ["w1", 0, 4, 0, [{ skill: "demo.l3", rung: 4, by: "hint", explained: true, level: "L3" }]]);
    assert.deepEqual([b.work, b.part, b.familyRung, b.uses, b.level], ["w2", 0, null, [], null]);
    assert.deepEqual([b.what, b.explained, b.explanation, b.withheld], [null, true, null, true], "a test name or an explanation can name the product too");
    assert.ok(a.what && a.explanation && c.what, "course work keeps its names");
    assert.equal(c.work, "w3", "an older task: from its exercise folder");
    assert.deepEqual(json.delegated, [{ at: at(4), skill: "demo.l4", work: "w2", part: 0, skills: ["demo.l4"], lines: 40 }]);
    assert.deepEqual(json.graded, { aiLevel: 1 });
    assert.ok(missingTranslations(json).some((m) => m.text === "Overlap weigeren" && m.fields.includes("work.part")), "the name of a part is translated too");
  } finally { p.cleanup(); }
});

test("#89 a part that went out of the division keeps its tasks: for the count of situations, with a name only in graded work", () => {
  const p = workProject();
  try {
    const work = JSON.parse(fs.readFileSync(path.join(p.state, "work.json"), "utf8"));
    for (const it of work.items) it.parts = it.parts.filter((x) => !["Overlap weigeren", "Geheime klantknop"].includes(x.name));
    fs.writeFileSync(path.join(p.state, "work.json"), JSON.stringify(work));
    const out = path.join(p.root, "out", "progress.json");
    assert.equal(run(EXPORT, [p.root, "--out", out, "--allow-untranslated"], { env: p.env }).code, 0);
    const raw = fs.readFileSync(out, "utf8"), json = JSON.parse(raw);
    assert.doesNotMatch(raw, /acme|webshop|4127|klantknop/i);
    assert.deepEqual(json.works.slice(0, 2).map((w) => w.parts.map((x) => [x.name, x.state, x.builder])),
      [[["Lijst", "open", "claude"], ["Prijs", "open", "learner"], ["Overlap weigeren", "gone", "learner"]], [[null, "gone", "claude"]]]);
    assert.deepEqual(json.tasks.filter((x) => ["aa", "bb"].includes(x.id)).map((x) => [x.work, x.part]), [["w1", 2], ["w2", 0]]);
    assert.equal("transfers" in json, false, "the separate transfer task is gone");
  } finally { p.cleanup(); }
});

test("exports: every moment of an update, taken over from the previous file, also from one without the list", () => {
  const p = workProject();
  try {
    const out = path.join(p.root, "out", "progress.json");
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify({ schema: 1, language: "nl", exportedAt: at(2), diary: [{}, {}], translations: {} }));
    run(EXPORT, [p.root, "--out", out, "--allow-untranslated"], { env: p.env });
    const first = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.deepEqual(first.exports, [{ at: at(2), diary: 2 }, { at: first.exportedAt, diary: 0 }]);
    run(EXPORT, [p.root, "--out", out, "--allow-untranslated"], { env: p.env });
    const second = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.deepEqual(second.exports.map((x) => x.at), [at(2), first.exportedAt, second.exportedAt]);
  } finally { p.cleanup(); }
});
