// The GitHub calls of the settings page, without the DOM: app.js imports this module, and
// harness/test/settings-page.test.mjs runs it in Node with a fake fetch.
//
// The page only talks to api.github.com (its CSP allows no other host), with a fine-grained personal access token
// that the learner made for one private repo, with Contents read and write. The token is not stored here.
import { REPO_RE, CONFIG_PATH, validateConfig, effective, diff, configFile } from "./ruleset.js";

export const API = "https://api.github.com";
const ID = "[A-Za-z0-9_]";
// A token as GitHub writes it: fine-grained (github_pat_...) or classic (ghp_...). Only a check of the form.
export const TOKEN_RE = new RegExp(`^(github_pat_${ID}{20,255}|gh[pousr]_${ID}{20,255})$`);

// Base64 of UTF-8 text, both ways (the contents API uses base64).
export function b64encode(text) {
  const bytes = new TextEncoder().encode(String(text));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
export function b64decode(b64) {
  const bin = atob(String(b64).replace(/\s+/g, ""));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

// "owner/name" for a URL path, or null.
export function repoPath(repo) {
  const r = String(repo ?? "").trim();
  if (!REPO_RE.test(r)) return null;
  return r.split("/").map(encodeURIComponent).join("/");
}

export function client(token, { fetch: f = globalThis.fetch } = {}) {
  async function call(method, path, body) {
    let res;
    try {
      res = await f(`${API}${path}`, {
        method,
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
    } catch {
      return { status: 0, ok: false, data: null };
    }
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    return { status: res.status, ok: res.ok, data };
  }
  return {
    user: () => call("GET", "/user"),
    repo: (p) => call("GET", `/repos/${p}`),
    getFile: (p) => call("GET", `/repos/${p}/contents/${CONFIG_PATH}`),
    putFile: (p, body) => call("PUT", `/repos/${p}/contents/${CONFIG_PATH}`, body),
  };
}

// The reason of a failed call, as a word the page translates.
export function failure(status) {
  if (status === 0) return "network";
  if (status === 401) return "token";
  if (status === 403) return "forbidden";
  if (status === 404) return "notFound";
  if (status === 409 || status === 422) return "conflict";
  return "other";
}

// Sign in: the user of the token and the repo, which must be private and writable.
// Returns { ok: true, login, repo, private: true } or { ok: false, reason }.
export async function connect(gh, repo) {
  const p = repoPath(repo);
  if (!p) return { ok: false, reason: "repoForm" };
  const u = await gh.user();
  if (!u.ok) return { ok: false, reason: failure(u.status) };
  const r = await gh.repo(p);
  if (!r.ok) return { ok: false, reason: failure(r.status) };
  if (r.data?.private !== true) return { ok: false, reason: "public" };
  return { ok: true, login: String(u.data?.login ?? ""), repo: String(r.data?.full_name ?? repo), private: true };
}

// The config in the repo: { state: "found", config, rules, sha, warnings } | { state: "missing" } | { state: "invalid", errors }
// | { state: "error", reason }.
export async function load(gh, repo) {
  const p = repoPath(repo);
  if (!p) return { state: "error", reason: "repoForm" };
  const r = await gh.getFile(p);
  if (r.status === 404) return { state: "missing" };
  if (!r.ok) return { state: "error", reason: failure(r.status) };
  let config;
  try { config = JSON.parse(b64decode(r.data?.content ?? "").replace(/^\uFEFF/, "")); } catch { return { state: "invalid", errors: [{ code: "json" }], sha: r.data?.sha ?? null }; }
  const v = validateConfig(config);
  if (!v.ok) return { state: "invalid", errors: v.errors, sha: r.data?.sha ?? null };
  return { state: "found", config, rules: effective(v.rules), sha: String(r.data?.sha ?? ""), warnings: v.warnings };
}

// Save: the whole matrix, with the history of changes. `previous` is the config that was loaded (or null), `sha`
// its blob sha (or null for a new file). Returns { ok, sha, file, changes } or { ok: false, reason }.
export async function save(gh, repo, { matrix, previous = null, sha = null, now = new Date().toISOString() }) {
  const p = repoPath(repo);
  if (!p) return { ok: false, reason: "repoForm" };
  const before = previous ? effective(validateConfig(previous).rules) : effective({});
  const changes = diff(before, matrix);
  const file = configFile(matrix, { now, previous, changes });
  const message = `leerharnas: ${changes.length} rule change${changes.length === 1 ? "" : "s"} (settings page)`;
  const r = await gh.putFile(p, { message, content: b64encode(JSON.stringify(file, null, 2) + "\n"), ...(sha ? { sha } : {}) });
  if (!r.ok) return { ok: false, reason: failure(r.status) };
  return { ok: true, sha: String(r.data?.content?.sha ?? ""), file, changes };
}

// The text of the file to download (the same as what save writes).
export function fileText(matrix, { previous = null, now = new Date().toISOString() } = {}) {
  const before = previous ? effective(validateConfig(previous).rules) : effective({});
  return JSON.stringify(configFile(matrix, { now, previous, changes: diff(before, matrix) }), null, 2) + "\n";
}
