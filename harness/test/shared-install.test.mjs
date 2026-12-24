// The shared install (review of 24 Dec 2026): the code once per user in ~/.claude/leerharnas/harness/, a stub per
// script in every folder that uses it. Every test has its own fake home folder (HOME and USERPROFILE), so nothing
// here touches the real ~/.claude/.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { HARNESS, run, makeProject, decision } from "./helpers.mjs";

const INSTALL = path.join(HARNESS, "install.mjs");
const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `leerharnas-shared-${name}-`));
const rm = (...dirs) => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); };
const slash = (p) => p.split(path.sep).join("/");
const read = (p) => fs.readFileSync(p, "utf8");
const json = (p) => JSON.parse(read(p));

function setup() {
  const home = tmp("home");
  // No LEERHARNAS_* from the test runner: the stubs name the folder themselves.
  const env = Object.fromEntries(Object.entries({ ...process.env, HOME: home, USERPROFILE: home }).filter(([k]) => !/^LEERHARNAS_/.test(k)));
  const code = path.join(home, ".claude", "leerharnas", "harness");
  const install = (folder, ...args) => run(INSTALL, [folder, "--lang", "nl", ...args], { env });
  const stub = (folder, script, { input, args = [] } = {}) =>
    run(path.join(folder, ".claude", "hooks", script), args, { input: input === undefined ? "" : JSON.stringify(input), env, cwd: folder });
  return { home, env, code, install, stub, cleanup: () => rm(home) };
}
const shell = (folder, command) => ({ session_id: "t1", hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd: folder });

test("--shared: a stub per script in the folder, the code once in ~/.claude/leerharnas/harness/, the folder in folders.json", () => {
  const s = setup();
  const a = tmp("a");
  try {
    let r = s.install(a, "--shared", "--dry-run");
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /gedeelde installatie/);
    assert.match(r.stdout, /~\/\.claude\/leerharnas\/harness\/core\/lib\.mjs/);
    assert.equal(fs.existsSync(s.code), false, "a dry run writes nothing");
    r = s.install(a, "--shared", "--yes");
    assert.equal(r.code, 0, r.stderr);
    // The folder: a stub per script that starts, no core, no modules and no messages of its own; the hooks in
    // settings.json as always.
    assert.equal(fs.existsSync(path.join(a, ".claude", "core")), false);
    assert.equal(fs.existsSync(path.join(a, ".claude", "hooks", "i18n")), false);
    const stubs = fs.readdirSync(path.join(a, ".claude", "hooks")).sort();
    assert.deepEqual(stubs, ["check.mjs", "commit-log.mjs", "guard.mjs", "prompt-gate.mjs", "reflect-gate.mjs", "scaffold.mjs", "session-end.mjs", "session-start.mjs", "skill.mjs"]);
    // Every script that the rules, the skills or the agent name has its stub.
    const named = new Set();
    for (const dir of [path.join(a, ".claude", "skills"), path.join(a, ".claude", "agents")]) {
      for (const f of fs.readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith(".md"))) {
        for (const m of read(path.join(dir, String(f))).matchAll(/\.claude\/hooks\/([\w-]+\.mjs)/g)) named.add(m[1]);
      }
    }
    for (const m of read(path.join(a, ".claude", "leerharnas.md")).matchAll(/\.claude\/hooks\/([\w-]+\.mjs)/g)) named.add(m[1]);
    assert.ok(named.size >= 3, [...named].join(" "));
    for (const f of named) assert.ok(stubs.includes(f), `${f} is named, but has no stub`);
    for (const f of stubs) {
      const text = read(path.join(a, ".claude", "hooks", f));
      assert.match(text, /"leerharnas", "harness", "hooks", /, f);
      assert.ok(!text.includes(s.home) && !text.includes(slash(s.home)) && !text.includes(a), `${f}: no path of this computer`);
      assert.ok(text.length < 1500, `${f} is a stub`);
    }
    const settings = json(path.join(a, ".claude", "settings.json"));
    assert.equal(settings.hooks.PreToolUse[0].hooks[0].command, 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/guard.mjs"');
    // The shared code: the same files as the source, a manifest with its hash, and the folder in folders.json.
    assert.equal(read(path.join(s.code, "core", "lib.mjs")), read(path.join(HARNESS, "core", "lib.mjs")));
    assert.equal(read(path.join(s.code, "hooks", "i18n", "en.json")), read(path.join(HARNESS, "i18n", "en.json")));
    assert.ok(fs.existsSync(path.join(s.code, "hosts", "opencode", "messages.mjs")), "replay --opencode works from the shared code");
    const shared = json(path.join(s.code, "leerharnas.json"));
    assert.match(shared.hash, /^[0-9a-f]{16}$/);
    assert.ok(shared.files["core/guard.mjs"]);
    const own = json(path.join(a, ".claude", "leerharnas.json"));
    assert.equal(own.shared, true);
    assert.equal(own.codeHash, shared.hash);
    assert.deepEqual(json(path.join(s.home, ".claude", "leerharnas", "folders.json")).folders, [slash(a)]);
    // The record is in the folder, as always.
    assert.ok(fs.existsSync(path.join(a, ".learning", "skills.json")));
    // A second run changes nothing.
    r = s.install(a, "--update", "--yes");
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /Alles is al bijgewerkt/);
  } finally { rm(a); s.cleanup(); }
});

