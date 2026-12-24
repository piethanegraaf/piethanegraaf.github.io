// The AI-use log of graded work (setup of 13 Nov, #50). Only the hooks write it, never Claude (the guard
// blocks Claude in settings.graded.paths and in the log folder). OER art. 7.11 asks, at AI level 1: say how
// GenAI was used, add the prompts with a link to the session (or say the tool has none), cite it in APA,
// and check the output yourself. The folder (settings.graded.logDir, default <repo>/ai-verantwoording):
//
//   README.md                     the AI level, the APA reference, "Claude Code has no share link", how the export is made.
//                                 Written once; after that it is the student's (never replaced).
//   logboek.md (en: log.md)       one row per answer of Claude: when, session, skill, rung, kind of help, and an
//                                 empty last column the student fills in: what I did with it / how I checked it.
//   sessies/<date>-<sid8>.md      the prompts of the student and the text of Claude, without tool output, written
//   (en: sessions/)               again after every answer, so the last export is always the whole session.
//   niveau-2.md (en: level-2.md)  only on AI level 2 (#87): who approved it, and what Claude may build. Written once.
//
// Every text passes the privacy filters of privacy.mjs (logFilters): the home folder becomes ~, e-mail and
// transcript paths go, and so do the terms of .learning/private.json. Hook and system messages are left out
// (learnerText), and so is the output of "!" commands.
import fs from "node:fs";
import path from "node:path";
import { LEARN, t, language, readTranscript, isLearnerEntry, learnerEntryText, entryText, readEvents, logEvent, withLock, writeWhole } from "./lib.mjs";
import { logFilters } from "./privacy.mjs";

const pad = (n) => String(n).padStart(2, "0");
const localDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const sid8 = (sid) => String(sid ?? "").replace(/[^\w-]/g, "").slice(0, 8) || "sessie";

// The scrubber of the log: the filters of privacy.mjs with the private terms of the record. Unlike the
// dashboard export it keeps spaces and line breaks: the indentation of an example must stay readable.
export function logScrubber({ home } = {}) {
  let priv = {};
  try { priv = JSON.parse(fs.readFileSync(path.join(LEARN, "private.json"), "utf8")); } catch { /* optional */ }
  const filters = logFilters({ ...(home ? { home } : {}), priv });
  return (text) => filters.reduce((s, f) => s.replace(f.re, f.to), String(text ?? ""));
}

// "claude-opus-5-5" -> "Claude Opus 5.5"; an unknown form stays as it is.
export function modelName(id) {
  const m = String(id ?? "").match(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/i);
  if (!m) return id ? String(id) : null;
  return `Claude ${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? "." + m[3] : ""}`;
}

// The kind of help of an answer, by its highest rung (or a review).
export function helpKind(rung, review = false) {
  if (review) return t("graded.kind.review", { rung });
  return t(`graded.kind.${Math.max(0, Math.min(5, Number(rung) || 0))}`);
}

// What the student typed, without the output of "!" commands and local commands, and with the tags of
// slash commands made readable.
function promptText(s) {
  return String(s)
    .replace(/<(bash-stdout|bash-stderr|local-command-stdout|local-command-stderr|command-message)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<bash-input\b[^>]*>([\s\S]*?)<\/bash-input\s*>/gi, "! $1")
    .replace(/<command-name\b[^>]*>([\s\S]*?)<\/command-name\s*>/gi, "$1")
    .replace(/<command-args\b[^>]*>([\s\S]*?)<\/command-args\s*>/gi, " $1")
    .replace(/[ \t]+\n/g, "\n").trim();
}

