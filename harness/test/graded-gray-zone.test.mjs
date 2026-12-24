// The gray zone of graded work (decisions of 24 Dec 2026): Organise and Manual work (on by default, the student switches
// them off on the settings page) and Delegate (off; per skill, with the teacher's approval in the repo of the
// assignment). The checks of a change (core/grayzone.mjs), Delegate (core/delegate.mjs), the guard, the AI-use log,
// prompt-gate, session-start and the CLI.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeProject, fakeSkills, decision } from "./helpers.mjs";
import * as GZ from "../core/grayzone.mjs";
import { parseDelegation, isNamed, fileKind, familiesOf, kindsOf, cloudAction, ghAction } from "../core/delegate.mjs";
import * as R from "../core/ruleset.mjs";

const SID = "9a7be0f0-1111-2222-3333-444455556666";
const slash = (p) => p.split(path.sep).join("/");
const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `leerharnas-${name}-`));
const rm = (...dirs) => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
const ctxOf = (r) => r.json?.hookSpecificOutput?.additionalContext ?? "";
const reasonOf = (r) => r.json?.hookSpecificOutput?.permissionDecisionReason ?? "";

const BANK = `using System;

namespace Bank.Domain;

public class Bank
{
    private decimal saldo;

    [Test]
    public void Test1()
    {
        var x = saldo + 1;
        Console.WriteLine(x);
    }

    public decimal Saldo => saldo;
}
`;
const TWEE = `namespace Bank.Domain;

public class Rekening
{
    public decimal Bedrag { get; set; }
}

public class Klant
{
    public string Naam { get; set; } = "";
}
`;
const VERSLAG = `# Verslag

## Inleiding

Dit verslag gaat over de bank. Het systeem is groot en heeft drie lagen.

## Ontwerp

De klassen zijn Rekening, Klant en Bank.
`;
const CSPROJ = `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework>
    <Nullable>disable</Nullable>
  </PropertyGroup>
</Project>
`;

// A practice project and a repo of graded work outside it, with an optional synced config and approvals file.
function setup({ rules = null, graded = {}, skills = null, events = [], sessions = {}, approvals = null } = {}) {
  const repo = tmp("gray-repo");
  for (const [rel, content] of Object.entries({ "Domain/Bank.cs": BANK, "Domain/Twee.cs": TWEE, "verslag/verslag.md": VERSLAG, "Bank.Domain.csproj": CSPROJ })) {
    fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    fs.writeFileSync(path.join(repo, rel), content);
  }
  const p = makeProject({ skills: skills ?? fakeSkills(), events, sessions });
  if (rules) fs.writeFileSync(path.join(p.state, "config.json"), JSON.stringify({ schemaVersion: 1, rules }, null, 2));
  const data = p.skills();
  data.settings.graded = { paths: [slash(repo)], aiLevel: 1, maxRung: 4, ...graded };
  fs.writeFileSync(path.join(p.learn, "skills.json"), JSON.stringify(data, null, 2));
  const log = path.join(repo, "ai-verantwoording");
  if (approvals) {
    fs.mkdirSync(log, { recursive: true });
    fs.writeFileSync(path.join(log, "goedkeuringen.json"), JSON.stringify({ approvals }, null, 2));
  }
  return { p, repo, log, f: (rel) => path.join(repo, rel), done: () => { p.cleanup(); rm(repo); } };
}
const edit = (s, file, old_string, new_string, extra = {}) =>
  s.p.hook("guard.mjs", { tool_name: "Edit", session_id: SID, tool_input: { file_path: file, old_string, new_string, ...extra } });
const write = (s, file, content) => s.p.hook("guard.mjs", { tool_name: "Write", session_id: SID, tool_input: { file_path: file, content } });
const bash = (s, command, cwd = s.repo) => s.p.hook("guard.mjs", { tool_name: "Bash", session_id: SID, tool_input: { command }, cwd });
const prompt = (s, text, cwd = s.repo) => s.p.hook("prompt-gate.mjs", { session_id: SID, prompt: text, cwd });
const grayEvents = (s) => s.p.events().filter((e) => e.type === "graded-gray" || e.type === "graded-delegate");

// ---------- The checks of a change ----------

