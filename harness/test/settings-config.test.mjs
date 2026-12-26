// The settings page of 23 Dec 2026, in the harness: the rule catalog (core/ruleset.mjs), the JSON Schema and the
// copies for the page, the rules per mode in the hooks (core/config.mjs), `skill.mjs sync` and the installer.
// Without a synced config every rule has its default: the behaviour of before (the other tests check that).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { HARNESS, HOOKS, makeProject, fakeSkills, decision, run } from "./helpers.mjs";
import * as R from "../core/ruleset.mjs";
import { copies, sameText } from "../settings-copy.mjs";

const MIN = 60000;
const SID = "instellingen-sessie";
const slash = (p) => p.split(path.sep).join("/");
const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `leerharnas-${name}-`));
const rm = (...dirs) => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
const ctxOf = (r) => r.json?.hookSpecificOutput?.additionalContext ?? "";
const reasonOf = (r) => r.json?.hookSpecificOutput?.permissionDecisionReason ?? "";

// A project with a synced config (the cache in state/), written directly.
function withConfig(rules, opts = {}) {
  const p = makeProject(opts);
  fs.writeFileSync(path.join(p.state, "config.json"), JSON.stringify({ schemaVersion: 1, rules }, null, 2));
  return p;
}
const write = (p, rel, content = "class X {}") => p.hook("guard.mjs", { tool_name: "Write", tool_input: { file_path: path.isAbsolute(rel) ? rel : p.abs(rel), content }, cwd: p.root });
const bash = (p, command, cwd = p.root) => p.hook("guard.mjs", { tool_name: "Bash", tool_input: { command }, cwd });

// A project plus a repo of graded work outside it (absolute path), optionally with a synced config.
function graded(rules = null, { inProject = false, sessions = {} } = {}) {
  const repo = tmp("repo");
  fs.mkdirSync(path.join(repo, "Domain"), { recursive: true });
  fs.writeFileSync(path.join(repo, "Domain", "Bank.cs"), "class Bank {}\n");
  const p = rules ? withConfig(rules, { sessions }) : makeProject({ sessions });
  const data = p.skills();
  data.settings.graded = { paths: [slash(inProject ? p.root : repo)], aiLevel: 1, maxRung: 4 };
  fs.writeFileSync(path.join(p.learn, "skills.json"), JSON.stringify(data, null, 2));
  return { p, repo, log: path.join(inProject ? p.root : repo, "ai-verantwoording"), done: () => { p.cleanup(); rm(repo); } };
}

// ---------- The catalog ----------
test("catalog: ids, groups, modes, defaults and both languages are complete", () => {
  const ids = R.RULES.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, "unique ids");
  const groups = new Set(R.GROUPS.map((g) => g.id));
  for (const r of R.RULES) {
    assert.match(r.id, R.ID_RE, r.id);
    assert.ok(groups.has(r.group), `${r.id}: group`);
    assert.ok(R.ENFORCERS.includes(r.enforcedBy), `${r.id}: enforcedBy`);
    assert.ok(["mode", "session"].includes(r.scope), `${r.id}: scope`);
    const allowed = r.scope === "session" ? R.SESSION_MODES : R.MODES;
    assert.ok(r.modes.length > 0 && r.modes.every((m) => allowed.includes(m)), `${r.id}: modes`);
    assert.deepEqual(Object.keys(r.defaults).sort(), [...r.modes].sort(), `${r.id}: a default for every mode`);
    for (const l of ["nl", "en"]) {
      assert.ok(r.title[l]?.length > 5 && r.text[l]?.length > 20, `${r.id}: ${l} text`);
      assert.doesNotMatch(r.title[l] + r.text[l], /[<>]/, `${r.id}: no markup`);
    }
    if (r.locked) assert.ok(r.modes.every((m) => r.defaults[m] === true), `${r.id}: a locked rule is on`);
  }
  for (const m of [...R.MODES, ...R.SESSION_MODES]) for (const l of ["nl", "en"]) assert.ok(R.MODE_LABELS[l][m], `${l} ${m}`);
});

test("catalog: the defaults are the behaviour from before the settings page", () => {
  const d = R.defaults();
  const protectedLevels = { L0: false, L1: true, L2: true, L3: true, L4: false, placement: true };
  assert.deepEqual(d["guard.write-code"], protectedLevels);
  assert.deepEqual(d["guard.build"], protectedLevels);
  // Off by default: the stricter ladder, the two opt-in instructions, and Delegate of graded work (it also needs the
  // teacher's approval; decisions of 24 Dec 2026).
  const off = new Set(["ladder.no-solution", "text.quiet-check-output", "text.debug-first", "graded.delegate", "graded.delegate-l3"]);
  for (const r of R.RULES) {
    if (r.id.startsWith("guard.write-code") || r.id === "guard.build") continue;
    for (const m of r.modes) assert.equal(d[r.id][m], !off.has(r.id), `${r.id} ${m}`);
  }
  assert.ok(R.ruleById("graded.ai-log").locked);
});

