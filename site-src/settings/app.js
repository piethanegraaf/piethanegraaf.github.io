// The settings page of the learning harness (23 Dec 2026). Static, no framework, no inline script (CSP).
// Every text goes in through textContent; nothing from GitHub or from a file becomes HTML.
//
// Flow: the learner switches rules on or off per mode (ruleset.js, a byte copy of harness/core/ruleset.mjs),
// saves the whole matrix as config.json in their own private repo (github.js), and runs `skill.mjs sync` in the
// practice folder. Without GitHub: download config.json and sync from the file.
//
// The token: only in the memory of this page (not in sessionStorage or localStorage: every page of the site shares
// that origin). It is sent to api.github.com only (the CSP allows no other host) and never shown again.
import {
  RULES, GROUPS, MODES, SESSION_MODES, MODE_LABELS, ENFORCER_LABELS, defaults, effective, isOn, diff, validateConfig,
  syncCommand, ruleById,
} from "./ruleset.js";
import { client, connect, load, save, fileText, TOKEN_RE } from "./github.js";
import { TEXT } from "./texts.js";

const $ = (id) => document.getElementById(id);
const fill = (s, vars = {}) => String(s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : String(vars[k])));
const clone = (m) => JSON.parse(JSON.stringify(m));
const TABS = [...MODES, "practice"];

const params = new URLSearchParams(location.search);
const state = {
  lang: params.get("lang") === "nl" || params.get("lang") === "en" ? params.get("lang") : (navigator.language || "").toLowerCase().startsWith("nl") ? "nl" : "en",
  token: null, login: null, repo: null,
  loaded: null, sha: null, source: "defaults", fileName: null,
  base: effective({}), matrix: effective({}),
  tab: "L2", busy: false,
};
const T = () => TEXT[state.lang];

function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
}
const setText = (id, text) => { const n = $(id); if (n) n.textContent = text; };
const message = (id, text, kind = "info") => { const n = $(id); n.textContent = text ?? ""; n.dataset.kind = kind; };

// ---------- Texts ----------
function modeLabel(m) { return MODE_LABELS[state.lang][m] ?? m; }
function onOff(v) { return v ? T().on : T().off; }
function changeText(c) {
  const r = ruleById(c.rule);
  return `${modeLabel(c.mode)}: ${r ? r.title[state.lang] : c.rule}: ${onOff(c.from)} → ${onOff(c.to)}`;
}

function staticTexts() {
  const t = T();
  document.documentElement.lang = state.lang;
  document.title = t.pageTitle;
  setText("skip", t.skip); setText("brand", t.brand); setText("title", t.title); setText("subtitle", t.subtitle);
  $("lang-group").setAttribute("aria-label", t.langGroup);
  $("theme").setAttribute("aria-label", t.theme);
  for (const b of document.querySelectorAll("#lang-group button")) b.setAttribute("aria-pressed", String(b.dataset.lang === state.lang));
  setText("how-title", t.howTitle);
  $("how-list").replaceChildren(...t.how.map((s) => el("li", { text: s })));
  setText("how-privacy", t.privacy);
  setText("connect-title", t.connectTitle);
  setText("step1-title", t.step1Title); setText("step1-text", t.step1Text); setText("step1-link", t.step1Link); setText("step1-alt", t.step1Alt);
  $("step1-link").href = "https://github.com/new?" + new URLSearchParams({ name: "leerharnas-config", visibility: "private", owner: "@me",
    description: state.lang === "nl" ? "Instellingen van de leerharnas" : "Settings of the learning harness" });
  setText("step2-title", t.step2Title); setText("step2-text", t.step2Text); setText("step2-link", t.step2Link);
  $("step2-list").replaceChildren(...t.step2List.map((s) => el("li", { text: s })));
  $("step2-link").href = "https://github.com/settings/personal-access-tokens/new?" + new URLSearchParams({ name: "leerharnas-settings",
    description: state.lang === "nl" ? "Instellingenpagina van de leerharnas: alleen de instellingenrepo" : "Settings page of the learning harness: the settings repository only",
    expires_in: "90", contents: "write" });
  setText("step3-title", t.step3Title); setText("repo-label", t.repoLabel); setText("token-label", t.tokenLabel);
  setText("token-note", t.tokenNote); setText("connect-button", state.busy ? t.connecting : t.connect);
  setText("reload-button", t.reload); setText("disconnect-button", t.disconnect);
  setText("offline-summary", t.offlineSummary); setText("offline-text", t.offlineText); setText("file-label", t.fileLabel);
  setText("rules-title", t.rulesTitle); setText("rules-hint", t.rulesHint);
  setText("save-title", t.saveTitle);
  setText("save-button", t.save); setText("download-button", t.download); setText("undo-button", t.undo); setText("defaults-button", t.toDefaults);
  setText("sync-title", t.syncTitle); setText("sync-text", t.syncText); setText("copy-button", t.copy);
  setText("history-title", t.historyTitle);
  setText("foot-privacy", t.footPrivacy);
  const nl = state.lang === "nl";
  $("docs-link").textContent = t.docs; $("docs-link").href = nl ? "../nl/settings-page/" : "../settings-page/";
  $("review-link").textContent = t.review; $("review-link").href = nl ? "../nl/architecture-review/" : "../architecture-review/";
}