test("grayzone: only names, only whitespace, only whole balanced lines away", () => {
  assert.deepEqual(GZ.renameOnly(BANK, BANK.replaceAll("saldo", "tegoed")), { map: [["saldo", "tegoed"]] });
  assert.equal(GZ.renameOnly(BANK, BANK.replace(/\bsaldo\b/g, "x")), null, "onto a name the file already has");
  assert.equal(GZ.renameOnly(BANK, BANK.replace("public void", "private void")), null, "a keyword never changes");
  assert.equal(GZ.renameOnly(BANK, BANK.replace("+ 1", "+ 2")), null, "a number is content");
  assert.equal(GZ.renameOnly(BANK, BANK.replace("Console.WriteLine(x)", "Console.WriteLine(x + x)")), null);
  assert.ok(GZ.formatOnly(BANK, BANK.replace(/ {4}/g, "  ")));
  assert.ok(GZ.formatOnly("using B;\nusing A;\nclass C {}\n", "using A;\nusing B;\nclass C {}\n"), "the order of the usings");
  assert.equal(GZ.formatOnly(BANK, BANK.replace("+ 1", "- 1")), false);
  const noTest = BANK.replace(/ {4}\[Test\][\s\S]*?\n {4}}\n\n/, "");
  assert.ok(GZ.removalOnly(BANK, noTest), "a whole method");
  assert.ok(GZ.removalOnly(BANK, BANK.replace("        var x = saldo + 1;\n", "")), "a statement");
  assert.equal(GZ.removalOnly(BANK, BANK.replace("    {\n        var x", "        var x")), false, "half a block");
});

test("grayzone: namespaces, the order of members, test IDs, a csproj, the layout and the spelling of a text", () => {
  const block = BANK.replace("namespace Bank.Domain;\n", "namespace Bank.Domain\n{\n") + "}\n";
  assert.ok(GZ.namespaceOnly(block, BANK), "a block namespace to a file-scoped one");
  assert.ok(GZ.namespaceOnly(BANK, BANK.replace("namespace Bank.Domain;", "namespace Bank.Domain.Accounts;")));
  assert.equal(GZ.namespaceOnly(BANK, BANK.replace("namespace Bank.Domain;", "namespace Bank.Domain.Accounts;").replace("+ 1", "+ 2")), false);
  assert.equal(GZ.namespaceOnly(BANK, BANK.replace("using System;", "using Console = Nep.Console;")), false, "an alias is not a namespace change");
  const swapped = TWEE.replace(/public class Rekening[\s\S]*?\n}\n\n/, "").replace(/\n$/, "\n\n") + "public class Rekening\n{\n    public decimal Bedrag { get; set; }\n}\n";
  assert.ok(GZ.reorderOnly(TWEE, swapped), "whole classes in another order");
  const members = BANK.replace("    private decimal saldo;\n\n", "").replace("    public decimal Saldo => saldo;\n", "    public decimal Saldo => saldo;\n\n    private decimal saldo;\n");
  assert.ok(GZ.reorderOnly(BANK, members), "members in another order");
  assert.equal(GZ.reorderOnly(BANK, BANK.replace("        var x = saldo + 1;\n        Console.WriteLine(x);", "        Console.WriteLine(x);\n        var x = saldo + 1;")), false, "statements never");
  assert.ok(GZ.testIdsOnly(BANK, BANK.replace("[Test]", "[Test, Category(\"TC-01\")]")));
  assert.ok(GZ.testIdsOnly(BANK, BANK.replace("    [Test]\n", "    [Test]\n    [Property(\"TestCaseId\", \"TC-01\")]\n")));
  assert.equal(GZ.testIdsOnly(BANK, BANK.replace("[Test]", "[TestCase(5)]")), false);
  assert.equal(GZ.testIdsOnly(BANK, BANK.replace("[Test]", "[Test, Description(\"Test dat opnemen faalt\")]")), false, "no free text");
  assert.ok(GZ.csprojOnly(CSPROJ, CSPROJ.replace("disable", "enable")));
  assert.equal(GZ.csprojOnly(CSPROJ, CSPROJ.replace("</Project>", "  <ItemGroup><PackageReference Include=\"X\" Version=\"1\" /></ItemGroup>\n</Project>")), false);
  assert.ok(GZ.layoutOnly(VERSLAG, VERSLAG.replace("De klassen zijn Rekening, Klant en Bank.", "De klassen zijn:\n\n- Rekening\n- Klant en Bank.")));
  assert.ok(GZ.layoutOnly(VERSLAG, VERSLAG.replace("## Inleiding", "## Inhoudsopgave\n\n- [Inleiding](#inleiding)\n- [Ontwerp](#ontwerp)\n\n## Inleiding")), "a table of contents");
  assert.equal(GZ.layoutOnly(VERSLAG, VERSLAG.replace("drie lagen.", "drie lagen en een API.")), false);
  assert.ok(GZ.spellingOnly(VERSLAG, VERSLAG.replace("gaat", "gaan").replace("groot", "grote")));
  assert.equal(GZ.spellingOnly(VERSLAG, VERSLAG.replace("groot", "enorm")), false, "another word");
  assert.equal(GZ.spellingOnly(VERSLAG, VERSLAG.replace("is groot", "is niet groot")), false, "a new word that changes the meaning");
  assert.ok(GZ.containsRun(TWEE, GZ.movedBody("namespace Bank.Domain.Klanten;\n\npublic class Klant\n{\n    public string Naam { get; set; } = \"\";\n}\n")));
  assert.equal(GZ.containsRun(TWEE, GZ.movedBody("namespace Bank.Domain;\n\npublic class Klant\n{\n    public int Leeftijd { get; set; }\n}\n")), false);
});

