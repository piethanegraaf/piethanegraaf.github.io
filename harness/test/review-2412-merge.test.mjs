// What a third independent check of 24 December 2026 found after the work and its parts were joined with the gray zone and
// Delegate: ways around the rules of graded work, and work that was counted for the wrong person or the wrong assignment.
// One test per finding, end to end. Nobody is trying to break in here: the harness helps a student to keep to the rules, so
// what it says in the AI-use log has to be true.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { decision, run as runNode, HARNESS } from "./helpers.mjs";
import { SID, skill, EARNED, task, explained, run, approve, RED_GREEN } from "./play.mjs";

const KLASSEN = { "ood.klassen-properties": { level: "L4", ...EARNED } };
const PART = '[onderdeel "Gebruikers" #ood.klassen-properties "Domain/**"]';
const USER = "public class User\n{\n    public string Name { get; }\n}\n";
const setting = (x, ...args) => x.p.cli("skill.mjs", ["setting", "graded", ...args]);
function assignment(x, { skills = ["ood.klassen-properties"], part = PART, ...rest } = {}) {
  setting(x, "add", x.p.root);
  if (skills) approve(x, skills, rest);
  x.start();
  x.prompt("ik ga verder");
  if (part) { x.answer(part); x.prompt("ja, klopt"); }
}
const write = (x, file, content = USER) => decision(x.guard("Write", { file_path: path.isAbsolute(file) ? file : x.p.abs(file), content }));
const edit = (x, file, old_string, new_string) => decision(x.guard("Edit", { file_path: x.p.abs(file), old_string, new_string }));
const shell = (x, command, cwd = x.p.root) => decision(x.p.hook("guard.mjs", { session_id: SID, tool_name: "Bash", tool_input: { command }, cwd }));
const all = (x, commands, want) => { for (const c of commands) assert.equal(shell(x, c), want, c); };
const log = (root) => { try { return fs.readFileSync(path.join(root, "ai-verantwoording", "logboek.md"), "utf8"); } catch { return ""; } };
const slash = (p) => p.split(path.sep).join("/");
// Two assignments next to each other, outside this project.
const twoAssignments = (fn, options = {}) => run(options, (x) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "leerharnas-two-")), A = path.join(base, "opdracht-a"), B = path.join(base, "opdracht-b");
  try { fs.mkdirSync(A); fs.mkdirSync(B); setting(x, "add", A); setting(x, "add", B); fn(x, A, B, base); } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test("a converter only turns a file of the assignment into another one, and never writes the log or an approval", () => {
  run({ levels: KLASSEN, files: { "verslag/h1.md": "# Een\n", "docs/klas.mmd": "classDiagram\n" } }, (x) => {
    assignment(x, { skills: null });
    const json = '{"approvals":[{"skill":"ood.klassen-properties","teacher":"docent1","pr":"https://github.com/a/b/pull/7"}]}';
    all(x, [`pandoc -t plain -o ai-verantwoording/goedkeuringen.json <<'EOF'\n${json}\nEOF`, "echo niets | pandoc -t plain -o ai-verantwoording/logboek.md", "pandoc verslag/h1.md -o ai-verantwoording/logboek.md",
      "pandoc /tmp/elders.md -o verslag/h2.md", "pandoc verslag/h1.md /tmp/elders.md -o verslag/h2.docx", "pandoc - -o verslag/h2.md", "pandoc verslag/h1.md -H /tmp/elders.tex -o verslag/h1.pdf", "pandoc -o verslag/h2.md", "pandoc verslag/h1.md -t plain -o Domain/Bank.cs",
      "mmdc -i /tmp/elders.mmd -o docs/klas.svg", "dotnet format > ai-verantwoording/logboek.md", "dotnet ef migrations script -o ai-verantwoording/goedkeuringen.json"], "deny");
    all(x, ["pandoc verslag/h1.md -o verslag/h1.docx", "pandoc -f markdown -t docx --toc verslag/h1.md --output=verslag/h1.docx", "pandoc -s verslag/h1.md -o verslag/h1.html", "mmdc -i docs/klas.mmd -o docs/klas.svg", "mmdc -t dark -s 2 -i docs/klas.mmd -o docs/klas.png", "mmdc -i docs/klas.mmd", "pandoc verslag/h1.md -o /tmp/h1.pdf", "dotnet format"], "allow");
  });
});

