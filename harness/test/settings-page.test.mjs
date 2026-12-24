// The settings page of 23 Dec 2026 (site-src/settings/): the GitHub calls with a fake fetch, the texts in both
// languages, the web rules of the security check, and the documentation of every rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { HARNESS } from "./helpers.mjs";
import { webRules, contentRules } from "../security-check.mjs";
import * as R from "../core/ruleset.mjs";

const REPO = path.dirname(HARNESS);
const PAGE = path.join(REPO, "site-src", "settings");
const GH = await import(new URL("../../site-src/settings/github.js", import.meta.url).href);
const { TEXT } = await import(new URL("../../site-src/settings/texts.js", import.meta.url).href);
const TOKEN = "github_pat_" + "A1b2C3d4E5".repeat(4);

// A fake fetch: routes "METHOD /path" -> [status, body]; it records every call.
function fakeFetch(routes) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url, ...init, body: init.body === undefined ? undefined : JSON.parse(init.body) });
    const key = `${init.method} ${url.replace(GH.API, "")}`;
    if (!(key in routes)) throw new Error(`no route for ${key}`);
    const [status, body] = routes[key];
    if (status === "throw") throw new TypeError("Failed to fetch");
    return { status, ok: status >= 200 && status < 300, json: async () => body };
  };
  return { f, calls };
}

test("texts: both languages have the same keys, lists and placeholders", () => {
  const shape = (o, pre = "") => Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" && !Array.isArray(v) ? shape(v, `${pre}${k}.`) : [[`${pre}${k}`, v]]));
  const nl = new Map(shape(TEXT.nl)), en = new Map(shape(TEXT.en));
  assert.deepEqual([...nl.keys()].sort(), [...en.keys()].sort());
  const ph = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
  for (const [k, v] of nl) {
    if (Array.isArray(v)) assert.equal(v.length, en.get(k).length, k);
    else assert.equal(ph(v), ph(en.get(k)), k);
  }
});

test("base64 of UTF-8, the form of a token and of a repo", () => {
  const s = "Beoordeeld werk → é ü ✓";
  assert.equal(GH.b64decode(GH.b64encode(s)), s);
  assert.equal(GH.b64decode(GH.b64encode(s).replace(/(.{8})/g, "$1\n")), s, "the API wraps its base64");
  assert.match(TOKEN, GH.TOKEN_RE);
  assert.match("ghp_" + "a".repeat(36), GH.TOKEN_RE);
  for (const bad of ["hallo", "github_pat_kort", `${TOKEN} `, `Bearer ${TOKEN}`]) assert.doesNotMatch(bad, GH.TOKEN_RE, bad);
  assert.equal(GH.repoPath(" student/leerharnas-config "), "student/leerharnas-config");
  assert.equal(GH.repoPath("student/../x"), null);
  assert.equal(GH.repoPath("a b/c"), null);
});

test("connect: only to api.github.com, with the token as Bearer and no cookies; a public repo is refused", async () => {
  const ok = fakeFetch({ "GET /user": [200, { login: "student" }], "GET /repos/student/leerharnas-config": [200, { private: true, full_name: "student/leerharnas-config" }] });
  const r = await GH.connect(GH.client(TOKEN, { fetch: ok.f }), "student/leerharnas-config");
  assert.deepEqual(r, { ok: true, login: "student", repo: "student/leerharnas-config", private: true });
  for (const c of ok.calls) {
    assert.ok(c.url.startsWith("https://api.github.com/"), c.url);
    assert.equal(c.headers.Authorization, `Bearer ${TOKEN}`);
    assert.equal(c.credentials, "omit");
    assert.equal(c.referrerPolicy, "no-referrer");
  }
  const pub = fakeFetch({ "GET /user": [200, { login: "student" }], "GET /repos/student/open": [200, { private: false }] });
  assert.equal((await GH.connect(GH.client(TOKEN, { fetch: pub.f }), "student/open")).reason, "public");
  const bad = fakeFetch({ "GET /user": [401, { message: "Bad credentials" }] });
  assert.equal((await GH.connect(GH.client(TOKEN, { fetch: bad.f }), "student/x")).reason, "token");
  const missing = fakeFetch({ "GET /user": [200, { login: "s" }], "GET /repos/s/x": [404, {}] });
  assert.equal((await GH.connect(GH.client(TOKEN, { fetch: missing.f }), "s/x")).reason, "notFound");
  const none = fakeFetch({});
  assert.equal((await GH.connect(GH.client(TOKEN, { fetch: none.f }), "geen repo")).reason, "repoForm");
  assert.equal(none.calls.length, 0, "a bad repo name goes nowhere");
  const offline = fakeFetch({ "GET /user": ["throw"] });
  assert.equal((await GH.connect(GH.client(TOKEN, { fetch: offline.f }), "s/x")).reason, "network");
});