// The turns of a session: [{ who: "student"|"claude", at, text }], consecutive texts of Claude merged.
// lastMessage (the Stop input) is added when the transcript does not have it yet.
export function sessionTurns(entries, lastMessage = null) {
  const turns = [];
  let model = null;
  for (const e of entries) {
    if (e?.isSidechain) continue;
    if (e?.type === "user") {
      if (!isLearnerEntry(e)) continue;
      const text = promptText(learnerEntryText(e) ?? "");
      if (text) turns.push({ who: "student", at: e.timestamp ?? null, text });
    } else if (e?.type === "assistant") {
      model = e.message?.model && !/^<synthetic>$/.test(e.message.model) ? e.message.model : model;
      const text = entryText(e).trim();
      if (!text) continue;
      const last = turns[turns.length - 1];
      if (last?.who === "claude") last.text += "\n\n" + text;
      else turns.push({ who: "claude", at: e.timestamp ?? null, text });
    }
  }
  const lm = typeof lastMessage === "string" ? lastMessage.trim() : "";
  if (lm) {
    const last = turns[turns.length - 1];
    if (last?.who === "claude") { if (!last.text.includes(lm)) last.text += "\n\n" + lm; }
    else turns.push({ who: "claude", at: new Date().toISOString(), text: lm });
  }
  return { turns, model };
}

const names = () => (language() === "en" ? { log: "log.md", sessions: "sessions", level2: "level-2.md" } : { log: "logboek.md", sessions: "sessies", level2: "niveau-2.md" });

// The README, once (it becomes the student's after that). It waits until the model is known: the APA
// reference needs it, and right after the first answer the transcript often does not have it yet.
export function ensureReadme(G, { model = null, now = new Date() } = {}) {
  const file = path.join(G.logDir, "README.md");
  if (fs.existsSync(file) || !model) return false;
  fs.mkdirSync(G.logDir, { recursive: true });
  const n = names();
  const ladder = [1, 2, 3, 4].filter((r) => r <= G.maxRung).map((r) => `    - ${t("graded.readme.rung", { rung: r, name: t(`rung.${r}`) })}`).join("\n");
  fs.writeFileSync(file, t(G.aiLevel === 2 ? "graded.readme2" : "graded.readme", {
    level: G.aiLevel,
    ladder: G.aiLevel === 0 ? t("graded.readme.noHelp") : ladder,
    max: G.maxRung,
    year: now.getFullYear(),
    model: modelName(model) ?? "Claude",
    log: n.log,
    sessions: n.sessions,
  }).trimEnd() + "\n");
  return true;
}

// The page about AI level 2, once: the approval as the student typed it, and the rule (#87). The README of an assignment
// that started on level 1 says "I wrote everything myself" and is the student's, so this page says from when that changed.
export function ensureLevel2(G, { scrub = (s) => s, now = new Date() } = {}) {
  if (G.aiLevel !== 2) return false;
  const file = path.join(G.logDir, names().level2);
  if (fs.existsSync(file)) return false;
  fs.mkdirSync(G.logDir, { recursive: true });
  fs.writeFileSync(file, t("graded.level2", { approval: scrub(G.approval), day: G.approvedAt ?? localDay(now), log: names().log }).trimEnd() + "\n");
  return true;
}

const cell = (s) => String(s ?? "-").replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim() || "-";
const stampOf = (at) => `${localDay(at)} ${localTime(at)}`;