test("validateConfig: errors, warnings, and only known rules and modes in the result", () => {
  assert.equal(R.validateConfig(null).ok, false);
  assert.equal(R.validateConfig([]).ok, false);
  assert.deepEqual(R.validateConfig({ schemaVersion: 2, rules: {} }).errors.map((e) => e.code), ["schema-newer"]);
  assert.deepEqual(R.validateConfig({ schemaVersion: "1", rules: {} }).errors.map((e) => e.code), ["schema-version"]);
  assert.deepEqual(R.validateConfig({ schemaVersion: 1 }).errors.map((e) => e.code), ["no-rules"]);
  assert.deepEqual(R.validateConfig({ schemaVersion: 1, rules: { "guard.build": { L2: "nee" } } }).errors.map((e) => e.code), ["not-boolean"]);
  assert.deepEqual(R.validateConfig({ schemaVersion: 1, rules: { "Guard Build": {} } }).errors.map((e) => e.code), ["bad-id"]);
  assert.deepEqual(R.validateConfig({ schemaVersion: 1, rules: { "guard.build": true } }).errors.map((e) => e.code), ["bad-modes"]);
  const v = R.validateConfig({
    schemaVersion: 1, extra: 1,
    rules: { "guard.build": { L2: false, L9: true }, "future.rule": { L2: true }, "graded.ai-log": { graded: false } },
  });
  assert.equal(v.ok, true);
  assert.deepEqual(v.rules, { "guard.build": { L2: false } });
  assert.deepEqual(v.warnings.map((w) => w.code).sort(), ["locked", "unknown-field", "unknown-mode", "unknown-rule"]);
});

test("effective, isOn, diff, deviations and the hash", () => {
  const m = R.effective({ "guard.build": { L2: false }, "ladder.no-solution": { L2: true }, "graded.ai-log": { graded: false } });
  assert.equal(R.isOn(m, "guard.build", "L2"), false);
  assert.equal(R.isOn(m, "guard.build", "L3"), true);
  assert.equal(R.isOn(m, "graded.ai-log", "graded"), true, "a locked rule stays on");
  assert.equal(R.isOn(m, "guard.l1-todo", "L2"), false, "a mode the rule does not have is not on");
  assert.throws(() => R.isOn(m, "no.such-rule", "L2"));
  assert.deepEqual(R.diff(R.defaults(), m), [
    { rule: "guard.build", mode: "L2", from: true, to: false },
    { rule: "ladder.no-solution", mode: "L2", from: false, to: true },
  ]);
  assert.deepEqual(R.deviations(m), [{ rule: "guard.build", on: [], off: ["L2"] }, { rule: "ladder.no-solution", on: ["L2"], off: [] }]);
  assert.equal(R.hashOf(R.defaults()), R.hashOf(R.effective({})));
  assert.notEqual(R.hashOf(m), R.hashOf(R.defaults()));
  assert.match(R.hashOf(m), /^[0-9a-f]{8}$/);
});

test("configFile: every known rule and mode, a history of at most 50, and it passes the check", () => {
  const m = R.effective({ "session.diary": { practice: false } });
  let file = R.configFile(m, { now: "2026-12-23T10:00:00.000Z", changes: R.diff(R.defaults(), m) });
  assert.equal(R.validateConfig(file).ok, true);
  assert.equal(file.rules["session.diary"].practice, false);
  assert.deepEqual(Object.keys(file.rules), R.RULES.map((r) => r.id));
  assert.equal(file.history.length, 1);
  for (let i = 0; i < 60; i++) file = R.configFile(m, { previous: file, changes: [{ rule: "session.diary", mode: "practice", from: true, to: false }] });
  assert.equal(file.history.length, 50);
  assert.equal(R.configFile(m, { previous: file }).history.length, 49, "a save without changes adds nothing");
});