test("the stubs run the shared code on the folder's own record: session start, guard, CLI, scaffold and commit-log", () => {
  const s = setup();
  const a = tmp("a");
  try {
    assert.equal(s.install(a, "--shared", "--yes").code, 0);
    let r = s.stub(a, "session-start.mjs", { input: { session_id: "s1", source: "startup", cwd: a } });
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.json.systemMessage, /^Leerharnas: \d+ vaardigheden/);
    assert.ok(fs.readFileSync(path.join(a, ".learning", "state", "events.jsonl"), "utf8").includes("effort-intro"), "events in the folder's record");
    // The guard protects the folder's record and its stubs.
    r = s.stub(a, "guard.mjs", { input: { session_id: "s1", hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: path.join(a, ".learning", "skills.json"), content: "{}" }, cwd: a } });
    assert.equal(decision(r), "deny");
    r = s.stub(a, "guard.mjs", { input: { session_id: "s1", hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: path.join(a, ".claude", "hooks", "guard.mjs"), old_string: "a", new_string: "b" }, cwd: a } });
    assert.equal(decision(r), "deny");
    // ... and the shared code, which runs only through the stubs.
    r = s.stub(a, "guard.mjs", { input: shell(a, `node "${slash(path.join(s.code, "hooks", "reflect-gate.mjs"))}"`) });
    assert.equal(decision(r), "deny");
    assert.match(r.json.hookSpecificOutput.permissionDecisionReason, /alleen via de bestanden in \.claude\/hooks\//);
    r = s.stub(a, "guard.mjs", { input: shell(a, "node ~/.claude/leerharnas/harness/hooks/skill.mjs status") });
    assert.equal(decision(r), "deny");
    r = s.stub(a, "guard.mjs", { input: shell(a, "cd ~/.claude/leerharnas/harness/hooks && node skill.mjs status") });
    assert.equal(decision(r), "deny");
    r = s.stub(a, "guard.mjs", { input: shell(a, "cat ~/.claude/leerharnas/harness/hooks/skill.mjs | node --input-type=module") });
    assert.equal(decision(r), "deny");
    // Reading it is free; writing there meets the protection of ~/.claude/leerharnas/ (#61).
    assert.equal(s.stub(a, "guard.mjs", { input: shell(a, "cat ~/.claude/leerharnas/harness/core/guard.mjs") }).stdout, "");
    r = s.stub(a, "guard.mjs", { input: shell(a, "cp x.mjs ~/.claude/leerharnas/harness/core/guard.mjs") });
    assert.equal(decision(r), "deny");
    assert.doesNotMatch(r.json.hookSpecificOutput.permissionDecisionReason, /draait alleen via/);
    r = s.stub(a, "guard.mjs", { input: { session_id: "s1", hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: path.join(s.code, "core", "guard.mjs"), content: "x" }, cwd: a } });
    assert.equal(decision(r), "deny", "the shared code is the learner's, like ~/.claude/leerharnas/");
    assert.equal(decision(s.stub(a, "guard.mjs", { input: shell(a, "node .claude/hooks/skill.mjs status") })), "allow");
    // The CLI through its stub.
    r = s.stub(a, "skill.mjs", { args: ["list"] });
    assert.equal(r.code, 0, r.stderr);
    assert.ok(r.stdout.trim().length > 0);
    // commit-log.mjs and scaffold.mjs start their main() only when started directly: through the stub they do too.
    for (const [script, args] of [["scaffold.mjs", []], ["commit-log.mjs", ["--dry-run"]]]) {
      const viaStub = s.stub(a, script, { args });
      const direct = run(path.join(HARNESS, "hooks", script), args, { env: { ...s.env, LEERHARNAS_ROOT: a }, cwd: a });
      assert.equal(viaStub.code, direct.code, script);
      assert.equal(viaStub.stdout + viaStub.stderr, direct.stdout + direct.stderr, script);
      assert.ok((viaStub.stdout + viaStub.stderr).trim().length > 0, `${script} ran its main()`);
    }
  } finally { rm(a); s.cleanup(); }
});