// ---- Rows for what the guard allowed ----
// The guard logs an event with `row` (the key of the assignment) for every command of fixed tooling in graded work
// (review of 13 Nov, night, #55) and for every file Claude wrote there on AI level 2 (review of 24 Dec, #87). The hooks
// turn those events into rows: after an answer, at the end of a session and at the start of the next one. So a file is
// also in the log when the session stopped halfway, had no session file (an agent), or wrote many files at once.
// { type: "graded-logged", key, n }: the first n events of that assignment have their row.
// Returns [{ key, n, rows, at }]: what is still open per assignment, and `at`, the assignment with its log (null when it was
// taken out of the setting: then the rows wait).
export function unlogged(G, events = readEvents()) {
  const all = new Map(), done = new Map();
  for (const e of events) {
    if (typeof e.row === "string") all.set(e.row, [...(all.get(e.row) ?? []), e]);
    else if (e.type === "graded-logged") done.set(e.key, Number(e.n) || 0);
  }
  return [...all].map(([key, list]) => ({ key, n: list.length, rows: list.slice(done.get(key) ?? 0), at: G?.list.find((x) => key === x.key || key.startsWith(`${x.key.split("/")[0]}/`)) ?? null }))
    .filter((x) => x.rows.length);
}
// "tooling (no AI content): <command>" per command, and one row per file and part Claude wrote, with all its lines.
function eventRows(G, events, scrub, { sid = null, sessionFile = null } = {}) {
  const dir = names().sessions;
  let exports = [];
  try { exports = fs.readdirSync(path.join(G.logDir, dir)); } catch { /* none yet */ }
  const sessionCell = (id) => {
    const file = id === sid && sessionFile ? path.basename(sessionFile) : exports.find((f) => f.endsWith(`-${sid8(id)}.md`));
    return file ? `[${sid8(id)}](${dir}/${file})` : sid8(id);
  };
  const rows = new Map();
  events.forEach((e, i) => {
    const built = e.type === "claude-write", key = built ? [e.session, e.file, e.part].join("|") : i;
    rows.set(key, { ...e, built, lines: (rows.get(key)?.lines ?? 0) + (Number(e.lines) || 0) });
  });
  return [...rows.values()].map((e) => {
    const kind = e.built ? t("graded.kind.built", { part: scrub(e.part ?? "-"), file: `\`${scrub(e.file)}\``, n: e.lines })
      : t("graded.kind.tooling", { cmd: `\`${scrub(e.cmd).replace(/`/g, "'")}\`` });
    return `| ${stampOf(new Date(e.at))} | ${sessionCell(e.session)} | ${e.built ? cell((e.skills ?? []).join(", ")) : "-"} | ${e.built ? "-" : 0} | ${cell(kind)} |  |`;
  });
}
const logFile = (G) => path.join(G.logDir, names().log);
function logLines(G) {
  fs.mkdirSync(G.logDir, { recursive: true });
  const file = logFile(G);
  return (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : t("graded.logHead")).replace(/\s+$/, "").split(/\r?\n/);
}
const writeLog = (G, lines) => writeWhole(logFile(G), lines.join("\n") + "\n");
// The rows that are still open, without an answer, each in the log of its own assignment. Never throws. Returns the number
// of events that got a row. One hook at a time: the log also holds the student's own column.
const LOCK = "graded-log";
export function logOpenRows(G) {
  try {
    if (!G || !unlogged(G).some((x) => x.at)) return 0;
    return withLock(LOCK, () => openRowsTo(G));
  } catch { return 0; }
}
// `skip`: the assignment whose rows came along with an answer (logAnswer).
function openRowsTo(G, { skip = null } = {}) {
  const scrub = logScrubber();
  let count = 0;
  for (const { key, n, rows, at } of unlogged(G)) {
    if (!at || key === skip) continue;
    const X = { ...G, logDir: at.logDir, aiLevel: at.aiLevel };
    ensureLevel2(X, { scrub });
    writeLog(X, [...logLines(X), ...eventRows(X, rows, scrub)]);
    logEvent({ type: "graded-logged", key, n });
    count += rows.length;
  }
  return count;
}

// One row per answer. A second Stop for the same prompt (the hook blocked, Claude went on) replaces the
// row it wrote, while that row is still the last line; otherwise the new row is added.
// st.gradedRow = { key, line } is kept in the session state. `rows`: what the guard allowed, before the row of the answer.
export function writeLogRow(G, st, { sid, key, at = new Date(), skill = null, rung = 0, review = false, sessionFile, rows = [] }) {
  const line = `| ${stampOf(at)} | [${sid8(sid)}](${names().sessions}/${path.basename(sessionFile)}) | ${cell(skill)} | ${Number(rung) || 0} | ${cell(helpKind(rung, review))} |  |`;
  const lines = logLines(G);
  if (st.gradedRow?.key === key && lines[lines.length - 1] === st.gradedRow.line) lines.pop();
  writeLog(G, [...lines, ...rows, line]);
  st.gradedRow = { key, line };
  return logFile(G);
}