test("the catalog: Organise and Manual work on by default, Delegate off, all only in graded work", () => {
  const d = R.defaults();
  const gray = R.RULES.filter((r) => /^graded\.(order|hand)\./.test(r.id));
  assert.equal(gray.filter((r) => r.group === "graded-order").length, 11);
  assert.equal(gray.filter((r) => r.group === "graded-hand").length, 8);
  for (const r of gray) { assert.deepEqual(r.modes, ["graded"], r.id); assert.equal(d[r.id].graded, true, r.id); }
  assert.equal(d["graded.delegate"].graded, false);
  assert.equal(d["graded.delegate-l3"].graded, false);
  assert.deepEqual(R.GROUPS.map((g) => g.id).filter((g) => g.startsWith("graded")), ["graded", "graded-order", "graded-hand", "graded-delegate"]);
});

// ---------- The guard: Organise and Manual work ----------

test("rename in graded work: allowed by default and logged with the names; off on the settings page: denied", () => {
  const s = setup();
  const off = setup({ rules: { "graded.order.rename": { graded: false } } });
  try {
    let r = edit(s, s.f("Domain/Bank.cs"), "Test1", "Opnemen_TeVeel_Faalt");
    assert.equal(decision(r), "allow", reasonOf(r));
    const ev = grayEvents(s);
    assert.equal(ev.length, 1);
    assert.equal(ev[0].rule, "graded.order.rename");
    assert.ok(!String(ev[0].what).includes(os.homedir()), "no home path in the event");
    assert.deepEqual(ev[0].names, [["Test1", "Opnemen_TeVeel_Faalt", "claude"]], "a name the student did not type is Claude's");
    prompt(s, "Hernoem saldo naar tegoed in Domain/Bank.cs");
    r = edit(s, s.f("Domain/Bank.cs"), "saldo", "tegoed", { replace_all: true });
    assert.equal(decision(r), "allow", reasonOf(r));
    assert.equal(grayEvents(s).at(-1).names[0][2], "student");
    assert.equal(decision(edit(off, off.f("Domain/Bank.cs"), "Test1", "Opnemen")), "deny");
    assert.equal(decision(edit(s, s.f("Domain/Bank.cs"), "saldo + 1", "saldo + 2")), "deny", "new content");
    assert.equal(decision(edit(s, s.f("Domain/Bank.cs"), "public void Test1()", "public void saldo()")), "deny", "onto an existing name");
  } finally { s.done(); off.done(); }
});

test("remove, format, namespace, the order of members and a split: only the form changes", () => {
  const s = setup();
  try {
    const method = "    [Test]\n    public void Test1()\n    {\n        var x = saldo + 1;\n        Console.WriteLine(x);\n    }\n\n";
    assert.equal(decision(edit(s, s.f("Domain/Bank.cs"), method, "")), "allow", "a whole method away");
    assert.equal(decision(edit(s, s.f("Domain/Twee.cs"), "public class Rekening\n{", "public class Rekening")), "deny", "half a block away");
    assert.equal(decision(write(s, s.f("Domain/Twee.cs"), TWEE.replace(/ {4}/g, "\t"))), "allow", "whitespace");
    assert.equal(decision(edit(s, s.f("Domain/Twee.cs"), "namespace Bank.Domain;", "namespace Bank.Domain.Klanten;")), "allow");
    const klant = "namespace Bank.Domain;\n\npublic class Klant\n{\n    public string Naam { get; set; } = \"\";\n}\n";
    assert.equal(decision(write(s, s.f("Domain/Klant.cs"), klant)), "allow", "a class that already stands in Twee.cs");
    assert.equal(decision(write(s, s.f("Domain/Nieuw.cs"), "namespace Bank.Domain;\n\npublic class Nieuw\n{\n    public int Getal { get; set; }\n}\n")), "deny", "a new class");
    const rules = grayEvents(s).map((e) => e.rule);
    assert.deepEqual(rules, ["graded.order.remove", "graded.order.format", "graded.order.move", "graded.order.move"]);
  } finally { s.done(); }
});

