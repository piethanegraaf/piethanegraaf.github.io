// The work the learner is doing (review of 24 December 2026, #86).
//
// The harness only knew exercise folders and graded paths. In real work the learner does not know the skills
// beforehand: a big assignment, a PBI of a task board, a functional design. This file answers three questions:
//
//   1. What is this work?   In this order: what the learner said ("werk: ..."), graded work, a numbered exercise folder,
//                           the number in the name of the git branch, or only the project.
//   2. What are its parts?  Claude proposes them with [onderdeel "naam" #id "globs"], the harness checks the ids and the
//                           learner confirms with "ja, klopt". Nothing counts before that.
//   3. Who builds what?     Calculated from the levels of now: Claude only when every skill of the part is on L4 and no
//                           review is due. So a part moves to Claude by itself as soon as the learner can do it. In graded
//                           work every skill must be delegated as well, with the teacher's approval (core/delegate.mjs).
//
// State: .learning/state/work.json, only on this computer. It holds the titles of the work, so export.mjs never copies it.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  ROOT, STATE_DIR, t, slug, findSkill, effectiveLevel, isPlacementPending, levelName, globToRegex, gradedOf, gradedKey, gradedAt,
  isExerciseDir, isExercisePattern, exerciseDirs, isReviewDue, skillForPath, allTasks, EXERCISES, rel, logEvent, readEvents, foldersLeft,
} from "./lib.mjs";
import { ruleOn } from "./config.mjs";
import { delegationOf } from "./delegate.mjs";
import { branchOf } from "./git.mjs";
import { parsePartMark, PART_MARK, MAX_GLOBS, WORK_CLOSED } from "./patterns.mjs";

export const WORK_FILE = path.join(STATE_DIR, "work.json");
const MAX_PARTS = 24, MAX_NAME = 60;
const rootKey = () => crypto.createHash("sha256").update(path.resolve(ROOT)).digest("hex").slice(0, 12);
export const repoName = () => slug(path.basename(path.resolve(ROOT)));

export function loadWork() {
  try {
    const w = JSON.parse(fs.readFileSync(WORK_FILE, "utf8"));
    // Only what has the shape of a piece of work: a damaged file must not stop the hooks.
    const items = (Array.isArray(w.items) ? w.items : []).filter((x) => x && typeof x.key === "string")
      .map((x) => ({ ...x, title: String(x.title ?? x.key), parts: (Array.isArray(x.parts) ? x.parts : []).filter((p) => p && typeof p.name === "string")
        .map((p) => ({ ...p, skills: Array.isArray(p.skills) ? p.skills : [], files: Array.isArray(p.files) ? p.files : [] })) }));
    return { items, current: w.current && typeof w.current === "object" ? w.current : {}, asked: w.asked && typeof w.asked === "object" ? w.asked : {} };
  } catch { return { items: [], current: {}, asked: {} }; }
}
export function saveWork(w) {
  try { fs.mkdirSync(STATE_DIR, { recursive: true }); fs.writeFileSync(WORK_FILE, JSON.stringify(w, null, 2) + "\n"); } catch { /* never break a hook */ }
}