// ---------- Connection ----------
function renderConnection() {
  const t = T();
  const on = Boolean(state.token);
  $("connect-steps").hidden = on;
  $("connected").hidden = !on;
  setText("connect-state", on ? t.connectedPill : t.notConnected);
  $("connect-state").dataset.on = String(on);
  if (on) setText("connected-text", fill(t.connectedText, { login: state.login, repo: state.repo }));
  $("connect-button").disabled = state.busy;
}

async function doConnect(token, repo) {
  const t = T();
  if (!TOKEN_RE.test(token)) { message("connect-message", t.err.tokenForm, "error"); return; }
  state.busy = true; renderConnection(); setText("connect-button", t.connecting); message("connect-message", "");
  const gh = client(token);
  const r = await connect(gh, repo);
  state.busy = false;
  if (!r.ok) { setText("connect-button", t.connect); renderConnection(); message("connect-message", t.err[r.reason] ?? t.err.other, "error"); return; }
  state.token = token; state.login = r.login; state.repo = r.repo;
  $("token-input").value = "";
  setText("connect-button", t.connect);
  renderConnection();
  await loadRemote({ keepEdits: true });
}

async function loadRemote({ keepEdits }) {
  const t = T();
  const gh = client(state.token);
  const dirty = diff(state.base, state.matrix).length > 0;
  const r = await load(gh, state.repo);
  if (r.state === "error") { message("connect-message", t.err[r.reason] ?? t.err.other, "error"); return; }
  let text;
  if (r.state === "found") {
    state.loaded = r.config; state.sha = r.sha; state.base = r.rules;
    text = fill(t.loadFound, { repo: state.repo }) + (r.warnings.some((w) => w.code === "unknown-rule" || w.code === "unknown-mode") ? " " + fill(t.loadWarnings, { n: r.warnings.length }) : "");
  } else if (r.state === "missing") {
    state.loaded = null; state.sha = null; state.base = effective({});
    text = fill(t.loadMissing, { repo: state.repo });
  } else {
    state.loaded = null; state.sha = r.sha ?? null; state.base = effective({});
    text = fill(t.loadInvalid, { repo: state.repo, error: r.errors.map((e) => e.code).join(", ") });
  }
  state.source = "repo";
  if (keepEdits && dirty) text += " " + t.keptEdits;
  else state.matrix = clone(state.base);
  message("connect-message", text, r.state === "invalid" ? "error" : "ok");
  renderAll();
}

function disconnect() {
  state.token = null; state.login = null; state.repo = null; state.sha = null; state.loaded = null; state.source = "defaults";
  state.base = effective({});
  $("sync").hidden = true;
  message("connect-message", T().disconnected, "info");
  renderAll();
}