test("test IDs, the layout and the spelling of the report, project and IDE settings, the planning file", () => {
  const s = setup();
  const off = setup({ rules: { "graded.hand.test-ids": { graded: false }, "graded.hand.spelling": { graded: false } } });
  try {
    assert.equal(decision(edit(s, s.f("Domain/Bank.cs"), "[Test]", "[Test, Category(\"TC-01\")]")), "allow");
    assert.equal(decision(edit(off, off.f("Domain/Bank.cs"), "[Test]", "[Test, Category(\"TC-01\")]")), "deny");
    assert.equal(decision(edit(s, s.f("verslag/verslag.md"), "Het systeem is groot", "Het systeem is grote")), "allow", "spelling");
    assert.equal(decision(edit(off, off.f("verslag/verslag.md"), "Het systeem is groot", "Het systeem is grote")), "deny");
    assert.equal(decision(edit(s, s.f("verslag/verslag.md"), "drie lagen.", "drie lagen en een API.")), "deny", "new words");
    assert.equal(decision(edit(s, s.f("verslag/verslag.md"), "De klassen zijn Rekening, Klant en Bank.", "De klassen zijn:\n\n- Rekening\n- Klant\n- Bank")), "allow", "layout");
    assert.equal(decision(write(s, s.f("verslag/nieuw.md"), "# Nieuw hoofdstuk\n\nTekst van Claude.\n")), "deny", "report text");
    assert.equal(decision(edit(s, s.f("Bank.Domain.csproj"), "disable", "enable")), "allow");
    assert.equal(decision(edit(s, s.f("Bank.Domain.csproj"), "</Project>", "  <ItemGroup><PackageReference Include=\"X\" Version=\"1\" /></ItemGroup>\n</Project>")), "deny");
    assert.equal(decision(write(s, s.f(".vscode/settings.json"), "{ \"editor.tabSize\": 4 }\n")), "allow");
    assert.equal(decision(write(s, s.f("Properties/launchSettings.json"), "{}\n")), "allow");
    assert.equal(decision(write(s, s.f("planning.md"), "- maandag: tests\n")), "deny", "not pointed out");
    const data = s.p.skills();
    data.settings.graded.planFiles = [slash(s.f("planning.md"))];
    fs.writeFileSync(path.join(s.p.learn, "skills.json"), JSON.stringify(data));
    assert.equal(decision(write(s, s.f("planning.md"), "- maandag: tests\n")), "allow", "the planning file");
  } finally { s.done(); off.done(); }
});

test("never the AI-use log or the approvals file (also elsewhere), and nothing at AI level 0", () => {
  const s = setup();
  const zero = setup({ graded: { aiLevel: 0 } });
  const elsewhere = tmp("gray-approvals");
  try {
    fs.mkdirSync(s.log, { recursive: true });
    fs.writeFileSync(path.join(s.log, "logboek.md"), "| a | b |\n");
    assert.equal(decision(write(s, path.join(s.log, "logboek.md"), "|  a  |  b  |\n")), "deny", "layout of the log");
    assert.equal(decision(write(s, path.join(s.log, "goedkeuringen.json"), "{\"approvals\":[]}")), "deny");
    assert.equal(decision(edit(zero, zero.f("Domain/Bank.cs"), "Test1", "Opnemen")), "deny");
    assert.equal(decision(bash(zero, "dotnet format")), "deny");
    // An approvals file elsewhere (setting graded approvals) is protected like the log, also as a planning file.
    const file = path.join(elsewhere, "ok.json");
    const data = s.p.skills();
    data.settings.graded.approvals = slash(file);
    data.settings.graded.planFiles = [slash(file)];
    fs.writeFileSync(path.join(s.p.learn, "skills.json"), JSON.stringify(data));
    assert.equal(decision(write(s, file, "{\"approvals\":[]}")), "deny");
    assert.equal(decision(bash(s, `echo x > "${slash(file)}"`, elsewhere)), "deny");
  } finally { s.done(); zero.done(); rm(elsewhere); }
});