test("a second folder shares the code; an update reaches both, and the other folder hears that its rules are behind", () => {
  const s = setup();
  const a = tmp("a"), b = tmp("b");
  try {
    assert.equal(s.install(a, "--shared", "--yes").code, 0);
    let r = s.install(b, "--shared", "--yes");
    assert.equal(r.code, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /nieuw\s+~\/\.claude\/leerharnas\/harness\//, "the shared code is already there");
    assert.match(r.stdout, /ongewijzigd\s+~\/\.claude\/leerharnas\/harness\/\s+\(\d+ bestanden van de gedeelde code\)/, "one line for the unchanged shared code");
    assert.deepEqual(json(path.join(s.home, ".claude", "leerharnas", "folders.json")).folders, [slash(a), slash(b)]);
    // An older shared file: the update of folder a replaces it, says that b uses it too, and keeps a backup.
    const file = path.join(s.code, "core", "patterns.mjs");
    fs.writeFileSync(file, read(file) + "\n// old\n");
    r = s.install(a, "--update", "--yes");
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, new RegExp(`vervangen\\s+~/\\.claude/leerharnas/harness/core/patterns\\.mjs\\s+\\(gedeelde code, lokaal aangepast, backup; ook voor: [^)]*${path.basename(b)}`));
    assert.equal(read(file), read(path.join(HARNESS, "core", "patterns.mjs")));
    // The backup of that update (the install of b made one too, of folders.json, maybe in another second).
    const backupRoot = path.join(s.home, ".claude", "leerharnas", "backup");
    const withFile = fs.readdirSync(backupRoot).filter((d) => fs.existsSync(path.join(backupRoot, d, "harness", "core", "patterns.mjs")));
    assert.equal(withFile.length, 1);
    assert.match(read(path.join(backupRoot, withFile[0], "harness", "core", "patterns.mjs")), /\/\/ old/);
    // Folder b: its rules were written with other code (another hash): the session start says so.
    const m = json(path.join(b, ".claude", "leerharnas.json"));
    fs.writeFileSync(path.join(b, ".claude", "leerharnas.json"), JSON.stringify({ ...m, codeHash: "0000000000000000" }));
    r = s.stub(b, "session-start.mjs", { input: { session_id: "s2", source: "startup", cwd: b } });
    assert.match(r.json.systemMessage, /gedeelde code van de harnas is bijgewerkt, maar de regels en skills in deze map nog niet/);
    r = s.stub(a, "session-start.mjs", { input: { session_id: "s3", source: "startup", cwd: a } });
    assert.doesNotMatch(r.json.systemMessage, /gedeelde code van de harnas is bijgewerkt/);
    // The update of b brings its rules up to date.
    r = s.install(b, "--update", "--yes");
    assert.equal(r.code, 0, r.stderr);
    assert.equal(json(path.join(b, ".claude", "leerharnas.json")).codeHash, json(path.join(s.code, "leerharnas.json")).hash);
  } finally { rm(a, b); s.cleanup(); }
});

