// The views "Voor mij" and "Voor docenten" of the dashboard (review of 24 December 2026, #88): what model.js works out, and
// what views.js draws from it in both languages, on made-up data, the demo, the real export and an old export without works.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { HARNESS } from "./helpers.mjs";

const DASH = path.join(HARNESS, "..", "site-src", "dashboard");
const read = (rel) => fs.readFileSync(path.join(DASH, rel), "utf8");
const json = (rel) => JSON.parse(read(rel));
const box = { console };
vm.createContext(box);
for (const f of ["next-step.js", "model.js", "views.js"]) vm.runInContext(read(f), box);
const { LearnModel: Model, LearnViews: Views } = box;
const plain = (x) => JSON.parse(JSON.stringify(x)); // values from the other context, for deepEqual

// ---------- Made-up data ----------
const at = (day, hh = 12, mm = 0) => `2026-12-${String(day).padStart(2, "0")}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00.000Z`;
let n = 0;
const task = (day, skill, maxRung, more = {}) => ({ id: `t${++n}`, at: at(day, 10, n % 60), skill, source: "check", success: maxRung < 5, maxRung, explained: true, explainedAt: at(day, 10, n % 60), explanation: "Het werkt nu omdat de lijst in het object staat.",
  lapsed: false, void: false, what: `UT_Taak${n}`, rejections: [], corrections: [], work: null, part: null, familyRung: maxRung, uses: [], ...more });
const skill = (id, level, more = {}) => ({ id, parent: null, kind: null, title: `${id}: uitleg`, titles: null, level, placement: "done", history: [], windowSince: null, placementTask: null, placed: null, nextReview: null, ...more });
const data = (more) => ({ schema: 1, language: "nl", exportedAt: at(20, 18), generatedAt: "2026-12-20", settings: { targetSuccess: 0.85 }, skills: [], tasks: [], conceptHelp: [], diary: [], delegated: [], works: [], exports: [], graded: null, course: null, ...more });
const build = (d, h = null) => Model.build(d, h);
const ids = (list) => plain(list.map((x) => x.id ?? x.s?.id ?? x.skill?.id));

test("updates: one per moment with something new, with the tasks, the diary and what became ready since the previous one", () => {
  const tasks = [1, 1, 2, 2].map((d) => task(d, "a.tests", 1)).concat([task(5, "a.tests", 0)]);
  const d = data({ skills: [skill("a.tests", "L2")], tasks, exports: [{ at: at(2, 18), diary: 1 }, { at: at(3, 18), diary: 1 }, { at: at(5, 18), diary: 2 }], exportedAt: at(6, 18),
    diary: [{ reflection: { learned: "grenzen testen" } }, { reflection: { learned: "niet genoemd" } }, { reflection: { learned: "lagen" } }] });
  const m = build(d);
  assert.deepEqual(plain(m.updates.map((u) => [u.at, u.prev, u.tasks.length, u.last])), [[at(2, 18), null, 4, false], [at(5, 18), at(3, 18), 1, true]], "an update without anything new is left out");
  assert.deepEqual(plain(m.updates.map((u) => u.learned)), [["grenzen testen"], []], "the words of the sessions since then; 'niet genoemd' says nothing");
  assert.deepEqual(plain(m.updates.map((u) => u.ready.map((r) => [r.s.id, r.isNew]))), [[], [["a.tests", true]]], "five tasks: ready in the second update");
  const [card] = Model.cardsOf(d, m.tasks, m.updates[1]);
  assert.deepEqual([card.type, card.from, card.to, card.confirm, card.dots.length], ["ready", "L2", "L3", true, 5]);
});