// ---------- 1. What is this work? ----------
const oneLine = (s, max = 80) => String(s ?? "").replace(/[<>\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
const nice = (s) => { const x = String(s).replace(/[-_]+/g, " ").trim(); return x ? x[0].toUpperCase() + x.slice(1) : x; };

// A work item in the name of a branch: "feature/4127-reservering-annuleren", "4127", "AB#4127-x". Dates, years and
// version numbers are no item, and neither are main, develop or a release.
export function branchWork(name) {
  if (!name || /^(main|master|develop|dev|trunk|gh-pages)$/i.test(name) || /^(release|hotfix)\/v?\d+(\.\d+)*$/i.test(name)) return null;
  const clean = String(name).replace(/\d{4}-\d{1,2}(-\d{1,2})?/g, " ").replace(/v?\d+(\.\d+)+/gi, " ");
  const m = clean.match(/(?:^|[/_-])(?:ab#|pbi|us|bug|task|taak|issue)[-_#]?(\d{1,7})(?=[/_-]|$)/i) ?? clean.match(/(?:^|[/_-])(\d{2,7})(?=[/_-]|$)/);
  if (!m) return null;
  const nr = m[1];
  if (/^(19|20)\d\d$/.test(nr) && !/[a-z]#?$/i.test(clean.slice(0, m.index + m[0].length - nr.length))) return null;
  return { nr, title: oneLine(nice(clean.slice(m.index + m[0].length).replace(/^[/_-]+/, ""))) };
}

// The exercise folders of this project (numbered folders of a skill that exist on disk).
export const exerciseFolders = (data) => [...new Set(data.skills.filter((s) => s.kind !== "zone")
  .flatMap((s) => exerciseDirs({ paths: (s.paths ?? []).filter(isExercisePattern) })))];

// An assignment in a folder of this project.
const assignmentUnder = (G) => G?.list.find((x) => rel(x.base)) ?? null;
// The work of this project now: { key, kind, title, item, graded, at }. `item` is the stored work with its parts, or null.
// kind: "exercise" | "graded" | "pbi" | "design" | "own" | "repo". "repo": the harness only knows the project. `at`: the
// assignment it belongs to (one of gradedOf().list), or null for work that is not graded.
// Graded is only a project that is in the assignment itself. A session elsewhere that names the assignment gets its hint
// ladder and its log (prompt-gate), but the work in that project is still its own.
export function currentWork(data, { dir = null, w = loadWork() } = {}) {
  const G = gradedOf(data);
  const graded = Boolean(G?.here), at = graded ? G.list[0] : null;
  const find = (key) => w.items.find((x) => x.key === key && !x.closedAt) ?? null;
  if (dir && !graded && isExerciseDir(data, dir)) return { key: EXERCISES, kind: "exercise", title: dir.split("/").pop(), item: null, graded: false };
  // An assignment is one piece of work: its tasks, parts, approvals and log belong together, whatever "werk: ..." said.
  const cur = !graded && w.current[rootKey()] ? find(w.current[rootKey()]) : null;
  if (cur) return { key: cur.key, kind: cur.kind, title: cur.title, item: cur, graded, at };
  if (graded) return { key: at.key, kind: "graded", title: oneLine(at.name), item: find(at.key), graded: true, at };
  if (exerciseFolders(data).length) return { key: EXERCISES, kind: "exercise", title: null, item: null, graded: false };
  // An assignment in a folder of this project, and nothing else to do here.
  const under = assignmentUnder(G);
  if (under) return { key: under.key, kind: "graded", title: oneLine(under.name), item: find(under.key), graded: true, at: under };
  const b = branchWork(branchOf());
  if (b) { const key = `pbi:${repoName()}/${b.nr}`; const item = find(key); return { key, kind: "pbi", title: item?.title ?? [`PBI ${b.nr}`, b.title].filter(Boolean).join(" "), item, graded: false }; }
  const own = find(`repo:${repoName()}`);
  return { key: `repo:${repoName()}`, kind: "repo", title: own?.title ?? oneLine(path.basename(path.resolve(ROOT))), item: own, graded: false };
}

// The key a task gets (task.work, #85): the graded assignment as a whole, all exercises together, or the item. `inGraded`:
// the task was about the assignment, seen from another project (a file there changed); a text is the key of that assignment.
export function workOfTask(data, { dir = null, inGraded = false } = {}) {
  const G = gradedOf(data);
  if (G?.here) return gradedKey(G);
  const at = G && dir ? gradedAt(G, dir) : null;
  if (at) return at.key;
  if (inGraded && G) return G.list.some((x) => x.key === inGraded) ? inGraded : gradedKey(G);
  return currentWork(data, { dir }).key;
}

// On L3 with the exercise folders used up (#36): only somebody without other work needs a next exercise. With an assignment, a
// PBI, a design or own work the skill comes by there, and the harness sees it (#89).
export function needsNextExercise(data, s, w = loadWork()) {
  if (!s || s.kind === "zone" || s.level !== "L3" || isPlacementPending(data, s) || foldersLeft(data, s) !== 0) return false;
  return !gradedOf(data) && !w.items.some((x) => !x.closedAt);
}

const DOCUMENT = /\.(md|markdown|docx?|pdf|txt|adoc|html?|rst)$/i;
// "werk: <text>" of the learner: a PBI, a document (functional design) or a title. { kind, key, title, ref } or null.
export function parseWork(text) {
  const s = oneLine(text, 200);
  if (!s) return null;
  // Without a word in front, a number is the number of an item when it stands alone or before a colon, a dash or a capital,
  // or when it has three digits or more ("4127 reservering annuleren", not "12 vragen" or "2027 plannen").
  const nr = s.match(/^(?:ab#|#|(?:pbi|us|user story|story|bug|task|taak|issue|ticket)\s*#?)\s*(\d{1,7})\b[\s:.,–-]*(.*)$/i) ?? s.match(/^(\d{2,7})(?:$|\s*[:–-]\s*(.*)$|\s+(?=\p{Lu})(.*)$)/u)
    ?? s.match(/^(?!(?:19|20)\d\d\s)(\d{3,7})\s+(.*)$/);
  if (nr) return { kind: "pbi", key: `pbi:${repoName()}/${nr[1]}`, title: oneLine([`PBI ${nr[1]}`, nr[2] || nr[3]].filter(Boolean).join(" ")), ref: null };
  const file = s.replace(/^["'`]|["'`]$/g, "");
  if (DOCUMENT.test(file)) {
    const abs = path.resolve(ROOT, file);
    if (fs.existsSync(abs)) {
      let head = null;
      if (/\.(md|markdown|adoc|txt)$/i.test(abs)) { try { head = fs.readFileSync(abs, "utf8").slice(0, 4000).match(/^\s*(?:#|=)\s+(.+)$/m)?.[1] ?? null; } catch { /* unreadable */ } }
      const name = path.basename(abs).replace(DOCUMENT, "");
      return { kind: "design", key: `design:${repoName()}/${slug(name)}`, title: oneLine(head ?? nice(name)), ref: rel(abs) ?? path.basename(abs) };
    }
  }
  return { kind: "own", key: `own:${repoName()}/${slug(s)}`, title: oneLine(s), ref: null };
}

// The learner names (or closes) the work of this project. Returns { closed } or { item }.
export function setWork(text, { session = null, now = Date.now() } = {}) {
  const w = loadWork(), root = rootKey();
  if (WORK_CLOSED.test(String(text).trim())) {
    const cur = w.items.find((x) => x.key === w.current[root] && !x.closedAt) ?? null;
    if (cur) cur.closedAt = now;
    delete w.current[root];
    saveWork(w);
    if (cur) logEvent({ type: "work-closed", work: cur.key, session });
    return { closed: cur };
  }
  const p = parseWork(text);
  if (!p) return { closed: null };
  let item = w.items.find((x) => x.key === p.key);
  if (item) { delete item.closedAt; if (p.title.length > (item.title ?? "").length) item.title = p.title; if (p.ref) item.ref = p.ref; }
  else { item = { ...p, createdAt: now, parts: [] }; w.items.push(item); }
  w.current[root] = item.key;
  saveWork(w);
  logEvent({ type: "work-set", work: item.key, kind: item.kind, session });
  return { item };
}

// Ask once per project what the work is (the first session without a known work).
export function askOnce(now = Date.now()) {
  const w = loadWork(), root = rootKey();
  if (w.asked[root]) return false;
  w.asked[root] = now;
  saveWork(w);
  return true;
}

// ---------- 2. The parts ----------
export const openParts = (item) => (item?.parts ?? []).filter((p) => p.state !== "done");
// At least one real name: a folder, or a file name in front of its first dot. "**/*.cs" and "**/*.cs*" name nothing.
const tooBroad = (g) => !g.split("/").some((x) => /[\p{L}\p{N}_]{2,}/u.test(x.replace(/[*?]/g, " ").split(".")[0]) || /^\.[a-z]{2,}/i.test(x));
const badGlob = (g) => !g || g.length > 160 || /[<>|"'`$[\]{}]/.test(g) || g.startsWith("/") || /^[a-z]:/i.test(g) || g.split("/").includes("..") || /^\.(claude|opencode|learning|git)(\/|$)/i.test(g) || tooBroad(g);

// The parts Claude names in an answer, checked: { parts, errors } or null without a marker. A part needs at least one
// skill of the record; its files are globs inside the project.
export function partsFrom(data, answer) {
  const out = [], errors = [];
  for (const m of String(answer ?? "").matchAll(PART_MARK)) {
    const p = parsePartMark(m[1], m[2]);
    if (p.ids.length === 1 && p.ids[0] === "id") continue; // the form itself, quoted in an explanation
    if (p.name.length > MAX_NAME || /[<>]/.test(p.name)) { errors.push(t("work.err.name", { name: p.name.slice(0, 40) })); continue; }
    if (p.drop) { out.push({ name: p.name, drop: true }); continue; }
    const unknown = p.ids.filter((id) => { const s = findSkill(data, id); return !s || s.kind === "zone"; });
    if (!p.ids.length || unknown.length) { errors.push(t(p.ids.length ? "work.err.skill" : "work.err.noSkill", { name: p.name, ids: unknown.join(", ") })); continue; }
    if (p.files.length > MAX_GLOBS) { errors.push(t("work.err.tooMany", { name: p.name, max: MAX_GLOBS })); continue; }
    const bad = p.files.filter(badGlob);
    if (bad.length) { errors.push(t("work.err.files", { name: p.name, files: bad.join(", ") })); continue; }
    out.push({ name: p.name, skills: p.ids.map((id) => findSkill(data, id).id), files: p.files });
  }
  // The same answer can stand in the text twice: from the transcript and from the Stop input.
  const parts = [...new Map(out.map((p) => [slug(p.name), p])).values()];
  return parts.length || errors.length ? { parts: parts.slice(0, MAX_PARTS), errors: [...new Set(errors)] } : null;
}

const sameName = (a, b) => slug(a) === slug(b);
// The parts after an offer: a part with the same name is replaced, a dropped one goes, the rest stays.
function merged(item, offer, now) {
  const parts = [...(item?.parts ?? [])];
  for (const p of offer) {
    const i = parts.findIndex((x) => sameName(x.name, p.name));
    if (p.drop) { if (i !== -1) parts.splice(i, 1); continue; }
    if (i === -1) parts.push({ name: p.name, skills: p.skills, files: p.files, state: "open", at: now });
    else parts[i] = { ...parts[i], name: p.name, skills: p.skills, files: p.files.length ? p.files : parts[i].files, state: "open", doneAt: undefined };
  }
  return parts.slice(-60);
}
export const previewOffer = (work, offer) => ({ ...work, item: { ...(work.item ?? { key: work.key, kind: work.kind, title: work.title }), parts: merged(work.item, offer, Date.now()) } });

// Does this offer change anything in what the learner confirmed? Claude may repeat the parts in a later answer.
export function isNewOffer(work, offer) {
  const key = (parts) => JSON.stringify(parts.map((p) => [slug(p.name), p.state ?? "open", [...p.skills], [...(p.files ?? [])]]));
  const now = work.item?.parts ?? [];
  return !now.length || key(merged(work.item, offer, 0)) !== key(now);
}

// The learner confirmed the parts ("ja, klopt"): only now they count.
export function confirmParts(data, offer, { session = null, now = Date.now() } = {}) {
  const w = loadWork();
  const work = currentWork(data, { w });
  if (work.kind === "exercise") return null;
  let item = w.items.find((x) => x.key === work.key);
  if (!item) { item = { key: work.key, kind: work.kind, title: work.title, ref: null, createdAt: now, parts: [] }; w.items.push(item); }
  delete item.closedAt;
  item.parts = merged(item, offer, now);
  saveWork(w);
  logEvent({ type: "parts-confirmed", work: item.key, parts: item.parts.filter((p) => p.state !== "done").map((p) => ({ name: p.name, skills: p.skills })), session });
  return { ...work, item };
}

// Words between dashes, without a limit on the length (a whole prompt).
const flat = (s) => `-${String(s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}-`;
// The codes of requirements or stories in a text: "R5", "FR-3", "US 12", and "R1-R4" or "R1 t/m R4" as four codes.
const CODE = /\b([a-z]{1,4})[-\s]?(\d{1,4})([a-z]?)\b(?:\s*(?:[-\u2013]|t\/m|tot en met|through|to)\s*\1[-\s]?(\d{1,4})\b)?/gi;
function codesIn(text) {
  const out = new Set();
  for (const [, word, from, sub, to] of String(text ?? "").toLowerCase().matchAll(CODE)) {
    const a = Number(from), b = to && Number(to) > a && Number(to) - a < 20 ? Number(to) : a;
    for (let i = a; i <= b; i++) out.add(`${word}${i}${b > a ? "" : sub}`);
  }
  return out;
}
// The open part a text names. In a prompt: its whole name occurs in it (at least 5 characters), or a code that only one part
// has ("R5: na de schoonmaaktijd" for "R5 schoonmaaktijd VR-sets"). With `short` ("af: ...", done) the text may also be a
// piece of the name: "schoonmaaktijd".
export function partByName(item, text, { short = false } = {}) {
  const s = flat(text), list = openParts(item);
  const named = list.find((p) => flat(p.name) === s)
    ?? list.filter((p) => { const n = flat(p.name); return (n.length >= 7 && s.includes(n)) || (short && s.length >= 7 && n.includes(s)); }).sort((a, b) => b.name.length - a.name.length)[0] ?? null;
  if (named) return named;
  const codes = codesIn(text), coded = codes.size ? list.filter((p) => [...codesIn(p.name)].some((c) => codes.has(c))) : [];
  return coded.length === 1 ? coded[0] : null;
}
// Does the text name the part as a whole ("af: annuleerknop", "af: R5"), or only a piece of the work in it ("af: test voor de
// annuleerknop", "af: R5: na de schoonmaaktijd")? Only the whole part is finished by it.
export const isWholePart = (part, text) => {
  if (!part) return false;
  const n = flat(part.name), s = flat(text);
  if (n === s || (s.length >= 7 && n.includes(s))) return true;
  const codes = codesIn(text), own = codesIn(part.name);
  return codes.size > 0 && codes.size === own.size && [...codes].every((c) => own.has(c)) && !/[\p{L}\p{N}]/u.test(String(text).replace(CODE, " "));
};
// "Domain.Test" can be a file or a folder (a .NET project has a dot in its name): both match.
const globsOf = (g) => { const x = g.replace(/\/+$/, ""); return x.endsWith("**") ? [x] : [x, `${x}/**`]; };
const partMatches = (part, file) => (part.files ?? []).some((g) => globsOf(g).some((x) => globToRegex(x).test(file)));
export const isInPart = (part, file) => file !== null && partMatches(part, file);
// The open parts a file belongs to.
export const partsOfFile = (item, file) => openParts(item).filter((p) => partMatches(p, file));
// One file for every open part that has its files inside a folder: a delete or a checkout of that folder reaches them.
export function partsUnder(item, dir) {
  if (dir === null) return [];
  const base = dir ? `${dir.toLowerCase()}/` : "";
  return openParts(item).flatMap((p) => p.files ?? []).filter((g) => g.toLowerCase().split(/[*?]/)[0].startsWith(base))
    .map((g) => `${g.replace(/\/+$/, "").replace(/\*+/g, "__probe__").replace(/\?/g, "x")}${/\.[a-z]{1,6}$/i.test(g) ? "" : "/__probe__.cs"}`);
}

// The part of a task that is being logged: named in the text, else the one whose files changed most, else the last one
// the learner named in this session, else the only open one. null: unknown. A part with only tests gives way to the part of
// the code they test: a new rule changes both.
const onlyTests = (p) => p.skills.length > 0 && p.skills.every((id) => /^test\./.test(id));
export function activePart(work, { text = "", files = [], st = null } = {}) {
  const item = work?.item;
  if (!item || !openParts(item).length) return null;
  const named = text ? partByName(item, text, { short: true }) : null;
  if (named) return named;
  const touched = openParts(item).map((p) => ({ p, n: files.filter((f) => partMatches(p, f)).length })).filter((x) => x.n);
  const code = touched.filter((x) => !onlyTests(x.p));
  const score = (code.length ? code : touched).sort((a, b) => b.n - a.n);
  if (score.length && (score.length === 1 || score[0].n > score[1].n)) return score[0].p;
  const last = st?.activePart ? openParts(item).find((p) => sameName(p.name, st.activePart)) : null;
  if (last) return last;
  return openParts(item).length === 1 ? openParts(item)[0] : null;
}
// The number of lines Claude wrote in this part, in this session or an earlier one ("claude-write" of guard.mjs): so a later
// session still knows that the part was not the learner's work.
export const claudeLinesIn = (workKey, name, events = readEvents()) => (name ? events.filter((e) => e.type === "claude-write" && e.work === workKey && e.part && sameName(e.part, name)) : [])
  .reduce((n, e) => n + (Number(e.lines) || 0), 0);
export function finishPart(workKey, name, { now = Date.now() } = {}) {
  const w = loadWork();
  const p = w.items.find((x) => x.key === workKey)?.parts.find((x) => sameName(x.name, name));
  if (!p || p.state === "done") return false;
  p.state = "done"; p.doneAt = now;
  saveWork(w);
  return true;
}

// ---------- 3. Who builds what? ----------
// The level of a skill for the question "may Claude build this?": L4 when it may. In graded work (`at`, the assignment) that is
// a skill that is delegated: approved by the teacher and shown there by the student. The rest is the student's.
export function buildLevel(data, s, { at = null } = {}) {
  const lv = effectiveLevel(data, s);
  if (!at) return lv;
  return delegationOf(data, gradedOf(data), s?.id, { at }).ok ? "L4" : lv === "L4" ? "L3" : lv;
}
// "claude": Claude may build every skill of the part. "try": a skill without a level yet (the first task places it).
// "learner": the rest.
export function builderOf(data, part, { at = null } = {}) {
  const skills = (part.skills ?? []).map((id) => findSkill(data, id)).filter(Boolean);
  if (!skills.length) return "learner";
  if (skills.every((s) => buildLevel(data, s, { at }) === "L4")) return "claude";
  return skills.some((s) => isPlacementPending(data, s)) ? "try" : "learner";
}
// The level the guard uses for a file of confirmed parts: L4 only when Claude may build every skill of every part it belongs
// to; with a skill on L2 or L3 the learner builds it; with only L0/L1 next to L4 Claude may leave a skeleton (L1).
export function partLevel(data, parts) {
  const levels = parts.flatMap((p) => p.skills).map((id) => buildLevel(data, findSkill(data, id)));
  if (!levels.length) return null;
  if (levels.every((l) => l === "L4")) return "L4";
  return levels.includes("L2") ? "L2" : levels.includes("L3") ? "L3" : "L1";
}

// ---------- The lines the learner sees ----------
export const shortTitle = (s) => String(typeof s?.title === "object" ? s.title.nl : s?.title ?? s?.id ?? "").split(/[:(,;]/)[0].trim() || s?.id;
// The names of the situations a skill worked in (situationsOf in lib.mjs), for a line on this computer: "Users, the exercises".
// Never for a text that goes into the record or the export: the name of a part can name an employer's product.
export function placeNames(data, situations, w = loadWork()) {
  const G = gradedOf(data), several = new Set(situations.map((x) => x.work)).size > 1;
  const assignment = (key) => G?.list.find((x) => x.key === key || key.startsWith(`${x.key}/`) || x.key.startsWith(`${key}/`))?.name;
  const title = (key) => (key === EXERCISES ? t("work.place.exercises") : oneLine(w.items.find((x) => x.key === key)?.title ?? assignment(key)) || t("work.place.other"));
  return situations.map((x) => (!x.part ? title(x.work) : several ? t("work.place.in", { part: x.part, work: title(x.work) }) : x.part));
}
// Why a skill is the learner's: not on L4 yet, a review, no level, or in graded work what is still missing to delegate it.
function whyOpen(data, s, at) {
  const name = shortTitle(s);
  if (isReviewDue(s)) return t("work.skill.review", { name });
  if (isPlacementPending(data, s)) return t("work.skill.new", { name });
  const code = at && effectiveLevel(data, s) === "L4" ? delegationOf(data, gradedOf(data), s.id, { at }).code : null;
  if (code === "no-task") return t("work.skill.noTask", { name });
  return code && code !== "rule-off" ? t("work.skill.approval", { name }) : name;
}
const shown = (data, part, at) => {
  const open = part.skills.map((id) => findSkill(data, id)).filter((s) => s && buildLevel(data, s, { at }) !== "L4");
  const why = open.filter((s) => effectiveLevel(data, s) !== "L4" || !at || ruleOn("graded.delegate", "graded")).map((s) => whyOpen(data, s, at));
  return why.length ? `${part.name} (${why.join(", ")})` : part.name;
};
// What the learner did last time in this work: the parts that were finished last, or else what the last tasks were.
function lastTime(work) {
  const done = (work.item?.parts ?? []).filter((p) => p.state === "done" && p.doneAt).sort((a, b) => b.doneAt - a.doneAt).slice(0, 2).map((p) => p.name);
  if (done.length) return done.join(", ");
  const tasks = allTasks().filter((x) => x.work === work.key).slice(-6);
  const names = [...new Set(tasks.map((x) => x.part).filter(Boolean))].slice(-2);
  return names.length ? names.join(", ") : [...new Set(tasks.map((x) => oneLine(x.what, 60)).filter(Boolean))].slice(-2).join("; ");
}
// The block at the start of a session and after a change: what the harness recognised and who builds what.
export function workLines(data, work, { ask = false, dir = null } = {}) {
  const lines = [];
  const add = (key, text) => { if (text) lines.push(`  ${t(key)}: ${text}`); };
  if (work.kind === "repo" && !openParts(work.item).length) return "";
  if (work.kind === "exercise") {
    const s = dir ? skillForPath(data, path.join(ROOT, dir, "__probe__", "x.cs")) : null;
    if (!dir || !s || s.kind === "zone") return "";
    const lv = effectiveLevel(data, s);
    lines.push(t("work.head.exercise", { title: dir.split("/").pop() }));
    add("work.you", t(lv === "L4" ? "work.you.may" : "work.all"));
    add("work.claude", t(`work.claude.${lv}`));
    add("work.counts", `${shortTitle(s)} (${lv} ${levelName(lv)})`);
    return lines.join("\n");
  }
  const parts = openParts(work.item);
  lines.push(t(work.graded ? "work.head.graded" : "work.head", { title: work.title }));
  add("work.last", lastTime(work));
  if (!parts.length) {
    if (work.graded) {
      add("work.you", t("work.all"));
      const G = gradedOf(data);
      add("work.claude", t(G?.aiLevel === 0 ? "work.claude.none" : "work.claude.hints", { max: G?.maxRung ?? 4 }));
      add("work.counts", t("work.counts.every"));
    }
    return lines.join("\n");
  }
  // With the files Claude may write in, so the learner knows what "ja, klopt" opens.
  const files = (p) => (p.files.length ? ` (${p.files.slice(0, 4).join(", ")}${p.files.length > 4 ? ` +${p.files.length - 4}` : ""})` : "");
  const by = (k) => parts.filter((p) => builderOf(data, p, { at: work.at }) === k).map((p) => `${shown(data, p, work.at)}${k === "claude" ? files(p) : ""}`).join("; ");
  add("work.byClaude", by("claude"));
  add("work.you", by("learner"));
  add("work.try", by("try"));
  if (ask) lines.push(`  ${t("work.ask")}`);
  return lines.join("\n");
}
// The same for Claude, with ids and files: the parts it may build and the parts it may not.
export function workForClaude(data, work) {
  const parts = openParts(work.item);
  if (!parts.length) return "";
  return parts.map((p) => `- ${t(`work.by.${builderOf(data, p, { at: work.at })}`)}: "${p.name}" ${p.skills.map((id) => `#${id} ${effectiveLevel(data, findSkill(data, id))}`).join(", ")}${p.files.length ? ` · ${p.files.join(", ")}` : ""}`).join("\n");
}