test("nothing new comes in through the folder of the IDE, the planning, or a file Claude wrote", () => {
  run({ levels: { ...KLASSEN, "test.unit-tests": { level: "L4", ...EARNED } }, files: { "planning.md": "# Plan\n", "Domain/Twee.cs": "public class Een\n{\n    public int A;\n}\npublic class Twee\n{\n    public int B;\n}\n" } }, (x) => {
    assignment(x, { skills: ["test.unit-tests"], part: '[onderdeel "Tests" #test.unit-tests "Domain.Test/**"]' });
    setting(x, "plan", "add", x.p.abs("planning.md"));
    assert.equal(write(x, ".vscode/settings.json", "{}"), "allow");
    for (const f of [".vscode/Rente.cs", ".idea/hoofdstuk.md", ".vscode/x.code-snippets"]) assert.equal(write(x, f), "deny", f);
    assert.equal(write(x, "planning.md", "# Plan\n\nEen heel hoofdstuk.\n"), "allow");
    all(x, ["mv planning.md verslag/h3.md", "mv .vscode/settings.json Domain/x.json", "git mv planning.md h3.md", "pandoc planning.md -o verslag/h3.docx"], "deny");
    // A class in a test Claude wrote may not go on as a "split" of the student's code; a class of the student may.
    const T = "[TestFixture]\npublic class T\n{\n    [Test] public void A() { }\n}\n", R = "public class Rente\n{\n    public int P;\n}\n";
    assert.equal(write(x, "Domain.Test/T.cs", T + R), "allow");
    x.write("Domain.Test/T.cs", T + R);
    assert.equal(write(x, "Domain/Rente.cs", R), "deny");
    assert.equal(write(x, "Domain/Een.cs", "public class Een\n{\n    public int A;\n}\n"), "allow");
  });
});

test("a diagram, a number and a 'not' are no layout and no spelling", () => {
  const text = (o = {}) => `# Verslag\n\nHet antwoord komt binnen ${o.n ?? 120} ms bij de gebruiker en de opslag is ${o.not ?? ""}veilig voor elke rol in het systeem.\n\n\`\`\`mermaid\nclassDiagram\nA "1" ${o.arrow ?? "-->"} B\n\`\`\`\n\n\`\`\`csharp\nif (saldo ${o.op ?? ">"} bedrag) return;\n\`\`\`\n`;
  run({ files: { "verslag/v.md": text() } }, (x) => {
    assignment(x, { skills: null, part: null });
    const to = (o) => write(x, "verslag/v.md", text(o));
    for (const o of [{ arrow: "*--" }, { arrow: "<|--" }, { n: 95 }, { not: "niet " }, { op: ">=" }]) assert.equal(to(o), "deny", JSON.stringify(o));
    assert.equal(write(x, "verslag/v.md", text().replace("# Verslag", "## Verslag")), "allow");
    assert.equal(write(x, "verslag/v.md", text().replace("gebruiker en", "gebruiker, en")), "allow");
  });
});

test("a refusal, a question and the C# word 'delegate' open nothing, and the student can take it back", () => {
  const says = (text) => { let d; run({ levels: KLASSEN }, (x) => { assignment(x, { part: null }); x.prompt(text); d = write(x, "Domain/User.cs"); }); return d; };
  for (const text of ["uitbesteden ood.klassen-properties: Domain/User.cs", "Ik wil ood.klassen-properties uitbesteden in Domain/User.cs", "delegate ood.klassen-properties: Domain/User.cs"]) assert.equal(says(text), "allow", text);
  for (const text of ["Ik wil ood.klassen-properties niet uitbesteden: Domain/User.cs bouw ik zelf", "#ood.klassen-properties waarom compileert mijn delegate in Domain/User.cs niet?", "#ood.klassen-properties mijn delegate in Domain/User.cs geeft een fout",
    "wat gebeurt er als ik ood.klassen-properties uitbesteed in Domain/User.cs?"]) assert.equal(says(text), "deny", text);
  for (const stop of ["toch niet uitbesteden", "stop met uitbesteden", "ik doe ood.klassen-properties zelf, niet uitbesteden"]) run({ levels: KLASSEN }, (x) => {
    assignment(x, { part: null });
    x.prompt("uitbesteden ood.klassen-properties: Domain/User.cs");
    assert.equal(write(x, "Domain/User.cs"), "allow");
    assert.match(x.ctx(x.prompt(stop)), /neemt Uitbesteden terug voor deze sessie: ood\.klassen-properties/);
    assert.equal(write(x, "Domain/User.cs"), "deny", stop);
  });
});