test("cards: a level up shows its evidence, a placement on the same level counts as new, extra support is said", () => {
  const first = task(3, "b.nieuw", 1), older = [1, 1, 1, 2, 2].map((d) => task(d, "a.tests", 0)), hard = task(4, "c.lastig", 4);
  const d = data({ tasks: [...older, first, hard], exports: [{ at: at(2, 18), diary: 0 }], exportedAt: at(5, 18), skills: [
    skill("a.tests", "L3", { history: [{ at: "2026-12-03", changedAt: at(3, 9), from: "L2", to: "L3", kind: "proposal" }], windowSince: at(3, 9) }),
    skill("b.nieuw", "L2", { placed: { at: at(3, 11), to: "L2", task: first.id }, windowSince: at(3, 11), placementTask: first.id }),
    skill("c.lastig", "L1", { history: [{ at: "2026-12-04", changedAt: at(4, 12), from: "L2", to: "L1", kind: "auto", auto: true }], windowSince: at(4, 12) })] });
  const m = build(d), u = m.updates.at(-1), cards = Model.cardsOf(d, m.tasks, u);
  assert.deepEqual(plain(cards.map((c) => [c.type, c.skill.id, c.dots.length, Model.openDots(c.step)])), [["up", "a.tests", 5, 3], ["placed", "b.nieuw", 1, 4], ["support", "c.lastig", 1, 3]]);
  // Without the field placed (an export of before 24 December) the window and its task say the same.
  delete d.skills[1].placed;
  assert.deepEqual(ids(Model.cardsOf(d, build(d).tasks, build(d).updates.at(-1))), ["a.tests", "b.nieuw", "c.lastig"]);
  // Nothing happened to a level: the skill that was practised most.
  const quiet = data({ skills: [skill("a.tests", "L2")], tasks: [task(1, "a.tests", 2)] });
  assert.deepEqual(plain(Model.cardsOf(quiet, build(quiet).tasks, build(quiet).updates[0]).map((c) => [c.type, c.to])), [["stay", "L2"]]);
});

test("parts: the tasks, finished in this update or still busy, and what Claude built", () => {
  const works = [{ id: "w1", kind: "graded", repo: "r1", title: "Winkel", delegated: ["b.basis"], parts: [
    { name: "Mandje", state: "done", doneAt: at(5, 11), builder: "learner", skills: ["a.tests"], claudeLines: 0 }, { name: "Lijst", state: "done", doneAt: at(5, 12), builder: "claude", skills: ["b.basis"], claudeLines: 30 },
    { name: "Korting", state: "open", doneAt: null, builder: "learner", skills: ["a.tests"], claudeLines: 0 }] }];
  const tasks = [task(1, "a.tests", 1, { work: "w1", part: 0 }), task(5, "a.tests", 0, { work: "w1", part: 0 }), task(5, "a.tests", 0, { work: "w1", part: 2 })];
  const d = data({ skills: [skill("a.tests", "L2"), skill("b.basis", "L4", { nextReview: "2027-01-10" })], tasks, works, graded: { aiLevel: 1 }, exports: [{ at: at(2, 18), diary: 0 }],
    delegated: [{ at: at(5, 12), skill: "b.basis", work: "w1", part: 1, skills: ["b.basis"], lines: 30 }] });
  const m = build(d);
  assert.deepEqual(plain(m.updates.map((u) => u.parts.map((p) => [p.part.name, p.tasks.length, p.finished]))), [[["Mandje", 1, false]], [["Lijst", 0, true], ["Mandje", 1, true], ["Korting", 1, false]]]);
  assert.deepEqual(plain(m.parts.map((p) => [p.name, p.byClaude, p.mixed])), [["Lijst", true, false], ["Mandje", false, false], ["Korting", false, false]]);
  // The learner and Claude in one part: never only the learner's.
  const both = { ...d, works: [{ ...works[0], parts: works[0].parts.map((p) => (p.name === "Mandje" ? { ...p, claudeLines: 4 } : p)) }] };
  assert.deepEqual(plain(build(both).parts.map((p) => [p.name, p.byClaude, p.mixed])), [["Lijst", true, false], ["Mandje", false, true], ["Korting", false, false]]);
  assert.deepEqual(plain([ids(m.board.delegate), m.board.delegate[0].built, m.graded.map((w) => w.delegated), m.weeks[0].built + (m.weeks[1]?.built ?? 0)]), [["b.basis"], 1, [["b.basis"]], 1]);
});