test("load: missing, found and invalid", async () => {
  const path_ = "GET /repos/s/c/contents/config.json";
  const cfg = R.configFile(R.effective({ "ladder.timer": { L2: false } }));
  let f = fakeFetch({ [path_]: [404, {}] });
  assert.equal((await GH.load(GH.client(TOKEN, { fetch: f.f }), "s/c")).state, "missing");
  f = fakeFetch({ [path_]: [200, { sha: "abc", content: GH.b64encode(JSON.stringify(cfg)) }] });
  const found = await GH.load(GH.client(TOKEN, { fetch: f.f }), "s/c");
  assert.equal(found.state, "found");
  assert.equal(found.sha, "abc");
  assert.equal(R.isOn(found.rules, "ladder.timer", "L2"), false);
  f = fakeFetch({ [path_]: [200, { sha: "def", content: GH.b64encode("{ kapot") }] });
  const invalid = await GH.load(GH.client(TOKEN, { fetch: f.f }), "s/c");
  assert.deepEqual([invalid.state, invalid.sha], ["invalid", "def"], "the sha, so a save can replace the file");
  f = fakeFetch({ [path_]: [403, {}] });
  assert.deepEqual(await GH.load(GH.client(TOKEN, { fetch: f.f }), "s/c"), { state: "error", reason: "forbidden" });
});

test("save: the whole matrix with its history, the sha of the old file, and a conflict", async () => {
  const previous = R.configFile(R.defaults(), { now: "2026-12-20T10:00:00.000Z" });
  const matrix = R.effective({ "session.diary": { practice: false } });
  const f = fakeFetch({ "PUT /repos/s/c/contents/config.json": [200, { content: { sha: "new" } }] });
  const r = await GH.save(GH.client(TOKEN, { fetch: f.f }), "s/c", { matrix, previous, sha: "old", now: "2026-12-23T10:00:00.000Z" });
  assert.equal(r.ok, true);
  assert.equal(r.sha, "new");
  const body = f.calls[0].body;
  assert.equal(body.sha, "old");
  assert.equal(body.message, "leerharnas: 1 rule change (settings page)");
  const file = JSON.parse(GH.b64decode(body.content));
  assert.equal(R.validateConfig(file).ok, true);
  assert.equal(file.rules["session.diary"].practice, false);
  assert.deepEqual(file.history.at(-1), { at: "2026-12-23T10:00:00.000Z", changes: [{ rule: "session.diary", mode: "practice", from: true, to: false }] });
  const fresh = fakeFetch({ "PUT /repos/s/c/contents/config.json": [201, { content: { sha: "x" } }] });
  await GH.save(GH.client(TOKEN, { fetch: fresh.f }), "s/c", { matrix });
  assert.equal("sha" in fresh.calls[0].body, false, "a new file has no sha");
  const conflict = fakeFetch({ "PUT /repos/s/c/contents/config.json": [409, {}] });
  assert.equal((await GH.save(GH.client(TOKEN, { fetch: conflict.f }), "s/c", { matrix, sha: "old" })).reason, "conflict");
  assert.equal(R.validateConfig(JSON.parse(GH.fileText(matrix))).ok, true, "the download is the same file");
});

