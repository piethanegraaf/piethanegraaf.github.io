// The rules per mode from the settings page, in the harness (settings page of 23 Dec 2026). See core/ruleset.mjs
// for the catalog and the file format.
//
// The hooks never go on the network. `skill.mjs sync --from <file|->` reads the config that the learner fetched
// with their own `gh` (or downloaded from the page), checks it, shows what changes and, with --yes, writes it to a
// local cache in the record: <learningDir>/state/config.json. The guard protects that file like the rest of
// state/, so only the learner changes it. Without a cache, or with a cache that does not pass the check, every
// rule has its default: the behaviour of the harness before the settings page.
//
// Every change is an event (config-sync). A change in the column "graded" also becomes a row in the AI-use log of
// the graded work (decision of 23 Dec: the rules of graded work may be changed, but every change is logged there).
import fs from "node:fs";
import path from "node:path";
import { STATE_DIR, ROOT, logEvent, language, t, gradedOf, isPlacementPending, settingsOf } from "./lib.mjs";
import { hostText } from "./host.mjs";
import * as R from "./ruleset.mjs";
import { logRuleChanges } from "./graded.mjs";

export const CONFIG_FILE = path.join(STATE_DIR, "config.json");
const MAX_BYTES = 256 * 1024;

// The cache, read again only when the file changed (the opencode plugin runs for a whole session).
let memo = null;
const DEFAULT = Object.freeze({ rules: R.effective({}), hash: R.hashOf(R.effective({})), appliedAt: null, synced: false, invalid: false });

export function loadConfig() {
  let st;
  try { st = fs.statSync(CONFIG_FILE); } catch { memo = null; return DEFAULT; }
  const key = `${st.mtimeMs}:${st.size}`;
  if (memo?.key === key) return memo.value;
  let value;
  try {
    if (st.size > MAX_BYTES) throw new Error("too big");
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
    const v = R.validateConfig(raw);
    if (!v.ok) throw new Error(v.errors.map((e) => e.code).join(","));
    const rules = R.effective(v.rules);
    value = { rules, hash: R.hashOf(rules), appliedAt: typeof raw.appliedAt === "string" ? raw.appliedAt : null, synced: true, invalid: false,
      updatedAt: raw.updatedAt ?? null, source: typeof raw.source === "string" ? raw.source : null };
  } catch (e) {
    // A broken cache: the defaults, and the session start says so. Never an exception in a hook.
    value = { ...DEFAULT, invalid: true, error: String(e?.message ?? e).slice(0, 120) };
  }
  memo = { key, value };
  return value;
}

export const ruleOn = (id, mode, cfg = loadConfig()) => R.isOn(cfg.rules, id, mode);

// The mode of a skill for the rules: "placement" for a new skill whose placement is open (its effective level is
// L2), otherwise its effective level. `level` is the effective level the caller already has.
export function skillMode(data, skill, level) {
  return level === "L2" && skill && isPlacementPending(data, skill) ? "placement" : level;
}
export const sessionMode = (graded) => (graded ? "graded" : "practice");

// The repo of the config ("owner/name"), or null.
export function configRepoOf(data) {
  const v = settingsOf(data).configRepo;
  return typeof v === "string" && R.REPO_RE.test(v) ? v : null;
}

const dayOf = (iso) => (typeof iso === "string" && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : "");

// Regenerate the section "Your settings" in the rules file of each host installed in this project, when its hash
// differs. Returns the files written (project-relative).
export function refreshRulesFiles(cfg = loadConfig(), { root = ROOT, lang = language() } = {}) {
  const written = [];
  for (const [dir, host] of [[".claude", "claude-code"], [".opencode", "opencode"]]) {
    const file = path.join(root, dir, "leerharnas.md");
    let text;
    try { text = fs.readFileSync(file, "utf8"); } catch { continue; }
    if (R.sectionHash(text) === cfg.hash) continue;
    let next = R.applySection(text, cfg.rules, { lang, date: dayOf(cfg.appliedAt) });
    if (host === "opencode") next = hostText(next, "opencode");
    if (next === text) continue;
    try { fs.writeFileSync(file, next); written.push(`${dir}/leerharnas.md`); } catch { /* a read-only file: the session start injects the rules anyway */ }
  }
  return written;
}