test("the board: a due review goes back to 'zelfstandig', the closest to leaving to Claude first", () => {
  // Twice without a hint in one part: one more in another part, and Claude may do it.
  const works = [{ id: "w1", kind: "graded", repo: "r1", title: "Winkel", parts: [{ name: "Mandje", state: "done", doneAt: at(2), skills: ["a.dichtbij"] }] }];
  const solo = [task(1, "a.dichtbij", 0, { work: "w1", part: 0 }), task(2, "a.dichtbij", 0, { work: "w1", part: 0 })];
  const d = data({ works, tasks: [...solo, task(3, "b.ver", 2)], conceptHelp: [{ at: at(15), skill: "a.dichtbij", rung: 3 }, { at: "2026-11-01T10:00:00.000Z", skill: "b.ver", rung: 3 }],
    skills: [skill("b.ver", "L3"), skill("a.dichtbij", "L3"), skill("c.klaar", "L4", { nextReview: "2027-02-01" }), skill("d.herhaling", "L4", { nextReview: "2026-12-10" }), skill("e.nieuw", "L2", { placement: "pending" })] });
  const b = build(d).board;
  assert.deepEqual([ids(b.solo), ids(b.delegate), ids(b.none), ids(b.closest)], [["a.dichtbij", "b.ver", "d.herhaling"], ["c.klaar"], ["e.nieuw"], ["a.dichtbij"]]);
  assert.deepEqual([b.solo[0].help?.skill, b.solo[1].help?.skill, b.solo[2].due], ["a.dichtbij", "b.ver", true], "help of the last three weeks, from the tasks and from other tasks");
  assert.equal(b.solo[1].help.at, d.tasks[2].at, "not the help of seven weeks ago");
});

test("the comparison stays within one kind of work, and the weeks add up", () => {
  const works = [{ id: "w1", kind: "exercises", title: null, parts: [] }, { id: "w2", kind: "graded", title: "Winkel", parts: [] }];
  const tasks = [...Array.from({ length: 12 }, () => task(1, "a", 0, { work: "w1" })), ...Array.from({ length: 16 }, (_, i) => task(9, "a", i < 6 ? 3 : i < 11 ? 0 : 1, { work: "w2" })), task(9, "a", 0, { work: "w2", explained: false }), task(10, "a", 0, { work: "w2", lapsed: true, explained: false })];
  const m = build(data({ skills: [skill("a", "L2")], tasks, works }));
  assert.deepEqual(plain(m.compare), { work: { id: "w2", kind: "graded", title: "Winkel", delegated: [], repo: null, parts: [] }, last: { n: 10, solo: 5, hint: 5, help: 0 }, prev: { n: 6, solo: 0, hint: 0, help: 6 } });
  assert.deepEqual(plain(m.weeks.map((w) => [w.from, w.to, w.n])), [["2026-12-01", "2026-12-06", 12], ["2026-12-07", "2026-12-10", 16]], "waiting and skipped tasks are not in the weeks");
  assert.deepEqual(plain(m.stretches.map((s) => [s.work.kind, s.n, s.from, s.to])), [["exercises", 8, "2026-12-01", "2026-12-01"], ["graded", 2, "2026-12-09", "2026-12-10"]]);
});

test("names: a test name becomes words, a written text stays, and one sentence with a reason stands for an explanation", () => {
  const text = (s) => Model.readable(s)?.text ?? null;
  assert.deepEqual(["UT_VRSetDefective, UT_VRSetInOnderhoud", "StudentReserveertCheck3DPrinter", "TestHeeftBSA50", "UT_R5TeKort", "Winkel.Totaal()", "de kassa met korting #ood.klassen", ""].map(text),
    ["VR set defective", "Student reserveert check 3D printer", "Heeft BSA 50", "R5 te kort", "Totaal", "de kassa met korting", null]);
  assert.equal(Model.readable("UT_A, UT_B, UT_C").more, 2);
  assert.equal(Model.sentenceOf("Ja. Ik test op 21 en op 22 dagen, omdat de boete na dag 21 begint. En dat is ook gewoon een lange zin zonder reden erin."), "Ik test op 21 en op 22 dagen, omdat de boete na dag 21 begint.");
  assert.match(Model.sentenceOf(`Dit is ${"heel ".repeat(60)}lang omdat het zo is`), /^Dit is heel .{100,170} …$/);
  assert.equal(Model.sentenceOf("te kort"), null);
});