test("every element the script addresses is in the page, and every text key it uses exists", () => {
  const app = fs.readFileSync(path.join(PAGE, "app.js"), "utf8");
  const html = fs.readFileSync(path.join(PAGE, "index.html"), "utf8");
  const inPage = new Set([...html.matchAll(/\sid="([a-z0-9-]+)"/g)].map((m) => m[1]));
  const used = [...app.matchAll(/(?:\$|setText|message|getElementById)\("([a-z0-9-]+)"/g)].map((m) => m[1]);
  assert.ok(used.length > 40, "the script addresses the page by id");
  assert.deepEqual([...new Set(used)].filter((id) => !inPage.has(id)), [], "ids the page lacks");
  // t.<key> and T().<key>: a key that is missing shows "undefined" on the page.
  const keys = [...app.matchAll(/\b(?:t|T\(\))\.([a-zA-Z]+)\b/g)].map((m) => m[1]);
  assert.ok(keys.length > 30);
  for (const lang of ["nl", "en"]) assert.deepEqual([...new Set(keys)].filter((k) => !(k in TEXT[lang])), [], lang);
});

test("the page passes the strict web rules: CSP, no inline script, no HTML sinks, no secrets", () => {
  const files = fs.readdirSync(PAGE);
  for (const f of ["index.html", "app.js", "github.js", "texts.js", "ruleset.js", "style.css", "config.schema.json"]) assert.ok(files.includes(f), f);
  for (const f of files) {
    const text = fs.readFileSync(path.join(PAGE, f), "utf8");
    const findings = [...webRules(`site-src/settings/${f}`, text), ...contentRules(`site-src/settings/${f}`, text)].filter((x) => x.level !== "OK");
    assert.deepEqual(findings.map((x) => `${x.level} ${x.rule} ${x.line}`), [], f);
  }
  const html = fs.readFileSync(path.join(PAGE, "index.html"), "utf8");
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(csp, /(^|; )connect-src https:\/\/api\.github\.com(;|$)/, "the GitHub API is the only other host");
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.match(csp, /form-action 'none'/);
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
  assert.ok(webRules("site-src/settings/app.js", "el.innerHTML = x;").some((x) => x.level === "BLOKKEER"), "settings/ is strict, like the dashboard");
  const app = fs.readFileSync(path.join(PAGE, "app.js"), "utf8");
  // The whole site is one origin: storage would let any page of it read the token. Only the theme is stored.
  assert.doesNotMatch(app, /sessionStorage\s*[.[]/, "the token stays in the memory of the page");
  assert.deepEqual([...app.matchAll(/localStorage\.setItem\(([^,]+),/g)].map((m) => m[1].trim()), ['"leerharnas-theme"']);
  assert.doesNotMatch(app, /console\.(log|info|debug)/, "nothing is logged");
});

test("the page scripts parse as modules", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "leerharnas-page-"));
  try {
    for (const f of ["app.js", "github.js", "texts.js", "ruleset.js"]) {
      const copy = path.join(dir, f.replace(/\.js$/, ".mjs"));
      fs.copyFileSync(path.join(PAGE, f), copy);
      const r = spawnSync(process.execPath, ["--check", copy], { encoding: "utf8" });
      assert.equal(r.status, 0, `${f}: ${r.stderr}`);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("the documentation names every rule, in both languages, and both pages are in the navigation", () => {
  for (const lang of ["en", "nl"]) {
    const doc = fs.readFileSync(path.join(REPO, "docs", lang, "settings-page.md"), "utf8");
    for (const r of R.RULES) assert.ok(doc.includes(`\`${r.id}\``), `${lang}: ${r.id}`);
    assert.ok(fs.existsSync(path.join(REPO, "docs", lang, "architecture-review.md")), `${lang}: review`);
  }
  const mk = fs.readFileSync(path.join(REPO, "mkdocs.yml"), "utf8");
  assert.equal((mk.match(/settings-page\.md/g) ?? []).length, 2, "en and nl nav");
  assert.equal((mk.match(/architecture-review\.md/g) ?? []).length, 2, "en and nl nav");
});