// ---------- Rules ----------
function rulesForTab(tab) {
  if (tab === "practice") return RULES.filter((r) => r.scope === "session").map((r) => [r, "practice"]);
  const own = RULES.filter((r) => r.scope === "mode" && r.modes.includes(tab)).map((r) => [r, tab]);
  if (tab === "graded") own.push(...RULES.filter((r) => r.scope === "session").map((r) => [r, "graded"]));
  return own;
}

function renderTabs() {
  const tabs = $("tabs");
  tabs.replaceChildren(...TABS.map((tab) => {
    const changed = rulesForTab(tab).some(([r, m]) => isOn(state.base, r.id, m) !== isOn(state.matrix, r.id, m));
    const label = tab === "practice" ? T().tabPractice : modeLabel(tab);
    return el("button", {
      type: "button", role: "tab", id: `tab-${tab}`, "aria-selected": String(tab === state.tab), "aria-controls": "panel",
      tabindex: tab === state.tab ? "0" : "-1", class: changed ? "tab changed" : "tab", "data-tab": tab,
      onclick: () => { state.tab = tab; renderTabs(); renderPanel(); },
      onkeydown: (e) => {
        const i = TABS.indexOf(tab);
        const next = e.key === "ArrowRight" ? (i + 1) % TABS.length : e.key === "ArrowLeft" ? (i - 1 + TABS.length) % TABS.length
          : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
        if (next === -1) return;
        e.preventDefault();
        state.tab = TABS[next]; renderTabs(); renderPanel();
        $(`tab-${state.tab}`).focus();
      },
    }, label, changed ? el("span", { class: "dot", "aria-hidden": "true", text: " •" }) : null);
  }));
}

function ruleRow(r, mode) {
  const t = T();
  const id = `r-${r.id.replace(/\./g, "-")}-${mode}`;
  const value = isOn(state.matrix, r.id, mode);
  const changed = value !== isOn(state.base, r.id, mode);
  const differs = !r.locked && value !== Boolean(r.defaults[mode]);
  const box = el("input", { type: "checkbox", id, disabled: Boolean(r.locked) });
  box.checked = value;
  box.addEventListener("change", () => {
    state.matrix[r.id][mode] = box.checked;
    renderAll({ keepFocus: id });
  });
  const meta = el("span", { class: "meta" },
    fill(t.by, { who: ENFORCER_LABELS[state.lang][r.enforcedBy] }), " · ",
    r.locked ? t.locked : fill(t.def, { v: onOff(Boolean(r.defaults[mode])) }),
    changed ? el("span", { class: "badge changed", text: t.changed }) : null,
    differs ? el("span", { class: "badge differs", text: t.differs }) : null);
  return el("div", { class: `rule${changed ? " is-changed" : ""}${r.locked ? " is-locked" : ""}` }, box,
    el("label", { for: id },
      el("span", { class: "rule-title", text: r.title[state.lang] }),
      el("span", { class: "rule-text", text: r.text[state.lang] }),
      el("code", { class: "rule-id", text: r.id }),
      meta));
}

// A short note under the headings of the gray zone (decisions of 24 Dec 2026); Delegate links to the steps of the
// teacher's approval in the documentation.
function groupNote(id) {
  const t = T();
  const nl = state.lang === "nl";
  if (id === "graded-order") return el("p", { class: "hint", text: t.noteOrder });
  if (id === "graded-hand") return el("p", { class: "hint", text: t.noteHand });
  if (id !== "graded-delegate") return null;
  const href = nl ? "../nl/settings-page/#uitbesteden-de-goedkeuring-van-de-docent" : "../settings-page/#delegate-the-approval-of-the-teacher";
  return el("p", { class: "hint" }, t.noteDelegate, " ", el("a", { href, text: t.noteDelegateLink }), ".");
}