test("commands of the gray zone: dotnet format, migrations, tools, pandoc, moves and deletes in the graded work", () => {
  const s = setup();
  const off = setup({ rules: { "graded.order.format": { graded: false }, "graded.order.text-layout": { graded: false } } });
  const outside = tmp("gray-outside");
  try {
    fs.writeFileSync(path.join(outside, "Vreemd.cs"), "class Vreemd {}\n");
    const allow = ["dotnet format", "dotnet ef migrations add Begin", "dotnet ef database update", "dotnet ef --version", "dotnet tool install --global dotnet-ef",
      "dotnet remove package Moq", "dotnet user-secrets init", "pandoc verslag/verslag.md -o verslag/verslag.pdf", "git mv Domain/Bank.cs Domain/Bank2.cs",
      "mv Domain/Twee.cs Domain/Rekeningen.cs", "rm Domain/Twee.cs", "gh run view 123 --log", "az webapp log tail --name app"];
    for (const c of allow) assert.equal(decision(bash(s, c)), "allow", c);
    for (const c of ["dotnet user-secrets set Wachtwoord geheim", "dotnet ef dbcontext scaffold Server=x Npgsql", "rm -r Domain", "rm Domain/BestaatNiet.cs",
      `mv "${slash(path.join(outside, "Vreemd.cs"))}" Domain/`, "gh issue create --title Bug --body x", "az webapp deploy --name app", "dotnet build"]) {
      assert.equal(decision(bash(s, c)), "deny", c);
    }
    assert.equal(decision(bash(off, "dotnet format")), "deny");
    assert.match(reasonOf(bash(off, "pandoc verslag/verslag.md -o verslag/verslag.pdf")), /graded\.order\.text-layout/);
    assert.ok(grayEvents(s).some((e) => e.rule === "graded.order.migrations"));
  } finally { s.done(); off.done(); rm(outside); }
});

// ---------- Delegate ----------

const SKILLS = () => ({
  settings: { defaultLevel: "L2", stuckTimerMinutes: 12, targetSuccess: 0.85 },
  skills: [
    { id: "ood.props", title: "Properties en constructors", level: "L4", paths: ["opdrachten/05-*/**"], placement: "done" },
    { id: "ood.docker", title: "Docker en CI/CD", level: "L4", paths: ["opdrachten/06-*/**"], placement: "done" },
    { id: "ood.git", title: "Git", level: "L4", paths: ["opdrachten/07-*/**"], placement: "done" },
    { id: "ood.zelf", title: "Zelfstandig ding", level: "L3", paths: ["opdrachten/08-*/**"], placement: "done" },
  ],
});
const PR = (n) => `https://github.com/school/opdracht/pull/${n}`;
const APPROVALS = [
  { skill: "ood.props", teacher: "docent1", pr: PR(7) },
  { skill: "ood.docker", teacher: "docent1", pr: PR(8) },
  { skill: "ood.git", teacher: "docent1", pr: PR(9) },
  { skill: "ood.zelf", teacher: "docent1", pr: PR(10) },
];
const TASKS = ["ood.props", "ood.docker", "ood.git", "ood.zelf"].map((skill) => ({ type: "task", skill, success: true, maxRung: 0, session: "S0" }));
const delegateSetup = (opts = {}) => setup({
  skills: SKILLS(), events: TASKS, sessions: { S0: { graded: true } }, approvals: APPROVALS,
  rules: { "graded.delegate": { graded: true } }, ...opts,
});