// ---------- history.json: names, parts and moments from before the export had them ----------
test("history.json: both languages, every part with its own tasks and a quote of one of them, moments in order", () => {
  const h = json("data/history.json"), both = (x, where) => assert.ok(x?.nl && x?.en, `both languages: ${where}`);
  for (const [id, x] of [...Object.entries(h.tasks), ...Object.entries(h.skills)]) both(x, id);
  const seen = new Set();
  for (const p of h.parts) {
    both(p.name, p.name.nl);
    both(p.quote, p.name.nl);
    assert.ok(p.tasks.includes(p.quote.task), `${p.name.nl}: the quote is from one of its tasks`);
    for (const id of p.tasks) { assert.ok(h.tasks[id], id); assert.ok(!seen.has(id), `${id} is in one part`); seen.add(id); }
    for (const id of p.skills) assert.ok(h.skills[id], id);
  }
  assert.deepEqual(h.exports.map((x) => x.at), h.exports.map((x) => x.at).toSorted());
});

test("history.json belongs to one record: with other data it is ignored, and a part in the export with the same name continues it", () => {
  const history = { tasks: { t900: { nl: "Oud", en: "Old" } }, skills: {}, exports: [], works: [{ kind: "exercises", title: { nl: "Snek", en: "Snek" }, from: null }, { kind: "graded", title: { nl: "Winkel", en: "Shop" }, from: at(5, 0) }],
    parts: [{ work: "Winkel", name: { nl: "Mandje", en: "Basket" }, req: "R1", tasks: ["t900"], skills: ["a"], quote: null }] };
  const other = build(data({ skills: [skill("a", "L2")], tasks: [task(1, "a", 0)] }), history);
  assert.deepEqual([other.history, other.parts.length], [null, 0]);
  const works = [{ id: "w1", kind: "graded", title: "winkel-repo", parts: [{ name: "Mandje", state: "done", doneAt: at(8), builder: "learner", skills: ["a"], claudeLines: 0 }] }, { id: "w2", kind: "graded", title: "Volgende opdracht", parts: [] }];
  const tasks = [task(1, "a", 0), { ...task(6, "a", 1), id: "t900" }, task(8, "a", 0, { work: "w1", part: 0 }), task(9, "a", 0, { work: "w2" })];
  const m = build(data({ skills: [skill("a", "L2")], tasks, works }), history);
  assert.deepEqual(plain(m.parts.map((p) => [p.name.nl, p.req, p.tasks.map((x) => x.id)])), [["Mandje", "R1", ["t900", tasks[2].id]]]);
  assert.deepEqual(plain(tasks.map((x) => m.workOf(x).title?.nl ?? m.workOf(x).title)), ["Snek", "Winkel", "Winkel", "Volgende opdracht"], "only the first graded work is the one from before");
});