test("an action in the cloud is a write, also with an option in front of the verb, and the log does not claim a yes", async () => {
  const { cloudAction } = await import("../core/delegate.mjs");
  const of = (line) => { const [name, ...args] = line.split(" "); return cloudAction(name, args); };
  for (const c of ["kubectl -n prod apply -f x.yml", "terraform -chdir=infra apply", "aws --profile school s3 rm s3://b", "az --subscription s webapp deploy", "vercel --prod", "vercel", "docker compose push", "docker --context az push x", "docker image push x", "kubectl -n prod delete pod logs"]) assert.equal(of(c), "write", c);
  for (const c of ["kubectl -n prod get pods", "terraform -chdir=infra plan", "aws --profile school s3 ls", "az --output json webapp list", "vercel --version", "kubectl"]) assert.equal(of(c), "read", c);
  for (const c of ["docker compose up", "docker build .", "docker image ls"]) assert.equal(of(c), null, c);
  run({ extra: [skill("devops.docker", "L4", { title: "Docker en CI/CD", ...EARNED })] }, (x) => {
    assignment(x, { skills: ["devops.docker"], part: null });
    x.prompt("uitbesteden devops.docker: deploy de app");
    assert.equal(shell(x, "az webapp deploy --name app"), "ask");
    x.prompt("nee, toch maar geen deploy");
    x.answer("Oké.");
    assert.match(log(x.p.root), /Claude vroeg de student eerst om een ja: `az webapp deploy --name app`/);
    assert.doesNotMatch(log(x.p.root), /na een ja van de student/);
  });
});

test("only the kind of diagram that was approved, and a page counts as code", () => {
  const uml = skill("uml.klassendiagram", "L4", { title: "Klassendiagram", ...EARNED });
  const page = "@code {\n    protected override void OnInitialized() { throw new InvalidOperationException(); }\n}\n";
  const md = (kind) => `\`\`\`mermaid\n${kind}\n\`\`\`\n`;
  run({ levels: KLASSEN, extra: [uml] }, (x) => {
    assignment(x, { skills: ["uml.klassendiagram", "ood.klassen-properties"], part: '[onderdeel "Diagrammen" #uml.klassendiagram "docs/**"]\n[onderdeel "Scherm" #ood.klassen-properties "Web/**"]' });
    assert.equal(write(x, "docs/a.md", md("classDiagram\nclass Lid")), "allow");
    for (const kind of ["sequenceDiagram\nA->>B: hoi", "stateDiagram-v2\n[*] --> Aan"]) assert.equal(write(x, "docs/b.md", md(kind)), "deny", kind);
    assert.equal(write(x, "docs/c.puml", "@startuml\nparticipant A\nA -> B: hoi\n@enduml\n"), "deny");
    assert.equal(write(x, "docs/d.puml", "@startuml\nclass Lid\n@enduml\n"), "allow");
    for (const f of ["Web/Lijst.razor", "Web/Lijst.cshtml", "Web/Lijst.cs"]) assert.equal(write(x, f, page), "deny", f);
    assert.equal(write(x, "Web/schema.sql", "CREATE TABLE Lid (Id int);\n"), "deny", "a C# skill is no SQL");
    assert.equal(write(x, "Web/Lid.cs"), "allow");
  });
});