test("Delegate: Claude builds in the files the student names, for an approved skill; the row has the pull request", () => {
  const s = delegateSetup();
  try {
    const r = prompt(s, "Uitbesteden ood.props: maak de overige properties in Domain/Bank.cs");
    assert.match(ctxOf(r), /UITBESTEDEN \(goedgekeurd door de docent\): ood\.props \(https:\/\/github\.com\/school\/opdracht\/pull\/7\)/);
    assert.match(ctxOf(r), /In deze sessie uitbesteed: ood\.props/);
    assert.deepEqual(s.p.session(SID).delegate.skills, ["ood.props"]);
    let w = write(s, s.f("Domain/Bank.cs"), "public class Bank\n{\n    public decimal Rente { get; set; }\n}\n");
    assert.equal(decision(w), "allow", reasonOf(w));
    const ev = s.p.events().find((e) => e.type === "graded-delegate");
    assert.equal(ev.pr, PR(7));
    assert.equal(ev.skill, "ood.props");
    w = write(s, s.f("Domain/Ander.cs"), "public class Ander { }\n");
    assert.equal(decision(w), "deny");
    assert.match(reasonOf(w), /dit bestand noemde de student niet/);
    prompt(s, "uitbesteden ood.props, ook verslag/verslag.md");
    w = write(s, s.f("verslag/verslag.md"), "# Verslag van Claude\n");
    assert.equal(decision(w), "deny", "report text never");
    assert.match(reasonOf(w), /verslagtekst blijft altijd van de student/);
    assert.equal(decision(bash(s, "dotnet build")), "allow", "a skill that makes code may build and test");
    assert.equal(decision(bash(s, "git commit -m x")), "deny", "git is not this skill");
  } finally { s.done(); }
});

test("Delegate: each condition is needed (the rule, the approval, the teacher, the date, the level, an own task)", () => {
  const ask = "uitbesteden ood.props in Domain/Bank.cs";
  const content = "public class Bank { public int Rente { get; set; } }\n";
  const tryIt = (s) => { prompt(s, ask); return write(s, s.f("Domain/Bank.cs"), content); };
  const cases = [
    ["the rule off", { rules: null }],
    ["no approval", { approvals: APPROVALS.filter((a) => a.skill !== "ood.props") }],
    ["expired", { approvals: [{ ...APPROVALS[0], until: "2020-01-31" }] }],
    ["revoked", { approvals: [{ ...APPROVALS[0], revoked: true }] }],
    ["a bad link", { approvals: [{ ...APPROVALS[0], pr: "https://example.com/pull/7" }] }],
    ["another teacher", { graded: { teacher: "docent2" } }],
    ["no own task", { events: [] }],
    ["a task with a hint", { events: [{ ...TASKS[0], maxRung: 2 }] }],
    ["a task outside the project", { sessions: {} }],
  ];
  for (const [name, opts] of cases) {
    const s = delegateSetup(opts);
    try { assert.equal(decision(tryIt(s)), "deny", name); } finally { s.done(); }
  }
  const ok = delegateSetup({ graded: { teacher: "DOCENT1" } });
  try { assert.equal(decision(tryIt(ok)), "allow", "the teacher's name, case does not matter"); } finally { ok.done(); }
  // L3: only with graded.delegate-l3.
  const l3 = delegateSetup();
  const l3on = delegateSetup({ rules: { "graded.delegate": { graded: true }, "graded.delegate-l3": { graded: true } } });
  try {
    const r = prompt(l3, "uitbesteden ood.zelf in Domain/Bank.cs");
    assert.match(ctxOf(r), /nog niet op het niveau dat Uitbesteden vraagt/);
    assert.equal(decision(write(l3, l3.f("Domain/Bank.cs"), content)), "deny");
    prompt(l3on, "uitbesteden ood.zelf in Domain/Bank.cs");
    assert.equal(decision(write(l3on, l3on.f("Domain/Bank.cs"), content)), "allow");
  } finally { l3.done(); l3on.done(); }
});

test("Delegate: git for the skill Git, and the cloud asks the student every time", () => {
  const s = delegateSetup();
  try {
    assert.equal(decision(bash(s, "git commit -m x")), "deny", "not named yet");
    prompt(s, "uitbesteden ood.git: commit en push mijn werk");
    assert.equal(decision(bash(s, "git commit -m \"Voeg Rekening toe\"")), "allow");
    assert.equal(decision(bash(s, "gh pr create --fill")), "allow");
    assert.equal(decision(bash(s, "az webapp deploy --name app")), "deny", "the cloud is not Git");
    prompt(s, "uitbesteden ood.docker: deploy de app");
    const r = bash(s, "az webapp deploy --name app");
    assert.equal(decision(r), "ask");
    assert.match(reasonOf(r), /actie in de cloud/);
    assert.equal(decision(bash(s, "gh workflow run ci.yml")), "ask");
    assert.equal(decision(bash(s, "gh secret set TOKEN --body x")), "deny", "secrets never");
    assert.ok(s.p.events().some((e) => e.type === "graded-delegate" && e.ask === true));
  } finally { s.done(); }
});

