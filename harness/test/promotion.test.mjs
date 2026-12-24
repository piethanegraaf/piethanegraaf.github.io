// Promotion signals (setup review §9, decided 11 November 2026): the proposal comes right after the
// explanation, only tasks since the last level change count, L0 -> L1 is measured, L2 -> L3 needs mostly
// rung 0-1, L4 needs a new situation that the harness sees in the work itself (#89), and the learner
// confirms a proposal with "ja, doorzetten".
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { makeProject, fakeSkills, run, HOOKS } from "./helpers.mjs";

const SID = "p-sessie";
const MIN = 60000, DAY = 86400000;
const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();
const EXPLANATION = "De test is nu groen omdat de methode de som van alle cijfers teruggeeft in plaats van alleen het eerste cijfer.";
const user = (text, uuid) => ({ type: "user", uuid, message: { role: "user", content: text } });

let n = 0;
// Tasks of one skill, one per rung, `days` apart (0 = all today). explained: false leaves the last one open.
function tasks(skill, rungs, { days = 0, explained = true, extra = {} } = {}) {
  const out = [];
  rungs.forEach((rung, i) => {
    const ago = (rungs.length - i) * (days ? DAY * days : 5 * MIN) + 10 * MIN;
    const tid = `${skill.replace(/\W/g, "")}x${++n}`;
    out.push({ at: iso(ago), type: "task", tid, skill, success: rung < 5, maxRung: rung, source: "check", session: SID, ...extra });
    if (explained === true || i < rungs.length - 1) out.push({ at: iso(ago - MIN), type: "task-explained", tid, skill, text: "x", session: SID });
  });
  return out;
}
// Two parts of one assignment: a skill that works without a hint in both, worked in a new situation (#89).
const USERS = { work: "graded:winkel", part: "Users" }, ORDERS = { work: "graded:winkel", part: "Orders" };
const lastTid = (events) => events.filter((e) => e.type === "task").pop().tid;
const session = (extra = {}) => ({ startedAt: Date.now() - 20 * MIN, lastActiveAt: Date.now() - MIN, activeMs: 19 * MIN, activeSkill: "demo.l2", rung: 0, maxRung: 0, ...extra });

function project({ skills = fakeSkills(), events = [], st = session() } = {}) {
  const p = makeProject({ skills, events, sessions: { [SID]: st } });
  let k = 0;
  return {
    p,
    // The Stop hook: the learner's message in the transcript, Claude's answer in last_assistant_message.
    stop(learner, answer) {
      const file = path.join(p.root, `t${++k}.jsonl`);
      fs.writeFileSync(file, JSON.stringify(user(learner, `u${k}`)) + "\n");
      return p.hook("reflect-gate.mjs", { session_id: SID, transcript_path: file, last_assistant_message: answer });
    },
    prompt: (text) => p.hook("prompt-gate.mjs", { session_id: SID, prompt: text, cwd: p.root }),
    append: (events) => fs.appendFileSync(path.join(p.state, "events.jsonl"), events.map((e) => JSON.stringify(e)).join("\n") + "\n"),
    level: (id) => p.skills().skills.find((s) => s.id === id).level,
    // levelAdvice for one skill, computed by the real lib.mjs on this project's data.
    advice(id) {
      const probe = p.abs("probe.mjs");
      fs.writeFileSync(probe, `import { loadSkills, findSkill, levelAdvice } from ${JSON.stringify(pathToFileURL(path.join(HOOKS, "lib.mjs")).href)};
const d = loadSkills(); const a = levelAdvice(d, findSkill(d, ${JSON.stringify(id)}));
console.log(JSON.stringify(a ? { dir: a.dir, from: a.from ?? null, to: a.to ?? null, jump: a.jump ?? false, next: a.next ?? null } : null));`);
      const r = run(probe, [], { env: p.env, cwd: p.root });
      assert.equal(r.code, 0, r.stderr);
      return JSON.parse(r.stdout);
    },
  };
}
const ctx = (r) => r.json?.hookSpecificOutput?.additionalContext ?? "";
const ofType = (p, type) => p.events().filter((e) => e.type === type);