// A warning or error of validateConfig in the learner's language.
export function describeIssue(i) {
  return t(`cfg.issue.${i.code}`, { rule: i.rule ?? "-", mode: i.mode ?? "-", field: i.field ?? "-", value: i.value ?? "-" });
}

const onOff = (v) => t(v ? "cfg.on" : "cfg.off");
export function changeLine(c) {
  const r = R.ruleById(c.rule);
  return t("cfg.change", { mode: R.modeList([c.mode], language()), title: r?.title?.[language()] ?? c.rule, id: c.rule, from: onOff(c.from), to: onOff(c.to) });
}

// Check a config text and, with apply, take it over. Returns { ok, errors, warnings, changes, hash, applied, files,
// logged } (errors and warnings as text in the learner's language).
export function syncConfig(data, text, { apply = false, source = "file", now = new Date() } = {}) {
  const issues = (list) => list.map(describeIssue);
  if (typeof text !== "string" || !text.trim()) return { ok: false, errors: [t("cfg.issue.empty")], warnings: [] };
  if (Buffer.byteLength(text, "utf8") > MAX_BYTES) return { ok: false, errors: [t("cfg.issue.too-big")], warnings: [] };
  let obj;
  try { obj = JSON.parse(text.replace(/^\uFEFF/, "")); } catch (e) { return { ok: false, errors: [t("cfg.issue.json", { error: String(e.message).slice(0, 120) })], warnings: [] }; }
  // The GitHub API without the raw media type returns { content: <base64>, encoding: "base64" }: accept that too.
  if (obj && typeof obj === "object" && obj.encoding === "base64" && typeof obj.content === "string") {
    try { obj = JSON.parse(Buffer.from(obj.content, "base64").toString("utf8").replace(/^\uFEFF/, "")); } catch (e) { return { ok: false, errors: [t("cfg.issue.json", { error: String(e.message).slice(0, 120) })], warnings: [] }; }
  }
  const v = R.validateConfig(obj);
  if (!v.ok) return { ok: false, errors: issues(v.errors), warnings: issues(v.warnings) };
  const current = loadConfig();
  const rules = R.effective(v.rules);
  const changes = R.diff(current.rules, rules);
  const hash = R.hashOf(rules);
  const result = { ok: true, errors: [], warnings: issues(v.warnings), changes, hash, applied: false, files: [], logged: 0 };
  // Nothing new and already synced once: nothing to write.
  if (!apply || (!changes.length && current.synced && !current.invalid)) return { ...result, upToDate: !changes.length };
  const appliedAt = now.toISOString();
  // The cache passes the same check as the file of the page (loadConfig): only string fields, no null.
  const cache = { schemaVersion: R.SCHEMA_VERSION, rules: R.configFile(rules).rules, hash, appliedAt, source,
    ...(typeof obj.updatedAt === "string" && obj.updatedAt.length <= 80 ? { updatedAt: obj.updatedAt } : {}) };
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cache, null, 2) + "\n");
  memo = null;
  logEvent({ type: "config-sync", source, hash, changes, updatedAt: cache.updatedAt ?? null });
  // Graded work: every change of its rules goes into the AI-use log (never off: graded.ai-log is locked).
  const G = gradedOf(data);
  const graded = changes.filter((c) => c.mode === "graded");
  let logged = 0;
  if (G && graded.length) {
    const r = logRuleChanges(G, graded, { at: now, describe: changeLine });
    if (r.ok) logged = r.rows;
    else logEvent({ type: "graded-log-error", error: r.error, session: null });
  }
  const files = refreshRulesFiles(loadConfig());
  return { ...result, applied: true, files, logged };
}

// The rules that differ from the default, one line each, for the terminal: "  - <title> (<id>): off at L2 Guided".
export function deviationText(cfg = loadConfig()) {
  const L = language() === "en" ? "en" : "nl";
  return R.deviations(cfg.rules).flatMap((d) => {
    const r = R.ruleById(d.rule);
    const out = [];
    if (d.off.length) out.push(`  - ${r.title[L]} (${r.id}): ${t("cfg.offAt", { modes: R.modeList(d.off, L) })}`);
    if (d.on.length) out.push(`  - ${r.title[L]} (${r.id}): ${t("cfg.onAt", { modes: R.modeList(d.on, L) })}`);
    return out;
  });
}