// ---------- What is drawn ----------
// Just enough of a page to draw on: elements with attributes, children and text.
class Node {
  constructor(tag) { Object.assign(this, { tag, attrs: {}, kids: [], on: {}, style: { setProperty(k, v) { this[k] = v; } } }); }
  setAttribute(k, v) { this.attrs[k] = v; }
  append(...kids) { this.kids.push(...kids); }
  replaceChildren(...kids) { this.kids = kids; }
  set textContent(v) { this.kids = [String(v)]; }
  get textContent() { return this.kids.map((k) => (typeof k === "string" ? k : k.textContent)).join(""); }
  all(tag) { return this.kids.flatMap((k) => (typeof k === "string" ? [] : [...(k.tag === tag ? [k] : []), ...k.all(tag)])); }
}
function el(tag, props, ...kids) {
  const e = new Node(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "text") e.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") e.on[k.slice(2)] = v;
    else e.attrs[k === "class" ? "class" : k] = v === true ? "" : String(v);
  }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) e.append(kid instanceof Node ? kid : String(kid));
  return e;
}
function draw(view, d, lang, history = null, showOriginal = false) {
  const tr = d.translations?.[lang] ?? {};
  const txs = (s) => (!showOriginal && lang !== d.language && tr[s]) || s;
  const fmtDate = (iso, opts) => new Date(String(iso).length <= 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(lang === "nl" ? "nl-NL" : "en-GB", opts);
  const ctx = { lang, data: d, model: Model.build(d, history), showOriginal, el, txs, titleOf: (s) => s.titles?.[lang] ?? txs(s.title), levelName: (l) => `naam ${l}`, fmtDate, link: (name, text) => el("a", { href: `?view=${name}`, text }) };
  const v = Views[view](ctx), page = el("div", {}, v.nodes);
  return { page, text: page.textContent, title: v.title };
}
// Every text the page itself says; the learner's own words (<q>) can hold anything, "null" too.
const strings = (page) => { const out = []; const walk = (x) => { if (typeof x === "string") out.push(x); else if (x.tag !== "q") { for (const k of ["aria-label"]) if (x.attrs[k]) out.push(x.attrs[k]); x.kids.forEach(walk); } }; walk(page); return out; };
const BAD = /undefined|null|NaN|\[object|Invalid Date|\{\w+\}|=>/;

test("every text exists in both languages, as the same kind of thing", () => {
  const shape = (x) => (typeof x === "function" ? `f${x.length}` : Array.isArray(x) ? `a${x.length}` : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, shape(x[k])])) : typeof x);
  assert.deepEqual(plain(shape(Views.TEXT.nl)), plain(shape(Views.TEXT.en)));
});

test("both views in both languages: the real export, a made-up learner and an old export, without a hole in the text", () => {
  const real = json("data/progress.json"), history = json("data/history.json");
  const old = { ...real, exports: undefined, works: undefined, delegated: undefined, graded: undefined, exportedAt: undefined, tasks: real.tasks.map(({ work, part, uses, familyRung, ...x }) => x) };
  const empty = data({ skills: [skill("a.leeg", "L2", { placement: "pending" })] });
  for (const lang of ["nl", "en"]) for (const view of ["mine", "teacher"]) for (const [name, d, h] of [["real", real, history], ["real without history", real, null], ["old", old, history], ["demo", JSON.parse(fs.readFileSync(path.join(HARNESS, "test", "data", `demo.${lang}.json`), "utf8")), null], ["empty", empty, null]]) {
    const { page, text } = draw(view, d, lang, h);
    // The real record changes with every update, and a test can be called UT_NullStatus: there only that it is drawn.
    if (["demo", "empty"].includes(name)) for (const s of strings(page)) assert.doesNotMatch(s, BAD, `${name}, ${view}, ${lang}`);
    assert.equal(page.all("h1").length, 1, `${name}, ${view}, ${lang}: one title`);
    assert.ok(text.length > 40);
    for (const node of page.all("a")) assert.ok(node.attrs.href && node.textContent);
  }
});

test("Voor mij: the newest update first, the buttons walk through them, a day shows its tasks, and the confirmation can be copied", async () => {
  const tasks = [1, 1, 2, 2].map((d) => task(d, "a.tests", 1)).concat([task(5, "a.tests", 0, { what: "UT_LegeKorting" })]);
  const d = data({ skills: [skill("a.tests", "L2")], tasks, exports: [{ at: at(2, 18), diary: 0 }], exportedAt: at(6, 18) });
  const { page } = draw("mine", d, "nl");
  const h1 = () => page.all("h1")[0].textContent, buttons = () => page.all("button"), button = (text) => buttons().find((b) => b.textContent === text || b.attrs["aria-label"]?.startsWith(text));
  assert.equal(h1(), "A.tests is klaar om door te schuiven");
  assert.match(page.textContent, /5 december, 1 taakLege kortingzonder hint/);
  button("Vorige update").on.click();
  assert.equal(h1(), "Geen nieuw niveau, wel vier taken gedaan");
  assert.match(page.textContent, /2 december, 2 taken/);
  button("1 december").on.click();
  assert.match(page.textContent, /1 december, 2 taken/);
  button("Volgende").on.click();
  const copied = [];
  box.navigator = { clipboard: { writeText: async (x) => { copied.push(x); } } };
  const copy = buttons().find((b) => /^Kopieer/.test(b.textContent));
  await copy.on.click({ currentTarget: copy });
  assert.deepEqual([copied, copy.textContent], [["ja, doorzetten a.tests"], "Gekopieerd"]);
  box.navigator = { clipboard: { writeText: async () => { throw new Error("no"); } } };
  await copy.on.click({ currentTarget: copy });
  assert.match(page.textContent, /Typ: ja, doorzetten a\.tests/, "without a clipboard the text is on the page");
});