// ---------- §9.5 L2 -> L3 as the rule says ----------
test("§9.5: five tasks at rung 2 give no L3 signal; mostly rung 0-1 does", () => {
  const a = project({ events: tasks("demo.l2", [2, 2, 2, 2, 2]) });
  try { assert.equal(a.advice("demo.l2"), null); } finally { a.p.cleanup(); }
  const b = project({ events: tasks("demo.l2", [1, 1, 2, 1, 1]) });
  try { assert.deepEqual(b.advice("demo.l2"), { dir: "up", from: "L2", to: "L3", jump: false, next: null }); } finally { b.p.cleanup(); }
});

// ---------- §9.3 only tasks since the last level change ----------
test("§9.3: the same tasks never carry two promotions", () => {
  const x = project({ events: tasks("demo.l2", [0, 0, 0, 0, 0], { days: 1, extra: USERS }) });
  try {
    // At L2: L3 now, or wait for one more time in another part, and then L4 in one go.
    assert.deepEqual(x.advice("demo.l2"), { dir: "up", from: "L2", to: "L3", jump: false, next: "nog één keer zonder hint, in een ander onderdeel of in ander werk" });
    assert.match(x.p.cli("skill.mjs", ["status"]).stdout, /\(L2 → L3\)[\s\S]*of wacht: nog één keer zonder hint, in een ander onderdeel of in ander werk, en je kunt in één keer naar L4/);
    const ss = x.p.hook("session-start.mjs", { source: "startup", session_id: "nieuw" }).json;
    assert.match(ss.systemMessage, /Doorzetten kan: demo\.l2 L2 → L3.*\n(.*\n)*Of wacht met demo\.l2: nog één keer zonder hint, in een ander onderdeel of in ander werk, en je kunt in één keer naar L4\./);
    assert.match(ss.hookSpecificOutput.additionalContext, /ja, doorzetten demo\.l2"\. Of wacht met demo\.l2/);
    assert.equal(x.p.cli("skill.mjs", ["set", "demo.l2", "L3", "test"]).code, 0);
    // At L3 the same tasks are from before the level change: nothing counts for L4 yet.
    assert.equal(x.advice("demo.l2"), null);
  } finally { x.p.cleanup(); }
});

// ---------- §9.6 jump ----------
test("§9.6: from L2 the evidence may carry a jump to L4 when it also worked in a new situation", () => {
  const events = [...tasks("demo.l2", [0, 0, 0, 0], { days: 1, extra: USERS }), ...tasks("demo.l2", [0], { extra: ORDERS })];
  const x = project({ events });
  try { assert.deepEqual(x.advice("demo.l2"), { dir: "up", from: "L2", to: "L4", jump: true, next: null }); } finally { x.p.cleanup(); }
});

test("§9.6: no jump from L1 (the skeleton was help up front), and none on tasks logged at L1", () => {
  const a = project({ events: tasks("demo.l1", [0, 0, 0, 0, 0], { days: 1 }) });
  try { assert.equal(a.advice("demo.l1").to, "L2"); } finally { a.p.cleanup(); }
  // A parent at L2 whose window holds a task logged at L1 (a microskill on L1) does not jump.
  const b = project({ events: [...tasks("demo.l2", [0, 0, 0, 0], { days: 1, extra: USERS }), ...tasks("demo.l2.micro", [0], { extra: { ...ORDERS, level: "L1" } })] });
  try { assert.equal(b.advice("demo.l2").to, "L3"); } finally { b.p.cleanup(); }
});

// ---------- §9.4 L0 -> L1 ----------
test("§9.4: L0 -> L1 after two explained examples", () => {
  const skills = fakeSkills();
  skills.skills.push({ id: "demo.l0", title: "Voordoen", level: "L0", paths: ["opdrachten/00-*/**"], placement: "done" });
  const a = project({ skills, events: tasks("demo.l0", [0]) });
  try { assert.equal(a.advice("demo.l0"), null); } finally { a.p.cleanup(); }
  const b = project({ skills, events: tasks("demo.l0", [0, 0]) });
  try { assert.equal(b.advice("demo.l0").to, "L1"); } finally { b.p.cleanup(); }
});

// ---------- #89 L3 -> L4: a new situation, seen in the work itself ----------
const L3 = { extra: { ...USERS, level: "L3" } }, L3B = { extra: { ...ORDERS, level: "L3" } };
test("#89: a task without a hint in another part is checked off by itself, and the third one gives the proposal", () => {
  const first = tasks("demo.l3", [0], { ...L3, days: 1 }), second = tasks("demo.l3", [0], { ...L3B, explained: false });
  const x = project({ events: [...first, ...second], st: session({ activeSkill: "demo.l3" }) });
  try {
    assert.match(x.p.cli("skill.mjs", ["status"]).stdout, /↗ demo\.l3 L3 → L4: zonder hint 1\/3 · dagen 1\/2 · nieuwe situatie ○/);
    // The ordinary explanation is enough: no exercise, no extra question. The names of the parts are on this screen only.
    const s = x.stop(EXPLANATION, `Klopt. [uitleg-ok ${lastTid(second)}]`);
    assert.match(s.json.systemMessage, /✓ Nieuwe situatie: Zelfstandig lukte zonder hint in Users, Orders\. Die stap naar L4 is afgevinkt\./);
    assert.match(x.p.cli("skill.mjs", ["status"]).stdout, /zonder hint 2\/3 · dagen 2\/2 ✓ · nieuwe situatie ✓/);
    assert.deepEqual(ofType(x.p, "new-situation").map((e) => e.skill), ["demo.l3"]);
    assert.match(ctx(x.prompt("en nu verder")), /Nieuwe situatie: Zelfstandig/, "Claude hears it too");
    // Once: the next task says nothing about it again, and gives the proposal, with the situations as evidence.
    const third = tasks("demo.l3", [0], { ...L3, explained: false });
    x.append(third);
    const p = x.stop(EXPLANATION, `Klopt. [uitleg-ok ${lastTid(third)}]`).json.systemMessage;
    assert.match(p, /Doorzetten\? demo\.l3 L3 → L4\n {2}bewijs: 3 van 3 gelukt \(trede 0, 0, 0\), op 2 dag\(en\); zonder hint in Users, Orders\n/);
    assert.doesNotMatch(p, /Nieuwe situatie/);
    x.prompt("ja, doorzetten");
    assert.equal(x.level("demo.l3"), "L4");
    const h = x.p.skills().skills.find((s) => s.id === "demo.l3").history.pop();
    assert.equal(h.note, "3x zelfstandig in 2 situaties", "no name of a part in the record");
  } finally { x.p.cleanup(); }
});

test("#89: with a hint, in the same part, or without an explanation nothing is checked off", () => {
  for (const [what, next, answer] of [["a hint", tasks("demo.l3", [1], { ...L3B, explained: false }), "ok"], ["the same part", tasks("demo.l3", [0], { ...L3, explained: false }), "ok"], ["no explanation", tasks("demo.l3", [0], { ...L3B, explained: false }), "nee"]]) {
    const x = project({ events: [...tasks("demo.l3", [0], { ...L3, days: 1 }), ...next], st: session({ activeSkill: "demo.l3" }) });
    try {
      const s = x.stop(EXPLANATION, `[uitleg-${answer} ${lastTid(next)}]`);
      assert.doesNotMatch(s.json?.systemMessage ?? "", /Nieuwe situatie/, what);
      assert.match(x.p.cli("skill.mjs", ["status"]).stdout, /nieuwe situatie ○/, what);
    } finally { x.p.cleanup(); }
  }
});

test("#89: when only the new situation is missing the harness says where it can be, and names no exercise for it", () => {
  const old = { work: "graded:winkel", level: "L3" }; // from before the parts
  for (const [extra, next] of [[L3.extra, "nog één keer zonder hint, in een ander onderdeel of in ander werk"], [old, "nog twee keer zonder hint, in twee verschillende onderdelen \\(of één keer in ander werk\\)"],
    [{ work: "exercises", level: "L3" }, "nog één keer zonder hint, buiten de oefeningen"], [{ level: "L3" }, "nog twee keer zonder hint, in twee verschillende situaties"]]) {
    const x = project({ events: tasks("demo.l3", [0, 0, 0], { days: 1, extra }), st: session({ activeSkill: "demo.l3" }) });
    try {
      assert.deepEqual(x.advice("demo.l3"), { dir: "transfer", from: null, to: null, jump: false, next: null });
      const st = x.p.cli("skill.mjs", ["status"]).stdout;
      assert.match(st, new RegExp(`→ demo\\.l3: 3x zelfstandig op 3 dag\\(en\\); ${next}\\n`));
      assert.match(st, /Een nieuwe situatie hoef je niet apart te oefenen/);
      const ss = x.p.hook("session-start.mjs", { source: "startup", session_id: "nieuw" });
      assert.match(ss.json.systemMessage, /nieuwe situatie ○/);
      assert.doesNotMatch(ss.json.hookSpecificOutput.additionalContext, /doorstroomvoorstellen/, "it is no proposal");
      assert.doesNotMatch(st + ss.stdout, /transfertaak|mastery-check/i);
    } finally { x.p.cleanup(); }
  }
});

test("#89: the markers of the old transfer task do nothing any more, also in a session where one was running", () => {
  const x = project({ events: tasks("demo.l3", [0, 0, 0], { days: 1, extra: L3.extra }), st: session({ activeSkill: "demo.l3", transfer: { skill: "demo.l3", startedAt: Date.now(), maxRung: 0 } }) });
  try {
    const s = x.stop(EXPLANATION, "Sterk verdedigd. [transfer-ok demo.l3]");
    assert.equal(s.json?.decision ?? null, null);
    assert.equal(x.p.events().filter((e) => /^transfer/.test(e.type)).length, 0);
    assert.equal(x.advice("demo.l3").dir, "transfer");
    // A hint is an ordinary hint again.
    x.prompt("ik zit vast, hint?");
    assert.equal(x.p.events().some((e) => e.type === "hint-hold" && e.transfer), false);
  } finally { x.p.cleanup(); }
});

// ---------- §9.2 + §9.6 the proposal right after the explanation, confirmed by the learner ----------
test("§9.2/§9.6: the explanation that meets the criterion shows the proposal; 'ja, doorzetten' promotes", () => {
  const events = tasks("demo.l2", [1, 1, 2, 1, 1], { explained: false, extra: { dir: "opdrachten/02-auto" } });
  const x = project({ events });
  try {
    const s = x.stop(EXPLANATION, `Klopt, dat is het waarom. [uitleg-ok ${lastTid(events)}]`);
    assert.match(s.json.systemMessage, /Doorzetten\? demo\.l2 L2 → L3/);
    assert.match(s.json.systemMessage, /bewijs: 5 van 5 gelukt \(trede 1, 1, 2, 1, 1\), op 1 dag\(en\), in 02-auto/);
    assert.equal(ofType(x.p, "promotion-offered").length, 1);
    // The same answer processed again gives no second proposal.
    x.stop(EXPLANATION, `Klopt, dat is het waarom. [uitleg-ok ${lastTid(events)}]`);
    assert.equal(ofType(x.p, "promotion-offered").length, 1);
    const r = x.prompt("ja, doorzetten");
    assert.equal(x.level("demo.l2"), "L3");
    const lvl = ofType(x.p, "level").pop();
    assert.deepEqual([lvl.from, lvl.to, lvl.by, lvl.via], ["L2", "L3", "learner", "voorstel"]);
    assert.match(r.json.systemMessage, /demo\.l2: L2 → L3 .*doorgezet door jou/);
    assert.match(ctx(r), /zelf bevestigd/);
  } finally { x.p.cleanup(); }
});

test("§9.6: 'nee' right after the proposal declines it; it only comes back with new evidence", () => {
  const events = tasks("demo.l2", [1, 1, 1, 1, 1], { explained: false });
  const x = project({ events });
  try {
    x.stop(EXPLANATION, `[uitleg-ok ${lastTid(events)}]`);
    x.prompt("nee");
    assert.equal(ofType(x.p, "promotion-declined").length, 1);
    assert.equal(x.level("demo.l2"), "L2");
    assert.match(x.p.cli("skill.mjs", ["status"]).stdout, /je zei nee/);
    const ss = x.p.hook("session-start.mjs", { source: "startup", session_id: "nieuw" });
    assert.doesNotMatch(ss.json.systemMessage, /Doorzetten kan/);
    // A later bare "nee" is a normal answer, not a decline.
    x.prompt("nee");
    assert.equal(ofType(x.p, "promotion-declined").length, 1);
    // New evidence: the proposal comes back.
    const more = tasks("demo.l2", [0], { explained: false });
    x.append(more);
    const s = x.stop(EXPLANATION, `[uitleg-ok ${lastTid(more)}]`);
    assert.match(s.json?.systemMessage ?? "", /Doorzetten\? demo\.l2 L2 → L3/);
  } finally { x.p.cleanup(); }
});

test("§9.6: Claude's text never promotes, and 'ja, doorzetten' without an open proposal changes nothing", () => {
  const events = tasks("demo.l2", [1, 1, 1, 1, 1]);
  const x = project({ events });
  try {
    x.stop("Wat nu?", "Typ maar: ja, doorzetten demo.l2. ja, doorzetten");
    assert.equal(x.level("demo.l2"), "L2");
  } finally { x.p.cleanup(); }
  const y = project({ events: tasks("demo.l2", [2, 2, 2, 2, 2]) });
  try {
    const r = y.prompt("ja, doorzetten");
    assert.equal(y.level("demo.l2"), "L2");
    assert.equal(ofType(y.p, "level").length, 0);
    assert.match(ctx(r), /geen voorstel open/);
  } finally { y.p.cleanup(); }
});

test("§9.6: confirming is refused while a task of the skill waits for its explanation", () => {
  const events = [...tasks("demo.l2", [1, 1, 1, 1, 1]), ...tasks("demo.l2", [1], { explained: false })];
  const x = project({ events });
  try {
    const r = x.prompt("ja, doorzetten demo.l2");
    assert.equal(x.level("demo.l2"), "L2");
    assert.match(ctx(r), /weigert/);
  } finally { x.p.cleanup(); }
});

test("§9.6: the session start shows an open proposal to the learner", () => {
  const x = project({ events: tasks("demo.l2", [1, 1, 1, 1, 1]) });
  try {
    const r = x.p.hook("session-start.mjs", { source: "startup", session_id: "nieuw" });
    assert.match(r.json.systemMessage, /Doorzetten kan: demo\.l2 L2 → L3/);
    assert.match(r.json.hookSpecificOutput.additionalContext, /ja, doorzetten demo\.l2/);
  } finally { x.p.cleanup(); }
});

// ---------- §9.2 check.mjs: what becomes possible after the explanation ----------
function trx(dir, results) {
  fs.mkdirSync(dir, { recursive: true });
  const defs = Object.keys(results).map((k, i) => `<UnitTest name="${k}" id="id${i}"><TestMethod className="Demo.Tests" name="${k}" /></UnitTest>`).join("");
  const res = Object.entries(results).map(([k, o], i) => `<UnitTestResult testId="id${i}" testName="${k}" outcome="${o}" />`).join("");
  fs.writeFileSync(path.join(dir, "run.trx"), `<?xml version="1.0"?><TestRun><TestDefinitions>${defs}</TestDefinitions><Results>${res}</Results></TestRun>`);
  return dir;
}
test("§9.2: check.mjs says what becomes possible once the new task is explained, and stores the level", () => {
  const p = makeProject({ files: { "opdrachten/02-a/A.cs": "" }, events: tasks("demo.l2", [1, 1, 1, 1]), sessions: { [SID]: session() } });
  try {
    p.cli("check.mjs", ["opdrachten/02-a"], { LEERHARNAS_TRX_DIR: trx(p.abs("trx-1"), { Een: "Failed" }) });
    const r = p.cli("check.mjs", ["opdrachten/02-a"], { LEERHARNAS_TRX_DIR: trx(p.abs("trx-2"), { Een: "Passed" }) });
    assert.match(r.stdout, /Na je uitleg kun je door: demo\.l2 L2 → L3/);
    assert.equal(p.events().filter((e) => e.type === "task").pop().level, "L2");
  } finally { p.cleanup(); }
});