test("a rename is only for names the code declares itself, and a test ID only for an attribute", () => {
  run({ files: { "Domain/Bank.cs": "public class Bank\n{\n    public string Namen;\n    public int Rente(int p) { return Math.Floor(p); }\n}\n", "Domain/Kluis.cs": "public class Kluis\n{\n    private Bank bank;\n}\n", "Domain/Pas.cs": "// Een pas van de Bank, blijft geldig\npublic class Pas\n{\n    string s = \"Bank\";\n}\n",
    "Domain.Test/T.cs": "public class T\n{\n    [Test]\n    public void A() { Assert.That(3, Is.GreaterThan(1)); }\n}\n" } }, (x) => {
    assignment(x, { skills: null, part: null });
    for (const [f, a, b] of [["Domain/Bank.cs", "Floor", "Ceiling"], ["Domain.Test/T.cs", "GreaterThan", "LessThan"], ["Domain/Bank.cs", "string Namen", "string[] Namen"], ["Domain.Test/T.cs", "[Test]", '[Test, Category("de rente is nooit negatief")]']]) assert.equal(edit(x, f, a, b), "deny", `${a} -> ${b}`);
    assert.equal(edit(x, "Domain.Test/T.cs", "[Test]", '[Test, Category("TC-01")]'), "allow");
    assert.equal(edit(x, "Domain/Bank.cs", "class Bank", "class Spaarbank"), "allow");
    x.write("Domain/Bank.cs", fs.readFileSync(x.p.abs("Domain/Bank.cs"), "utf8").replace("class Bank", "class Spaarbank"));
    assert.equal(edit(x, "Domain/Kluis.cs", "private Bank bank", "private Spaarbank bank"), "allow", "the other file, after the class got its new name");
    assert.equal(edit(x, "Domain/Pas.cs", "van de Bank,", "van de Spaarbank,"), "allow", "the same name in a comment");
    for (const [a, b] of [["blijft geldig", "blijft ongeldig"], ["blijft geldig", "blijft Spaarbank"], ['"Bank"', '"Spaarbank"']]) assert.equal(edit(x, "Domain/Pas.cs", a, b), "deny", `${a} -> ${b}`);
  });
});

test("two assignments stay apart: approval, moves, building, the log and the name", () => {
  const own = (key) => [task("eigen", "ood.klassen-properties", 0, { work: key, level: "L3" }), explained("eigen", "ood.klassen-properties")];
  for (const which of ["a", "b"]) twoAssignments((x, A, B, base) => {
    const D = which === "a" ? A : B, other = which === "a" ? B : A;
    approve(x, ["ood.klassen-properties"], { root: D, own: false });
    fs.appendFileSync(path.join(x.p.state, "events.jsonl"), own(`graded:opdracht-${which}`).map((e) => JSON.stringify(e) + "\n").join(""));
    x.start();
    x.prompt(`uitbesteden ood.klassen-properties: ${slash(D)}/Domain/User.cs`);
    assert.equal(write(x, `${D}/Domain/User.cs`), "allow", `approved in ${which}`);
    fs.mkdirSync(path.join(D, "Domain"), { recursive: true });
    fs.writeFileSync(path.join(D, "Domain", "User.cs"), USER);
    assert.equal(write(x, `${other}/Domain/User.cs`), "deny", "the same class in the other assignment");
    assert.equal(shell(x, `mv ${slash(D)}/Domain/User.cs ${slash(other)}/`, base), "deny");
    x.answer("Klaar.");
    assert.match(log(D), /uitbesteed \(Claude bouwde/);
    assert.equal(log(other), "");
    // A question about the other one belongs in the log of that one.
    x.prompt(`ik zit vast met ${path.basename(other)}: hoe maak ik een basisklasse?`);
    x.answer("Schets. [trede 3]");
    assert.match(log(other), /\| 3 \| /);
    assert.doesNotMatch(log(D), /\| 3 \| /);
  }, { levels: KLASSEN });
  // One approvals file for both says nothing about which one the teacher meant.
  twoAssignments((x, A) => {
    setting(x, "logDir", x.p.abs("logs"));
    fs.mkdirSync(x.p.abs("logs"), { recursive: true });
    approve(x, ["ood.klassen-properties"], { root: A, own: "graded:opdracht-a" });
    fs.copyFileSync(path.join(A, "ai-verantwoording", "goedkeuringen.json"), x.p.abs("logs/goedkeuringen.json"));
    x.start();
    x.prompt(`uitbesteden ood.klassen-properties: ${slash(A)}/Domain/User.cs`);
    assert.match(x.p.cli("skill.mjs", ["status"]).stdout, /meer opdrachten delen één goedkeuringsbestand/);
    assert.equal(write(x, `${A}/Domain/User.cs`), "deny");
  }, { levels: KLASSEN });
  // A folder that only starts with the same name is another folder.
  run({}, (x) => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "leerharnas-name-"));
    try {
      for (const d of ["opdracht", "opdracht-oefenen"]) fs.mkdirSync(path.join(base, d));
      setting(x, "add", path.join(base, "opdracht"));
      all(x, [`mkdir ${slash(base)}/opdracht-oefenen/nieuw`, `touch ${slash(base)}/opdracht-oefenen/a.txt`], "allow");
      all(x, [`touch ${slash(base)}/opdracht/a.txt`], "deny");
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  });
});