test("Delegate helpers: the prompt, the names of files, the kind of a file and of a skill, commands in the cloud", () => {
  const cands = [{ id: "ood.props", title: "Properties en constructors" }, { id: "ood.git", title: "Git" }];
  assert.equal(parseDelegation("maak de properties in Bank.cs", cands), null, "without the word nothing is delegated");
  assert.deepEqual(parseDelegation("Uitbesteden: properties en constructors, in Domain/Bank.cs en Klant.cs.", cands), { skills: ["ood.props"], paths: ["Domain/Bank.cs", "Klant.cs"] });
  assert.deepEqual(parseDelegation("Delegate ood.git please", cands)?.skills, ["ood.git"]);
  assert.ok(isNamed("C:/repo/Domain/Bank.cs", ["Domain/Bank.cs"], "C:/elders"));
  assert.ok(isNamed("C:/repo/Domain/Bank.cs", ["bank.cs"]));
  assert.ok(isNamed("C:/repo/Domain/Sub/Bank.cs", ["Domain/"]));
  assert.equal(isNamed("C:/repo/Domain/Bank.cs", ["Klant.cs", "Infra/"]), false);
  const code = /\.(cs|csproj)$/i;
  assert.equal(fileKind("x/.github/workflows/ci.yml", code), "pipeline");
  assert.equal(fileKind("Dockerfile", code), "pipeline");
  assert.equal(fileKind("docs/klassen.puml", code), "diagram");
  assert.equal(fileKind("docs/testplan.md", code), "test");
  assert.equal(fileKind("docs/testrapport.md", code), "report");
  assert.equal(fileKind("verslag.md", code), "report");
  assert.equal(fileKind("Domain/Bank.cs", code), "code");
  assert.deepEqual([...familiesOf({ id: "ood.docker", title: "Docker en CI/CD" })], ["cloud"]);
  assert.ok(kindsOf(familiesOf({ id: "ood.unit-tests", title: "Unit testen" })).has("test"));
  assert.ok(!kindsOf(familiesOf({ id: "ood.klassendiagram", title: "Klassendiagram" })).has("code"));
  assert.equal(cloudAction("az", ["webapp", "log", "tail", "--name", "x"]), "read");
  assert.equal(cloudAction("az", ["webapp", "log", "config", "--application-logging", "true"]), "write");
  assert.equal(cloudAction("aws", ["s3", "ls", "s3://b"]), "read");
  assert.equal(cloudAction("kubectl", ["apply", "-f", "x.yml"]), "write");
  assert.equal(cloudAction("terraform", ["plan"]), "read");
  assert.equal(cloudAction("docker", ["push", "img"]), "write");
  assert.equal(cloudAction("docker", ["build", "."]), null);
  assert.deepEqual(ghAction(["run", "view", "1", "--log"]), { action: "read" });
  assert.deepEqual(ghAction(["issue", "create", "--title", "x"]), { action: "write", family: "testprocess" });
  assert.deepEqual(ghAction(["label", "create", "bevinding"]), { action: "write", family: "testprocess" });
  assert.deepEqual(ghAction(["pr", "create", "--fill"]), { action: "write", family: "git" });
  assert.deepEqual(ghAction(["pr", "merge", "3"]), { action: "write", family: "git", ask: true }, "the student's yes every time");
  assert.deepEqual(ghAction(["pr", "review", "3", "--approve"]), { action: "write", family: null }, "a verdict of a person");
  assert.deepEqual(ghAction(["extension", "install", "a/b"]), { action: "write", family: null }, "code from the network");
  assert.deepEqual(ghAction(["config", "get", "editor"]), { action: "read" });
  assert.deepEqual(ghAction(["api", "repos/a/b/issues", "-f", "title=x"]), { action: "write", family: null });
  assert.deepEqual(ghAction(["api", "repos/a/b"]), { action: "read" });
});

// ---------- The AI-use log, the context and the CLI ----------

const user = (text, uuid, ts) => ({ type: "user", uuid, timestamp: ts, message: { role: "user", content: text } });
const assistant = (text, ts) => ({ type: "assistant", timestamp: ts, message: { role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text }] } });

