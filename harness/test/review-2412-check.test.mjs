// What two independent checks of 24 December 2026 found in the changes of that day, before they went online: a yes that was
// no yes, files that did not reach the AI-use log, an approval that also held for the next assignment, ways around the
// parts, tasks that were counted wrongly, and names that left the computer. One test per finding, end to end.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { decision, run as runNode, HOOKS, HARNESS } from "./helpers.mjs";
import { SID, MIN, ago, GOOD, skill, EARNED, task, explained, play, run, approve, PR, RED_GREEN } from "./play.mjs";

const EXPORT = path.join(HARNESS, "export.mjs");
const KLASSEN = { "ood.klassen-properties": { level: "L4", ...EARNED } };
const PART = '[onderdeel "Gebruikers" #ood.klassen-properties "Domain/**"]';
const USER = "public class User\n{\n    public string Name { get; }\n}\n";
const classOf = (name) => `public class ${name}\n{\n    public string Naam${name} { get; }\n}\n`;
const setting = (x, ...args) => x.p.cli("skill.mjs", ["setting", "graded", ...args]);
// This project is the graded assignment, with one part. `skills`: what the teacher approved for Delegate (null: nothing).
function assignment(x, { skills = ["ood.klassen-properties"], part = PART, yes = "ja, klopt", ...rest } = {}) {
  setting(x, "add", x.p.root);
  if (skills) approve(x, skills, rest);
  x.start();
  x.prompt("ik ga verder");
  x.answer(part);
  if (yes) return x.prompt(yes);
}
const write = (x, file = "Domain/User.cs", content = USER) => x.guard("Write", { file_path: x.p.abs(file), content });
const shell = (x, command, tool = "Bash") => decision(x.guard(tool, { command }));
const edit = (x, file, old_string, new_string, more = {}) => x.guard("Edit", { file_path: x.p.abs(file), old_string, new_string, ...more });
const reason = (r) => r.json?.hookSpecificOutput?.permissionDecisionReason ?? "";
const logIn = (root) => { try { return fs.readFileSync(path.join(root, "ai-verantwoording", "logboek.md"), "utf8"); } catch { return ""; } };
const log = (x) => logIn(x.p.root);
const builtIn = (root) => (logIn(root).match(/uitbesteed \(Claude bouwde/g) ?? []).length;
const built = (x) => builtIn(x.p.root);
const exported = (x) => {
  const out = path.join(x.p.root, "out.json");
  runNode(EXPORT, [x.p.root, "--out", out, "--allow-untranslated"], { env: x.p.env, cwd: x.p.root });
  return JSON.parse(fs.readFileSync(out, "utf8"));
};

// ---------- A yes is only a yes when nothing is added ----------
test("a yes with something added confirms nothing: the harness asks again", () => {
  for (const text of ["ja, het klopt bijna, maar Gebruikers bouw ik zelf", "ja klopt, behalve Gebruikers, die doe ik zelf", "ja, klopt niet", "ja, klopt. Gebruikers bouw ik", "ja"]) {
    run({ levels: KLASSEN }, (x) => {
      assert.match(x.msg(assignment(x, { yes: text })), /Nog niet genoteerd.*Typ dan alleen "ja, klopt"/s, text);
      assert.equal(decision(write(x)), "deny", text);
      assert.match(x.msg(x.prompt("ja, klopt")), /Claude bouwt: Gebruikers \(Domain\/\*\*\)\n {2}Genoteerd/);
      assert.equal(decision(write(x)), "allow");
    });
  }
});

test("which words are a yes", async () => {
  const { planAnswer, promotionAnswer, agrees } = await import("../core/patterns.mjs");
  const plan = (s, fresh = true) => planAnswer(s, { fresh })?.answer ?? null;
  for (const s of ["ja, klopt", "Ja klopt!", "ja, dat klopt helemaal.", "klopt", "ja, klopt 👍", "ja klopt :)", "jep klopt", "klopt ja", "ja klopt, dank je wel", "Yes, correct", "that's right"]) assert.deepEqual([plan(s), plan(s, false)], ["yes", "again"], s);
  for (const s of ["ja", "ok", "ja klopt niet", "ja, klopt?", "ja, klopt, behalve de kosten", "klopt, ga maar door", "ja, klopt. Begin maar"]) assert.equal(plan(s), "unclear", s);
  for (const s of ["klopt deze test?", "wat bedoel je met Gebruikers?", "ja, ik ga verder met de test"]) assert.equal(plan(s), null, s);
  for (const [s, a] of [["ja, doorzetten maar", "yes"], ["ja, doorzetten demo.l2 en verder met 09", "yes"], ["ja zet maar door", "yes"], ["Ja, doorzetten! Morgen verder.", "unclear"], ["ja, doorzetten lijkt me te vroeg", "unclear"], ["yes, promote it later", "unclear"], ["nee", "no"]]) assert.equal(promotionAnswer(s)?.answer, a, s);
  assert.deepEqual(["ja", "ja klopt", "klopt niet", "ja maar het was exceptions"].map(agrees), [true, true, false, false]);
  // The harness itself suggests "ja, doorzetten <id>": no id of the maps may turn that into something else.
  const ids = ["ood", "junior-dotnet", "security-dotnet"].flatMap((m) => JSON.parse(fs.readFileSync(path.join(HARNESS, "maps", m, "skills.json"), "utf8")).skills.map((s) => s.id));
  for (const id of [...ids, "cs.basis.if-else", "cs.linq.first-or-default"]) assert.equal(promotionAnswer(`ja, doorzetten ${id}`)?.answer, "yes", id);
});

test("a yes that comes later can be about something else: the harness shows the division once more", () => {
  run({ levels: KLASSEN }, (x) => {
    assignment(x, { yes: null });
    x.prompt("eerst iets anders: de test voor overlap faalt");
    x.answer("Dus het begin ligt voor het oude eind? [trede 1]");
    assert.match(x.msg(x.prompt("ja, dat klopt")), /Claude bouwt: Gebruikers \(Domain\/\*\*\)\n {2}Bedoel je deze verdeling\?/);
    assert.equal(decision(write(x)), "deny");
    x.answer("Ik wacht op je.");
    x.prompt("ja, klopt");
    assert.equal(decision(write(x)), "allow");
  });
});

test("a doubt behind 'ja, doorzetten' promotes nothing", () => {
  const events = ["a", "b", "c", "d", "e"].flatMap((t) => [task(t, "test.unit-tests", 1), explained(t, "test.unit-tests")]);
  for (const text of ["ja, doorzetten lijkt me nog te vroeg", "ja, doorzetten, maar pas na de toets"]) {
    run({ events }, (x) => {
      assert.match(x.msg(x.prompt(text)), /Nog niet doorgezet/, text);
      assert.equal(x.skill("test.unit-tests").level, "L2", text);
      x.prompt("ja, doorzetten test.unit-tests en verder met 09");
      assert.equal(x.skill("test.unit-tests").level, "L3");
    });
  }
});

// ---------- Everything Claude wrote in graded work is in the AI-use log ----------
test("the AI-use log also has a file when the session stopped before its last answer, or was started by an agent", () => {
  run({ levels: KLASSEN }, (x) => {
    assignment(x);
    write(x);
    assert.equal(built(x), 0);
    x.p.hook("session-end.mjs", { session_id: SID, reason: "other" });
    assert.match(log(x), /uitbesteed \(Claude bouwde, de student controleert\): `Domain\/User\.cs` \(Gebruikers, 2 regel\(s\)\), goedgekeurd in https:/);
    x.start();
    x.answer("Verder.");
    assert.equal(built(x), 1, "once");
  });
  run({ levels: KLASSEN }, (x) => {
    assignment(x);
    const mate = (script, input) => x.p.hook(script, { session_id: "bouwer-1", cwd: x.p.root, ...input });
    mate("prompt-gate.mjs", { prompt: "<agent-message>bouw Gebruikers</agent-message>" });
    assert.equal(decision(mate("guard.mjs", { tool_name: "Write", tool_input: { file_path: x.p.abs("Domain/User.cs"), content: USER } })), "allow");
    mate("reflect-gate.mjs", { transcript_path: "x", last_assistant_message: "Klaar." });
    assert.match(log(x), /\| bouwer-1 \| ood\.klassen-properties \| 0 \| uitbesteed \(Claude bouwde/);
  });
});

test("many files at once: every one has its row, and the help of the session stays", async () => {
  const x = play({ levels: KLASSEN });
  try {
    assignment(x);
    x.answer("Schets. [trede 3]");
    const names = Array.from({ length: 8 }, (_, i) => `Soort${i}`);
    const codes = await Promise.all(names.map((n) => new Promise((ok) => {
      const c = spawn(process.execPath, [path.join(HOOKS, "guard.mjs")], { env: x.p.env, cwd: x.p.root });
      let out = "";
      c.stdout.on("data", (d) => { out += d; });
      c.on("close", () => ok(out));
      c.stdin.end(JSON.stringify({ session_id: SID, tool_name: "Write", cwd: x.p.root, tool_input: { file_path: x.p.abs(`Domain/${n}.cs`), content: classOf(n) } }));
    })));
    assert.deepEqual(codes.filter(Boolean), [], "all allowed");
    assert.equal(x.p.session(SID).maxRung, 3);
    // Nothing of it counts as typed by the learner.
    for (const n of names) x.write(`Domain/${n}.cs`, classOf(n));
    x.answer("Klaar.");
    assert.equal(built(x), 8);
    x.prompt("af: Gebruikers");
    assert.equal(x.of("task").length, 0);
    assert.equal(x.last("delegated").lines, 16);
  } finally { x.p.cleanup(); }
});

test("without a line in the log Claude may not write: the event cannot be stored", () => {
  run({ files: { "Domain/User.cs": USER } }, (x) => {
    assignment(x, { skills: null });
    assert.equal(decision(edit(x, "Domain/User.cs", "Name", "Naam")), "allow", "the gray zone: only a name");
    const file = path.join(x.p.state, "events.jsonl");
    fs.rmSync(file);
    fs.mkdirSync(file); // a folder in its place: nothing can be added
    const r = edit(x, "Domain/User.cs", "Name", "Naam");
    assert.equal(decision(r), "deny");
    assert.match(reason(r), /zonder regel in het AI-logboek/);
    assert.equal(shell(x, "dotnet new sln"), "deny", "the fixed tooling too");
  });
});

test("two hooks at once: every row once, and the student's own text stays", async () => {
  const at = (x, script, input, wait = 0) => new Promise((ok) => setTimeout(() => {
    const c = spawn(process.execPath, [path.join(HOOKS, script)], { env: x.p.env, cwd: x.p.root, stdio: ["pipe", "ignore", "ignore"] });
    c.on("close", ok);
    c.stdin.end(JSON.stringify({ cwd: x.p.root, ...input }));
  }, wait));
  const stop = (session_id) => ["reflect-gate.mjs", { session_id, transcript_path: "x", last_assistant_message: "Klaar." }];
  for (const [i, [a, b]] of [
    [stop(SID), stop("bbbbbbbb-2")], // two sessions answer in one assignment
    [["session-end.mjs", { session_id: SID, reason: "clear" }], ["session-start.mjs", { session_id: "nieuw", source: "clear" }]], // /clear
  ].entries()) for (let round = 0; round < 3; round++) {
    const x = play({ levels: KLASSEN });
    try {
      assignment(x);
      x.p.hook("prompt-gate.mjs", { session_id: "bbbbbbbb-2", prompt: "hallo", cwd: x.p.root });
      x.answer("Eerste.");
      const file = x.p.abs("ai-verantwoording/logboek.md");
      fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/\|\s*\|\s*$/, "| MIJN EIGEN TEKST |\n"));
      for (const n of ["A", "B"]) write(x, `Domain/${n}.cs`, classOf(n));
      x.prompt("volgende");
      await Promise.all([at(x, ...a), at(x, ...b, round * 2)]);
      x.p.hook("session-start.mjs", { session_id: "later", source: "startup", cwd: x.p.root });
      assert.deepEqual(["A", "B"].map((n) => log(x).split(`Domain/${n}.cs`).length - 1), [1, 1], `case ${i}`);
      assert.match(log(x), /^# [\s\S]*MIJN EIGEN TEKST/);
    } finally { x.p.cleanup(); }
  }
});

// ---------- One assignment at a time ----------
// Two assignments outside the practice project, each with a session of its own: `add` (the paths for the setting) and `approved`.
function two(x, [A, B], { add = [A, B], approved = [A, B] } = {}) {
  const at = (root) => ({ env: { ...x.p.env, LEERHARNAS_ROOT: root }, cwd: root });
  const cli = (root, ...args) => runNode(path.join(HOOKS, "skill.mjs"), ["setting", "graded", ...args], at(root));
  const hook = (root, script, input) => runNode(path.join(HOOKS, script), [], { input: JSON.stringify({ cwd: root, session_id: path.basename(path.dirname(root)) + path.basename(root), ...input }), ...at(root) });
  for (const d of [A, B]) fs.mkdirSync(d, { recursive: true });
  for (const d of add) cli(d === "." ? A : B, "add", d);
  for (const d of approved) approve(x, ["ood.klassen-properties"], { root: d, own: false });
  return { cli, hook,
    write: (root, file = "Domain/User.cs") => hook(root, "guard.mjs", { tool_name: "Write", tool_input: { file_path: path.join(root, file), content: USER } }),
    plan: (root) => { hook(root, "prompt-gate.mjs", { prompt: "ik ga verder" }); hook(root, "reflect-gate.mjs", { transcript_path: "x", last_assistant_message: PART }); hook(root, "prompt-gate.mjs", { prompt: "ja, klopt" }); },
    stop: (root) => hook(root, "reflect-gate.mjs", { transcript_path: "x", last_assistant_message: "Klaar." }),
    own: (key) => { const tid = `zelf-${key}`; fs.appendFileSync(path.join(x.p.state, "events.jsonl"), [task(tid, "ood.klassen-properties", 0, { work: key, level: "L3" }), explained(tid, "ood.klassen-properties")].map((e) => JSON.stringify(e) + "\n").join("")); } };
}
const inTemp = (name, fn) => { const base = fs.mkdtempSync(path.join(os.tmpdir(), `leerharnas-${name}-`)); try { return fn(base); } finally { fs.rmSync(base, { recursive: true, force: true }); } };

test("a second assignment has its own approval, its own task, its own parts and its own log", () => {
  run({ levels: KLASSEN }, (x) => inTemp("twee", (base) => {
    const A = path.join(base, "opdracht-a"), B = path.join(base, "opdracht-b");
    const y = two(x, [A, B], { add: [A, B], approved: [A] });
    y.own("graded:opdracht-a");
    y.plan(A);
    y.hook(B, "prompt-gate.mjs", { prompt: "hallo" });
    assert.equal(decision(y.write(B)), "deny", "the part of A opens nothing in B");
    y.plan(B);
    assert.match(reason(y.write(B)), /geen goedkeuring/);
    assert.equal(decision(y.write(A)), "allow");
    approve(x, ["ood.klassen-properties"], { root: B, own: false });
    assert.match(reason(y.write(B)), /nog geen eigen taak/, "the task in A does not count for B");
    y.own("graded:opdracht-b");
    assert.equal(decision(y.write(B)), "allow", "now B has its own approval, its own task and its own part");
    for (const d of [B, A]) y.stop(d);
    for (const d of [A, B]) assert.equal(builtIn(d), 1, d);
    const work = JSON.parse(fs.readFileSync(path.join(x.p.state, "work.json"), "utf8"));
    assert.deepEqual(work.items.map((w) => [w.key, w.parts.length]), [["graded:opdracht-a", 1], ["graded:opdracht-b", 1]]);
  }));
});

test("two assignments with the same folder name are two assignments", () => {
  run({ levels: KLASSEN }, (x) => inTemp("blok", (base) => {
    const A = path.join(base, "blok1", "eindopdracht"), B = path.join(base, "blok2", "eindopdracht");
    const y = two(x, [A, B]);
    for (const k of ["graded:eindopdracht", "graded:eindopdracht-2"]) y.own(k);
    y.plan(A);
    y.hook(B, "prompt-gate.mjs", { prompt: "hallo" });
    assert.deepEqual([decision(y.write(A)), decision(y.write(B))], ["allow", "deny"], "the part was only confirmed in A");
    y.plan(B);
    assert.equal(decision(y.write(B)), "allow");
    for (const d of [A, B]) { y.stop(d); assert.equal(builtIn(d), 1, d); }
  }));
});

test("a path that covers several projects opens nothing: the student adds the folder of the project itself", () => {
  run({ levels: KLASSEN }, (x) => inTemp("che", (base) => {
    const che = path.join(base, "che"), A = path.join(che, "opdracht-a"), B = path.join(che, "opdracht-b");
    const y = two(x, [A, B], { add: [che] });
    y.own("graded:che/opdracht-a");
    y.plan(A);
    assert.match(reason(y.write(A)), /geblokkeerd\. Uitbesteden: het pad van dit beoordeelde werk dekt meer projecten/);
    y.cli(A, "add", A);
    y.own("graded:opdracht-a");
    y.plan(A);
    assert.deepEqual([decision(y.write(A)), decision(y.write(B))], ["allow", "deny"]);
  }));
});

test("every row lands in the log of the assignment the file belongs to", () => {
  run({ levels: KLASSEN }, (x) => inTemp("elders", (A) => {
    const B = x.p.abs("opdracht-b");
    fs.mkdirSync(B);
    for (const d of [A, B]) setting(x, "add", d);
    approve(x, ["ood.klassen-properties"], { root: B });
    x.start();
    x.prompt("ik ga verder");
    x.answer(PART.replace("Domain/**", "opdracht-b/Domain/**"));
    x.prompt("ja, klopt");
    assert.equal(decision(write(x, "opdracht-b/Domain/User.cs")), "allow");
    x.p.hook("session-end.mjs", { session_id: SID, reason: "x" });
    assert.deepEqual([builtIn(B), builtIn(A), built(x)], [1, 0, 0]);
  }));
});

test("without its practice folder the assignment stays closed", () => {
  inTemp("weg", (base) => {
    const G = path.join(base, "eindopdracht"), L = path.join(base, "oefenmap", ".learning");
    fs.mkdirSync(path.join(G, ".claude"), { recursive: true });
    for (const d of ["core", "hooks", "i18n"]) fs.cpSync(path.join(HARNESS, d), path.join(G, ".claude", d), { recursive: true });
    fs.cpSync(path.join(HARNESS, "i18n"), path.join(G, ".claude", "hooks", "i18n"), { recursive: true });
    run({}, (x) => fs.cpSync(x.p.learn, L, { recursive: true }));
    fs.writeFileSync(path.join(G, ".claude", "leerharnas.local.json"), JSON.stringify({ learningDir: L }));
    const { LEERHARNAS_ROOT, LEERHARNAS_DATA, ...env } = process.env;
    const hook = (script, input, args = []) => runNode(path.join(G, ".claude", "hooks", script), args, { input: input ? JSON.stringify({ cwd: G, session_id: "s", ...input }) : "", env, cwd: G });
    assert.equal(hook("skill.mjs", null, ["setting", "graded", "add", G]).code, 0);
    const all = () => [["Write", { file_path: path.join(G, "docs", "reflectie.md"), content: "x" }], ["Bash", { command: "git commit -am x" }], ["Bash", { command: "git push" }]]
      .map(([tool_name, tool_input]) => decision(hook("guard.mjs", { tool_name, tool_input })));
    assert.deepEqual(all(), ["deny", "deny", "deny"]);
    fs.renameSync(path.join(base, "oefenmap"), path.join(base, "oefenmap-oud"));
    assert.deepEqual(all(), ["deny", "deny", "deny"], "the practice folder was renamed: its record cannot be read");
  });
});

test("naming the assignment in another project does not turn that project into graded work", () => {
  const far = fs.mkdtempSync(path.join(os.tmpdir(), "leerharnas-ver-"));
  const G = path.join(far, "eindopdracht");
  fs.mkdirSync(G);
  try {
    run({ levels: KLASSEN }, (x) => {
      setting(x, "add", G);
      x.start();
      x.prompt("werk: 4127 klantportaal");
      x.prompt("dit lijkt op mijn eindopdracht, maar ik ga verder met de PBI");
      x.answer('[onderdeel "Geheim klantscherm" #ood.klassen-properties "Domain/**"]');
      x.prompt("ja, klopt");
      assert.equal(decision(write(x)), "allow", "its own work goes on");
      x.p.cli("skill.mjs", ["done", "ood.exceptions", "geheime foutmelding"]);
      const json = exported(x);
      assert.deepEqual([json.works[0].kind, json.works[0].parts[0].name, json.tasks[0].what], ["pbi", null, null], "and its names stay home");
    });
    const solo = (tid, days) => [task(tid, "ood.klassen-properties", 0, { at: ago(days * 1440), level: "L3", work: "exercises" }), explained(tid, "ood.klassen-properties", { at: ago(days * 1440 - 1) })];
    run({ events: [...solo("a", 3), ...solo("b", 2)], files: { "oefeningen/02-lamp/Lamp.cs": "" } }, (x) => {
      setting(x, "add", G);
      x.start();
      x.prompt("ik oefen voor mijn eindopdracht en begin met 02-lamp");
      x.write("oefeningen/02-lamp/Lamp.cs", "public class Lamp { }\n");
      x.prompt("alle tests zijn groen");
      const t = x.last("task");
      assert.equal(t.work, "exercises", "a third exercise is no other work");
      x.prompt(GOOD);
      assert.doesNotMatch(x.msg(x.answer(`Goed. [uitleg-ok ${t.tid}]`)), /L3 → L4/);
    });
  } finally { fs.rmSync(far, { recursive: true, force: true }); }
});

// ---------- Ways around the parts ----------
test("Delegate judges the whole line and the whole file, not the piece that was edited", () => {
  run({ levels: KLASSEN, files: { "Domain/Lid.cs": "public class Lid : IPersoon\r\n{\r\n}\r\n", "Domain/IPersoon.cs": "public interface IPersoon\r\n{\r\n}\r\n" } }, (x) => {
    assignment(x);
    const change = (a, b) => decision(edit(x, "Domain/Lid.cs", a, b));
    assert.match(reason(edit(x, "Domain/Lid.cs", "IPersoon", "Persoon, IPersoon")), /zit ook overerving \(#ood\.overerving, L3\)/);
    assert.equal(change("IPersoon", "Persoon"), "allow", "only a name: the gray zone, with its own row");
    assert.equal(change("{\n}", "{\n    public string Naam { get; }\n}"), "allow");
    assert.equal(change("staat er niet", "x"), "deny", "an edit that does not fit the file");
    x.answer("Klaar.");
    assert.match(log(x), /grijze zone, Hernoemen: `Domain\/Lid\.cs` IPersoon → Persoon \(naam van Claude\)/);
  });
  const uml = skill("uml.klassendiagram", "L4", EARNED);
  run({ extra: [uml], files: { "docs/o.md": "```mermaid\nclassDiagram\nclass Lid\n```\n\nIk koos aggregatie, omdat een Lid zonder team blijft bestaan.\n" } }, (x) => {
    assignment(x, { skills: ["uml.klassendiagram"], part: '[onderdeel "Diagram" #uml.klassendiagram "docs/**"]' });
    const change = (more) => decision(edit(x, "docs/o.md", "Lid", "Klant", more));
    assert.equal(change({ replace_all: true }), "deny", "it would also change the sentence of the student");
    assert.equal(change({}), "allow", "only the first one, in the diagram");
  });
});

test("a delegated skill named in the session opens no lines of another skill either", () => {
  run({ levels: KLASSEN }, (x) => {
    assignment(x, { yes: null });
    x.prompt("uitbesteden ood.klassen-properties: maak Domain/User.cs");
    assert.equal(decision(write(x)), "allow", "named by the student: no part needed");
    assert.match(reason(write(x, "Domain/User.cs", USER.replace(/}\n$/, "    void M() { throw new Exception(); }\n}\n"))), /zit ook exceptions/);
    x.answer("Klaar.");
    assert.match(log(x), /uitbesteed \(Claude bouwde, de student controleert\): `Domain\/User\.cs` \(\d regel\(s\)\), goedgekeurd in/);
  });
});

test("a refused division that Claude corrects in the same turn is shown, and one that stays wrong is told", () => {
  run({ levels: KLASSEN }, (x) => {
    x.start();
    x.prompt("werk: 4127 Reserveren");
    const file = path.join(x.p.root, "t.jsonl");
    const add = (e) => fs.appendFileSync(file, JSON.stringify({ uuid: String(Math.random()), timestamp: new Date().toISOString(), ...e }) + "\n");
    const stop = (text, stop_hook_active) => { add({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } }); return x.p.hook("reflect-gate.mjs", { session_id: SID, transcript_path: file, last_assistant_message: text, stop_hook_active, cwd: x.p.root }); };
    add({ type: "user", message: { role: "user", content: "verdeel de PBI" } });
    const wrong = '[onderdeel "Scherm" #ood.klassen-properties "Web/**"]\n[onderdeel "Kosten" #bestaat.niet "Domain/**"]';
    const refused = stop(wrong, false);
    assert.equal(refused.json?.decision, "block");
    assert.equal(refused.json.reason.split("bestaat.niet").length, 2, "every mistake once, also when the answer is in the transcript already");
    add({ type: "user", isMeta: true, message: { role: "user", content: `Stop hook feedback:\n${refused.json.reason}` } });
    assert.match(x.msg(stop(wrong, true)), /Deze verdeling telt nog niet.*bestaat\.niet/, "still wrong: the learner hears it");
    assert.match(x.msg(stop(wrong.replace("bestaat.niet", "ood.polymorfie"), true)), /Claude bouwt: Scherm \(Web\/\*\*\)\n {2}jij bouwt: Kosten \(polymorfie\)/);
    x.prompt("ja, klopt");
    assert.deepEqual(x.work().items[0].parts.map((p) => p.name), ["Scherm", "Kosten"]);
  });
});

test("the files of a part need a real name", () => {
  for (const [files, ok] of [["**/*.cs", false], ["**/*.cs*", false], ["*.c?", false], ["**/*.{cs,razor}", false], ["src/**", true], ["Shop.Web/**", true], ["**/User*.cs", true],
    ["src/{User,Staff}.cs", true], ["src/{User.cs", false], ["{src,..}/**", false], ["{.claude,src}/**", false], ["{,/}etc/**", false], [`src/${"{a,b}".repeat(6)}.cs`, false], ["{,}".repeat(60), false]]) {
    run({ levels: KLASSEN }, (x) => {
      setting(x, "add", x.p.root);
      x.prompt("ik ga verder");
      const r = x.answer(`[onderdeel "Alles" #ood.klassen-properties "${files}"]`);
      assert.equal(r.json?.decision === "block", !ok, files);
    });
  }
});

test("building in graded work stays the student's, also from another project where Claude builds its own part", () => {
  run({ levels: KLASSEN, files: { "elders/a.cs": "", "oefeningen/01-lijst/a.cs": "" } }, (x) => {
    setting(x, "add", x.p.abs("elders"));
    x.prompt("werk: Eigen project");
    x.answer('[onderdeel "Scherm" #ood.klassen-properties "Web/**"]');
    x.prompt("ja, klopt");
    assert.equal(decision(write(x, "Web/View.cs")), "allow");
    assert.equal(shell(x, "dotnet test"), "allow", "its own project");
    const abs = x.p.abs("elders").replace(/\\/g, "/");
    for (const c of ["dotnet test elders", "dotnet run --project elders", `dotnet test --project=${abs}/a.csproj`, "dotnet -d test elders", "cd elders && dotnet test", "dotnet test oefeningen/01-lijst"]) assert.equal(shell(x, c), "deny", c);
  });
});

test("every tool with a command is a shell for the guard, and more commands count as writing in graded work", () => {
  run({ levels: KLASSEN, files: { "Domain/User.cs": USER } }, (x) => {
    assignment(x, { skills: null });
    for (const c of ["git push", "echo x > Domain/User.cs"]) assert.equal(shell(x, c, "Monitor"), "deny", c);
    assert.equal(shell(x, "git log --oneline", "Monitor"), "allow");
    for (const c of ["dotnet -d test", "dotnet test --results-directory /tmp/r", "dotnet build -o /tmp/uit", "dotnet run -- /tmp/a", "find . -name '*.cs' -delete", "find . -name '*.cs' -exec rm {} ;", "gh api -X PUT repos/a/b/contents/x -f content=x",
      "gh pr create", "gh pr ready 3", "gh issue comment 3 -b x", "gh api graphql -f query='mutation{x}'", "git --git-dir=.git --work-tree=. commit -m x"]) assert.equal(shell(x, c), "deny", c);
    for (const c of ["find . -name '*.cs'", "find . -name '*.cs' -exec grep Name {} ;", "find . -name '*.cs' -exec wc -l {} +", "gh pr view 3", "gh -R a/b pr list", "gh pr -R a/b list", "gh api repos/a/b", "gh api graphql -f query='{viewer{login}}'", "dotnet --info"]) assert.equal(shell(x, c), "allow", c);
    // A generator without AI content is the gray zone (its own row); on AI level 0 nothing is.
    assert.equal(shell(x, "dotnet ef migrations add Init"), "allow");
    setting(x, "aiLevel", "0");
    assert.equal(shell(x, "dotnet ef migrations add Init"), "deny");
  });
});

test("the shell reaches no folder inside the learner's part, and reading and cleaning stay free", () => {
  run({ levels: KLASSEN, files: { "Domain/Regels/Overlap.cs": "class A {}", "Domain/B.cs": "", "Web/V.cs": "", "oefeningen/01-lijst/a.cs": "" } }, (x) => {
    x.start();
    for (const c of ["cd oefeningen/01-lijst && dotnet test --results-directory /tmp/r", "cd oefeningen/01-lijst && dotnet build -o /tmp/uit"]) assert.equal(shell(x, c), "deny", c);
    x.prompt("werk: 4127 Reserveren");
    x.answer(`[onderdeel "Overlap weigeren" #ood.exceptions "Domain/**"]\n${PART.replace("Domain/**", "Web/**")}`);
    x.prompt("ja, klopt");
    for (const c of ["rm -rf Domain", "rm -rf Domain/Regels", "git checkout -- Domain/Regels", "cp -r /tmp/gen Domain/Regels", "mv Domain/Regels /tmp/weg", "unzip /tmp/x.zip -d Domain/Regels", "find Domain -type f -delete", "find Domain/Regels -type f -exec rm {} +"]) assert.equal(shell(x, c), "deny", c);
    for (const c of ["find . -name '*.cs' -exec wc -l {} +", "find . -name '*.cs' -exec sed -n 1,5p {} \\;", "rm -rf Domain/bin Domain/obj", "git log -- Domain"]) assert.equal(shell(x, c), "allow", c);
    // Its own part: Claude builds and tests it, and may move and clean there.
    write(x, "Web/V.cs");
    for (const c of ["dotnet build -c Release", "dotnet test --filter Name~View --results-directory /tmp/r", "rm -rf Web/bin", "rm Web/V.cs"]) assert.equal(shell(x, c), "allow", c);
  });
});

test("with a record that cannot be read, graded work stays closed", () => {
  run({ levels: KLASSEN }, (x) => {
    assignment(x);
    assert.equal(decision(write(x)), "allow");
    fs.writeFileSync(path.join(x.p.learn, "skills.json"), "{");
    assert.equal(decision(write(x)), "deny");
    assert.equal(decision(write(x, "docs/reflectie.md", "x")), "deny");
    for (const c of ["git commit -am x", "git push"]) assert.equal(shell(x, c), "deny", c);
  });
});

// ---------- Counting ----------
test("'af: ... #id' keeps the help that was just given", () => {
  const solo = (tid, days, work) => [task(tid, "ood.overerving", 0, { at: ago(days * 1440), level: "L3", work }), explained(tid, "ood.overerving", { at: ago(days * 1440 - 1) })];
  run({ events: [...solo("a", 3, "exercises"), ...solo("b", 2, "pbi:x/1")], session: { activeSkill: "test.unit-tests", lastTask: { tid: "t0", skill: "test.unit-tests", dir: "Domain.Test", at: Date.now() - 30 * MIN } } }, (x) => {
    x.prompt("hoe maak ik een basisklasse, ik zit vast");
    x.answer("Schets. [trede 3 #ood.overerving]");
    x.prompt("af: Rollen #ood.overerving");
    assert.equal(x.last("task").maxRung, 3);
    x.prompt(GOOD);
    assert.doesNotMatch(x.msg(x.answer(`Goed. [uitleg-ok ${x.last("task").tid}]`)), /Doorzetten\?/);
  });
});

test("an existing test that turns green on Claude's code only is Claude's work, not a task", () => {
  run({ levels: KLASSEN, files: { "Domain.Test/T.cs": "[TestFixture]\npublic class T\n{\n[Test] public void Naam() { }\n}\n" } }, (x) => {
    x.start();
    x.prompt("werk: 4127 Gebruikers");
    x.answer(PART);
    x.prompt("ja, klopt");
    const green = RED_GREEN(x, "Naam");
    write(x);
    green(() => x.write("Domain/User.cs", USER));
    assert.deepEqual([x.of("task").length, x.last("delegated").part], [0, "Gebruikers"]);
    // The learner's own lines make it the learner's task again.
    const next = RED_GREEN(x, "Leeg");
    write(x, "Domain/Admin.cs", classOf("Admin"));
    next(() => { x.write("Domain/Admin.cs", classOf("Admin")); x.write("Domain.Test/T.cs", "[TestFixture]\npublic class T\n{\n[Test] public void Naam() { }\n[Test] public void Leeg() { Assert.That(1, Is.EqualTo(1)); }\n}\n"); });
    assert.equal(x.last("task").skill, "test.unit-tests");
  });
});

// A project with an existing test, code of Claude in a folder on L4 or in its own part, and what the learner does meanwhile.
const OLD_TEST = "using NUnit.Framework;\n[TestFixture]\npublic class T\n{\n[Test] public void Naam() { }\n}\n";
const withClaude = (files, between, { levels = KLASSEN } = {}) => {
  let out;
  run({ levels, files: { "Domain.Test/T.cs": OLD_TEST, "oefeningen/02-boek/Boek.cs": "", ...files } }, (x) => {
    x.start();
    const green = RED_GREEN(x, "Naam");
    between(x);
    green();
    out = [x.of("task").length, x.of("delegated").length];
  });
  return out;
};
const claudeWrites = (x, extra = {}) => {
  assert.equal(decision(x.p.hook("guard.mjs", { session_id: SID, tool_name: "Write", tool_input: { file_path: x.p.abs("oefeningen/02-boek/Boek.cs"), content: USER }, cwd: x.p.root, ...extra })), "allow");
  x.write("oefeningen/02-boek/Boek.cs", USER);
};

test("Claude's code stays Claude's: from another session, an agent or the shell, and a file saved again is no work", () => {
  assert.deepEqual(withClaude({}, (x) => claudeWrites(x)), [0, 1]);
  assert.deepEqual(withClaude({}, (x) => claudeWrites(x, { session_id: "agent-1" })), [0, 1]);
  assert.deepEqual(withClaude({}, (x) => { claudeWrites(x); x.p.hook("session-end.mjs", { session_id: SID, reason: "exit" }); x.p.hook("session-start.mjs", { session_id: "later", source: "startup", cwd: x.p.root }); }), [0, 1]);
  assert.deepEqual(withClaude({}, (x) => {
    assert.equal(shell(x, "cat > oefeningen/02-boek/Boek.cs <<'EOF'\npublic class Boek { }\nEOF"), "allow");
    x.write("oefeningen/02-boek/Boek.cs", "public class Boek { }\n");
  }), [0, 1]);
  assert.deepEqual(withClaude({ "Domain/R.cs": "class R { }\n" }, (x) => { claudeWrites(x); x.write("Domain/R.cs", "class R { }\n\n"); }), [0, 1], "only an empty line at the end");
});

test("the learner's change counts next to Claude's code: a line taken out or moved, a page, a setting, a skeleton filled in", () => {
  const two = (a, b) => `public class R\n{\n    bool ${a}() { return false; }\n    bool ${b}() { return true; }\n}\n`;
  assert.deepEqual(withClaude({ "Domain/R.cs": two("A", "B") }, (x) => { claudeWrites(x); x.write("Domain/R.cs", two("A", "B").replace(/ {4}bool A.*\n/, "")); }), [1, 0], "a wrong line taken out");
  assert.deepEqual(withClaude({ "Domain/R.cs": "class R\n{\n    int a;\n    int b;\n}\n" }, (x) => { claudeWrites(x); x.write("Domain/R.cs", "class R\n{\n    int b;\n    int a;\n}\n"); }), [1, 0], "another order");
  assert.deepEqual(withClaude({}, (x) => { claudeWrites(x); x.write("Web/Lijst.razor", "@page \"/lijst\"\n"); }), [1, 0]);
  assert.deepEqual(withClaude({}, (x) => { claudeWrites(x); x.write("Web/appsettings.json", "{ \"a\": 1 }"); }), [1, 0]);
  assert.deepEqual(withClaude({}, (x) => {
    const skeleton = "public class Boek\n{\n    // TODO(human): de titel\n}\n";
    assert.equal(decision(write(x, "oefeningen/02-boek/Boek.cs", skeleton)), "allow");
    x.write("oefeningen/02-boek/Boek.cs", skeleton);
    x.write("oefeningen/02-boek/Boek.cs", USER);
  }, { levels: { "ood.klassen-properties": "L1" } }), [1, 0], "the gap of a skeleton on L1");
});

test("the gray zone changes only the form: the work stays the learner's, also with Claude's name in it", () => {
  run({ files: { "Domain/Oud.cs": "public class Oud\n{\n    public string Tekst { get; }\n}\n" } }, (x) => {
    assignment(x, { skills: null, yes: null });
    x.write("Domain/Lid.cs", "public class Lid\n{\n    public string N { get; }\n}\n");
    for (const [file, from, to] of [["Domain/Lid.cs", "N", "Naam"], ["Domain/Oud.cs", "Tekst", "Titel"]]) {
      assert.equal(decision(edit(x, file, `string ${from} `, `string ${to} `)), "allow");
      x.write(file, fs.readFileSync(x.p.abs(file), "utf8").replace(`string ${from} `, `string ${to} `));
    }
    x.prompt("af: het lid #ood.exceptions");
    assert.deepEqual(x.last("task").uses.filter((u) => u.by === "code").map((u) => u.skill), ["ood.klassen-properties"], "the line the learner typed, under its new name");
    // A rename of what was there already is nobody's new work.
    assert.equal(decision(edit(x, "Domain/Oud.cs", "string Titel ", "string Kop ")), "allow");
    x.write("Domain/Oud.cs", fs.readFileSync(x.p.abs("Domain/Oud.cs"), "utf8").replace("Titel", "Kop"));
    x.prompt("af: nog een keer het lid");
    assert.equal(x.of("task").length, 1);
  });
});

test("exercises with the names of the template are separate tasks", () => {
  run({}, (x) => {
    x.start();
    x.prompt("ik begin");
    const make = (dir, file, name) => { RED_GREEN(x, "Test1", dir)(() => x.write(`${dir}/${file}`, `class ${name} { }\n`)); };
    make("oefeningen/01-lijst", "a.cs", "A");
    x.check("oefeningen", { Test1: "Passed" });
    make("oefeningen/02-boek", "b.cs", "B");
    assert.deepEqual(x.of("task").map((e) => e.skill), ["cs.basis", "ood.klassen-properties"]);
  });
});

test("with the rule for graded work off, what Claude writes there still gets its row", () => {
  run({ levels: KLASSEN }, (x) => {
    assignment(x, { rules: { "graded.no-write": { graded: false }, "graded.delegate": { graded: false } } });
    assert.equal(decision(write(x)), "allow");
    assert.equal(decision(write(x, "ai-verantwoording/logboek.md", "x")), "deny", "the log stays the hooks' alone");
    x.answer("Klaar.");
    assert.match(log(x), /door Claude geschreven[^|]*`Domain\/User\.cs`/);
  });
});

test("a task counts once: corrected help, a second report without a change, a pull, and a run of the folder above", () => {
  const uses = [{ skill: "ood.overerving", rung: 0, by: "code", level: "L3" }];
  const events = ["a", "b", "c"].flatMap((t, i) => [task(t, "test.unit-tests", 0, { at: ago((3 - i) * 1440), uses, work: i ? "pbi:w/1" : "exercises" }), explained(t, "test.unit-tests", { at: ago((3 - i) * 1440 - 1), skills: ["ood.overerving"] })]);
  run({ events }, (x) => {
    assert.match(x.p.cli("skill.mjs", ["status"]).stdout, /↑ ood\.overerving/);
    for (const t of ["a", "b", "c"]) x.p.cli("skill.mjs", ["correct", t, "trede", "5", "Claude gaf de uitwerking"]);
    assert.doesNotMatch(x.p.cli("skill.mjs", ["status"]).stdout, /↑ ood\.overerving/, "nobody knows what the extra help was about");
  });
  run({ levels: KLASSEN }, (x) => {
    assignment(x, { skills: null });
    x.write("Domain/User.cs", USER);
    for (const what of ["eerste stuk van Gebruikers", "tweede stuk van Gebruikers", "controle bij Gebruikers"]) x.prompt(`af: ${what}`);
    assert.equal(x.of("task").length, 1, "one change, one task");
  });
  run({}, (x) => {
    x.start();
    x.prompt("werk: 4127 Rollen");
    x.answer('[onderdeel "Rollenbeheer" #ood.overerving "Domain/**"]');
    x.prompt("ja, klopt");
    x.write("Domain/Rol.cs", "public abstract class Rol { }\n");
    x.prompt("af: begin van Rollenbeheer");
    x.write("Domain/Admin.cs", "public class Admin : Rol { }\n");
    fs.mkdirSync(x.p.abs(".git/logs"), { recursive: true });
    fs.writeFileSync(x.p.abs(".git/HEAD"), "ref: refs/heads/main\n");
    fs.writeFileSync(x.p.abs(".git/logs/HEAD"), `${"a".repeat(40)} ${"b".repeat(40)} I <a@b.nl> ${Math.floor(Date.now() / 1000)} +0100\tpull: Fast-forward\n`);
    x.prompt("af: Rollenbeheer");
    assert.equal(x.of("task").length, 2, "after a pull nobody knows what is new, so the report counts");
  });
  run({ files: { "Domain.Test/T.cs": "" } }, (x) => {
    x.start();
    x.prompt("ik ga verder");
    RED_GREEN(x, "A")(() => x.write("Domain/R.cs", "public class R { }\n"));
    x.check(".", { A: "Passed" });
    assert.equal(x.of("task").length, 1, "the same test in a run of the whole project");
    x.check(".", { A: "Passed", B: "Failed" });
    x.write("Domain/S.cs", "public class S { }\n");
    x.check("Domain.Test", { A: "Passed", B: "Passed" });
    x.check(".", { A: "Passed", B: "Passed" });
    assert.equal(x.of("task").length, 2, "red in one run and green in the other is one task");
  });
});

test("a PBI by its number, with a title in lower case, is the PBI of the branch", async () => {
  const { parseWork } = await import("../core/work.mjs");
  const key = (s) => parseWork(s).key.replace(/:.*\//, ":");
  assert.equal(key("4127 reservering annuleren"), key("PBI 4127"));
  assert.deepEqual([key("12 vragen over lijsten"), key("2027 plannen"), key("2027")], ["own:12-vragen-over-lijsten", "own:2027-plannen", "pbi:2027"]);
});

// ---------- What leaves the computer, and damaged files ----------
test("a task of a PBI that was taken back, and the reasons typed there, stay home", () => {
  run({}, (x) => {
    x.start();
    x.prompt("werk: 4127 Geheim portaal");
    x.prompt("af: geheime foutafhandeling #ood.exceptions");
    const { tid } = x.last("task");
    x.prompt("Het geheime scherm werkt omdat de klant pas na het inloggen een nummer krijgt, en anders ziet iemand anders het.");
    x.answer(`Goed. [uitleg-ok ${tid}]`);
    x.p.cli("skill.mjs", ["correct", tid, "schrap", "geheim dubbel"]);
    x.p.cli("skill.mjs", ["override", "ood.exceptions", "5", "geheime klant wacht"]);
    x.p.cli("skill.mjs", ["set", "ood.exceptions", "L1", "geheim scherm was te moeilijk"]);
    const json = exported(x);
    assert.equal(json.tasks.length, 1);
    assert.doesNotMatch(JSON.stringify(json), /gehei/i);
  });
});

test("half a line in the log, or a damaged work file, hides nothing and stops nothing", () => {
  const events = ["a", "b", "c", "d"].flatMap((t) => [task(t, "test.unit-tests", 1), explained(t, "test.unit-tests")]);
  run({ events }, (x) => {
    fs.appendFileSync(path.join(x.p.state, "events.jsonl"), '{"at":"2026');
    assert.match(x.p.cli("skill.mjs", ["status"]).stdout, /taken 4\/5/);
    x.prompt("af: de lijst #cs.basis");
    assert.match(fs.readFileSync(path.join(x.p.state, "events.jsonl"), "utf8"), /^\{"at":"2026\n\{.*"skill":"cs\.basis"/ms, "the next event starts on a line of its own");
    fs.writeFileSync(path.join(x.p.state, "work.json"), '{"items":[null,{"key":"pbi:x/1"}],"current":3}');
    assert.deepEqual([x.prompt("ik zit vast, hint?").code, x.start().code], [0, 0]);
  });
});

// ---------- An assignment as it really is: every class in one folder, every test in one file, tasks named after a behaviour ----------
const FLAT = { "Lib/Domain/Boek.cs": "public class Boek\n{\n}\n", "Lib/Domain/Lid.cs": "public class Lid\n{\n}\n", "Lib/Domain/Student.cs": "public class Student : Lid\n{\n}\n",
  "Lib/Tests/UnitTest1.cs": "using NUnit.Framework;\npublic class Tests\n{\n}\n" };
const FLAT_PARTS = '[onderdeel "R1 uitlenen" #ood.exceptions #ood.klassen-properties "Lib/Domain/Boek.cs"]\n[onderdeel "Soorten leden" #ood.overerving "Lib/Domain/{Lid,Student}.cs"]\n[onderdeel "Testplan" #test.unit-tests "Lib/Tests/**"]';
const flat = (fn, { part = FLAT_PARTS, yes = "ja, klopt" } = {}) => run({ files: FLAT }, (x) => { assignment(x, { skills: null, part, yes }); fn(x); });
const add = (x, file, line) => x.write(file, fs.readFileSync(x.p.abs(file), "utf8").replace(/\}\n$/, `    ${line}\n}\n`));
const THROW = 'public void LeenUit(int dagen) { if (dagen > 21) throw new ArgumentException("te lang"); }';
const TESTS = "[Test] public void TeLang_WordtGeweigerd() { Assert.That(1, Is.EqualTo(1)); }";

test("braces in the files of a part are written out, and hold for the guard", () => {
  run({ files: FLAT, levels: { "ood.overerving": { level: "L4", ...EARNED } } }, (x) => {
    assignment(x, { skills: ["ood.overerving"], part: FLAT_PARTS });
    assert.deepEqual(x.work().items[0].parts.map((p) => p.files), [["Lib/Domain/Boek.cs"], ["Lib/Domain/Lid.cs", "Lib/Domain/Student.cs"], ["Lib/Tests/**"]]);
    assert.deepEqual(["Lid", "Student", "Boek"].map((n) => decision(write(x, `Lib/Domain/${n}.cs`, "public class X : Lid\n{\n}\n"))), ["allow", "allow", "deny"]);
  });
});

test("'af: <behaviour>': the part of the changed file and the skill in the new code, without a question", () => {
  flat((x) => {
    add(x, "Lib/Domain/Boek.cs", THROW);
    const r = x.prompt("af: te lang lenen weigeren");
    assert.deepEqual([x.last("task").skill, x.last("task").part, x.of("af-asked").length], ["ood.exceptions", "R1 uitlenen", 0]);
    assert.match(x.ctx(r), /de student bevestigde eerder waar Lib\/Domain\/Boek\.cs bij hoort \(onderdeel "R1 uitlenen"\)\. Zeg in je antwoord kort dat de taak voor ood\.exceptions telt/);
    assert.notEqual(x.work().items[0].parts[0].state, "done", "a piece of the part, not the part");
    // Not right? The learner says so, and the first task lapses.
    x.prompt("af: te lang lenen weigeren #ood.klassen-properties");
    assert.deepEqual([x.last("task").skill, x.of("task-lapsed").length], ["ood.klassen-properties", 1]);
  });
  // The second skill of the part, when only that one is in the new lines.
  flat((x) => { add(x, "Lib/Domain/Boek.cs", "public string Titel { get; }"); x.prompt("af: de titel staat vast"); assert.equal(x.last("task").skill, "ood.klassen-properties"); });
});

test("'af: <behaviour>' with a new test and new code: the part of the code, and the test is in the task too", () => {
  flat((x) => {
    add(x, "Lib/Tests/UnitTest1.cs", TESTS); add(x, "Lib/Domain/Boek.cs", THROW);
    x.prompt("af: te lang lenen weigeren");
    assert.deepEqual([x.last("task").skill, x.last("task").part, x.last("task").uses.map((u) => u.skill)], ["ood.exceptions", "R1 uitlenen", ["test.unit-tests"]]);
  });
  // Only a test is new: then it is the part of the tests.
  flat((x) => { add(x, "Lib/Tests/UnitTest1.cs", TESTS); x.prompt("af: de grens van 21 dagen"); assert.deepEqual([x.last("task").skill, x.last("task").part], ["test.unit-tests", "Testplan"]); });
});

test("'af: <behaviour>' with a word of a skill: no question when the part of the changed file has that skill", () => {
  const part = FLAT_PARTS.replace("#ood.klassen-properties", "#cs.basis");
  flat((x) => {
    add(x, "Lib/Domain/Boek.cs", THROW); add(x, "Lib/Domain/Lid.cs", "public int Dagen() { return 21; }");
    x.prompt("af: de tijd van het lenen");
    assert.deepEqual([x.last("task").skill, x.last("task").part, x.of("af-asked").length], ["cs.basis.datum-tijd", "R1 uitlenen", 0]);
  }, { part });
  flat((x) => {
    add(x, "Lib/Domain/Boek.cs", THROW);
    assert.match(x.msg(x.prompt("af: de tijd van het lenen")), /loggen als taak van cs\.basis\.datum-tijd/, "no part has it");
    assert.equal(x.of("task").length, 0);
  });
});

test("'af: <behaviour>' asks when the harness has to guess: two parts changed, or no parts yet", () => {
  flat((x) => {
    add(x, "Lib/Domain/Boek.cs", THROW); add(x, "Lib/Domain/Lid.cs", "public virtual int Dagen() { return 21; }");
    assert.match(x.msg(x.prompt("af: te lang lenen weigeren")), /loggen als taak van ood\.exceptions/);
    assert.equal(x.of("task").length, 0);
    x.prompt("ja");
    assert.equal(x.last("task").skill, "ood.exceptions");
  });
  flat((x) => {
    add(x, "Lib/Domain/Boek.cs", THROW);
    assert.match(x.msg(x.prompt("af: te lang lenen weigeren")), /loggen als taak van ood\.exceptions/, "from the new code, where no folder has a skill");
  }, { part: "Waar werk je vandaag aan?", yes: null });
  // The part the learner named a moment ago decides between two.
  flat((x) => {
    x.prompt("ik ga verder met Soorten leden");
    add(x, "Lib/Domain/Boek.cs", THROW); add(x, "Lib/Domain/Lid.cs", "public virtual int Dagen() { return 21; }");
    x.prompt("af: dagen per soort");
    assert.deepEqual([x.last("task").skill, x.last("task").part], ["ood.overerving", "Soorten leden"]);
  });
});

test("the code of a requirement names the part: 'R1: ...' for 'R1 uitlenen'", async () => {
  flat((x) => {
    add(x, "Lib/Domain/Lid.cs", "public virtual int Dagen() { return 21; }"); add(x, "Lib/Domain/Boek.cs", THROW);
    x.prompt("af: R1: te lang lenen weigeren");
    assert.deepEqual([x.last("task").skill, x.last("task").part, x.work().items[0].parts[0].state], ["ood.exceptions", "R1 uitlenen", "open"]);
    x.prompt("De exception is nodig omdat de aanroeper anders niet merkt dat het boek te lang weg is, en dan klopt de lijst niet.");
    x.answer(`Goed. [uitleg-ok ${x.last("task").tid}]`);
    x.prompt("af: R1");
    assert.equal(x.work().items[0].parts[0].state, "done");
  });
  const { partByName, isWholePart } = await import("../core/work.mjs");
  const item = { parts: ["Eigen exceptions R1-R4", "R5 schoonmaken", "US 12 inloggen", "Fase 2 rapport"].map((name) => ({ name, skills: [], files: [], state: "open" })) };
  const by = (text) => { const p = partByName(item, text, { short: true }); return p && `${p.name}${isWholePart(p, text) ? "!" : ""}`; };
  for (const [text, name] of [["R2 en R3: eigen melding", "Eigen exceptions R1-R4"], ["R1 t/m R4", "Eigen exceptions R1-R4!"], ["R5: op 15 minuten", "R5 schoonmaken"], ["R5 - 15 minuten", "R5 schoonmaken"], ["r5.", "R5 schoonmaken!"], ["US12: de knop", "US 12 inloggen"],
    ["R4 en R5", null], ["R55: iets", null], ["minuut 5", null], ["CS0103 in mijn code", null]]) assert.equal(by(text), name, text);
});

test("a division the learner confirmed is shown again, but not asked again", () => {
  flat((x) => {
    x.prompt("laat de onderdelen nog eens zien");
    const m = x.msg(x.answer(FLAT_PARTS));
    assert.match(m, /jij bouwt: R1 uitlenen/); assert.doesNotMatch(m, /Klopt dit\?/);
    x.prompt("dank je");
    // A change is asked.
    assert.match(x.msg(x.answer('[onderdeel "Testplan" #test.unit-tests "Lib/Tests/**, Lib/Plan/**"]')), /Klopt dit\?/);
  });
});
