// A made-up project with the hooks as Claude Code runs them: a prompt of the learner, an answer of Claude, a tool call, a
// test run. For the tests of the review of 24 December 2026 (review-2412*.test.mjs).
import fs from "node:fs";
import path from "node:path";
import { makeProject } from "./helpers.mjs";
import { slug } from "../core/lib.mjs";

export const SID = "24122412-aaaa-bbbb-cccc-ddddeeeeffff";
export const MIN = 60000, DAY = 24 * 60 * MIN;
export const ago = (min) => new Date(Date.now() - min * MIN).toISOString();
export const GOOD = "De test slaagt omdat de nieuwe begintijd na de oude eindtijd ligt, en anders overlappen de twee reserveringen met elkaar.";
export const LONG = `${GOOD} Ik gooi een exception want dan bestaat de reservering helemaal niet, in plaats van een lege terug te geven die iemand vergeet te controleren.`;
export const skill = (id, level = "L2", extra = {}) => ({ id, title: `${id.split(".").pop()}: demo`, level, paths: [], placement: "done", ...extra });
export const EARNED = { nextReview: "2099-01-01", history: [{ at: "2026-12-01", atIso: "2026-12-01T10:00:00.000Z", from: "L3", to: "L4", by: "learner", via: "voorstel" }] };
export const BY_HAND = { nextReview: "2099-01-01", history: [{ at: "2026-12-01", atIso: "2026-12-01T10:00:00.000Z", from: "L3", to: "L4" }] };
// A small record with the real ids, so the patterns in core/code-skills.mjs apply.
export function record({ settings = {}, levels = {}, extra = [] } = {}) {
  const lv = (id, d) => levels[id]?.level ?? levels[id] ?? d;
  const more = (id) => (typeof levels[id] === "object" ? levels[id] : {});
  const s = (id, d, x = {}) => skill(id, lv(id, d), { ...x, ...more(id) });
  return { settings: { defaultLevel: "L2", stuckTimerMinutes: 12, targetSuccess: 0.85, language: "nl", ...settings }, skills: [
    { id: "zone.voorbeelden", kind: "zone", title: "Voorbeelden", level: "L0", paths: ["voorbeelden/**"], priority: 20 },
    s("cs.basis", "L2", { paths: ["oefeningen/01-*/**"] }),
    s("cs.basis.datum-tijd", "L2", { parent: "cs.basis", keywords: ["datetime", "tijd"] }),
    s("ood.klassen-properties", "L3", { paths: ["oefeningen/02-*/**"] }),
    s("ood.overerving", "L3"),
    s("ood.exceptions", "L2"),
    s("ood.polymorfie", "L2"),
    s("test.unit-tests", "L2", { paths: ["**/*Test/**"] }),
    ...extra,
  ] };
}
export const task = (tid, id, maxRung, extra = {}) => ({ at: ago(300), type: "task", tid, skill: id, success: maxRung < 5, maxRung, source: "check", session: "oud", level: "L2", ...extra });
export const explained = (tid, id, extra = {}) => ({ at: ago(299), type: "task-explained", tid, skill: id, text: "x", session: "oud", ...extra });
export const session = (extra = {}) => ({ startedAt: Date.now() - 20 * MIN, lastActiveAt: Date.now() - MIN, activeMs: 19 * MIN, activeSkill: null, folderSkill: null,
  rung: 0, maxRung: 0, planLogged: true, ...extra });

export function play(options = {}) {
  const p = makeProject({ skills: record(options), events: options.events ?? [], sessions: { [SID]: session(options.session) }, files: options.files ?? {} });
  const prompt = (text) => p.hook("prompt-gate.mjs", { session_id: SID, prompt: text, cwd: p.root });
  const answer = (text) => p.hook("reflect-gate.mjs", { session_id: SID, transcript_path: path.join(p.root, "geen.jsonl"), last_assistant_message: text, cwd: p.root });
  const start = () => p.hook("session-start.mjs", { session_id: SID, source: "startup", cwd: p.root });
  const guard = (tool, input) => p.hook("guard.mjs", { session_id: SID, tool_name: tool, tool_input: input, cwd: p.root });
  const write = (file, text) => { fs.mkdirSync(path.dirname(p.abs(file)), { recursive: true }); fs.writeFileSync(p.abs(file), text); };
  let n = 0;
  const check = (dir, tests) => {
    const d = p.abs(`.learning/trx-${n++}`);
    fs.mkdirSync(d, { recursive: true });
    fs.mkdirSync(p.abs(dir), { recursive: true });
    const defs = Object.keys(tests).map((x, i) => `<UnitTest name="${x}" id="i${i}"><TestMethod className="Demo.T" name="${x}"/></UnitTest>`).join("");
    const res = Object.entries(tests).map(([x, o], i) => `<UnitTestResult testId="i${i}" testName="${x}" outcome="${o}"/>`).join("");
    fs.writeFileSync(path.join(d, "a.trx"), `<TestRun>${defs}${res}</TestRun>`);
    return p.cli("check.mjs", [dir], { LEERHARNAS_TRX_DIR: d }).stdout;
  };
  // Without the tasks that approve() put there.
  const of = (type) => p.events().filter((e) => e.type === type && !String(e.tid ?? "").startsWith("zelf"));
  return { p, prompt, answer, start, guard, write, check, of, last: (type) => of(type).pop(), skill: (id) => p.skills().skills.find((s) => s.id === id),
    ctx: (r) => r.json?.hookSpecificOutput?.additionalContext ?? "", msg: (r) => r.json?.systemMessage ?? "", work: () => JSON.parse(fs.readFileSync(path.join(p.state, "work.json"), "utf8")) };
}
export const run = (options, fn) => { const x = play(options); try { fn(x); } finally { x.p.cleanup(); } };
// Delegate (Uitbesteden) in an assignment, by default this project: the rule of the settings page, the teacher's approval of
// each skill next to the AI-use log, and a task of it that the student did alone there (`own`: false for none, or the work it
// was done in).
export const PR = (n = 7) => `https://github.com/school/opdracht/pull/${n}`;
export function approve(x, skills, { root = x.p.root, rules = {}, own = `graded:${slug(path.basename(root))}` } = {}) {
  fs.writeFileSync(path.join(x.p.state, "config.json"), JSON.stringify({ schemaVersion: 1, rules: { "graded.delegate": { graded: true }, ...rules } }));
  fs.mkdirSync(path.join(root, "ai-verantwoording"), { recursive: true });
  fs.writeFileSync(path.join(root, "ai-verantwoording", "goedkeuringen.json"), JSON.stringify({ approvals: skills.map((id, i) => ({ skill: id, teacher: "docent1", pr: PR(7 + i) })) }));
  const events = own ? skills.flatMap((id, i) => { const tid = `zelf${i}${slug(own)}`; return [task(tid, id, 0, { work: own, level: "L3" }), explained(tid, id)]; }) : [];
  fs.appendFileSync(path.join(x.p.state, "events.jsonl"), events.map((e) => JSON.stringify(e) + "\n").join(""));
}
export const TEST_FILE = "using NUnit.Framework;\n[TestFixture]\npublic class T\n{\n";
export const RED_GREEN = (x, name = "Overlap", dir = "Domain.Test") => { x.check(dir, { [name]: "Failed" }); return (between) => { between?.(); return x.check(dir, { [name]: "Passed" }); }; };