test("after a part Claude built in one assignment it still builds nothing in another one", () => {
  run({ levels: KLASSEN, files: { "opdracht-a/a.txt": "", "opdracht-b/b.txt": "" } }, (x) => {
    for (const d of ["a", "b"]) setting(x, "add", x.p.abs(`opdracht-${d}`));
    approve(x, ["ood.klassen-properties"], { root: x.p.abs("opdracht-a"), own: "graded:opdracht-a" });
    x.start(); x.prompt("ik ga verder"); x.answer('[onderdeel "Gebruikers" #ood.klassen-properties "opdracht-a/**"]'); x.prompt("ja, klopt");
    assert.equal(write(x, "opdracht-a/Domain/User.cs"), "allow");
    assert.equal(shell(x, "dotnet test opdracht-a"), "allow");
    assert.equal(shell(x, "dotnet test opdracht-b"), "deny");
  });
});

test("with graded.no-write off every kind of file and command gets a row, and an old log stays closed", () => {
  run({ files: { "verslag/v.md": "x\n" } }, (x) => {
    assignment(x, { skills: null, part: null });
    x.answer("Hoi. [trede 0]");
    fs.writeFileSync(path.join(x.p.state, "config.json"), JSON.stringify({ schemaVersion: 1, rules: { "graded.no-write": { graded: false }, "guard.write-code": { L2: false } } }));
    for (const f of ["Domain/User.cs", "verslag/h3.md", "docs/k.puml", "Dockerfile"]) assert.equal(write(x, f), "allow", f);
    all(x, ["cat > verslag/h4.md <<'EOF'\nx\nEOF", "git commit -am x", "git push"], "allow");
    x.answer("Klaar.");
    for (const what of ["Domain/User.cs", "verslag/h3.md", "docs/k.puml", "Dockerfile", "cat > verslag/h4.md", "git commit -am x", "git push"]) assert.ok(log(x.p.root).split("\n").some((l) => /graded\.no-write staat uit/.test(l) && l.includes(what)), what);
    // The log of the other language is a log too.
    x.p.cli("skill.mjs", ["setting", "language", "en"]);
    all(x, ["rm ai-verantwoording/logboek.md", "echo x > ai-verantwoording/goedkeuringen.json"], "deny");
    assert.equal(edit(x, "ai-verantwoording/logboek.md", "| 0 |", "| 1 |"), "deny");
  });
});

test("whose work: a page or a setting of Claude, a line it took out, and a class it moved", () => {
  const green = (act, x) => { const turn = RED_GREEN(x); assert.match(turn(() => act(x)), /groen/); return [x.of("task").length, x.of("delegated").length]; };
  const claude = (x, file, text) => { assert.equal(write(x, file, text), "allow", file); x.write(file, text); };
  for (const [file, text] of [["Web/Lijst.razor", "<h1>Lijst</h1>\n"], ["Web/appsettings.json", "{ \"a\": 1 }\n"]]) run({ levels: KLASSEN, files: { "Domain.Test/T.cs": "x\n" } }, (x) => {
    assignment(x, { part: '[onderdeel "Gebruikers" #ood.klassen-properties "Domain/**, Web/**"]' });
    x.prompt("bouw maar");
    assert.deepEqual(green(() => { claude(x, "Domain/User.cs", USER); claude(x, file, text); }, x), [0, 1], file);
  });
  run({ files: { "Domain/Bank.cs": "public class Bank\n{\n    public bool Kan()\n    {\n        return false;\n        return true;\n    }\n}\n" } }, (x) => {
    assignment(x, { skills: null, part: null });
    x.prompt("haal die regel weg");
    assert.deepEqual(green(() => { assert.equal(edit(x, "Domain/Bank.cs", "        return false;\n", ""), "allow"); x.write("Domain/Bank.cs", fs.readFileSync(x.p.abs("Domain/Bank.cs"), "utf8").replace("        return false;\n", "")); }, x), [0, 1]);
  });
  // The learner's new class in a file of its own is still the learner's new work.
  const rol = "public class Rol : Lid\n{\n    public int Nr;\n}\n", lid = "public class Lid\n{\n}\n";
  run({ files: { "Domain/Lid.cs": lid } }, (x) => {
    assignment(x, { skills: null, part: '[onderdeel "Rollenbeheer" #ood.overerving "Domain/**"]' });
    x.write("Domain/Begin.cs", "public abstract class Begin { }\n"); x.prompt("af: begin van Rollenbeheer");
    x.write("Domain/Lid.cs", lid + rol);
    claude(x, "Domain/Rol.cs", rol);
    assert.equal(edit(x, "Domain/Lid.cs", rol, ""), "allow"); x.write("Domain/Lid.cs", lid);
    x.prompt("af: Rollenbeheer");
    assert.equal(x.of("task").length, 2);
  });
});