test("the section of the rules file: generated, idempotent, and the manifest can strip it", () => {
  const base = "# Regels\n\nTekst.\n";
  const m = R.effective({ "ladder.timer": { L2: false }, "text.debug-first": { L2: true } });
  const once = R.applySection(base, m, { lang: "nl", date: "2026-12-23" });
  assert.equal(R.applySection(once, m, { lang: "nl", date: "2026-12-23" }), once, "idempotent");
  assert.match(once, /<!-- leerharnas:settings:begin hash=[0-9a-f]{8} -->/);
  assert.match(once, /\*\*Uit\*\* bij L2 Begeleid: De vasttimer geeft de volgende trede vrij \(`ladder\.timer`\)\./);
  assert.match(once, /\*\*Aan\*\* bij L2 Begeleid: Eerst debuggen, dan een hint \(`text\.debug-first`\)\. Is een test rood/);
  assert.equal(R.sectionHash(once), R.hashOf(m));
  assert.equal(R.stripSection(once), base, "stripping gives the file back");
  const empty = R.applySection(base, R.defaults(), { lang: "en" });
  assert.doesNotMatch(empty, /## Your settings/, "no deviations: only the markers");
  assert.equal(R.stripSection(empty), base);
  assert.equal(R.stripSection(base), base, "a file without a section is left alone");
  const en = R.applySection(once, m, { lang: "en" });
  assert.match(en, /## Your settings \(settings page\)/);
  assert.equal((en.match(/leerharnas:settings:begin/g) ?? []).length, 1, "replaced, not added");
});

test("syncCommand and REPO_RE", () => {
  assert.equal(R.syncCommand("student/leerharnas-config"),
    'gh api repos/student/leerharnas-config/contents/config.json -H "Accept: application/vnd.github.raw+json" | node .claude/hooks/skill.mjs sync --from - --yes');
  assert.match(R.syncCommand("a/b", { host: "opencode", apply: false }), /\.opencode\/hooks\/skill\.mjs sync --from -$/);
  for (const ok of ["student/leerharnas-config", "a/b", "Org-1/repo.name_2"]) assert.match(ok, R.REPO_RE, ok);
  for (const bad of ["student", "/repo", "a/b/c", "a b/c", "-a/b", "a/b;rm", "a/" + "x".repeat(101)]) assert.doesNotMatch(bad, R.REPO_RE, bad);
});

test("the JSON Schema follows the catalog, and the copies for the page are up to date", () => {
  const s = R.schema();
  assert.equal(s.properties.schemaVersion.const, R.SCHEMA_VERSION);
  assert.deepEqual(Object.keys(s.properties.rules.properties), R.RULES.map((r) => r.id));
  for (const r of R.RULES) {
    const props = s.properties.rules.properties[r.id].properties;
    assert.deepEqual(Object.keys(props), r.modes, r.id);
    for (const m of r.modes) assert.equal(props[m].default, Boolean(r.defaults[m]), `${r.id} ${m}`);
  }
  assert.ok(new RegExp(s.properties.rules.propertyNames.pattern).test("guard.write-code"));
  for (const [file, content] of copies()) {
    assert.ok(sameText(fs.readFileSync(file, "utf8"), content), `${path.basename(file)} is out of date: run node harness/settings-copy.mjs`);
  }
});

// ---------- The guard ----------
test("guard.write-code: off at L2 lets a write through, on at L4 blocks it with its own advice", () => {
  const p = withConfig({ "guard.write-code": { L2: false, L4: true } });
  try {
    assert.equal(decision(write(p, "opdrachten/02-x/X.cs")), "allow");
    assert.equal(decision(write(p, "opdrachten/03-x/X.cs")), "deny", "L3 keeps its default");
    const r = write(p, "opdrachten/04-x/X.cs");
    assert.equal(decision(r), "deny");
    assert.match(reasonOf(r), /instellingenpagina aan voor L4/);
    assert.equal(decision(bash(p, "echo x > opdrachten/02-x/X.cs")), "allow", "also in the shell");
  } finally { p.cleanup(); }
});

test("guard.build: off at L2, the learner's build may run, a write stays blocked", () => {
  const files = { "opdrachten/02-x/X.cs": "class X {}" };
  const q = makeProject({ files });
  const p = withConfig({ "guard.build": { L2: false } }, { files });
  try {
    assert.equal(decision(bash(q, "dotnet build opdrachten/02-x")), "deny", "the default blocks it");
    assert.equal(decision(bash(p, "dotnet build opdrachten/02-x")), "allow");
    assert.equal(decision(bash(p, "dotnet test opdrachten/02-x")), "allow");
    assert.equal(decision(bash(p, "echo x > opdrachten/02-x/X.cs")), "deny");
    assert.equal(decision(write(p, "opdrachten/02-x/X.cs")), "deny");
  } finally { p.cleanup(); q.cleanup(); }
});

test("guard.l1-todo: off, a skeleton with TODO(human) at L1 is blocked, with the advice of L2", () => {
  const skeleton = "class X { void M() { // TODO(human) } }";
  const q = makeProject();
  const p = withConfig({ "guard.l1-todo": { L1: false } });
  try {
    assert.equal(decision(write(q, "opdrachten/01-x/X.cs", skeleton)), "allow");
    const r = write(p, "opdrachten/01-x/X.cs", skeleton);
    assert.equal(decision(r), "deny");
    assert.match(reasonOf(r), /Geef de volgende hint uit de hintladder/);
  } finally { p.cleanup(); q.cleanup(); }
});

test("graded.no-write off: Claude may write the work, never the AI-use log", () => {
  const g = graded({ "graded.no-write": { graded: false } });
  try {
    assert.equal(decision(write(g.p, path.join(g.repo, "Domain", "Bank.cs"))), "allow");
    assert.equal(decision(bash(g.p, `echo x > "${slash(g.repo)}/Domain/Bank.cs"`)), "allow");
    assert.equal(decision(write(g.p, path.join(g.log, "logboek.md"))), "deny");
    assert.equal(decision(bash(g.p, `echo "| x |" >> "${slash(g.log)}/logboek.md"`)), "deny");
  } finally { g.done(); }
  const d = graded();
  // New content (not a rename of class Bank, which the gray zone allows by default).
  try { assert.equal(decision(write(d.p, path.join(d.repo, "Domain", "Bank.cs"), "class Bank { void Pay() {} }")), "deny", "the default"); } finally { d.done(); }
});

test("graded.no-build off: building graded work is allowed; graded.tooling off: tooling is refused", () => {
  const d = graded();
  const b = graded({ "graded.no-build": { graded: false } });
  const t = graded({ "graded.tooling": { graded: false } });
  try {
    assert.equal(decision(bash(d.p, `dotnet build "${slash(d.repo)}"`)), "deny");
    assert.equal(decision(bash(b.p, `dotnet build "${slash(b.repo)}"`)), "allow");
    assert.equal(decision(bash(d.p, `mkdir "${slash(d.repo)}/Nieuw"`)), "allow");
    assert.ok(d.p.events().some((e) => e.type === "graded-tooling"));
    assert.equal(decision(bash(t.p, `mkdir "${slash(t.repo)}/Nieuw"`)), "deny");
  } finally { d.done(); b.done(); t.done(); }
});

test("the config repo: Claude does not write, clone or delete it, and does not show the token", () => {
  const p = makeProject({ skills: fakeSkills({ configRepo: "student/leerharnas-config" }) });
  const q = makeProject();
  try {
    for (const cmd of [
      "gh api -X PUT repos/student/leerharnas-config/contents/config.json -f message=x -f content=eA==",
      "gh api repos/student/leerharnas-config/contents/config.json --method=DELETE",
      "gh api repos/student/leerharnas-config/contents/config.json -F sha=abc",
      "gh repo delete student/leerharnas-config --yes",
      "gh repo clone student/leerharnas-config",
      "git clone https://github.com/student/leerharnas-config.git",
      "git push https://github.com/student/leerharnas-config.git main",
      "git -C ../elders push https://github.com/student/leerharnas-config.git HEAD:main",
      "git -c http.extraHeader=x remote add cfg git@github.com:student/leerharnas-config.git",
      "curl -X PUT https://api.github.com/repos/student/leerharnas-config/contents/config.json -d @x.json",
      "gh auth token",
      "gh auth status --show-token",
    ]) {
      const r = bash(p, cmd);
      assert.equal(decision(r), "deny", cmd);
      if (!/auth/.test(cmd)) assert.match(reasonOf(r), /student\/leerharnas-config/, cmd);
    }
    for (const cmd of [
      'gh api repos/student/leerharnas-config/contents/config.json -H "Accept: application/vnd.github.raw+json"',
      "gh repo view student/leerharnas-config",
      "gh api repos/student/ander-project/contents/x.json",
      "git -C ../elders log --oneline",
    ]) assert.equal(decision(bash(p, cmd)), "allow", cmd);
    assert.equal(decision(bash(q, "gh auth token")), "allow", "without a config repo there is nothing to protect");
    // The sync itself is the learner's: the guard refuses it like every command that changes the record.
    const sync = 'gh api repos/student/leerharnas-config/contents/config.json -H "Accept: application/vnd.github.raw+json" | node .claude/hooks/skill.mjs sync --from - --yes';
    assert.equal(decision(bash(p, sync)), "deny");
    assert.equal(decision(bash(q, "node .claude/hooks/skill.mjs sync")), "deny");
    assert.equal(decision(write(p, path.join(p.state, "config.json"), "{}")), "deny", "the cache is part of the record");
  } finally { p.cleanup(); q.cleanup(); }
});

test("a broken cache: the defaults hold, and the session start says so", () => {
  const p = makeProject();
  try {
    fs.writeFileSync(path.join(p.state, "config.json"), "{ kapot");
    assert.equal(decision(write(p, "opdrachten/02-x/X.cs")), "deny");
    assert.equal(decision(write(p, "opdrachten/04-x/X.cs")), "allow");
    const r = p.hook("session-start.mjs", { session_id: SID, source: "startup" });
    assert.match(ctxOf(r), /onleesbaar/);
    assert.match(r.json.systemMessage, /onleesbaar/);
  } finally { p.cleanup(); }
});

// ---------- The prompt hook ----------
const base = (extra = {}) => {
  const now = Date.now();
  return { startedAt: now - 10 * MIN, lastActiveAt: now - MIN, activeMs: 9 * MIN, activeSkill: "demo.l2", rung: 0, maxRung: 0, ...extra };
};
function promptProject(session, rules = null) {
  const p = rules ? withConfig(rules, { sessions: { [SID]: session } }) : makeProject({ sessions: { [SID]: session } });
  return { p, prompt: (text) => p.hook("prompt-gate.mjs", { session_id: SID, prompt: text, cwd: p.root }) };
}

test("ladder.gated off: a request for help makes every rung up to 4 available, marked by Claude", () => {
  const { p, prompt } = promptProject(base(), { "ladder.gated": { L2: false } });
  try {
    const r = prompt("ik zit vast, hint?");
    assert.equal(p.session(SID).rung, 4);
    assert.equal(p.session(SID).unlocked, undefined, "a ceiling, not proof of help");
    assert.match(ctxOf(r), /ladder stap voor stap uit/);
    assert.match(ctxOf(r), /\[trede N\]/);
    assert.match(ctxOf(prompt("nog een hint?")), /ladder stap voor stap uit/, "also at the ceiling");
  } finally { p.cleanup(); }
});

test("ladder.timer off: time no longer unlocks a rung, and the hold message says why", () => {
  const session = base({ lastActiveAt: Date.now() - MIN, activeMs: 13 * MIN, rung: 1, maxRung: 1, lastRungAt: Date.now() - 2 * MIN, lastRungActive: MIN, taskStartedActive: 0 });
  const d = promptProject(session);
  const { p, prompt } = promptProject(session, { "ladder.timer": { L2: false } });
  try {
    d.prompt("ik zit vast, hint?");
    assert.equal(d.p.session(SID).rung, 2, "the default: the timer unlocks");
    const r = prompt("ik zit vast, hint?");
    assert.equal(p.session(SID).rung, 1);
    assert.match(ctxOf(r), /vasttimer uit/);
  } finally { p.cleanup(); d.p.cleanup(); }
});

test("ladder.no-solution on: no rung 5, also when the learner asks for the solution", () => {
  const session = base({ rung: 4, maxRung: 4, lastRungAt: Date.now() - MIN, lastRungActive: 8 * MIN });
  const d = promptProject(session);
  const { p, prompt } = promptProject(session, { "ladder.no-solution": { L2: true } });
  try {
    d.prompt("geef me de oplossing");
    assert.equal(d.p.session(SID).rung, 5, "the default: rung 5 after rung 4");
    const r = prompt("geef me de oplossing");
    assert.equal(p.session(SID).rung, 4);
    assert.match(ctxOf(r), /zette uitwerkingen uit/);
  } finally { p.cleanup(); d.p.cleanup(); }
});

test("session.hour-nudge off: no suggestion to wrap up after an hour", () => {
  const session = base({ startedAt: Date.now() - 70 * MIN, activeMs: 61 * MIN });
  const d = promptProject(session);
  const { p, prompt } = promptProject(session, { "session.hour-nudge": { practice: false } });
  try {
    assert.match(ctxOf(d.prompt("hoe werkt een lijst?")), /een uur/);
    assert.doesNotMatch(ctxOf(prompt("hoe werkt een lijst?")), /een uur/);
  } finally { p.cleanup(); d.p.cleanup(); }
});

test("an instruction switched on for L2 reaches Claude at L2 only", () => {
  const rules = { "text.debug-first": { L2: true }, "text.review-offer": { L2: false } };
  const a = promptProject(base(), rules);
  const b = promptProject(base({ activeSkill: "demo.l3" }), rules);
  try {
    const ctx = ctxOf(a.prompt("waarom is mijn test rood?"));
    assert.match(ctx, /Instellingenpagina, instructies voor L2 Begeleid/);
    assert.match(ctx, /\+ Eerst debuggen, dan een hint: .*debugger/);
    assert.match(ctx, /- Na een taak een korte review aanbieden/);
    assert.doesNotMatch(ctxOf(b.prompt("waarom is mijn test rood?")), /Instellingenpagina, instructies/);
  } finally { a.p.cleanup(); b.p.cleanup(); }
});

test("graded.ladder off: in graded work the level decides, under the ceiling", () => {
  const session = base({ activeSkill: "demo.l3", graded: true });
  const g = graded({ "graded.ladder": { graded: false } }, { inProject: true, sessions: { [SID]: session } });
  try {
    const ctx = ctxOf(g.p.hook("prompt-gate.mjs", { session_id: SID, prompt: "hint?", cwd: g.p.root }));
    assert.match(ctx, /help zoals bij L3, maar nooit boven trede 4/);
  } finally { g.done(); }
});

test("session.diary off: the end of the session offers the diary, and the Stop hook does not block", () => {
  const rules = { "session.diary": { practice: false } };
  const { p, prompt } = promptProject(base(), rules);
  try {
    assert.match(ctxOf(prompt("klaar voor vandaag")), /Het dagboek is optioneel/);
    assert.equal(p.session(SID).endRequested, true);
    const r = p.hook("reflect-gate.mjs", { session_id: SID, transcript_path: "" });
    assert.notEqual(r.json?.decision, "block");
    assert.ok(p.events().some((e) => e.type === "diary-optional"));
  } finally { p.cleanup(); }
  const q = makeProject({ sessions: { s1: { startedAt: Date.now(), endRequested: true } } });
  try {
    assert.equal(q.hook("reflect-gate.mjs", { session_id: "s1", transcript_path: "" }).json?.decision, "block", "the default");
  } finally { q.cleanup(); }
});

// ---------- Session start ----------
test("session start: the changed rules in the context, and the rules file gets its section", () => {
  const p = withConfig({ "ladder.timer": { L2: false } }, { files: { ".claude/leerharnas.md": "# Regels\n" } });
  try {
    const r = p.hook("session-start.mjs", { session_id: SID, source: "startup" });
    assert.match(ctxOf(r), /Instellingenpagina: regelinstellingen die afwijken van de standaard \(1\)/);
    assert.match(ctxOf(r), /\*\*Uit\*\* bij L2 Begeleid: De vasttimer/);
    assert.match(r.json.systemMessage, /Instellingenpagina: regelinstellingen die afwijken van de standaard: 1 /);
    const rules = fs.readFileSync(p.abs(".claude/leerharnas.md"), "utf8");
    assert.match(rules, /^# Regels\n/);
    assert.match(rules, /<!-- leerharnas:settings:begin hash=[0-9a-f]{8} -->/);
    assert.match(rules, /`ladder\.timer`/);
  } finally { p.cleanup(); }
});

// ---------- skill.mjs sync and setting configRepo ----------
function configFile(rules, extra = {}) {
  const dir = tmp("cfg");
  const file = path.join(dir, "config.json");
  fs.writeFileSync(file, typeof rules === "string" ? rules : JSON.stringify({ schemaVersion: 1, rules, ...extra }, null, 2));
  return { file, done: () => rm(dir) };
}

test("setting configRepo: owner/name or a GitHub URL, off, and not in the events", () => {
  const p = makeProject();
  try {
    let r = p.cli("skill.mjs", ["setting", "configRepo", "https://github.com/student/leerharnas-config.git"]);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(p.skills().settings.configRepo, "student/leerharnas-config");
    assert.match(r.stdout, /gh api repos\/student\/leerharnas-config\/contents\/config\.json/);
    assert.equal(p.events().at(-1).value, "set");
    assert.doesNotMatch(JSON.stringify(p.events()), /student/, "a repo name holds a user name");
    assert.equal(p.cli("skill.mjs", ["setting", "configRepo", "geen repo"]).code, 1);
    assert.equal(p.cli("skill.mjs", ["setting", "configRepo", "a/b;rm -rf"]).code, 1);
    r = p.cli("skill.mjs", ["setting", "configRepo", "off"]);
    assert.equal(p.skills().settings.configRepo, null);
  } finally { p.cleanup(); }
});

test("sync without --from: the state now and how to fetch new settings", () => {
  const p = makeProject();
  try {
    let r = p.cli("skill.mjs", ["sync"]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /Nog geen instellingen overgenomen/);
    assert.match(r.stdout, /Nog geen instellingenrepo gekoppeld/);
    p.cli("skill.mjs", ["setting", "configRepo", "student/leerharnas-config"]);
    r = p.cli("skill.mjs", ["sync"]);
    assert.match(r.stdout, /gh api repos\/student\/leerharnas-config\/contents\/config\.json -H "Accept: application\/vnd\.github\.raw\+json" \| node \.claude\/hooks\/skill\.mjs sync --from - --yes/);
    assert.equal(p.cli("skill.mjs", ["sync", "--force"]).code, 1, "an unknown option");
    assert.equal(p.cli("skill.mjs", ["sync", "--from"]).code, 1);
  } finally { p.cleanup(); }
});

test("sync --from: a dry run first, --yes takes it over (cache, event, rules file), a second run changes nothing", () => {
  const p = makeProject({ files: { ".claude/leerharnas.md": "# Regels\n" } });
  const c = configFile({ "ladder.timer": { L2: false }, "guard.build": { L3: true } });
  try {
    let r = p.cli("skill.mjs", ["sync", "--from", c.file]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /Wijzigingen ten opzichte van de huidige instellingen \(1\)/);
    assert.match(r.stdout, /L2 Begeleid: De vasttimer geeft de volgende trede vrij \(ladder\.timer\): aan → uit/);
    assert.match(r.stdout, /--yes/);
    assert.equal(fs.existsSync(path.join(p.state, "config.json")), false, "a dry run writes nothing");
    r = p.cli("skill.mjs", ["sync", "--from", c.file, "--yes"]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /Overgenomen/);
    assert.match(r.stdout, /Regelbestand bijgewerkt: \.claude\/leerharnas\.md/);
    const cache = JSON.parse(fs.readFileSync(path.join(p.state, "config.json"), "utf8"));
    assert.equal(cache.rules["ladder.timer"].L2, false);
    assert.equal(cache.source, "file");
    const ev = p.events().filter((e) => e.type === "config-sync");
    assert.equal(ev.length, 1);
    assert.deepEqual(ev[0].changes, [{ rule: "ladder.timer", mode: "L2", from: true, to: false }]);
    assert.match(fs.readFileSync(p.abs(".claude/leerharnas.md"), "utf8"), /`ladder\.timer`/);
    r = p.cli("skill.mjs", ["sync", "--from", c.file, "--yes"]);
    assert.match(r.stdout, /Geen wijzigingen/);
    assert.equal(p.events().filter((e) => e.type === "config-sync").length, 1);
    r = p.cli("skill.mjs", ["sync"]);
    assert.match(r.stdout, /overgenomen op \d{4}-\d{2}-\d{2}/);
    assert.match(r.stdout, /De vasttimer geeft de volgende trede vrij \(ladder\.timer\): uit bij L2 Begeleid/);
    assert.match(p.cli("skill.mjs", ["status"]).stdout, /Instellingenpagina: regelinstellingen die afwijken van de standaard: 1 /);
  } finally { p.cleanup(); c.done(); }
});

test("sync: a change of the rules of graded work becomes a row in the AI-use log", () => {
  const g = graded();
  const c = configFile({ "graded.no-build": { graded: false } });
  try {
    const r = g.p.cli("skill.mjs", ["sync", "--from", c.file, "--yes"]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /AI-logboek/);
    const log = fs.readFileSync(path.join(g.log, "logboek.md"), "utf8");
    assert.match(log, /\| instellingenpagina \| - \| - \| regel gewijzigd \(skill\.mjs sync\): Beoordeeld werk: Claude bouwt en test beoordeeld werk niet \(graded\.no-build\): aan → uit \|  \|/);
  } finally { g.done(); c.done(); }
});

test("sync: bad input is refused, unknown and locked rules are skipped with a warning", () => {
  const p = makeProject();
  const bad = configFile("{ geen json");
  const newer = configFile({}, { schemaVersion: 3 });
  const odd = configFile({ "future.rule": { L2: true }, "graded.ai-log": { graded: false }, "session.diary": { practice: false } });
  try {
    let r = p.cli("skill.mjs", ["sync", "--from", bad.file, "--yes"]);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /Niet overgenomen: Het bestand is geen geldige JSON/);
    r = p.cli("skill.mjs", ["sync", "--from", newer.file, "--yes"]);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /nieuwere instellingenpagina/);
    assert.equal(fs.existsSync(path.join(p.state, "config.json")), false);
    assert.equal(p.cli("skill.mjs", ["sync", "--from", path.join(p.root, "bestaat-niet.json")]).code, 1);
    r = p.cli("skill.mjs", ["sync", "--from", odd.file, "--yes"]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /Let op: future\.rule is een regel die deze versie van de harnas niet kent/);
    assert.match(r.stdout, /Let op: graded\.ai-log staat altijd aan/);
    const cache = JSON.parse(fs.readFileSync(path.join(p.state, "config.json"), "utf8"));
    assert.equal(cache.rules["graded.ai-log"].graded, true);
    assert.equal(cache.rules["session.diary"].practice, false);
    assert.equal(cache.rules["future.rule"], undefined);
  } finally { p.cleanup(); bad.done(); newer.done(); odd.done(); }
});

test("sync --from -: reads stdin, also the base64 answer of the contents API", () => {
  const p = makeProject();
  const cli = (input) => run(path.join(HOOKS, "skill.mjs"), ["sync", "--from", "-", "--yes"], { input, env: p.env, cwd: p.root });
  try {
    let r = cli(JSON.stringify({ schemaVersion: 1, rules: { "session.hour-nudge": { practice: false } } }));
    assert.equal(r.code, 0, r.stderr);
    assert.equal(JSON.parse(fs.readFileSync(path.join(p.state, "config.json"), "utf8")).source, "stdin");
    const body = JSON.stringify({ schemaVersion: 1, rules: { "session.hour-nudge": { practice: true } } });
    r = cli(JSON.stringify({ name: "config.json", encoding: "base64", content: Buffer.from(body).toString("base64").replace(/(.{60})/g, "$1\n") }));
    assert.equal(r.code, 0, r.stderr);
    assert.equal(JSON.parse(fs.readFileSync(path.join(p.state, "config.json"), "utf8")).rules["session.hour-nudge"].practice, true);
    assert.equal(cli("").code, 1, "empty stdin");
  } finally { p.cleanup(); }
});

// ---------- The static deny rules (opencode adapter) follow the config ----------
const rp = makeProject();
process.env.LEERHARNAS_ROOT = rp.root;
process.env.LEERHARNAS_DATA = rp.learn;
const { staticDenyRules } = await import("../core/rules.mjs");
after(() => rp.cleanup());

test("static deny rules: a level the learner protects or frees, and graded work without no-write", () => {
  const cfg = path.join(rp.state, "config.json");
  const skills = (r) => [...new Set(r.rules.filter((x) => x.why === "skill").map((x) => x.skill))].sort();
  const before = staticDenyRules(rp.skills());
  assert.deepEqual(skills(before), ["demo.l2", "demo.l3"]);
  fs.writeFileSync(cfg, JSON.stringify({ schemaVersion: 1, rules: { "guard.write-code": { L2: false, L4: true } } }));
  const after1 = staticDenyRules(rp.skills());
  assert.deepEqual(skills(after1), ["demo.l3", "demo.l4"]);
  assert.notEqual(after1.hash, before.hash);
  fs.writeFileSync(cfg, JSON.stringify({ schemaVersion: 1, rules: { "guard.l1-todo": { L1: false }, "guard.write-code": { L2: true } } }, null, 1));
  assert.deepEqual(skills(staticDenyRules(rp.skills())), ["demo.l1", "demo.l2", "demo.l3"], "L1 without skeletons is a plain deny");
  const data = rp.skills();
  const repo = tmp("static");
  try {
    data.settings.graded = { paths: [slash(repo)], aiLevel: 1, maxRung: 4 };
    fs.writeFileSync(cfg, JSON.stringify({ schemaVersion: 1, rules: { "graded.no-write": { graded: false } } }, null, 2));
    const g = staticDenyRules(data).rules.filter((x) => x.why === "graded").map((x) => x.pattern);
    assert.ok(g.length > 0 && g.every((x) => /\/ai-(verantwoording|use)(\/|$)/.test(x)), "only the log stays protected, also the one of the other language");
  } finally { rm(repo); fs.rmSync(cfg, { force: true }); }
});

// ---------- The installer ----------
const INSTALL = path.join(HARNESS, "install.mjs");
const cleanEnv = () => { const e = { ...process.env }; delete e.LEERHARNAS_ROOT; delete e.LEERHARNAS_DATA; return e; };
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

test("install: the rules file has the section; the manifest hashes it without; --update takes over the synced settings", () => {
  const d = tmp("install");
  try {
    let r = run(INSTALL, [d, "--yes"], { env: cleanEnv() });
    assert.equal(r.code, 0, r.stderr);
    const rules = fs.readFileSync(path.join(d, ".claude", "leerharnas.md"), "utf8");
    assert.match(rules, /<!-- leerharnas:settings:begin hash=[0-9a-f]{8} -->\n<!-- leerharnas:settings:end -->\n$/);
    const manifest = JSON.parse(fs.readFileSync(path.join(d, ".claude", "leerharnas.json"), "utf8"));
    assert.equal(manifest.files[".claude/leerharnas.md"], sha256(R.stripSection(rules)));
    assert.ok(manifest.files[".claude/core/ruleset.mjs"] && manifest.files[".claude/core/config.mjs"], "the new core files are installed");
    // A sync in this folder (the hooks rewrite the section): not a change by the learner.
    const m = R.effective({ "ladder.timer": { L2: false } });
    fs.mkdirSync(path.join(d, ".learning", "state"), { recursive: true });
    fs.writeFileSync(path.join(d, ".learning", "state", "config.json"), JSON.stringify({ schemaVersion: 1, rules: R.configFile(m).rules }));
    fs.writeFileSync(path.join(d, ".claude", "leerharnas.md"), R.applySection(rules, m, { lang: "nl" }));
    r = run(INSTALL, [d, "--update", "--yes"], { env: cleanEnv() });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(fs.existsSync(path.join(d, ".claude", "leerharnas-backup")), false, "nothing to back up");
    assert.match(fs.readFileSync(path.join(d, ".claude", "leerharnas.md"), "utf8"), /`ladder\.timer`/);
    // The installed hooks use the synced settings: the guard of the installed copy.
    const g = run(path.join(d, ".claude", "hooks", "guard.mjs"), [], { input: JSON.stringify({ tool_name: "Bash", tool_input: { command: "node .claude/hooks/skill.mjs sync" }, cwd: d }), env: cleanEnv(), cwd: d });
    assert.equal(decision(g), "deny");
  } finally { rm(d); }
});