// ---------- #89: where a skill worked without a hint, and where it comes by next ----------
const WORKS = [{ id: "w1", kind: "exercises", repo: null, title: null, parts: [] },
  { id: "w2", kind: "graded", repo: "r1", title: "Winkel", parts: [{ name: "Mandje", state: "done", doneAt: at(3), builder: "learner", skills: ["a.tests"] }, { name: "Betalen", state: "open", doneAt: null, builder: "learner", skills: ["a.tests"] },
    { name: "Retour", state: "open", doneAt: null, builder: "learner", skills: ["a.tests"] }, { name: "Verzenden", state: "open", doneAt: null, builder: "learner", skills: ["b.anders"] }, { name: "Oud", state: "gone", doneAt: null, builder: "learner", skills: ["a.tests"] }] },
  { id: "w3", kind: "pbi", repo: "r2", title: null, parts: [{ name: null, state: "open", doneAt: null, builder: "learner", skills: ["a.tests"] }, { name: null, state: "open", doneAt: null, builder: "learner", skills: ["a.tests"] }] }];
const inPart = (day, rung, work, part = null) => task(day, "a.tests", rung, { work, part });
const boardText = (tasks, level = "L3", lang = "nl", more = {}) => {
  const { page } = draw("mine", data({ skills: [skill("a.tests", level)], tasks, works: WORKS, exportedAt: at(6, 18), ...more }), lang);
  return page.all("li").map((x) => x.textContent).find((x) => x.startsWith("A.tests")).replace(/^A\.tests/, "");
};

test("#89 on L3 the page says how often, and where the new situation is: an open part where the skill comes by", () => {
  const says = (tasks, text, more) => assert.equal(boardText(tasks, "L3", "nl", more), text);
  says([inPart(1, 0, "w2", 0), inPart(2, 0, "w2", 0)], "Nog één keer zonder hint, in een ander onderdeel, zoals Betalen");
  says([inPart(1, 0, "w2", 0)], "Nog 2 keer zonder hint, waarvan één keer in een ander onderdeel, zoals Betalen");
  says([inPart(1, 0, "w2"), inPart(2, 0, "w2"), inPart(3, 0, "w2")], "Nog 2 keer zonder hint, in twee onderdelen, zoals Betalen en Retour");
  says([inPart(3, 1, "w2")], "Nog 3 keer zonder hint, in minstens twee onderdelen, zoals Betalen en Retour");
  says([inPart(1, 0, "w1"), inPart(2, 0, "w1"), inPart(3, 0, "w1")], "Nog één keer zonder hint, buiten de oefeningen");
  says([inPart(1, 0, "w1"), inPart(2, 0, "w1"), inPart(3, 1, "w2")], "Nog één keer zonder hint, buiten de oefeningen, zoals in Betalen");
  says([inPart(1, 0, "w1"), inPart(2, 0, "w2", 0)], "Nog één keer zonder hint");
  // The day only matters while every task without a hint is of the day of the update.
  says([inPart(6, 0, "w1"), inPart(6, 0, "w2", 0), inPart(6, 0, "w2", 0)], "Nog één keer zonder hint, op een andere dag");
  says([inPart(5, 0, "w1"), inPart(5, 0, "w2", 0), inPart(5, 0, "w2", 0)], "Nog één keer zonder hint");
  // In a backlog item the names of the parts stay home; in one that has no parts, any other work will do.
  says([inPart(1, 0, "w3", 0), inPart(2, 0, "w3", 0)], "Nog één keer zonder hint, in een ander onderdeel");
  says([inPart(1, 0, "w3"), inPart(2, 0, "w3"), inPart(3, 1, "w2", 1)], "Nog één keer zonder hint, in ander werk");
  assert.equal(boardText([inPart(1, 0, "w2", 0), inPart(2, 0, "w2", 0)], "L3", "en"), "Once more without a hint, in another part, such as Betalen");
  // A part that went out of the division still counts as a situation, and is not on the page.
  const gone = [inPart(1, 0, "w2", 0), inPart(2, 0, "w2", 0), inPart(3, 0, "w2", 4)];
  assert.equal(boardText(gone), "Klaar om door te schuiven");
  assert.deepEqual(plain(build(data({ skills: [skill("a.tests", "L3")], tasks: gone, works: WORKS })).parts.map((p) => p.name)), ["Mandje"]);
});