test("the AI-use log: a row per act of the gray zone, a row for help in the chat, the link for Delegate", () => {
  const s = setup({ sessions: { [SID]: { graded: true, rung: 0, maxRung: 0, startedAt: Date.now() } } });
  try {
    assert.equal(decision(edit(s, s.f("Domain/Bank.cs"), "Test1", "Opnemen_Faalt")), "allow");
    // The guard only writes events (it runs several times at once); the hooks turn them into rows.
    const { row } = grayEvents(s)[0];
    fs.appendFileSync(path.join(s.p.state, "events.jsonl"), JSON.stringify({ at: new Date().toISOString(), type: "graded-delegate", rule: "graded.delegate", what: "Domain/Klant.cs", skill: "ood.props", pr: PR(7), kind: "code", row, session: SID }) + "\n");
    const file = path.join(s.p.root, "transcript.jsonl");
    fs.writeFileSync(file, [user("Vertaal mijn inleiding naar het Engels", "u1", "2026-12-24T10:00:00.000Z"),
      assistant("This report is about the bank. [grijs hand.translate] [trede 0]", "2026-12-24T10:01:00.000Z")].map((e) => JSON.stringify(e)).join("\n") + "\n");
    const r = s.p.hook("reflect-gate.mjs", { session_id: SID, transcript_path: file, last_assistant_message: "This report is about the bank. [grijs hand.translate] [trede 0]" });
    assert.equal(r.code, 0, r.stderr);
    const log = fs.readFileSync(path.join(s.log, "logboek.md"), "utf8");
    assert.match(log, /grijze zone, Hernoemen: `[^`]*Bank\.cs` Test1 → Opnemen_Faalt \(naam van Claude\)/);
    assert.match(log, /\| ood\.props \| 0 \| uitbesteed \(Claude bouwde, de student controleert\): `Domain\/Klant\.cs`, goedgekeurd in https:\/\/github\.com\/school\/opdracht\/pull\/7 \|/);
    assert.match(log, /grijze zone, Vertalen \(in de chat, door AI gemaakte tekst\)/);
    s.p.hook("reflect-gate.mjs", { session_id: SID, transcript_path: file, last_assistant_message: "Verder." });
    const again = fs.readFileSync(path.join(s.log, "logboek.md"), "utf8");
    assert.deepEqual([again.match(/grijze zone, Hernoemen/g).length, again.match(/uitbesteed/g).length], [1, 1], "written once");
  } finally { s.done(); }
});

test("prompt-gate and session-start name the gray zone that is on, and Delegate", () => {
  const s = delegateSetup({ rules: { "graded.delegate": { graded: true }, "graded.hand.translate": { graded: false } } });
  try {
    const r = prompt(s, "Kun je mijn verslag nalopen?");
    assert.match(ctxOf(r), /GRIJZE ZONE \(keuzes van de instellingenpagina/);
    assert.match(ctxOf(r), /Hernoemen \(order\.rename\)/);
    assert.doesNotMatch(ctxOf(r), /Vertalen \(hand\.translate\)/, "a choice that is off is not named");
    assert.match(ctxOf(r), /\[grijs <id>\]/);
    const st = s.p.hook("session-start.mjs", { session_id: "start-1", source: "startup", cwd: s.repo });
    assert.match(st.json.systemMessage, /Claude ordent en doet handwerk als je erom vraagt, en bouwt ood\.props, ood\.docker, ood\.git \(uitbesteed, goedgekeurd door je docent\)/);
    assert.match(st.json.hookSpecificOutput.additionalContext, /Uitbesteden, goedgekeurd door de docent: ood\.props/);
  } finally { s.done(); }
});

test("the CLI: the teacher, the planning file and the approvals file; status shows Delegate and broken entries", () => {
  const s = delegateSetup({ approvals: [...APPROVALS, { skill: "ood.x", teacher: "docent1", pr: "niet-een-link" }] });
  try {
    let r = s.p.cli("skill.mjs", ["setting", "graded", "teacher", "docent1"]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /Docent \(GitHub\): docent1/);
    r = s.p.cli("skill.mjs", ["setting", "graded", "plan", "add", "planning.md"]);
    assert.match(r.stdout, /planningsbestanden: .*planning\.md/);
    assert.equal(s.p.cli("skill.mjs", ["setting", "graded", "teacher", "geen geldige naam!"]).code !== 0, true);
    assert.equal(s.p.skills().settings.graded.teacher, "docent1");
    r = s.p.cli("skill.mjs", ["status"]);
    assert.match(r.stdout, /Uitbesteden \(beoordeeld werk\):/);
    assert.match(r.stdout, /- ood\.props: aan, Claude bouwt als je erom vraagt\. Goedgekeurd door docent1 in https:\/\/github\.com\/school\/opdracht\/pull\/7\./);
    assert.match(r.stdout, /een regel telt niet \(bad-pr\)/);
  } finally { s.done(); }
});