test("#30: a change of the shared code waits for a running session in another folder that uses it", () => {
  const s = setup();
  const a = tmp("a"), b = tmp("b");
  try {
    assert.equal(s.install(a, "--shared", "--yes").code, 0);
    assert.equal(s.install(b, "--shared", "--yes").code, 0);
    fs.mkdirSync(path.join(b, ".learning", "state"), { recursive: true });
    fs.writeFileSync(path.join(b, ".learning", "state", "session-live.json"), JSON.stringify({ lastActiveAt: Date.now() }));
    const file = path.join(s.code, "core", "patterns.mjs");
    fs.writeFileSync(file, "// old\n");
    let r = s.install(a, "--update", "--yes");
    assert.equal(r.code, 1);
    assert.match(r.stdout, new RegExp(`oefensessie in [^\\n]*${path.basename(b)}`));
    assert.equal(read(file), "// old\n", "nothing changed");
    r = s.install(a, "--update", "--yes", "--force");
    assert.equal(r.code, 0, r.stderr);
    assert.equal(read(file), read(path.join(HARNESS, "core", "patterns.mjs")));
    // Without a change of the shared code, b's session is not in the way of a's update.
    r = s.install(a, "--update", "--yes");
    assert.equal(r.code, 0, r.stderr);
  } finally { rm(a, b); s.cleanup(); }
});

test("without the shared code the harness is off: the session start says so, a hook lets through, the CLI stops", () => {
  const s = setup();
  const a = tmp("a");
  try {
    assert.equal(s.install(a, "--shared", "--yes").code, 0);
    rm(s.code);
    let r = s.stub(a, "session-start.mjs", { input: { session_id: "s1", source: "startup", cwd: a } });
    assert.equal(r.code, 0);
    assert.match(r.json.systemMessage, /de gedeelde code ontbreekt[\s\S]*de harnas staat uit/);
    assert.equal(r.json.hookSpecificOutput.additionalContext, r.json.systemMessage);
    r = s.stub(a, "guard.mjs", { input: { session_id: "s1", hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: path.join(a, ".learning", "skills.json"), content: "{}" }, cwd: a } });
    assert.equal(r.code, 0);
    assert.equal(r.stdout, "");
    r = s.stub(a, "skill.mjs", { args: ["status"] });
    assert.equal(r.code, 1);
    assert.match(r.stderr, /gedeelde code ontbreekt/);
    // The update puts it back.
    r = s.install(a, "--update", "--yes");
    assert.equal(r.code, 0, r.stderr);
    assert.equal(s.stub(a, "skill.mjs", { args: ["list"] }).code, 0);
  } finally { rm(a); s.cleanup(); }
});