test("#89 the card to L4 names where it worked, a jump from L2 goes straight to L4, and otherwise waiting is offered", () => {
  const card = (tasks, level, lang = "nl") => draw("mine", data({ skills: [skill("a.tests", level)], tasks, works: WORKS, exportedAt: at(6, 18) }), lang).page.all("section")[0].textContent;
  assert.match(card([inPart(1, 0, "w1"), inPart(2, 0, "w2", 0), inPart(3, 0, "w2", 1)], "L3"), /Zelfstandig → Uitbesteden.*Je laatste 3 taken: 3 zonder hint\. Zonder hint gelukt in Mandje, Betalen en de oefeningen\./);
  assert.match(card([inPart(1, 0, "w2", 0), inPart(2, 0, "w3", 0), inPart(3, 0, "w3", 0)], "L3"), /Zonder hint gelukt in Mandje en een PBI\./);
  assert.match(card([inPart(1, 0, "w3", 0), inPart(2, 0, "w3", 1), inPart(3, 0, "w3", 1)], "L3"), /Zonder hint gelukt op twee verschillende plekken\./, "two parts without a name");
  const five = (last) => [inPart(1, 1, "w2", 0), inPart(1, 0, "w2", 0), inPart(2, 0, "w2", 0), inPart(3, 1, "w2", 0), last];
  assert.match(card(five(inPart(4, 0, "w2", 1)), "L2"), /Opbouwen → Uitbesteden.*Zonder hint gelukt in Mandje en Betalen\./);
  const wait = card(five(inPart(4, 0, "w2", 0)), "L2");
  assert.match(wait, /Opbouwen → Zelfstandig.*Of wacht: nog één keer zonder hint, in een ander onderdeel, zoals Betalen, en je kunt in één keer naar Uitbesteden\./);
  assert.doesNotMatch(wait, /Zonder hint gelukt in/);
  assert.match(card(five(inPart(4, 0, "w2", 0)), "L2", "en"), /Or wait: once more without a hint, in another part, such as Betalen, and you can go to Delegate in one go\./);
});

test("#89 nothing on the dashboard asks for a separate transfer task, also with an older export that still names it", () => {
  const app = read("app.js");
  for (const f of ["app.js", "views.js", "model.js"]) assert.doesNotMatch(read(f).replace(/\/\/.*$/gm, ""), /transfertaak|transfer task|mastery-check/i, f);
  assert.match(app, /s\.dir === "transfer" \? data\.skills\.find/, "the last step to L4 is said in the words of now, not in those of the export");
  const real = json("data/progress.json"), history = json("data/history.json");
  for (const lang of ["nl", "en"]) for (const view of ["mine", "teacher"]) assert.doesNotMatch(strings(draw(view, real, lang, history).page).join("\n"), /transfertaak|transfer task|mastery-check/i);
});