function renderPanel() {
  const t = T();
  const tab = state.tab;
  const panel = $("panel");
  panel.setAttribute("aria-labelledby", `tab-${tab}`);
  const rows = rulesForTab(tab);
  const parts = [];
  if (tab === "graded") parts.push(el("p", { class: "banner graded", text: t.gradedBanner }));
  if (tab === "placement") parts.push(el("p", { class: "hint", text: t.placementNote }));
  if (tab === "practice") parts.push(el("p", { class: "hint", text: t.practiceNote }));
  for (const g of GROUPS) {
    const mine = rows.filter(([r]) => r.group === g.id);
    if (!mine.length) continue;
    parts.push(el("h3", { class: "group", text: g.title[state.lang] }));
    const note = groupNote(g.id);
    if (note) parts.push(note);
    parts.push(...mine.map(([r, m]) => ruleRow(r, m)));
  }
  if (tab !== "practice" && tab !== "graded") parts.push(el("p", { class: "hint", text: t.levelNote }));
  parts.push(el("p", { class: "actions" }, el("button", { type: "button", class: "button", text: t.resetTab, onclick: () => {
    const d = defaults();
    for (const [r, m] of rows) if (!r.locked) state.matrix[r.id][m] = d[r.id][m];
    renderAll();
  } })));
  panel.replaceChildren(...parts);
}

function renderSource() {
  const t = T();
  setText("rules-source", state.source === "repo" ? fill(t.sourceRepo, { repo: state.repo }) : state.source === "file" ? fill(t.sourceFile, { name: state.fileName }) : t.sourceDefaults);
}

// ---------- Save ----------
function renderSave() {
  const t = T();
  const changes = diff(state.base, state.matrix);
  setText("save-hint", fill(t.saveHint, { base: state.source === "repo" ? t.baseRepo : state.source === "file" ? t.baseFile : t.baseDefaults }));
  $("changes").replaceChildren(...(changes.length ? changes.map((c) => el("li", { class: c.mode === "graded" ? "graded" : "", text: changeText(c) })) : [el("li", { class: "none", text: t.noChanges })]));
  const graded = changes.some((c) => c.mode === "graded");
  $("graded-note").hidden = !graded;
  setText("graded-note", t.gradedNote);
  $("save-button").disabled = !state.token || !changes.length || state.busy;
  $("save-button").title = state.token ? "" : t.saveNeedsConnect;
  $("undo-button").disabled = !changes.length;
}

async function doSave() {
  const t = T();
  state.busy = true; renderSave(); message("save-message", t.saving);
  const gh = client(state.token);
  const r = await save(gh, state.repo, { matrix: state.matrix, previous: state.loaded, sha: state.sha });
  state.busy = false;
  if (!r.ok) {
    message("save-message", t.err[r.reason] ?? t.err.other, "error");
    if (r.reason === "conflict") await loadRemote({ keepEdits: true });
    renderSave();
    return;
  }
  state.loaded = r.file; state.sha = r.sha; state.base = clone(state.matrix);
  message("save-message", fill(t.saved, { repo: state.repo }), "ok");
  showSync("repo");
  renderAll();
}

function showSync(kind) {
  const t = T();
  const cmd = kind === "repo" ? syncCommand(state.repo) : t.fileCmd;
  setText("sync-cmd", cmd);
  setText("sync-alt", kind === "repo" ? fill(t.syncAltRepo, { repo: state.repo }) : t.syncAltFile);
  $("sync").hidden = false;
  $("sync").dataset.kind = kind;
}

function download() {
  const blob = new Blob([fileText(state.matrix, { previous: state.loaded })], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: "config.json" });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  message("save-message", T().downloaded, "ok");
  showSync("file");
}

async function copySync() {
  const t = T();
  try {
    await navigator.clipboard.writeText($("sync-cmd").textContent);
    setText("copy-button", t.copied);
    setTimeout(() => setText("copy-button", T().copy), 2000);
  } catch { message("save-message", t.copyFailed, "error"); }
}