// The export of the whole session so far, written again after every answer.
export function writeSessionExport(G, { sid, entries, lastMessage = null, startedAt = null, scrub }) {
  const { turns, model } = sessionTurns(entries, lastMessage);
  const first = turns.find((x) => x.at)?.at ?? startedAt ?? Date.now();
  const day = localDay(new Date(first));
  const n = names();
  const dir = path.join(G.logDir, n.sessions);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${day}-${sid8(sid)}.md`);
  const head = t("graded.session.head", { sid8: sid8(sid), sid: scrub(String(sid ?? "-")), day, model: model ?? "-", name: modelName(model) ?? "-" });
  const body = turns.map((x) => {
    const when = x.at ? localTime(new Date(x.at)) : "--:--";
    const who = t(x.who === "student" ? "graded.session.student" : "graded.session.claude");
    // Text of the student is quoted, so a heading in it cannot break the structure of the file.
    const text = scrub(x.text);
    const shownText = x.who === "student" ? text.split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n") : text;
    return `## ${when} · ${who}\n\n${shownText}\n`;
  }).join("\n");
  fs.writeFileSync(file, head.trimEnd() + "\n\n" + body);
  return { file, model, turns: turns.length };
}

// Is this a row of that session? With a link to its export, or only its id when there is no export.
const isRowOf = (line, sid) => line.includes(`[${sid8(sid)}](`) || line.includes(`| ${sid8(sid)} |`);
// Rows of this session whose last column is still empty (for the end of the session and /diary).
export function openRows(G, sid) {
  try {
    return fs.readFileSync(logFile(G), "utf8").split(/\r?\n/).filter((l) => isRowOf(l, sid) && /\|\s*\|\s*$/.test(l)).length;
  } catch { return 0; }
}

// The learner's own words in the empty last column of the rows of a session (review of 13 Nov, night, #59).
// Only the Stop hook calls this, with text it checked is part of what the learner typed. Rows that already
// have text are left alone. Returns the number of rows filled.
export const fillLastColumn = (G, sid, text) => withLock(LOCK, () => fillRows(G, sid, text));
function fillRows(G, sid, text) {
  let src;
  try { src = fs.readFileSync(logFile(G), "utf8"); } catch { return 0; }
  let n = 0;
  const out = src.split(/(\r?\n)/).map((l) => {
    if (!isRowOf(l, sid) || !/\|\s*\|\s*$/.test(l)) return l;
    n++;
    return l.replace(/\|\s*\|\s*$/, `| ${cell(text)} |`);
  }).join("");
  if (n) writeWhole(logFile(G), out);
  return n;
}

// Everything at once, for the Stop hook. Never throws: a failing log must not stop the session.
export function logAnswer(G, st, { sid, transcriptPath, entries = null, lastMessage, key, skill, rung, review }) {
  try {
    const scrub = logScrubber();
    const all = entries ?? readTranscript(transcriptPath);
    const exp = writeSessionExport(G, { sid, entries: all, lastMessage, startedAt: st.startedAt, scrub });
    ensureReadme(G, { model: exp.model });
    ensureLevel2(G, { scrub });
    const log = withLock(LOCK, () => {
      const mine = G.list[0].key, open = unlogged(G).find((x) => x.key === mine);
      const file = writeLogRow(G, st, { sid, key, skill, rung, review, sessionFile: exp.file, rows: open ? eventRows(G, open.rows, scrub, { sid, sessionFile: exp.file }) : [] });
      if (open) logEvent({ type: "graded-logged", key: mine, n: open.n });
      openRowsTo(G, { skip: mine });
      return file;
    });
    return { ok: true, log, session: exp.file };
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e).slice(0, 200) };
  }
}