test("Voor docenten: what is approved decides what is said about code by Claude, and the quotes are the learner's own words", () => {
  const works = [{ id: "w1", kind: "graded", title: "Winkel", parts: [{ name: "Mandje", state: "done", doneAt: at(5, 11), builder: "learner", skills: ["a.tests"], claudeLines: 0 }, { name: "Lijst", state: "done", doneAt: at(6), builder: "claude", skills: ["a.tests"], claudeLines: 9 }] }];
  const d = data({ skills: [skill("a.tests", "L2")], tasks: [task(5, "a.tests", 1, { work: "w1", part: 0 })], works, graded: { aiLevel: 1 } });
  assert.match(draw("teacher", d, "nl").text, /In beoordeeld werk bouwt Claude niets\..*“?Het werkt nu omdat de lijst in het object staat\.|Het werkt nu omdat de lijst in het object staat\..*In beoordeeld werk bouwt Claude niets\./s);
  const approved = { ...d, works: [{ ...works[0], delegated: ["a.tests"] }], delegated: [{ at: at(6), skill: "a.tests", work: "w1", part: 1, skills: ["a.tests"], lines: 9 }] };
  const two = draw("teacher", approved, "nl").text;
  assert.match(two, /Claude bouwde dit, de student controleerde/);
  assert.doesNotMatch(two, /deels door Claude gebouwd/);
  const mixed = { ...approved, works: [{ ...works[0], parts: [{ ...works[0].parts[0], claudeLines: 4 }] }], delegated: [] };
  assert.match(draw("teacher", mixed, "nl").text, /deels door Claude gebouwd/);
  assert.match(draw("mine", mixed, "nl").text, /Deels door Claude gebouwd\./);
  assert.match(two, /In beoordeeld werk alleen wat een docent goedkeurde: \S/);
  assert.match(two, /met een link naar de goedkeuring/);
  assert.doesNotMatch(two, /bouwt Claude niets/);
  // The same line on the learner's own page.
  assert.match(draw("mine", d, "nl").text, /In Winkel geeft Claude alleen hints/);
  assert.match(draw("mine", approved, "nl").text, /Ook in Winkel, voor wat je docent goedkeurde: \S/);
  assert.match(draw("mine", { ...d, graded: { aiLevel: 0 } }, "nl").text, /In Winkel geeft Claude geen hulp \(AI-niveau 0\)/);
  // The quote from history.json: the translation, or the original when the reader asks for it.
  const history = { tasks: { t901: { nl: "Oud", en: "Old" } }, skills: {}, exports: [], works: [{ kind: "graded", title: { nl: "Winkel", en: "Shop" }, from: null }],
    parts: [{ work: "Winkel", name: { nl: "Kassa", en: "Till" }, req: null, tasks: ["t901"], skills: [], quote: { task: "t901", nl: "omdat het moet", en: "because it has to" } }] };
  const e = data({ skills: [skill("a", "L2")], tasks: [{ ...task(1, "a", 0), id: "t901" }] });
  assert.match(draw("teacher", e, "en", history).text, /because it has to/);
  assert.match(draw("teacher", e, "en", history, true).text, /omdat het moet/);
});

test("the page loads its files as one set and in order, keeps its strict policy, and works with an older index.html from the cache", () => {
  const html = read("index.html"), app = read("app.js");
  const files = [...html.matchAll(/ (?:src|href)="([\w-]+\.(?:js|css))\?v=(\d+)"/g)];
  assert.deepEqual(files.map((x) => x[1]), ["style.css", "next-step.js", "model.js", "views.js", "app.js"]);
  assert.equal(new Set(files.map((x) => x[2])).size, 1, "one number, so a browser never mixes old and new files");
  assert.match(html, /script-src 'self'; style-src 'self';/);
  for (const f of ["app.js", "model.js", "views.js"]) assert.doesNotMatch(read(f), /\.(inner|outer)HTML\b|insertAdjacentHTML|\beval\(|style:\s*["'`]/, f);
  assert.match(app, /const hasViews = Boolean\(window\.LearnViews && window\.LearnModel && window\.NextStep\)/);
});

test("the dashboard shows the learner's own data only: no demo, and one clear line while there is no data yet", () => {
  const html = read("index.html"), app = read("app.js");
  assert.doesNotMatch(html + app, /data-source|data\/demo|demoNote|fellBack/);
  assert.deepEqual([...app.matchAll(/fetch\("?([^",)]+)/g)].map((x) => x[1]).sort(), ["data/history.json", "file"]);
  assert.match(app, /const file = "data\/progress\.json";/);
  assert.match(app, /missing = res\.status === 404;/);
  assert.equal([...app.matchAll(/ noData: "[^"]*\/update-dashboard[^"]*"/g)].length, 2, "in both languages");
});
