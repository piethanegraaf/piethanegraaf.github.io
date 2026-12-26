// The dashboard's "next level" (site-src/dashboard/next-step.js) agrees with the harness: it shows a
// level as reached exactly when the harness proposes it, on the same tasks (since the last level change).
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { makeProject } from "./helpers.mjs";

const PROBE = path.join(path.dirname(fileURLToPath(import.meta.url)), "next-step-probe.mjs");
const sk = (id, level, extra = {}) => ({ id, title: id, level, placement: "done", paths: [`opdrachten/${id}/**`], ...extra });

// Tasks (explained unless said otherwise) at a given moment, with a rung.
let n = 0;
function tasks(skill, list) {
  const ev = [];
  for (const [at, maxRung, opts = {}] of list) {
    const tid = `t${++n}`;
    ev.push({ at, type: "task", tid, skill, success: maxRung < 5, maxRung, source: "check" });
    if (opts.explained !== false) ev.push({ at, type: "task-explained", tid, skill, text: "uitleg" });
  }
  return ev;
}

function probe(skills, events, work = null) {
  const p = makeProject({ skills: { settings: { targetSuccess: 0.85, language: "nl" }, skills }, events, files: work ? { ".learning/state/work.json": JSON.stringify(work) } : {} });
  try {
    const r = spawnSync(process.execPath, [PROBE, p.root], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return Object.fromEntries(JSON.parse(r.stdout).map((x) => [x.id, x]));
  } finally { p.cleanup(); }
}

// The dashboard says "reached" exactly when the harness proposes the step up, and to the same level (from L2 it can be a jump
// to L4). For L3 the harness says "transfer" when only a new situation is missing, and with a step to L3 it says that the
// learner can also wait.
function agree(row) {
  if (row.step.kind === "placement" || row.step.kind === "maintain") return assert.equal(row.harness, null, row.id);
  assert.equal(row.step.met, row.harness === "up", `${row.id}: dashboard ${row.step.met}, harness ${row.harness}`);
  if (row.step.met) assert.equal(row.step.to, row.to, `${row.id}: to`);
  if (row.step.met) assert.equal(Boolean(row.step.wait), row.wait, `${row.id}: wait`);
  if (row.level === "L3") assert.equal(row.step.transferNext, row.harness === "transfer", `${row.id}: transfer`);
}

const day = (d, h = 10) => `2026-11-0${d}T${String(h).padStart(2, "0")}:00:00.000Z`;

test("L2: the 85% only counts with at least 5 tasks and half of them with hint 0-1", () => {
  const rows = probe(
    [sk("a.vier", "L2"), sk("a.zes", "L2"), sk("a.zeven", "L2"), sk("a.trede2", "L2")],
    [
      ...tasks("a.vier", [[day(1), 0], [day(1, 11), 1], [day(2), 0], [day(2, 11), 0]]),                       // 4/4: too few
      ...tasks("a.zes", [[day(1), 0], [day(1, 11), 3], [day(2), 0], [day(2, 11), 1], [day(3), 0], [day(3, 11), 0]]), // 5/6 = 83%
      ...tasks("a.zeven", [[day(1), 0], [day(1, 11), 3], [day(2), 0], [day(2, 11), 1], [day(3), 0], [day(3, 11), 0], [day(4), 1]]), // 6/7
      ...tasks("a.trede2", [[day(1), 2], [day(1, 11), 2], [day(2), 2], [day(2, 11), 2], [day(3), 2]]),         // 5/5, none with hint 0-1
    ],
  );
  for (const r of Object.values(rows)) agree(r);
  assert.deepEqual([rows["a.vier"].step.met, rows["a.zes"].step.met, rows["a.zeven"].step.met, rows["a.trede2"].step.met], [false, false, true, false]);
  assert.equal(rows["a.vier"].step.more, 1, "one more good task makes 5/5");
  assert.equal(rows["a.zes"].step.more, 1, "one more good task makes 6/7 = 86%");
  assert.equal(rows["a.trede2"].step.rate, true);
  assert.equal(rows["a.trede2"].step.half, false);
});

test("only the tasks since the last level change count, also for an old history entry with only a day", () => {
  const change = "2026-11-05T12:00:00.000Z";
  const localDay = new Date(change).toLocaleDateString("sv-SE");
  const rows = probe(
    [sk("b.oud", "L2", { history: [{ at: localDay, from: "L1", to: "L2", note: "x" }] })],
    [
      ...tasks("b.oud", [["2026-11-05T08:00:00.000Z", 0], ["2026-11-05T09:00:00.000Z", 0], ["2026-11-05T10:00:00.000Z", 0]]), // same day, before
      { at: change, type: "level", skill: "b.oud", from: "L1", to: "L2" },
      ...tasks("b.oud", [["2026-11-05T14:00:00.000Z", 0], ["2026-11-06T10:00:00.000Z", 0]]),
    ],
  );
  agree(rows["b.oud"]);
  assert.equal(rows["b.oud"].step.n, 2, "the three tasks before the change on that day do not count");
  assert.equal(rows["b.oud"].step.since, change);
});

// Where the tasks were: the exercises, a part of the assignment ("Users"), or the assignment without a known part.
const EX = { work: "exercises" }, LIB = { work: "graded:winkel" }, part = (name) => ({ ...LIB, part: name });
const inWork = (skill, list) => tasks(skill, list.map(([at, rung]) => [at, rung])).map((e, i, all) => (e.type === "task" ? { ...e, ...list[all.slice(0, i).filter((x) => x.type === "task").length][2] } : e));
test("L3: a new situation is another part of the work, or other work; a task without a part next to one with a part is none (#89)", () => {
  const rows = probe(
    [sk("c.delen", "L3"), sk("c.zelfde", "L3"), sk("c.oud", "L3"), sk("c.oudnieuw", "L3"), sk("c.oefening", "L3"), sk("c.allebei", "L3"), sk("c.dag", "L3"), sk("c.twee", "L3"), sk("c.een", "L3"), sk("c.niets", "L3")],
    [
      ...inWork("c.delen", [[day(1), 0, part("Users")], [day(2), 0, part("Users")], [day(2, 11), 0, part("Orders")]]),
      ...inWork("c.zelfde", [[day(1), 0, part("Users")], [day(2), 0, part("Users")], [day(3), 0, part("Users")]]),
      ...inWork("c.oud", [[day(1), 0, LIB], [day(2), 0, LIB], [day(3), 0, LIB]]),
      ...inWork("c.oudnieuw", [[day(1), 0, LIB], [day(2), 0, LIB], [day(3), 0, part("Users")]]),
      ...inWork("c.oefening", [[day(1), 0, EX], [day(2), 0, EX], [day(3), 0, EX]]),
      ...inWork("c.allebei", [[day(1), 0, EX], [day(2), 0, EX], [day(3), 0, LIB]]),
      ...inWork("c.dag", [[day(1), 0, part("Users")], [day(1, 11), 0, part("Orders")], [day(1, 12), 0, part("Orders")]]),
      ...inWork("c.twee", [[day(1), 0, part("Users")], [day(2), 0, part("Orders")]]),
      ...inWork("c.een", [[day(1), 0, part("Users")], [day(2), 1, part("Orders")]]),
      ...tasks("c.niets", [[day(4), 0], [day(5), 0], [day(6), 0]]),
      ...inWork("x.laatste", [[day(7), 0, part("Orders")]]), // the work of now is the assignment
    ],
  );
  for (const r of Object.values(rows)) agree(r);
  const see = (id) => [rows[id].harness, rows[id].step.situations.length, rows[id].step.more, rows[id].step.fresh, rows[id].step.where];
  assert.deepEqual(see("c.delen"), ["up", 2, 0, 0, null]);
  assert.deepEqual(see("c.zelfde"), ["transfer", 1, 1, 1, "part"]);
  assert.deepEqual(see("c.oud"), ["transfer", 1, 2, 2, "parts"], "from before the parts: two parts from here");
  assert.deepEqual(see("c.oudnieuw"), ["transfer", 1, 1, 1, "part"], "the first new one counts, the old ones next to it do not");
  assert.deepEqual(see("c.oefening"), ["transfer", 1, 1, 1, "outside"]);
  assert.deepEqual(see("c.allebei"), ["up", 2, 0, 0, null], "the assignment as a whole is other work than the exercises");
  assert.deepEqual(see("c.dag"), [null, 2, 1, 0, null], "still on another day");
  assert.deepEqual(see("c.twee"), [null, 2, 1, 0, null], "still a third time");
  assert.deepEqual(see("c.een"), [null, 1, 2, 1, "part"], "with a hint the other part does not count");
  assert.deepEqual(see("c.niets"), ["transfer", 0, 2, 2, "parts"], "nothing known about the work");
});

test("a part that went out of the division later stays a situation, and an assignment known by its path only is the project in it (#89)", () => {
  const rows = probe(
    [sk("g.weg", "L3"), sk("g.pad", "L3"), sk("g.werk", "L3")],
    [
      ...inWork("g.weg", [[day(1), 0, part("Users")], [day(2), 0, part("Orders")], [day(3), 0, part("Orders")]]),
      ...inWork("g.pad", [[day(1), 0, { work: "graded:map" }], [day(2), 0, { work: "graded:map" }], [day(3), 0, { work: "graded:map/winkel", part: "Users" }]]),
      ...inWork("g.werk", [[day(1), 0, { work: "pbi:kassa/12" }], [day(2), 0, { work: "pbi:kassa/12" }], [day(3), 0, { work: "graded:map/winkel" }]]),
    ],
    { items: [{ key: "graded:winkel", kind: "graded", title: "Winkel", parts: [{ name: "Orders", skills: ["g.weg"], files: [], state: "open" }] }], current: {}, asked: {} },
  );
  for (const r of Object.values(rows)) agree(r);
  assert.deepEqual(["g.weg", "g.pad", "g.werk"].map((id) => [rows[id].harness, rows[id].step.situations.length]), [["up", 2], ["transfer", 1], ["up", 2]]);
});

test("L2: the same tasks can carry a jump to L4, or say that waiting is quicker (§9.6, #89)", () => {
  const five = (at4, at5) => [[day(1), 0, part("Users")], [day(1, 11), 1, part("Users")], [day(2), 0, part("Users")], [day(3), 1, at4], [day(4), 0, at5]];
  const rows = probe(
    [sk("j.sprong", "L2"), sk("j.wacht", "L2"), sk("j.hulp", "L2"), { id: "j.hulp.micro", parent: "j.hulp", title: "m", level: "L1", placement: "done" }, sk("j.hint", "L2")],
    [
      ...inWork("j.sprong", five(part("Users"), part("Orders"))),
      ...inWork("j.wacht", five(part("Orders"), part("Users"))), // in Orders only with a hint
      ...inWork("j.hulp", five(part("Users"), part("Orders")).slice(1)), ...inWork("j.hulp.micro", [[day(4, 12), 0, { ...part("Orders"), level: "L1" }]]),
      ...inWork("j.hint", [[day(1), 1, part("Users")], [day(1, 11), 1, part("Users")], [day(2), 1, part("Orders")], [day(3), 1, part("Orders")], [day(4), 1, part("Orders")]]),
    ],
  );
  for (const r of Object.values(rows)) agree(r);
  assert.deepEqual(["j.sprong", "j.wacht", "j.hulp", "j.hint"].map((id) => [rows[id].to, rows[id].wait]), [["L4", false], ["L3", true], ["L3", false], ["L3", false]]);
  assert.deepEqual([rows["j.wacht"].step.wait.more, rows["j.wacht"].step.wait.where], [1, "part"]);
});

test("the task that placed a skill counts after the placement (#36 a)", () => {
  const placedAt = "2026-11-01T10:05:00.000Z";
  const rows = probe(
    [sk("p.geplaatst", "L3", { history: [{ at: "2026-11-01", atIso: placedAt, from: "L2", to: "L3", note: "plaatsing", placement: true, tid: "tp" }] })],
    [
      { at: day(1), type: "task", tid: "tp", skill: "p.geplaatst", success: true, maxRung: 0, source: "check" },
      { at: placedAt, type: "task-explained", tid: "tp", skill: "p.geplaatst", text: "uitleg" },
      { at: placedAt, type: "placement", skill: "p.geplaatst", rung: 0, from: "L2", to: "L3", tid: "tp" },
      ...tasks("p.geplaatst", [[day(2), 0]]),
    ],
  );
  agree(rows["p.geplaatst"]);
  assert.equal(rows["p.geplaatst"].step.solo, 2, "the placement task and one more");
  assert.equal(rows["p.geplaatst"].harness, "transfer");
});

test("L0, L1, a microskill, an open placement and L4", () => {
  const rows = probe(
    [sk("d.nul", "L0"), sk("d.een", "L1"), sk("d.twee", "L2"), { id: "d.twee.micro", parent: "d.twee", title: "m", level: "L1", placement: "done" },
      { id: "d.nieuw", title: "n", level: "L2", paths: ["opdrachten/nieuw/**"] }, sk("d.vier", "L4")],
    [
      ...tasks("d.nul", [[day(1), 2], [day(2), 4]]),
      ...tasks("d.een", [[day(1), 1], [day(2), 0], [day(3), 2]]),
      ...tasks("d.twee.micro", [[day(1), 0], [day(2), 1], [day(3), 0]]),
      ...tasks("d.vier", [[day(1), 0]]),
    ],
  );
  for (const r of Object.values(rows)) agree(r);
  assert.equal(rows["d.nul"].step.met, true);
  assert.deepEqual([rows["d.een"].step.have, rows["d.een"].step.met], [2, false]);
  assert.equal(rows["d.twee.micro"].step.met, true);
  assert.equal(rows["d.nieuw"].step.kind, "placement");
  assert.equal(rows["d.vier"].step.kind, "maintain");
});

test("help about another concept, a skill used in another task, and other work: the dashboard counts them like the harness (#83-#85)", () => {
  const use = (skill, rung = 0) => [{ skill, rung, by: "code", level: "L2" }];
  let k = 0;
  const task = (at, skill, maxRung, extra = {}, explained = true, skills = []) => {
    const tid = `u${++k}`;
    return [{ at, type: "task", tid, skill, success: maxRung < 5, maxRung, source: "check", ...extra },
      ...(explained ? [{ at, type: "task-explained", tid, skill, text: "uitleg", ...(skills.length ? { skills } : {}) }] : [])];
  };
  const rows = probe(
    [sk("e.toets", "L2"), sk("e.hulp", "L2"), sk("e.gebruikt", "L2"), sk("e.ongedekt", "L2"), sk("e.zwaar", "L2"), sk("e.ander", "L3"), sk("e.zelfde", "L3"), sk("e.project", "L3")],
    [
      // Four good tasks, and one with rung 4 about another concept: reached. With rung 4 about itself: not.
      ...[1, 2, 3, 4].flatMap((d) => task(day(d), "e.toets", 0)), ...task(day(5), "e.toets", 4, { familyRung: 0 }),
      ...[1, 2, 3, 4].flatMap((d) => task(day(d), "e.hulp", 0)), ...task(day(5), "e.hulp", 4),
      // Used five times in tasks about something else: explained counts, not explained does not, much help counts as not solved.
      ...[1, 2, 3, 4, 5].flatMap((d) => task(day(d, 12), "x.los", 1, { uses: use("e.gebruikt") }, true, ["e.gebruikt"])),
      ...[1, 2, 3, 4, 5].flatMap((d) => task(day(d, 13), "x.los", 1, { uses: use("e.ongedekt") })),
      ...[1, 2, 3, 4, 5].flatMap((d) => task(day(d, 14), "x.los", 4, { familyRung: 0, uses: use("e.zwaar", 4) })),
      // Three times without a hint: in two kinds of work, in one, and in a project next to a PBI of that same project.
      ...task(day(1), "e.ander", 0, { work: "exercises" }), ...task(day(2), "e.ander", 0, { work: "exercises" }), ...task(day(3), "e.ander", 0, { work: "pbi:winkel/12" }),
      ...[1, 2, 3].flatMap((d) => task(day(d), "e.zelfde", 0, { work: "pbi:winkel/12" })),
      ...task(day(1), "e.project", 0, { work: "repo:winkel" }), ...task(day(2), "e.project", 0, { work: "pbi:winkel/12" }), ...task(day(3), "e.project", 0, { work: "pbi:winkel/12" }),
    ],
  );
  for (const r of Object.values(rows)) agree(r);
  assert.deepEqual(["e.toets", "e.hulp", "e.gebruikt", "e.ongedekt", "e.zwaar", "e.ander", "e.zelfde", "e.project"].map((id) => rows[id].harness),
    ["up", null, "up", null, null, "up", "transfer", "transfer"]);
  assert.deepEqual([rows["e.gebruikt"].step.n, rows["e.zwaar"].step.n, rows["e.zwaar"].step.ok, rows["e.ander"].step.situations.length], [5, 5, 0, 2]);
});