test("from a copy to the shared code and back, with backups; the list of folders follows", () => {
  const s = setup();
  const a = tmp("a");
  try {
    assert.equal(s.install(a, "--yes").code, 0);
    assert.ok(fs.existsSync(path.join(a, ".claude", "core", "lib.mjs")), "a copy by default");
    let r = s.install(a, "--update", "--shared", "--yes");
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /verwijderen\s+\.claude\/core\/lib\.mjs\s+\(staat nu in de gedeelde code, backup\)/);
    assert.match(r.stdout, /vervangen\s+\.claude\/hooks\/guard\.mjs\s+\(wordt een verwijsbestand naar de gedeelde code, backup\)/);
    assert.doesNotMatch(r.stdout, /ook voor:/, "no other folders: the plan does not name any");
    assert.equal(fs.existsSync(path.join(a, ".claude", "core")), false);
    assert.equal(fs.existsSync(path.join(a, ".claude", "hooks", "i18n")), false);
    assert.equal(fs.existsSync(path.join(a, ".claude", "hooks", "lib.mjs")), false, "a module, no stub");
    const stamp = fs.readdirSync(path.join(a, ".claude", "leerharnas-backup"))[0];
    assert.equal(read(path.join(a, ".claude", "leerharnas-backup", stamp, ".claude", "core", "lib.mjs")), read(path.join(HARNESS, "core", "lib.mjs")));
    assert.equal(json(path.join(a, ".claude", "leerharnas.json")).shared, true);
    assert.deepEqual(json(path.join(s.home, ".claude", "leerharnas", "folders.json")).folders, [slash(a)]);
    // --update keeps the choice; --copy goes back.
    r = s.install(a, "--update", "--yes");
    assert.match(r.stdout, /Alles is al bijgewerkt/);
    r = s.install(a, "--update", "--copy", "--yes");
    assert.equal(r.code, 0, r.stderr);
    assert.equal(read(path.join(a, ".claude", "hooks", "guard.mjs")), read(path.join(HARNESS, "hooks", "guard.mjs")));
    assert.ok(fs.existsSync(path.join(a, ".claude", "core", "lib.mjs")));
    const own = json(path.join(a, ".claude", "leerharnas.json"));
    assert.equal(own.shared, undefined);
    assert.equal(own.codeHash, undefined);
    assert.deepEqual(json(path.join(s.home, ".claude", "leerharnas", "folders.json")).folders, []);
    assert.ok(fs.existsSync(path.join(s.code, "core", "lib.mjs")), "the shared code stays for other folders");
  } finally { rm(a); s.cleanup(); }
});

test("--shared is for Claude Code only, not with --user-guard, and not together with --copy", () => {
  const s = setup();
  const a = tmp("a");
  try {
    for (const args of [["--shared", "--host", "opencode"], ["--shared", "--host", "both"], ["--shared", "--copy"], ["--shared", "--user-guard"]]) {
      const r = s.install(a, ...args, "--yes");
      assert.equal(r.code, 1, args.join(" "));
      assert.match(r.stderr, /--shared|--copy/, args.join(" "));
    }
    assert.equal(fs.existsSync(path.join(s.home, ".claude", "leerharnas")), false);
  } finally { rm(a); s.cleanup(); }
});

test("the guard refuses the harness's own variables in a command, in every folder", () => {
  const p = makeProject();
  try {
    for (const cmd of [
      "LEERHARNAS_ROOT=. node ../harness/hooks/reflect-gate.mjs",
      "env LEERHARNAS_DATA=/tmp/x node .claude/hooks/skill.mjs list",
      "export LEERHARNAS_ROOT=$PWD",
      "echo $LEERHARNAS_HOST",
    ]) {
      const r = p.hook("guard.mjs", shell(p.root, cmd));
      assert.equal(decision(r), "deny", cmd);
      assert.match(r.json.hookSpecificOutput.permissionDecisionReason, /LEERHARNAS_ROOT, LEERHARNAS_DATA en LEERHARNAS_HOST/, cmd);
    }
    const ps = p.hook("guard.mjs", { ...shell(p.root, '$env:LEERHARNAS_ROOT = "C:\\x"; node a.mjs'), tool_name: "PowerShell" });
    assert.equal(decision(ps), "deny");
    // The privacy terms of the export are not one of them, and a line that only reads may name them (#71).
    for (const cmd of ["LEERHARNAS_PRIVATE=x echo hi", "grep -rn LEERHARNAS_ROOT .claude", "grep -c LEERHARNAS_DATA a.mjs | wc -l"]) {
      assert.notEqual(decision(p.hook("guard.mjs", shell(p.root, cmd))), "deny", cmd);
    }
    assert.equal(decision(p.hook("guard.mjs", shell(p.root, "grep -l LEERHARNAS_ROOT a.mjs | xargs node"))), "deny");
  } finally { p.cleanup(); }
});