test("an assignment is one piece of work: 'werk: ...' in it names a part, and moves nothing to another work", () => {
  run({}, (x) => {
    assignment(x, { skills: null, part: '[onderdeel "R1 lenen" #ood.exceptions "Domain/**"]\n[onderdeel "R2 leden" #ood.overerving "Leden/**"]' });
    assert.match(x.ctx(x.prompt("werk: 4127 Geheime klus")), /Dit project is één beoordeelde opdracht/);
    assert.match(x.ctx(x.prompt("werk: R2")), /gaat nu verder met het onderdeel "R2 leden"/);
    x.write("Domain/Boek.cs", "public class Boek\n{\n    void M() { throw new Exception(); }\n}\n");
    x.prompt("af: te laat weigeren");
    assert.match(x.last("task").work, /^graded:/);
    assert.equal(x.last("task").part, "R1 lenen");
    const out = path.join(x.p.root, "out.json");
    runNode(path.join(HARNESS, "export.mjs"), [x.p.root, "--out", out, "--allow-untranslated"], { env: x.p.env, cwd: x.p.root });
    const text = fs.readFileSync(out, "utf8");
    assert.doesNotMatch(text, /Geheime klus/);
    assert.equal(JSON.parse(text).works[0].parts.length, 2);
  });
});

test("'Claude bouwt' also holds for the commands of that part, and the Dutch unit tests are code", () => {
  const git = skill("devops.git", "L4", { title: "Versiebeheer met Git", ...EARNED }), web = skill("web.aspnet", "L4", { title: "ASP.NET Core", ...EARNED });
  const tests = { level: "L4", ...EARNED, title: "Unit tests (NUnit): grenswaarden, TDD, testplan" };
  run({ levels: { "test.unit-tests": tests }, extra: [git, web] }, (x) => {
    assignment(x, { skills: ["devops.git", "web.aspnet", "test.unit-tests"], part: null });
    all(x, ["git commit -m x", "dotnet new webapi -o Web"], "deny");
    x.answer('[onderdeel "Repo" #devops.git ".gitignore"]\n[onderdeel "Web" #web.aspnet "Web/**"]\n[onderdeel "Tests" #test.unit-tests "Domain.Test/**"]'); x.prompt("ja, klopt");
    all(x, ["git commit -m x", "git push", "git merge main", "dotnet new webapi -o Web", "gh pr create --fill"], "allow");
    // Not what brings in work from elsewhere, turns checks off or overwrites the history, and a merge only after a yes.
    all(x, ["git am /tmp/x.mbox", "git pull /tmp/ander main", "git push --force", "git push -f", "git push origin +main", "git commit --no-verify -m x", "git config core.hooksPath /tmp/h", "git update-index --cacheinfo 100644,abc,ai-verantwoording/goedkeuringen.json", "gh pr review 3 --approve"], "deny");
    all(x, ["gh pr merge 3", "gh repo edit --visibility public"], "ask");
    assert.equal(write(x, "Domain.Test/T.cs", "[TestFixture]\npublic class T\n{\n    [Test] public void A() { }\n}\n"), "allow");
    assert.equal(shell(x, "gh issue create --title x"), "deny");
  });
});

test("an output that a program names itself is a write too", () => {
  run({}, (x) => {
    assignment(x, { skills: null, part: null });
    all(x, ["sort -o Domain/A.cs /tmp/x.cs", "git show HEAD:x --output=Domain/A.cs", "openssl enc -out Domain/A.cs", "awk 'BEGIN{print \"class A {}\" > \"Domain/A.cs\"}'"], "deny");
    all(x, ["az webapp list -o table", "grep -o Domain/A.cs README.md", "awk '$3 > 5' data.csv", "git diff", "sort data.csv"], "allow");
  });
});
