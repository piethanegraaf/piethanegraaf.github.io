// The review of 24 December 2026: promotion on the help about the skill itself (#83), a task counts for every skill in
// it (#84), other work as the transfer task (#85), the work and its parts (#86), and building in graded work on AI
// level 2 (#87). End to end: the hooks run as Claude Code runs them, on a made-up project.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeProject, decision } from "./helpers.mjs";

const SID = "24122412-aaaa-bbbb-cccc-ddddeeeeffff";
const MIN = 60000, DAY = 24 * 60 * MIN;
const ago = (min) => new Date(Date.now() - min * MIN).toISOString();
const GOOD = "De test slaagt omdat de nieuwe begintijd na de oude eindtijd ligt, en anders overlappen de twee reserveringen met elkaar.";
const LONG = `${GOOD} Ik gooi een exception want dan bestaat de reservering helemaal niet, in plaats van een lege terug te geven die iemand vergeet te controleren.`;
const skill = (id, level = "L2", extra = {}) => ({ id, title: `${id.split(".").pop()}: demo`, level, paths: [], placement: "done", ...extra });
const EARNED = { nextReview: "2099-01-01", history: [{ at: "2026-12-01", atIso: "2026-12-01T10:00:00.000Z", from: "L3", to: "L4", by: "learner", via: "voorstel" }] };
const BY_HAND = { nextReview: "2099-01-01", history: [{ at: "2026-12-01", atIso: "2026-12-01T10:00:00.000Z", from: "L3", to: "L4" }] };
// A small record with the real ids, so the patterns in core/code-skills.mjs apply.
function record({ settings = {}, levels = {}, extra = [] } = {}) {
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
const task = (tid, id, maxRung, extra = {}) => ({ at: ago(300), type: "task", tid, skill: id, success: maxRung < 5, maxRung, source: "check", session: "oud", level: "L2", ...extra });
const explained = (tid, id, extra = {}) => ({ at: ago(299), type: "task-explained", tid, skill: id, text: "x", session: "oud", ...extra });
const session = (extra = {}) => ({ startedAt: Date.now() - 20 * MIN, lastActiveAt: Date.now() - MIN, activeMs: 19 * MIN, activeSkill: null, folderSkill: null,
  rung: 0, maxRung: 0, planLogged: true, ...extra });

function play(options = {}) {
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
  const of = (type) => p.events().filter((e) => e.type === type);
  return { p, prompt, answer, start, guard, write, check, of, last: (type) => of(type).pop(), skill: (id) => p.skills().skills.find((s) => s.id === id),
    ctx: (r) => r.json?.hookSpecificOutput?.additionalContext ?? "", msg: (r) => r.json?.systemMessage ?? "", work: () => JSON.parse(fs.readFileSync(path.join(p.state, "work.json"), "utf8")) };
}
const run = (options, fn) => { const x = play(options); try { fn(x); } finally { x.p.cleanup(); } };
const TEST_FILE = "using NUnit.Framework;\n[TestFixture]\npublic class T\n{\n";
const RED_GREEN = (x, name = "Overlap", dir = "Domain.Test") => { x.check(dir, { [name]: "Failed" }); return (between) => { between?.(); return x.check(dir, { [name]: "Passed" }); }; };

// ---------- #83: only the help about the skill itself counts for its level ----------
test("#83 a hard task about another concept does not take a promotion away", () => {
  const events = ["a", "b", "c", "d"].flatMap((t) => [task(t, "test.unit-tests", 1), explained(t, "test.unit-tests")]);
  const hard = [task("e", "test.unit-tests", 4, { familyRung: 0 }), explained("e", "test.unit-tests")];
  run({ events: [...events, ...hard] }, (x) => {
    const out = x.p.cli("skill.mjs", ["status"]).stdout;
    assert.match(out, /↑ test\.unit-tests: 5\/5 gelukt/);
    assert.match(out, /test\.unit-tests L2 → L3: taken 5\/5 ✓ · gelukt 5\/5 ✓/);
  });
  run({ events: [...events, task("e", "test.unit-tests", 4), explained("e", "test.unit-tests")] }, (x) => {
    assert.doesNotMatch(x.p.cli("skill.mjs", ["status"]).stdout, /↑ test\.unit-tests/, "help about the test itself still counts");
  });
});

test("#83 help with an id counts for that concept, whatever skill the session was on", () => {
  run({ session: { activeSkill: "cs.basis.datum-tijd" } }, (x) => {
    const green = RED_GREEN(x);
    x.answer("De ene periode begint voordat de andere eindigt. [trede 3 #cs.basis.datum-tijd]");
    assert.deepEqual(x.p.session(SID).labelled, [{ skill: "cs.basis.datum-tijd", rung: 3 }]);
    green();
    const t = x.last("task");
    assert.deepEqual([t.skill, t.maxRung, t.familyRung], ["test.unit-tests", 3, 0]);
    assert.deepEqual(t.uses.map((u) => [u.skill, u.rung, u.by]), [["cs.basis.datum-tijd", 3, "hint"]]);
    assert.equal(x.last("concept-help").taskTid, t.tid, "and it is logged as help about that concept");
  });
});

test("#83 an unlocked rung whose hint was about another concept is no help with the task itself", () => {
  run({ session: { activeSkill: "test.unit-tests" } }, (x) => {
    const green = RED_GREEN(x);
    x.prompt("ik zit vast, hint?");
    assert.equal(x.p.session(SID).bareRung, 1);
    x.answer("Vergelijk de twee tijden eens. [trede 1 #cs.basis.datum-tijd]");
    assert.equal(x.p.session(SID).bareRung, 0);
    green();
    assert.deepEqual([x.last("task").maxRung, x.last("task").familyRung], [1, 0]);
  });
});

test("#83 judging an explanation is no hint: words like 'ik denk' in it do not cost the next task its 'without a hint'", () => {
  run({ session: { activeSkill: "test.unit-tests" } }, (x) => {
    RED_GREEN(x)();
    const tid = x.last("task").tid;
    x.prompt(`Ik denk dat het werkt: ${GOOD}`);
    assert.equal(x.p.session(SID).maxRung, 1, "it looked like an attempt, so a rung unlocked");
    x.answer(`Klopt. [uitleg-ok ${tid}]`);
    assert.deepEqual([x.p.session(SID).maxRung, x.p.session(SID).rung], [0, 0]);
    x.prompt("ik zit vast, hint?");
    x.answer(`Nog niet. [uitleg-nee ${tid}]\n\`\`\`csharp\nif (a > b) return;\n\`\`\``);
    assert.equal(x.p.session(SID).maxRung, 4, "with code in the answer it was a hint");
  });
});

test("#83 a session file from before this change counts all help, as it did", () => {
  run({ session: { activeSkill: "test.unit-tests", maxRung: 2, famRung: 2 } }, (x) => {
    RED_GREEN(x)();
    assert.deepEqual([x.last("task").maxRung, x.last("task").familyRung], [2, undefined]);
  });
});

// ---------- #84: a task counts for every skill in it ----------
const PRODUCTION = `namespace Demo;
public class Reservation
{
    // foreach over DateTime in a comment is no use
    private readonly string _note = "throw new Exception() in a text is no use either";
    public DateTime Start { get; }
    public Reservation(DateTime start)
    {
        if (start == default) throw new ArgumentException("start");
        Start = start;
    }
}
`;
test("#84 a green test also shows the other skills in the learner's own new code, not those in comments, texts or old code", () => {
  run({ files: { "Domain/Old.cs": "public class Old { public void M() { foreach (var x in y) { } } }\n" } }, (x) => {
    x.start();
    const out = RED_GREEN(x)(() => { x.write("Domain/Reservation.cs", PRODUCTION); x.write("Domain.Test/T.cs", `${TEST_FILE}[Test] public void Overlap() { Assert.That(1, Is.EqualTo(1)); }\n}\n`); });
    const t = x.last("task");
    assert.equal(t.skill, "test.unit-tests");
    assert.deepEqual(t.uses.map((u) => `${u.skill} ${u.by} ${u.rung} ${u.level}`).sort(),
      ["cs.basis.datum-tijd code 0 L2", "ood.exceptions code 0 L2", "ood.klassen-properties code 0 L3"]);
    assert.match(out, /Hierin zitten ook: klassen-properties, datum-tijd\. Leg ook uit/, "the closest to a next level first");
    assert.match(out, new RegExp(`\\[uitleg-ok ${t.tid} #\\S+ #\\S+\\]`), "at most two are asked for");
  });
});

test("#84 an explanation counts for the skills it covers: Claude names them, the harness saw them, and it is long enough", () => {
  run({ levels: { "ood.exceptions": { level: "L2", placement: "pending" } } }, (x) => {
    x.start();
    RED_GREEN(x)(() => x.write("Domain/Reservation.cs", PRODUCTION));
    const tid = x.last("task").tid;
    x.prompt(LONG);
    const r = x.answer(`Goed. [uitleg-ok ${tid} #cs.basis.datum-tijd #ood.exceptions #ood.polymorfie]`);
    assert.deepEqual(x.last("task-explained").skills, ["cs.basis.datum-tijd", "ood.exceptions"]);
    assert.deepEqual(x.last("use-not-counted").unseen, ["ood.polymorfie"], "Claude cannot name a skill the harness did not see");
    assert.match(x.msg(r), /Deze taak telt ook voor: datum-tijd, exceptions/);
    assert.equal(x.skill("ood.exceptions").level, "L3", "a use without a hint places a skill without a level");
    assert.match(x.p.cli("skill.mjs", ["status"]).stdout, /cs\.basis\.datum-tijd L2 → L3: taken 1\/5/);
    // A second explanation about another skill in the same task, before the next task.
    x.prompt("Ik gaf Start alleen een get omdat de begintijd na het maken niet meer mag veranderen, anders klopt de controle op overlap niet.");
    x.answer(`Precies. [uitleg-ok ${tid} #ood.klassen-properties]`);
    assert.deepEqual(x.last("use-explained").skills, ["ood.klassen-properties"]);
  });
});

test("#84 a short explanation counts for the task only, and without ids nothing is added", () => {
  run({}, (x) => {
    x.start();
    RED_GREEN(x)(() => x.write("Domain/Reservation.cs", PRODUCTION));
    const tid = x.last("task").tid;
    x.prompt("Het werkt omdat de begintijd nu na de eindtijd van de andere ligt.");
    x.answer(`Goed. [uitleg-ok ${tid} #cs.basis.datum-tijd]`);
    assert.equal(x.last("task-explained").skills, undefined);
    assert.deepEqual(x.last("use-not-counted").short, ["cs.basis.datum-tijd"]);
    assert.match(x.ctx(x.prompt("en nu?")), new RegExp(`Taak \\[${tid}\\] telt al, maar nog niet voor`));
  });
});

test("#84 the concept of the highest hint is covered by the explanation itself, and counts with that help", () => {
  run({ session: { activeSkill: "test.unit-tests" } }, (x) => {
    const green = RED_GREEN(x);
    x.answer("Schets: vergelijk begin en eind. [trede 3 #cs.basis.datum-tijd]");
    green();
    const tid = x.last("task").tid;
    x.prompt(GOOD);
    x.answer(`Goed. [uitleg-ok ${tid}]`);
    assert.deepEqual(x.last("task-explained").skills, ["cs.basis.datum-tijd"]);
    const st = x.p.cli("skill.mjs", ["status"]).stdout;
    assert.match(st, /cs\.basis\.datum-tijd L2 → L3: taken 1\/5 · gelukt 0\/5/, "counts, as not solved");
    assert.match(st, /test\.unit-tests L2 → L3: taken 1\/5 · gelukt 1\/5/, "and the test itself was made without a hint");
  });
});

test("#84 five tasks about other things can carry a skill to the next level", () => {
  const uses = [{ skill: "ood.exceptions", rung: 0, by: "code", level: "L2" }];
  const events = ["a", "b", "c", "d", "e"].flatMap((t) => [task(t, "test.unit-tests", 1, { uses }), explained(t, "test.unit-tests", { skills: ["ood.exceptions"] })]);
  run({ events }, (x) => assert.match(x.p.cli("skill.mjs", ["status"]).stdout, /↑ ood\.exceptions: 5\/5 gelukt/));
  const without = ["a", "b", "c", "d", "e"].flatMap((t) => [task(t, "test.unit-tests", 1, { uses }), explained(t, "test.unit-tests")]);
  run({ events: without }, (x) => assert.doesNotMatch(x.p.cli("skill.mjs", ["status"]).stdout, /ood\.exceptions L2/, "not explained is not counted"));
});

test("#84 a use never takes a level down by itself", () => {
  const uses = [{ skill: "ood.klassen-properties", rung: 4, by: "hint", level: "L3" }];
  const events = ["a", "b", "c", "d"].flatMap((t) => [task(t, "test.unit-tests", 4, { familyRung: 0, uses }), explained(t, "test.unit-tests", { skills: ["ood.klassen-properties"] })]);
  run({ events, settings: { autoDemote: true } }, (x) => {
    RED_GREEN(x)();
    x.prompt(GOOD);
    x.answer(`Goed. [uitleg-ok ${x.last("task").tid}]`);
    assert.equal(x.skill("ood.klassen-properties").level, "L3");
    assert.equal(x.of("demotion-pending").length, 0);
  });
});

test("#84 a due review gets its outcome when the skill is used in other work", () => {
  const due = { level: "L4", nextReview: "2026-01-01", history: [{ at: "2025-12-01", from: "L3", to: "L4" }] };
  run({ levels: { "ood.klassen-properties": due } }, (x) => {
    x.start();
    RED_GREEN(x)(() => x.write("Domain/Reservation.cs", PRODUCTION));
    assert.deepEqual([x.last("review").skill, x.last("review").result], ["ood.klassen-properties", "pass"]);
    assert.ok(x.skill("ood.klassen-properties").nextReview > "2026-01-01");
  });
});

test("#84 code that git brought in, a copied project and a renamed file are not the learner's new code", () => {
  const reflog = (x, text) => { fs.mkdirSync(x.p.abs(".git/logs"), { recursive: true }); fs.writeFileSync(x.p.abs(".git/HEAD"), "ref: refs/heads/main\n"); fs.writeFileSync(x.p.abs(".git/logs/HEAD"), text); };
  const line = (msg, from = "a", to = "b") => `${from.repeat(40)} ${to.repeat(40)} Iemand <a@b.nl> ${Math.floor(Date.now() / 1000)} +0100\t${msg}\n`;
  run({}, (x) => {
    x.start();
    RED_GREEN(x)(() => { x.write("Domain/Reservation.cs", PRODUCTION); reflog(x, line("pull: Fast-forward")); });
    assert.equal(x.last("task").uses, undefined, "a pull: nobody knows whose lines these are");
  });
  run({}, (x) => {
    x.start();
    RED_GREEN(x)(() => { x.write("Domain/Reservation.cs", PRODUCTION); reflog(x, line("commit: mijn werk") + line("checkout: moving from main to nieuw", "c", "c")); });
    assert.equal(x.last("task").uses.length, 3, "an own commit or a new branch on the same commit changes nothing");
  });
  run({}, (x) => {
    x.start();
    RED_GREEN(x)(() => x.write("Domain/Groot.cs", Array.from({ length: 450 }, (_, i) => `public DateTime D${i} { get; }`).join("\n")));
    assert.equal(x.last("task").uses, undefined, "450 new lines at once is not typing");
  });
  run({ files: { "Domain/A.cs": PRODUCTION } }, (x) => {
    x.start();
    RED_GREEN(x)(() => { x.write("Domain/B.cs", PRODUCTION); fs.rmSync(x.p.abs("Domain/A.cs")); });
    assert.equal(x.last("task").uses, undefined, "the same lines in a renamed file are known");
  });
});

test("#84 lines Claude wrote never count as the learner's", () => {
  run({ levels: { "ood.klassen-properties": { level: "L4", ...EARNED } }, files: { "oefeningen/02-boek/Boek.cs": "" } }, (x) => {
    x.start();
    x.check("oefeningen/02-boek", { Boek: "Failed" });
    const code = "public class Boek\n{\n    public string Titel { get; }\n}\n";
    assert.equal(decision(x.guard("Write", { file_path: x.p.abs("oefeningen/02-boek/Boek.cs"), content: code })), "allow");
    x.write("oefeningen/02-boek/Boek.cs", code);
    const out = x.check("oefeningen/02-boek", { Boek: "Passed" });
    assert.match(out, /Door Claude gebouwd/);
    assert.equal(x.of("task").length, 0, "no task and no explanation");
    assert.deepEqual([x.last("delegated").skill, x.last("delegated").lines], ["ood.klassen-properties", 2]);
  });
});

test("#84 code Claude writes through the shell never counts as the learner's", () => {
  run({ levels: { "ood.exceptions": "L2", "ood.klassen-properties": { level: "L4", ...EARNED } }, files: { "oefeningen/02-boek/Boek.cs": "" } }, (x) => {
    x.start();
    assert.equal(decision(x.guard("Bash", { command: "cat > oefeningen/02-boek/Boek.cs <<'EOF'\nx\nEOF" })), "allow", "the folder is on L4");
    RED_GREEN(x)(() => { x.write("oefeningen/02-boek/Boek.cs", PRODUCTION); x.write("Domain/Own.cs", "public class Own { void M() { foreach (var a in b) { } } }\n"); });
    assert.deepEqual(x.last("task").uses.map((u) => u.skill), ["cs.basis"], "only the file the learner changed");
  });
});

test("#84 the baseline holds hashes, never code", () => {
  run({ files: { "Domain/A.cs": PRODUCTION } }, (x) => {
    x.start();
    const f = fs.readdirSync(x.p.state).find((n) => /^code-/.test(n));
    const text = fs.readFileSync(path.join(x.p.state, f), "utf8");
    assert.doesNotMatch(text, /Reservation|DateTime|throw/);
    assert.match(JSON.parse(text).files["Domain/A.cs"], /^[0-9a-f]+$/);
  });
});

// ---------- #85: without a hint in other work is the transfer ----------
const solo = (tid, id, days, extra) => [task(tid, id, 0, { at: ago(days * 24 * 60), level: "L3", ...extra }), explained(tid, id, { at: ago(days * 24 * 60 - 1) })];
test("#85 three times without a hint in two kinds of work, on two days, is enough for L4", () => {
  const ex = [...solo("a", "ood.overerving", 3, { dir: "oefeningen/02-boek" }), ...solo("b", "ood.overerving", 3, { dir: "oefeningen/02-boek" })];
  run({ events: [...ex, ...solo("c", "ood.overerving", 1, { work: "pbi:winkel/12" })] }, (x) =>
    assert.match(x.p.cli("skill.mjs", ["status"]).stdout, /↑ ood\.overerving: 3x zelfstandig op 2 dagen, in 2 soorten werk \(L3 → L4\)/));
  run({ events: [...ex, ...solo("c", "ood.overerving", 1, { dir: "oefeningen/01-lijst" })] }, (x) => {
    const st = x.p.cli("skill.mjs", ["status"]).stdout;
    assert.doesNotMatch(st, /↑ ood\.overerving/, "two exercises are the same kind of work");
    assert.match(st, /nog één keer zonder hint in ander werk, of de transfertaak/);
  });
});

test("#85 an older task gets its work from its session or its exercise folder; the project itself is no second work", async () => {
  run({ events: [{ at: ago(9000), type: "graded-session", why: "project", session: "makerlab" }, ...solo("a", "ood.overerving", 3, { dir: "oefeningen/02-boek" }),
    ...solo("b", "ood.overerving", 2, { session: "makerlab" }), ...solo("c", "ood.overerving", 1, { session: "makerlab", dir: "Domain.Test" })] }, (x) =>
    assert.match(x.p.cli("skill.mjs", ["status"]).stdout, /↑ ood\.overerving: 3x zelfstandig op 3 dagen, in 2 soorten werk/));
  const { distinctWorks } = await import("../core/lib.mjs");
  assert.equal(distinctWorks(["repo:winkel", "pbi:winkel/12"]), 1, "an unknown task and a PBI of the same repo");
  assert.equal(distinctWorks(["pbi:winkel/12", "pbi:winkel/13", null]), 2);
  assert.equal(distinctWorks(["exercises", "repo:winkel"]), 2);
});

// ---------- #86: the work and its parts ----------
const PLAN = `[onderdeel "Overlap weigeren" #cs.basis.datum-tijd "Domain/Reservation.cs"]
[onderdeel "Gebruikersscherm" #ood.klassen-properties "Web/**"]
[onderdeel "Kosten per type" #ood.polymorfie "Domain/Cost.cs"]`;
const plan = (x, text = PLAN) => { x.prompt("werk: 4127 Reservering annuleren"); const r = x.answer(text); x.prompt("ja, klopt"); return r; };
const ME = { "ood.klassen-properties": { level: "L4", ...EARNED }, "ood.polymorfie": { level: "L2", placement: "pending" } };

test("#86 the harness divides the parts by the levels of now, and they only hold after the learner's own 'ja, klopt'", () => {
  run({ levels: ME }, (x) => {
    assert.match(x.msg(x.prompt("werk: 4127 Reservering annuleren")), /PBI 4127 Reservering annuleren/);
    const shown = x.msg(x.answer(PLAN));
    assert.match(shown, /Claude bouwt: Gebruikersscherm \(Web\/\*\*\)\n/, "with the files that open");
    assert.match(shown, /jij bouwt: Overlap weigeren \(datum-tijd\)/);
    assert.match(shown, /probeer eerst zelf: Kosten per type \(polymorfie, nieuw\)/);
    const file = { file_path: x.p.abs("Web/View.cs"), content: "public class View\n{\n    public string Name { get; }\n}\n" };
    assert.equal(decision(x.guard("Write", file)), "deny", "Claude's own marker changes nothing");
    x.prompt("ja, klopt");
    assert.equal(decision(x.guard("Write", file)), "allow");
    assert.match(x.p.cli("skill.mjs", ["work"]).stdout, /Claude bouwt: Gebruikersscherm/);
  });
});

test("#86 in its own part Claude may write, build and test, but not what the learner does not have on L4", () => {
  run({ levels: ME }, (x) => {
    plan(x);
    assert.equal(decision(x.guard("Bash", { command: "dotnet build" })), "deny", "nothing built yet");
    const loop = x.guard("Write", { file_path: x.p.abs("Web/View.cs"), content: "public class View\n{\n    public int N { get; }\n    void M() { foreach (var a in b) { } }\n}\n" });
    assert.equal(decision(loop), "deny");
    assert.match(loop.json.hookSpecificOutput.permissionDecisionReason, /basis \(#cs\.basis, L2\)/);
    assert.equal(decision(x.guard("Write", { file_path: x.p.abs("Web/View.cs"), content: "public class View\n{\n    public int N { get; }\n}\n" })), "allow");
    assert.equal(decision(x.guard("Bash", { command: "dotnet test" })), "allow");
    assert.equal(decision(x.guard("Bash", { command: "node .claude/hooks/check.mjs ." })), "deny", "check.mjs is the learner's test run");
    assert.equal(decision(x.guard("Bash", { command: "echo x > Web/View.cs" })), "deny", "a write through the shell is not seen line by line");
    const other = x.guard("Write", { file_path: x.p.abs("Domain/Reservation.cs"), content: "public class Reservation { }" });
    assert.match(other.json.hookSpecificOutput.permissionDecisionReason, /Het onderdeel "Overlap weigeren" vraagt datum-tijd L2/);
    x.prompt("af: Gebruikersscherm");
    assert.equal(x.last("delegated").part, "Gebruikersscherm");
    assert.equal(x.of("task").length, 0);
    assert.equal(x.work().items[0].parts.find((p) => p.name === "Gebruikersscherm").state, "done");
  });
});

test("#86 the shell follows the parts too: the learner's part stays closed, and Claude's code goes through Edit or Write", () => {
  const files = { "Domain/Reservation.cs": "public class Reservation { }\n", "Web/Old.cs": "public class Old { }\n", "Domain.Test/T.cs": TEST_FILE };
  // The folder of the learner's part belongs to a skill on L4: only the part says that this file is not Claude's.
  run({ levels: { ...ME, "ood.overerving": { level: "L4", ...EARNED, paths: ["Domain/**"] } }, files }, (x) => {
    plan(x);
    const shell = (command) => x.guard("Bash", { command });
    for (const c of ["cat > Domain/Reservation.cs <<'EOF'\npublic class A { }\nEOF", "sed -i 's/a/b/' Domain/Reservation.cs", "git checkout -- Domain", "git restore .", "rm -rf Domain"]) {
      const r = shell(c);
      assert.equal(decision(r), "deny", c);
      assert.match(r.json.hookSpecificOutput.permissionDecisionReason, /Het onderdeel "Overlap weigeren" vraagt datum-tijd L2/, c);
    }
    const own = shell("cat > Web/View.cs <<'EOF'\npublic class A { }\nEOF");
    assert.match(own.json.hookSpecificOutput.permissionDecisionReason, /"Gebruikersscherm" mag je bouwen, maar alleen met Edit of Write/);
    assert.equal(decision(shell("rm Web/Old.cs")), "allow", "a file of its own part may go");
    assert.equal(decision(shell("git mv Web/Old.cs Web/New.cs")), "allow");
    assert.equal(decision(shell("rm -rf Web/bin")), "allow");
  });
});

test("#86 the files of a part may be a folder with a dot in its name", () => {
  run({ levels: ME }, (x) => {
    plan(x, '[onderdeel "Scherm" #ood.klassen-properties "Shop.Web"]');
    assert.equal(decision(x.guard("Write", { file_path: x.p.abs("Shop.Web/Pages/View.cs"), content: USER })), "allow");
    assert.equal(decision(x.guard("Write", { file_path: x.p.abs("Shop.Webshop/View.cs"), content: USER })), "deny");
  });
});

test("#86 in its own part Claude leaves the lines of the learner alone", () => {
  const mine = "public class View\n{\n    void Check(int a) { if (a < 0) throw new ArgumentException(nameof(a)); }\n    public int N { get; }\n}\n";
  run({ levels: ME, files: { "Web/View.cs": mine } }, (x) => {
    plan(x);
    const file_path = x.p.abs("Web/View.cs");
    const gone = x.guard("Edit", { file_path, old_string: "    void Check(int a) { if (a < 0) throw new ArgumentException(nameof(a)); }\n", new_string: "" });
    assert.equal(decision(gone), "deny");
    assert.match(gone.json.hookSpecificOutput.permissionDecisionReason, /exceptions \(#ood\.exceptions, L2\).*Laat staan wat de student al schreef/s);
    assert.equal(decision(x.guard("Write", { file_path, content: "public class View\n{\n    public int N { get; }\n}\n" })), "deny", "a rewrite of the file without them");
    assert.equal(decision(x.guard("Write", { file_path, content: mine.replace("int N", "string Name") })), "allow", "the rest of the file is Claude's");
  });
});

test("#86 a file that belongs to two parts follows the strictest one", () => {
  run({ levels: ME }, (x) => {
    plan(x, `[onderdeel "Scherm" #ood.klassen-properties "Web/**"]\n[onderdeel "Kalender" #cs.basis.datum-tijd "Web/Kalender.cs"]`);
    const content = "public class K\n{\n    public int N { get; }\n}\n";
    assert.equal(decision(x.guard("Write", { file_path: x.p.abs("Web/Lijst.cs"), content })), "allow");
    assert.equal(decision(x.guard("Write", { file_path: x.p.abs("Web/Kalender.cs"), content })), "deny");
  });
});

test("#86 'af: <onderdeel>' logs the task for the skills of the part, and adds none when its tests were logged already", () => {
  run({}, (x) => {
    x.start();
    plan(x, `[onderdeel "Kosten per type" #ood.polymorfie #ood.overerving "Domain/Cost.cs"]\n[onderdeel "Overlap weigeren" #cs.basis.datum-tijd "Domain/Reservation.cs"]`);
    x.write("Domain/Cost.cs", "public class PrinterCost : Cost { public override decimal Total(int n) => n; }\n");
    x.prompt("af: Kosten per type");
    const t = x.last("task");
    assert.deepEqual([t.skill, t.part, t.source], ["ood.polymorfie", "Kosten per type", "af"], "no question about the skill");
    assert.deepEqual(t.uses.map((u) => u.skill), ["ood.overerving"]);
    x.prompt("ik ga verder met overlap weigeren");
    RED_GREEN(x)(() => x.write("Domain/Reservation.cs", PRODUCTION));
    assert.equal(x.last("task").part, "Overlap weigeren", "a green test belongs to the part of its files");
    const n = x.of("task").length;
    assert.match(x.ctx(x.prompt("af: overlap weigeren")), /Het onderdeel "Overlap weigeren" is af/);
    assert.equal(x.of("task").length, n);
  });
});

test("#86 markers with an unknown skill, no skill or files outside the project are refused, with the reason for Claude", () => {
  run({}, (x) => {
    x.prompt("werk: Wachtlijst");
    for (const [mark, why] of [['[onderdeel "A" #ood.bestaat-niet]', /staan niet in het register: ood\.bestaat-niet/], ['[onderdeel "A" "Web/**"]', /geen vaardigheid/],
      ['[onderdeel "A" #cs.basis "../elders/**"]', /deze bestanden kunnen niet/], ['[onderdeel "A" #cs.basis "**"]', /deze bestanden kunnen niet/], ['[onderdeel "A" #cs.basis ".claude/hooks/guard.mjs"]', /deze bestanden kunnen niet/]]) {
      const r = x.answer(mark);
      assert.equal(r.json?.decision, "block", mark);
      assert.match(r.json.reason, why);
      x.prompt("ok");
    }
    assert.equal(x.p.session(SID).planOffer, undefined);
  });
});

test("#86 the learner names the work: a PBI, a document or a title, and closes it", async () => {
  run({ files: { "docs/ontwerp-wachtlijst.md": "# Wachtlijst voor lessen\n\nTekst\n" } }, (x) => {
    x.prompt("werk: docs/ontwerp-wachtlijst.md");
    const it = x.work().items[0];
    assert.deepEqual([it.kind, it.title, it.ref], ["design", "Wachtlijst voor lessen", "docs/ontwerp-wachtlijst.md"]);
    assert.match(x.msg(x.start()), /\[leerharnas\] Wachtlijst voor lessen/);
    assert.match(x.msg(x.prompt("werk: klaar")), /Wachtlijst voor lessen is afgesloten/);
    x.prompt("werk: hulp bij het inlogscherm");
    assert.equal(x.p.session(SID).rung, 0, "'werk: hulp ...' asks for no hint");
    assert.equal(x.work().items[1].kind, "own");
  });
});

test("#86 the number of a branch names the work; dates, versions and main do not", async () => {
  const { branchWork } = await import("../core/work.mjs");
  assert.deepEqual(branchWork("feature/4127-reservering-annuleren"), { nr: "4127", title: "Reservering annuleren" });
  assert.equal(branchWork("AB#318-inloggen").nr, "318");
  assert.equal(branchWork("users/piet/pbi-7").nr, "7");
  for (const b of ["main", "develop", "release/2.1", "harness-review-2026-11-24", "kerst-2026", "feature/inloggen", null]) assert.equal(branchWork(b), null, String(b));
  run({}, (x) => {
    fs.mkdirSync(x.p.abs(".git"), { recursive: true });
    fs.writeFileSync(x.p.abs(".git/HEAD"), "ref: refs/heads/feature/4127-reservering-annuleren\n");
    assert.match(x.msg(x.start()), /PBI 4127 Reservering annuleren/);
  });
});

test("#86 without a known work the harness asks once; an exercise says itself what it is", () => {
  run({}, (x) => {
    assert.match(x.msg(x.start()), /Waar werk je aan\?/);
    assert.doesNotMatch(x.msg(x.start()), /Waar werk je aan\?/);
  });
  run({ files: { "oefeningen/02-boek/Boek.cs": "" } }, (x) => {
    assert.doesNotMatch(x.msg(x.start()), /Waar werk je aan\?/, "a folder with exercises");
    const m = x.msg(x.prompt("ik begin met 02-boek"));
    assert.match(m, /Oefening 02-boek\n {2}jij bouwt: alles\n {2}Claude: kijkt mee na je eigen poging\n {2}telt voor: klassen-properties \(L3 Zelfstandig\)/);
    assert.doesNotMatch(x.msg(x.prompt("verder met 02-boek")), /Oefening 02-boek/, "once per session");
    assert.equal(x.answer('[onderdeel "A" #cs.basis]').json?.decision, "block", "an exercise has no parts");
  });
});

// ---------- #87: building in graded work ----------
const graded = (x, ...args) => x.p.cli("skill.mjs", ["setting", "graded", ...args]);
const LOG = "ai-verantwoording";
const LEVEL2 = "Jan Jansen, docent, 24 december 2026, per mail";
const gradedPlan = (x) => { x.prompt("ik ga verder"); x.answer('[onderdeel "Gebruikers" #ood.klassen-properties "Domain/User.cs"]\n[onderdeel "Rollen" #ood.overerving "Domain/Role.cs"]'); x.prompt("ja, klopt"); };
const USER = "public class User\n{\n    public string Name { get; }\n}\n";

test("#87 on AI level 1 Claude builds nothing in graded work, also when every skill is on L4", () => {
  run({ levels: { "ood.klassen-properties": { level: "L4", ...EARNED } } }, (x) => {
    graded(x, "add", x.p.root);
    assert.match(x.msg(x.start()), /beoordeeld\n {2}jij bouwt: alles\n {2}Claude: geeft hints tot trede 4 en schrijft niet mee/);
    gradedPlan(x);
    assert.equal(decision(x.guard("Write", { file_path: x.p.abs("Domain/User.cs"), content: USER })), "deny");
    assert.match(x.p.cli("skill.mjs", ["work"]).stdout, /jij bouwt: Gebruikers; Rollen/);
  });
});

test("#87 AI level 2 needs an approval, and only opens a confirmed part with an earned L4 for every skill", () => {
  run({ levels: { "ood.klassen-properties": { level: "L4", ...EARNED }, "ood.overerving": { level: "L4", ...BY_HAND } } }, (x) => {
    graded(x, "add", x.p.root);
    assert.match(graded(x, "aiLevel", "2").stderr, /kan alleen met akkoord/);
    assert.equal(x.p.skills().settings.graded.aiLevel, 1);
    assert.match(graded(x, "aiLevel", "2", LEVEL2).stdout, /AI-niveau 2/);
    const user = { file_path: x.p.abs("Domain/User.cs"), content: USER };
    x.start();
    assert.equal(decision(x.guard("Write", user)), "deny", "no confirmed part yet");
    gradedPlan(x);
    assert.equal(decision(x.guard("Write", user)), "allow");
    assert.equal(decision(x.guard("Write", { file_path: x.p.abs("Domain/Role.cs"), content: "public abstract class Role { }\n" })), "deny", "a level set by hand does not count here");
    assert.equal(decision(x.guard("Edit", { file_path: x.p.abs("Domain/User.cs"), old_string: "}", new_string: "    void M() { throw new Exception(); }\n}" })), "deny", "a skill that is not on L4");
    for (const f of [`${LOG}/logboek.md`, "README.md", "Dockerfile", "Domain/Other.cs"]) assert.equal(decision(x.guard("Write", { file_path: x.p.abs(f), content: "x y z" })), "deny", f);
    for (const c of ["git commit -am x", "git push", "echo x > Domain/User.cs", "node .claude/hooks/check.mjs"]) assert.equal(decision(x.guard("Bash", { command: c })), "deny", c);
    assert.equal(decision(x.guard("Bash", { command: "dotnet test" })), "allow");
  });
});

test("#87 on AI level 2 Claude builds, tests and runs its part, but no command that rewrites code or the project", () => {
  run({ levels: { "ood.klassen-properties": { level: "L4", ...EARNED } } }, (x) => {
    graded(x, "add", x.p.root);
    graded(x, "aiLevel", "2", LEVEL2);
    gradedPlan(x);
    x.guard("Write", { file_path: x.p.abs("Domain/User.cs"), content: USER });
    for (const c of ["dotnet build", "dotnet test --no-build", "dotnet run --project Shop"]) assert.equal(decision(x.guard("Bash", { command: c })), "allow", c);
    for (const c of ["dotnet format", "dotnet format --verify-no-changes Domain", "dotnet new webapi -o Api", "dotnet remove Domain/Domain.csproj package X", "dotnet publish"]) assert.equal(decision(x.guard("Bash", { command: c })), "deny", c);
  });
});

test("#87 a document stays the student's: in its own diagram part Claude only changes the diagram", () => {
  const uml = { id: "uml.klassendiagram", title: "Klassendiagram", level: "L4", paths: [], placement: "done", ...EARNED };
  const design = "# Ontwerp\n\nIk koos aggregatie, omdat een lid zonder team blijft bestaan.\n\n```mermaid\nclassDiagram\nclass Lid\n```\n";
  run({ extra: [uml], files: { "docs/ontwerp.md": design.replace(/\n/g, "\r\n") } }, (x) => {
    graded(x, "add", x.p.root);
    graded(x, "aiLevel", "2", LEVEL2);
    x.prompt("ik ga verder");
    x.answer('[onderdeel "Diagram" #uml.klassendiagram "docs/**"]');
    x.prompt("ja, klopt");
    const edit = (old_string, new_string) => decision(x.guard("Edit", { file_path: x.p.abs("docs/ontwerp.md"), old_string, new_string }));
    assert.equal(edit("classDiagram\nclass Lid", "classDiagram\nclass Lid\nclass Team\nTeam o-- Lid"), "allow", "inside the diagram, in a file with Windows line ends");
    assert.equal(edit("Ik koos aggregatie, omdat", "Aggregatie past hier, want"), "deny", "the student's text");
    assert.equal(edit("```mermaid", "Een lid hoort bij een team.\n\n```mermaid"), "deny", "a new sentence next to it");
    const write = (f, content) => decision(x.guard("Write", { file_path: x.p.abs(f), content }));
    assert.equal(write("docs/klassen.md", "# Klassendiagram\n\n```mermaid\nclassDiagram\nclass Lid\n```\n"), "allow");
    assert.equal(write("docs/verantwoording.md", "# Verantwoording\n\nIk koos aggregatie.\n"), "deny");
    assert.equal(write("docs/toelichting.md", "Ik koos aggregatie.\n\n```mermaid\nclassDiagram\nclass Lid\n```\n"), "deny");
  });
});

test("#87 the AI-use log says what Claude built, and level-2 page who approved it", () => {
  run({ levels: { "ood.klassen-properties": { level: "L4", ...EARNED } } }, (x) => {
    graded(x, "add", x.p.root);
    graded(x, "aiLevel", "2", LEVEL2);
    gradedPlan(x);
    x.guard("Write", { file_path: x.p.abs("Domain/User.cs"), content: USER });
    x.answer("Gebruiker gebouwd.");
    const log = fs.readFileSync(x.p.abs(`${LOG}/logboek.md`), "utf8");
    assert.match(log, /\| ood\.klassen-properties \| - \| door Claude gebouwd \(AI-niveau 2\): Gebruikers, `Domain\/User\.cs`, 2 regel\(s\) \|  \|/);
    assert.match(fs.readFileSync(x.p.abs(`${LOG}/niveau-2.md`), "utf8"), /Jan Jansen, docent, 24 december 2026, per mail/);
    x.prompt("ok");
    x.answer("Verder.");
    assert.equal((fs.readFileSync(x.p.abs(`${LOG}/logboek.md`), "utf8").match(/door Claude gebouwd/g) ?? []).length, 1, "once");
  });
});

test("#87 a due review gives the part back to the learner, and without the approval text level 2 is level 1", () => {
  const due = { level: "L4", ...EARNED, nextReview: "2026-01-01" };
  run({ levels: { "ood.klassen-properties": due } }, (x) => {
    graded(x, "add", x.p.root);
    graded(x, "aiLevel", "2", LEVEL2);
    gradedPlan(x);
    assert.match(x.p.cli("skill.mjs", ["work"]).stdout, /jij bouwt: Gebruikers \(klassen-properties, herhaling\)/);
    assert.equal(decision(x.guard("Write", { file_path: x.p.abs("Domain/User.cs"), content: USER })), "deny");
  });
  run({ levels: { "ood.klassen-properties": { level: "L4", ...EARNED } } }, (x) => {
    graded(x, "add", x.p.root);
    const data = x.p.skills();
    data.settings.graded.aiLevel = 2;
    fs.writeFileSync(path.join(x.p.learn, "skills.json"), JSON.stringify(data));
    gradedPlan(x);
    assert.equal(decision(x.guard("Write", { file_path: x.p.abs("Domain/User.cs"), content: USER })), "deny");
  });
});

test("#87 a practice session cannot build in the graded work of another folder", () => {
  run({ levels: { "ood.klassen-properties": { level: "L4", ...EARNED } }, files: { "elders/Domain/User.cs": "" } }, (x) => {
    graded(x, "add", x.p.abs("elders"));
    graded(x, "aiLevel", "2", LEVEL2);
    x.prompt("werk: Eigen project");
    x.answer('[onderdeel "Scherm" #ood.klassen-properties "Web/**"]');
    x.prompt("ja, klopt");
    assert.equal(decision(x.guard("Write", { file_path: x.p.abs("Web/View.cs"), content: USER })), "allow");
    assert.equal(decision(x.guard("Bash", { command: "dotnet build" })), "allow", "its own project");
    assert.equal(decision(x.guard("Bash", { command: `dotnet test ${x.p.abs("elders").replace(/\\/g, "/")}` })), "deny", "not the graded one");
    assert.equal(decision(x.guard("Write", { file_path: x.p.abs("elders/Domain/User.cs"), content: USER })), "deny");
  });
});