function readFile(file) {
  const t = T();
  if (!file || file.size > 256 * 1024) { message("connect-message", fill(t.fileInvalid, { error: "size" }), "error"); return; }
  const reader = new FileReader();
  reader.onload = () => {
    let cfg;
    try { cfg = JSON.parse(String(reader.result).replace(/^\uFEFF/, "")); } catch { message("connect-message", fill(t.fileInvalid, { error: "json" }), "error"); return; }
    const v = validateConfig(cfg);
    if (!v.ok) { message("connect-message", fill(t.fileInvalid, { error: v.errors.map((e) => e.code).join(", ") }), "error"); return; }
    state.matrix = effective(v.rules);
    if (!state.token) { state.base = clone(state.matrix); state.loaded = cfg; state.source = "file"; state.fileName = String(file.name).slice(0, 80); }
    message("connect-message", fill(t.fileLoaded, { name: String(file.name).slice(0, 80) }), "ok");
    renderAll();
  };
  reader.readAsText(file);
}

// ---------- History (from the file in the repo; only known rules and modes are shown) ----------
function renderHistory() {
  const items = Array.isArray(state.loaded?.history) ? state.loaded.history.slice(-5).reverse() : [];
  const shown = items.map((h) => {
    const at = typeof h?.at === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(h.at) ? h.at.slice(0, 16).replace("T", " ") : "?";
    const changes = (Array.isArray(h?.changes) ? h.changes : []).filter((c) => ruleById(c?.rule) && ruleById(c.rule).modes.includes(c.mode)
      && typeof c.from === "boolean" && typeof c.to === "boolean");
    return el("li", {}, fill(T().historyItem, { at, n: changes.length }), el("ul", {}, ...changes.slice(0, 12).map((c) => el("li", { text: changeText(c) }))));
  });
  $("history-card").hidden = !shown.length;
  $("history").replaceChildren(...shown);
}

function renderAll({ keepFocus = null } = {}) {
  renderConnection();
  renderSource();
  renderTabs();
  renderPanel();
  renderSave();
  renderHistory();
  if (keepFocus) $(keepFocus)?.focus();
}

// ---------- Start ----------
function setLang(lang) {
  state.lang = lang;
  const p = new URLSearchParams(location.search); p.set("lang", lang); history.replaceState(null, "", `?${p}`);
  staticTexts();
  if (!$("sync").hidden) showSync($("sync").dataset.kind);
  renderAll();
}

function initTheme() {
  try { const saved = localStorage.getItem("leerharnas-theme"); if (saved === "light" || saved === "dark") document.documentElement.dataset.theme = saved; } catch { /* no storage */ }
  $("theme").addEventListener("click", () => {
    const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.dataset.theme = dark ? "light" : "dark";
    try { localStorage.setItem("leerharnas-theme", document.documentElement.dataset.theme); } catch { /* no storage */ }
  });
}

function init() {
  initTheme();
  for (const b of document.querySelectorAll("#lang-group button")) b.addEventListener("click", () => setLang(b.dataset.lang));
  $("connect-form").addEventListener("submit", (e) => {
    e.preventDefault();
    doConnect($("token-input").value.trim(), $("repo-input").value.trim());
  });
  $("disconnect-button").addEventListener("click", disconnect);
  $("reload-button").addEventListener("click", () => {
    if (diff(state.base, state.matrix).length && !confirm(T().reloadConfirm)) return;
    loadRemote({ keepEdits: false });
  });
  $("file-input").addEventListener("change", (e) => { readFile(e.target.files?.[0]); e.target.value = ""; });
  $("save-button").addEventListener("click", doSave);
  $("download-button").addEventListener("click", download);
  $("undo-button").addEventListener("click", () => { state.matrix = clone(state.base); renderAll(); });
  $("defaults-button").addEventListener("click", () => { state.matrix = effective({}); renderAll(); });
  $("copy-button").addEventListener("click", copySync);
  staticTexts();
  renderAll();
}

// The two lists of session modes stay in step with the catalog (a guard for a later change of ruleset.js).
if (SESSION_MODES.join() !== "practice,graded") throw new Error("ruleset.js: unexpected session modes");
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
else init();
