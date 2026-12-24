// UserPromptSubmit: hint ladder + task outcomes + explanation check + end of session.
// For each prompt: (1) work out which (micro)skill it is about, (2) decide whether a new hint rung
// unlocks (only after a visible attempt or the stuck timer), (3) inject that as context for Claude.
// Messages come from i18n/<settings.language>.json; recognition always uses Dutch and English (patterns.mjs).
import fs from "node:fs";
import path from "node:path";
import {
  readStdin, loadSkills, findSkill, globToRegex, logEvent, loadSession, saveSession, skillForPath, familyOf,
  taskStats, ROOT, levelName, isMicro, microsOf, keywordMap, pendingTasks, levelAdvice, learnerText,
  settingsOf, codeExtRe, toolingRe, touch, activeMinutesSince, effectiveLevel, isPlacementPending, isReviewDue,
  allTasks, readEvents, openOffer, promote, exerciseDirs, newWorkSignal, beginNewWork, noteExplanationWords,
  taskRung, addMicro, recheckDemotion, openOfFamily, familyRungOf, solvedInFamily, keywordHits, isSolved, verdictKey, needsNextExercise, progressOf, progressLine, t,
  gradedOf, gradedWhy, gradedAbout, gradedFor, gradedChangedFiles, skillForFile, lapseTasks, familyIds, rel,
} from "../core/lib.mjs";
import { completeTask, reportedSkill, askAbout, titles } from "../core/task.mjs";
import { ensureBaseline, codeDelta } from "../core/code-skills.mjs";
import { currentWork, workLines, workForClaude, openParts, activePart, partByName, isWholePart, finishPart, setWork, confirmParts, previewOffer, builderOf, workOfTask, isInPart, claudeLinesIn } from "../core/work.mjs";
import {
  HINT, SOLUTION, SOLVED_STRONG, SOLVED_WEAK, CODE_CONTEXT, NOT_SOLVED, RESUME, ATTEMPT, CHECKING,
  STUCK, DONT_KNOW, MORE_EXPLANATION, errorSignature, promotionAnswer, microAnswer, isEnd, DONE_PREFIX, confidenceOf, catchUpAnswer,
  WORK_PREFIX, WORK_CLOSED, planAnswer, agrees,
} from "../core/patterns.mjs";
// The rules per mode from the settings page (core/config.mjs, synced with skill.mjs sync). Without a synced
// config every rule has its default: the ladder as described in .claude/leerharnas.md.
import { loadConfig, ruleOn, skillMode, sessionMode } from "../core/config.mjs";
import { deviations, ruleById, modeList, RULES } from "../core/ruleset.mjs";
import { delegations, parseDelegation } from "../core/delegate.mjs";

const rungName = (n) => t(`rung.${n}`);

let input;
try { input = JSON.parse(await readStdin()); } catch { process.exit(0); }
const sid = input.session_id ?? "onbekend";
// Agent reports, task notifications and system reminders also arrive here as prompts. They are
// not the learner's words: no skill detection, no hint rung, no task, no lastPrompt, no output.
const originKind = typeof input.origin === "string" ? input.origin : input.origin?.kind ?? null;
const { own, why: ignoredWhy } = learnerText(input.prompt, originKind);
if (own === null) {
  logEvent({ type: "prompt-ignored", why: ignoredWhy, fields: Object.keys(input).sort().join(","), session: sid });
  process.exit(0);
}
const prompt = own;
let data;
try { data = loadSkills(); } catch { process.exit(0); }

const settings = settingsOf(data);
const T = settings.stuckTimerMinutes;
// Tooling words (settings.toolingTerms): "it works" about the environment is not a solved task.
const TOOLING_RE = toolingRe(data);
const CODE_FILE = codeExtRe(data);
const now = Date.now();
const st = touch(loadSession(sid), now, data);
const ctx = [];

// The learner's last message, so reflect-gate can check an explanation against it.
st.lastPrompt = prompt.slice(0, 4000);
st.lastPromptAt = now;
// And every own message since a task was logged, per open task: the explanation check judges them
// together (setup review of 11 Nov, S1). A task logged by this prompt is not open yet, so its own
// "tests groen" message does not count towards its explanation.
noteExplanationWords(st, prompt, pendingTasks().map((x) => x.tid));

// The plan and the confidence of the start (review of 13 Nov, night, #56): logged by the harness itself, so the
// diary does not depend on what Claude remembers. The plan is the learner's first message of the session; the
// confidence is a number 1-5 in the message right after Claude asked for it (the Stop hook saw "(1–5)").
const firstPrompt = !st.planLogged;
if (!st.planLogged) {
  st.planLogged = true;
  logEvent({ type: "plan", text: prompt.slice(0, 300), session: sid });
}
if (st.awaitConfidence) {
  const c = confidenceOf(prompt);
  // After a stop request it is the answer to /diary question 3: the confidence after the session (#73).
  if (c !== null) logEvent({ type: st.awaitConfidence === "after" ? "confidence-after" : "confidence", value: c, skill: st.activeSkill ?? null, session: sid });
  st.awaitConfidence = false;
}

// The lines of now, when nothing is known yet or git brought in other work (#84).
ensureBaseline(data);

// New work since the last logged task (setup review of 11 Nov, S3): code changed in another exercise
// folder, or the full name of another exercise folder or a #id of another family in this prompt.
// Then a new task begins, before any hint for it is given.
// Not on "af: ..." or on the answer to its question: that message ends the work the help was for, whatever id or name is
// in it. Otherwise "af: Rollen #ood.overerving" dropped the help of a moment ago and the task counted as made alone.
{
  const why = DONE_PREFIX.test(prompt) || st.afPending ? null : newWorkSignal(data, st, { prompt, scanCode: true });
  if (why) {
    beginNewWork(st, why, { session: sid, now });
    const reason = { "code-elsewhere": "pg.taskStart.code", "prompt-exercise": "pg.taskStart.exercise", "prompt-id": "pg.taskStart.id" }[why];
    ctx.push(t("pg.taskStart", { why: reason ? t(reason) : why }));
  }
}

// ---------- 0. Answer to a promotion proposal (setup review §9.6) ----------
// The learner decides: only the learner's OWN prompt promotes, never Claude's text. "ja, doorzetten"
// (optionally with the id) confirms an open proposal. A bare "nee" or "later" right after a proposal
// declines it: it then only comes back after a new task that meets the criterion again.
let promotedMsg = null;
{
  const ans = promotionAnswer(prompt);
  const fresh = st.lastOffer?.fresh ? st.lastOffer : null;
  if (st.lastOffer) st.lastOffer.fresh = false;
  if (ans?.answer === "yes") {
    const named = ans.id ? findSkill(data, ans.id) : null;
    const open = (named ? [named] : data.skills).filter((s) => s.kind !== "zone")
      .map((s) => ({ s, a: openOffer(data, s) })).filter((x) => x.a);
    let pick = named ? open[0] ?? null : open.find((x) => fresh && x.s.id === fresh.skill) ?? null;
    if (!pick && !named) {
      const live = open.filter((x) => !x.a.declined);
      if (live.length === 1) pick = live[0];
      else if (live.length > 1) ctx.push(t("pg.promote.which", { list: live.map((x) => `${x.s.id} ${x.a.from} → ${x.a.to}`).join(", ") }));
    }
    if (pick) {
      const r = promote(data, pick.s, pick.a);
      if (r.ok) { promotedMsg = r.message; st.lastOffer = null; st.proposals = []; }
      ctx.push(t(r.ok ? "pg.promote.done" : "pg.promote.refused", { msg: r.message, id: pick.s.id, from: pick.a.from }));
      logEvent({ type: r.ok ? "promotion-confirmed" : "promotion-refused", skill: pick.s.id, from: pick.a.from, to: pick.a.to, session: sid });
    } else if (!ctx.length) ctx.push(t("pg.promote.none", { id: ans.id ?? "-" }));
  } else if (ans?.answer === "unclear") {
    const s = ans.id ? findSkill(data, ans.id) : fresh ? findSkill(data, fresh.skill) : null;
    promotedMsg = t("promote.unclear", { id: s?.id ?? "" }).replace(/ (?="\.$)/, "");
    ctx.push(t("pg.promote.unclear"));
  } else if (ans?.answer === "no" && fresh) {
    logEvent({ type: "promotion-declined", skill: fresh.skill, level: fresh.from, to: fresh.to, lastTid: fresh.lastTid, session: sid });
    st.lastOffer = null; st.proposals = [];
    ctx.push(t("pg.promote.declined", { id: fresh.skill }));
  }
}

// ---------- 0b. Answer to a proposal for a microskill (setup review of 11 Nov, afternoon, #22) ----------
// Only the learner's own "ja, toevoegen" (optionally with the id) adds it: the latest open proposal, or
// the one with that id. A bare "nee" right after a proposal declines it; it is not shown again in this session.
let microMsg = null;
{
  const ans = microAnswer(prompt);
  const offers = Array.isArray(st.microOffers) ? st.microOffers : [];
  const fresh = new Set(offers.filter((o) => o.fresh).map((o) => o.id));
  for (const o of offers) o.fresh = false;
  if (ans?.answer === "yes") {
    const pick = ans.id ? offers.find((o) => o.id === ans.id) : offers[offers.length - 1];
    const parent = pick ? findSkill(data, pick.parent) : null;
    if (!pick) ctx.push(t("pg.micro.none", { id: ans.id ?? "-" }));
    else if (!parent || findSkill(data, pick.id)) ctx.push(t("pg.micro.gone", { id: pick.id }));
    else {
      addMicro(data, parent, { id: pick.id, title: pick.title, level: pick.level, keywords: pick.keywords, note: t("note.byProposal"), by: "learner", via: "voorstel" });
      microMsg = t("micro.added", { id: pick.id, level: pick.level, name: levelName(pick.level), parent: parent.id, plevel: parent.level });
      ctx.push(t("pg.micro.done", { msg: microMsg }));
    }
    if (pick) st.microOffers = offers.filter((o) => o !== pick);
  } else if (ans?.answer === "no" && fresh.size) {
    for (const o of offers.filter((x) => fresh.has(x.id))) logEvent({ type: "micro-declined", skill: o.id, parent: o.parent, session: sid });
    st.microOffers = offers.filter((o) => !fresh.has(o.id));
    ctx.push(t("pg.micro.declined", { ids: [...fresh].join(", ") }));
  }
}

// ---------- 0c. The catch-up diary offer (review of 17 Nov, #77) ----------
// The harness shows the offer to the learner itself (session start, and once more with the first answer when the
// learner did not react), like a promotion proposal: Claude cannot forget it. The learner's answer decides.
let catchUpMsg = null;
{
  const offer = readEvents().filter((e) => e.type === "catchup-offered" && e.session === sid).pop();
  if (offer && !st.catchUpAnswered) {
    const of8 = String(offer.of).slice(0, 8);
    const ans = catchUpAnswer(prompt, { first: firstPrompt });
    if (ans) {
      st.catchUpAnswered = ans.answer;
      logEvent({ type: ans.answer === "yes" ? "catchup-accepted" : "catchup-declined", of: offer.of, session: sid });
      ctx.push(t(ans.answer === "yes" ? "pg.catchUp.yes" : "pg.catchUp.no", { sid: offer.of, sid8: of8 }));
    } else if (!st.catchUpShown) {
      st.catchUpShown = true;
      const o = loadSession(offer.of);
      const day = new Date(Number(o.endedAt) || Number(o.lastActiveAt) || now).toLocaleDateString("sv-SE");
      catchUpMsg = t("pg.catchUp.offer", { sid8: of8, day });
      ctx.push(t("pg.catchUp.shown", { sid8: of8 }));
    }
  }
}

// ---------- 0d. The work and its parts (review of 24 Dec, #86) ----------
// "werk: ..." names or closes the work; "ja, klopt" confirms the parts the harness showed. Both only in the learner's
// own words. The harness answers itself (workMsg), so the learner sees who builds what.
let workMsg = null;
const workMatch = WORK_PREFIX.exec(prompt);
if (workMatch && gradedOf(data)?.here && !WORK_CLOSED.test(workMatch[1].trim())) {
  // An assignment is one piece of work, with its own parts, log and approvals. "werk: R5" in it says which part comes now.
  const work = currentWork(data), part = partByName(work.item, workMatch[1], { short: true });
  if (part) st.activePart = part.name;
  workMsg = workLines(data, work) || null;
  ctx.push(t("pg.work.assignment", { title: work.title, part: part ? t("pg.work.assignment.part", { part: part.name }) : "" }));
} else if (workMatch) {
  const r = setWork(workMatch[1], { session: sid });
  delete st.planOffer; delete st.activePart;
  if (r.item) {
    const work = currentWork(data);
    workMsg = workLines(data, work) || null;
    ctx.push(t("pg.work.set", { title: r.item.title, ref: r.item.ref ? t("pg.work.ref", { file: r.item.ref }) : "" }), openParts(work.item).length ? workForClaude(data, work) : t(work.graded ? "work.divide.graded" : "work.divide"));
  } else {
    workMsg = t(r.closed ? "work.closed" : "work.nothingOpen", { title: r.closed?.title ?? "-" });
    ctx.push(t("pg.work.closed", { title: r.closed?.title ?? "-" }));
  }
} else if (st.planOffer) {
  const offer = st.planOffer;
  const ans = planAnswer(prompt, { fresh: offer.fresh === true });
  offer.fresh = false;
  if (ans?.answer === "yes") {
    delete st.planOffer;
    const work = confirmParts(data, offer.parts, { session: sid, now });
    if (work) {
      workMsg = `${workLines(data, work)}\n  ${t("work.confirmed")}`;
      ctx.push(t("pg.work.confirmed"), workForClaude(data, work));
    }
  } else if (ans?.answer === "no") {
    delete st.planOffer;
    ctx.push(t("pg.work.declined"));
  } else if (ans?.answer === "unclear") {
    workMsg = t("work.unclear");
    ctx.push(t("pg.work.unclear"));
    offer.fresh = true;
  } else if (ans?.answer === "again") {
    // A "ja, klopt" that comes later can be about something else: show the division once more and ask again.
    workMsg = `${workLines(data, previewOffer(currentWork(data), offer.parts))}\n  ${t("work.again")}`;
    ctx.push(t("pg.work.again"));
    offer.fresh = true;
  } else ctx.push(t("pg.work.waiting"));
}

// ---------- 1. Skill detection ----------
const SKIP_DIR = /^(bin|obj|\.vs|\.idea|\.git|\.claude|\.opencode|\.learning|node_modules)$/i;

// The code file the learner changed most recently since `since` (anywhere in the project).
function latestChangedCode(since) {
  let best = null, budget = 4000;
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (budget-- <= 0) return;
      const f = (dir ? dir + "/" : "") + e.name;
      if (e.isDirectory()) { if (!SKIP_DIR.test(e.name)) walk(f); continue; }
      if (!CODE_FILE.test(e.name)) continue;
      try { const m = fs.statSync(path.join(ROOT, f)).mtimeMs; if (m > since && (!best || m > best.mtime)) best = { file: f, mtime: m }; } catch { /* skip */ }
    }
  };
  walk("");
  return best;
}

// The folder decides the family (setup review 3.3): check.mjs and `done` set st.folderSkill, and a
// code file changed more recently than that is the second signal. A keyword may then only choose a
// microskill within that family; another family needs #id or the name of an exercise.
function folderFamily() {
  const latest = latestChangedCode(Math.max(st.folderSkillAt ?? 0, st.startedAt ?? 0));
  if (latest) {
    const s = skillForPath(data, latest.file);
    if (s && s.kind !== "zone") { st.folderSkill = familyOf(s); st.folderSkillAt = latest.mtime; }
  }
  const f = st.folderSkill ? findSkill(data, st.folderSkill) : null;
  return f ? familyOf(f) : null;
}
const folderFam = folderFamily();

// A deliberate switch (#id or the name of an exercise) also moves the folder lock.
let explicit = false;
let namedDir = null; // the exercise folder this prompt names
function detectSkill() {
  const p = prompt.toLowerCase();
  const tag = p.match(/#([a-z]+(?:\.[a-z0-9-]+)+)/);
  if (tag && findSkill(data, tag[1])) { explicit = true; return findSkill(data, tag[1]); }
  const kw = keywordMap(data);
  const hits = keywordHits(p, kw);
  const scores = new Map();
  let best = null;
  let activeScore = 0;
  // Exercise names first: they may switch to another family, also when the folder is known.
  const byExercise = new Set();
  for (const s of data.skills) {
    if (s.kind === "zone") continue;
    for (const d of exerciseDirs(s)) {
      const name = d.split("/").pop().toLowerCase();          // "21-bankrekening"
      const bare = name.replace(/^\d+-/, "");                  // "bankrekening"
      if (p.includes(name) || (bare.length > 4 && (p.includes(bare) || p.includes(bare.replace(/-/g, " "))))) { byExercise.add(s.id); if (!namedDir || d.length > namedDir.length) namedDir = d; }
    }
  }
  const lockedTo = byExercise.size ? null : folderFam;
  for (const s of data.skills) {
    if (s.kind === "zone") continue;
    if (lockedTo && familyOf(s) !== lockedTo) continue;
    let score = byExercise.has(s.id) ? 5 : 0;
    // Microskill keywords are more specific: they weigh double.
    score += (hits.get(s.id) ?? 0) * (isMicro(s) ? 2 : 1);
    scores.set(s.id, score);
    if (s.id === st.activeSkill) activeScore = score;
    if (score > 0 && (!best || score > best.score || (score === best.score && s.id === st.activeSkill))) best = { s, score, byExercise: byExercise.has(s.id) };
  }
  // A parent wins (e.g. by exercise name)? Then prefer its best-matching microskill.
  if (best && !isMicro(best.s)) {
    const m = microsOf(data, best.s.id).map((x) => ({ s: x, score: scores.get(x.id) ?? 0 })).sort((a, b) => b.score - a.score)[0];
    if (m && m.score > 0) best = { ...best, s: m.s };
  }
  const active = st.activeSkill ? findSkill(data, st.activeSkill) : null;
  // The folder is known but the session skill is from another family: the folder wins.
  if (!best && lockedTo && familyOf(active) !== lockedTo) return findSkill(data, lockedTo);
  // Sticky: a few loose keywords do not switch skills (a tie stays too). Staying within the same family is always allowed.
  if (best && active && best.s.id !== active.id && familyOf(best.s) !== familyOf(active) && !best.byExercise && best.score <= activeScore + 2) {
    return active;
  }
  if (best?.byExercise) explicit = true;
  return best?.s ?? null;
}

const detected = detectSkill();
if (detected && explicit && familyOf(detected) !== folderFam) { st.folderSkill = familyOf(detected); st.folderSkillAt = now; }
if (detected && detected.id !== st.activeSkill) {
  const prev = st.activeSkill ? findSkill(data, st.activeSkill) : null;
  const sameFamily = prev && (prev.id === detected.parent || prev.parent === detected.id || (prev.parent && prev.parent === detected.parent));
  st.activeSkill = detected.id;
  // Another family gets its own ladder (rung back to 0), but maxRung is kept until a task is logged:
  // the help was really given, and a misdetected skill must not erase it (10 Nov 2026: hints for
  // one skill's code were logged under another skill and the tasks showed rung 0).
  if (!sameFamily) { st.rung = 0; st.lastRungAt = null; st.lastRungActive = null; st.taskStartedAt = now; st.taskStartedActive = st.activeMs; }
}
const skill = st.activeSkill ? findSkill(data, st.activeSkill) : null;
// The effective level: an open placement counts as L2, a due L4 review as L3 (S4, S2).
const level = skill ? effectiveLevel(data, skill) : settings.defaultLevel;
const placementOpen = skill ? isPlacementPending(data, skill) : false;

// Graded work (setup of 13 Nov, #49): OER art. 7.11, AI level 1. The session is about graded work when this
// project is, the working folder is, or the prompt names a graded folder; then it stays so (the cautious
// side). The hint ladder of L2 and the stuck timer hold for every skill, also at L0, L1, L3 and L4, up to
// graded.maxRung (at most 4): a worked solution (rung 5) is never available there.
const setting = gradedOf(data);
if (setting && !st.graded) {
  const why = gradedWhy(data, { cwd: input.cwd ?? null, prompt }, setting);
  if (why) { st.graded = true; logEvent({ type: "graded-session", why, session: sid }); }
}
// From another project: the assignment this prompt names, else the one of a moment ago. Its log gets the row.
if (setting && !setting.here && st.graded) {
  const about = gradedAbout(setting, { prompt, cwd: st.gradedKey ? null : input.cwd ?? null });
  if (about) st.gradedKey = about.key;
}
const G = setting?.here ? setting : gradedFor(setting, st.gradedKey);
const graded = Boolean(G && st.graded);
// The mode of this prompt for the rules of the settings page: in a graded session the column "graded" counts for
// every rule, otherwise the mode of the skill (placement open, or its effective level).
const cfg = loadConfig();
const mode = graded ? "graded" : skillMode(data, skill, level);
const ladderLevel = graded && ruleOn("graded.ladder", "graded", cfg) ? "L2" : level;
const cap = graded ? G.maxRung : 4;
const gated = ruleOn("ladder.gated", mode, cfg);
const timerOn = ruleOn("ladder.timer", mode, cfg);
const noSolution = ruleOn("ladder.no-solution", mode, cfg);
if (graded) ctx.push(t(G.aiLevel === 0 ? "pg.graded.level0" : "pg.graded", { max: G.maxRung, dir: G.bases.join(", "), log: G.logDir, level: G.aiLevel }));
// graded.ladder off (settings page): the level of the skill decides how Claude helps, under the ceiling of graded work.
if (graded && ladderLevel !== "L2" && G.aiLevel !== 0) ctx.push(t("pg.graded.ownLevel", { level, max: G.maxRung }));
// The gray zone of graded work (24 Dec 2026): the choices that are on, and Delegate. "uitbesteden <skill>: <files>" names the
// skills and the files Claude may build in this session (core/delegate.mjs), and "niet uitbesteden" takes it back; the guard
// checks every write. A confirmed part of the work does the same (#86, below).
if (graded && G.aiLevel === 1 && ruleOn("graded.no-write", "graded", cfg)) {
  const L = settings.language === "en" ? "en" : "nl";
  const on = RULES.filter((r) => /^graded\.(order|hand)\./.test(r.id) && ruleOn(r.id, "graded", cfg));
  ctx.push(on.length ? t("pg.graded.gray", { list: on.map((r) => `${r.title[L]} (${r.id.replace(/^graded\./, "")})`).join(", ") }) : t("pg.graded.grayOff"));
  if (ruleOn("graded.delegate", "graded", cfg)) {
    // From another project the files decide which assignment it is; the guard looks up the approval of that one.
    const at = G.here || st.gradedKey ? G.list.slice(0, 1) : G.list;
    const all = [...new Map(at.flatMap((x) => delegations(data, G, { cfg, at: x })).sort((a, b) => a.ok - b.ok).map((d) => [d.id, d])).values()];
    const asked = parseDelegation(prompt, all.map((d) => ({ id: d.id, title: d.skill?.title ?? "" })));
    if (asked?.stop) {
      const left = asked.skills.length ? (st.delegate?.skills ?? []).filter((id) => !asked.skills.includes(id)) : [];
      if (st.delegate?.skills?.length > left.length) {
        ctx.push(t("pg.graded.delegateStop", { skills: st.delegate.skills.filter((id) => !left.includes(id)).join(", ") }));
        logEvent({ type: "graded-delegate-stop", skills: st.delegate.skills.filter((id) => !left.includes(id)), session: sid });
        if (left.length) st.delegate = { ...st.delegate, skills: left }; else delete st.delegate;
      }
    } else if (asked) {
      const ok = asked.skills.filter((id) => all.find((d) => d.id === id)?.ok);
      const prev = st.delegate ?? { skills: [], paths: [] };
      st.delegate = { skills: [...new Set([...prev.skills, ...ok])].slice(0, 10), paths: [...new Set([...prev.paths, ...asked.paths])].slice(0, 40), at: now };
      logEvent({ type: "graded-delegate-asked", skills: asked.skills, ok, paths: asked.paths.length, session: sid });
      if (!asked.skills.length) ctx.push(t("pg.graded.delegateMissing", { why: t("guard.delegate.why.not-named") }));
      for (const d of all.filter((x) => asked.skills.includes(x.id) && !x.ok)) ctx.push(t("pg.graded.delegateMissing", { why: t(`guard.delegate.why.${d.code}`, { skill: d.id }) }));
    }
    const active = all.filter((d) => d.ok);
    if (active.length) ctx.push(t("pg.graded.delegate", { list: active.map((d) => `${d.id} (${d.approval.pr})`).join(", ") }));
    if (st.delegate?.skills?.length) ctx.push(t("pg.graded.delegateNamed", { skills: st.delegate.skills.join(", "), paths: st.delegate.paths.join(", ") || "-" }));
  }
}
// Instructions to Claude that the learner changed for this mode (settings page): the line says which.
{
  const lang = settings.language;
  const mine = deviations(cfg.rules).filter((d) => ruleById(d.rule).enforcedBy === "text" && (d.on.includes(mode) || d.off.includes(mode)));
  if (mine.length) {
    const lines = mine.map((d) => { const r = ruleById(d.rule); return d.on.includes(mode) ? `+ ${r.title[lang] ?? r.title.nl}: ${r.text[lang] ?? r.text.nl}` : `- ${r.title[lang] ?? r.title.nl}`; });
    ctx.push(t("pg.settings", { mode: modeList([mode], lang), list: lines.join("\n") }));
  }
}

// The first time this session names an exercise: what it is, who does what and what it counts for (#86).
if (namedDir && st.exerciseShown !== namedDir) {
  st.exerciseShown = namedDir;
  workMsg = workMsg ?? (workLines(data, currentWork(data, { dir: namedDir }), { dir: namedDir }) || null);
}

// Notices from the Stop hook or a "!" run (automatic demotion, placement): tell the learner.
if (Array.isArray(st.notices) && st.notices.length) {
  ctx.push(t("pg.notices", { list: st.notices.join("\n") }));
  st.notices = [];
}
// A proposal the harness showed the learner after the last answer (promotion, transfer task, §9.6).
if (Array.isArray(st.proposals) && st.proposals.length) {
  ctx.push(t("pg.proposals", { list: st.proposals.join("\n\n") }));
  st.proposals = [];
}
// A transfer task runs (/mastery-check, §9.4): no hints and no code until the learner is done.
if (st.transfer?.skill) ctx.push(t("pg.transfer", { id: st.transfer.skill }));

// A due L4 review comes by in real work (S2): this time the learner does it, once per session.
{
  const parent = skill && isMicro(skill) ? findSkill(data, skill.parent) : null;
  const due = [skill, parent].find((s) => isReviewDue(s));
  st.reviewNoticed = st.reviewNoticed ?? [];
  if (due && !st.reviewNoticed.includes(due.id)) {
    st.reviewNoticed.push(due.id);
    logEvent({ type: "review-due", skill: due.id, session: sid });
    ctx.push(t("pg.review", { id: due.id }));
  }
}

// ---------- 2. Signals ----------
function changedSince(since) {
  const owner = skill && isMicro(skill) ? findSkill(data, skill.parent) : skill;
  const roots = owner && (owner.paths ?? []).some((p) => !p.startsWith("**")) ? exerciseDirs(owner) : [""];
  const out = [];
  let budget = 4000;
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (budget-- <= 0 || out.length >= 5) return;
      if (e.isDirectory()) {
        if (/^(bin|obj|\.vs|\.idea|\.git|\.claude|\.opencode|\.learning|node_modules)$/i.test(e.name)) continue;
        walk((dir ? dir + "/" : "") + e.name);
      } else if (CODE_FILE.test(e.name)) {
        const f = (dir ? dir + "/" : "") + e.name;
        try { if (fs.statSync(path.join(ROOT, f)).mtimeMs > since) out.push(f); } catch { /* skip */ }
      }
    }
  };
  roots.forEach(walk);
  return out;
}

const wantsSolution = SOLUTION.test(prompt);
const textAttempt = ATTEMPT.test(prompt);
// "werk: ..." is an instruction for the harness, not a question, an attempt or a result. "af: ..." reports finished work: a word
// in it ("af: eigen exception voor overlap", "af: het nummer ligt vast") is no request for help, or the next task would start
// with a hint that nobody gave. Only when it also asks something.
const reports = DONE_PREFIX.test(prompt) && !/\?|\bhint\b/i.test(prompt);
const wantsHint = !workMatch && !reports && (HINT.test(prompt) || wantsSolution || textAttempt);
const isQuestion = /\?/.test(prompt) || CHECKING.test(prompt);
const since = st.lastRungAt ?? st.taskStartedAt ?? st.startedAt;
const weak = SOLVED_WEAK.test(prompt) && !TOOLING_RE.test(prompt) &&
  (CODE_CONTEXT.test(prompt) || changedSince(st.taskStartedAt ?? st.startedAt).length > 0);
const recentlyLogged = st.lastTaskAt && now - st.lastTaskAt < 10 * 60000; // check.mjs or done just logged it
const doneMatch = DONE_PREFIX.exec(prompt);
const solved = !doneMatch && !workMatch && (SOLVED_STRONG.test(prompt) || weak) && !NOT_SOLVED.test(prompt) && !isQuestion && !recentlyLogged;
const ending = !workMatch && isEnd(prompt);
const changed = wantsHint ? changedSince(since) : [];
const attempt = textAttempt || changed.length > 0;
// The stuck timer counts ACTIVE minutes since the last hint: a break does not unlock a rung (setup review 3.5).
const minutes = st.lastRungAt ? activeMinutesSince(st, st.lastRungActive) : null;
const timerUp = timerOn && minutes !== null && minutes >= T;
const attemptWhy = changed.length ? t("pg.attemptWhy.changed", { files: changed.slice(0, 2).join(", ") })
  : textAttempt ? t("pg.attemptWhy.text") : "";
// Placement signals (S4): the same error or test outcome twice, and whether there was an own attempt.
const errSig = errorSignature(prompt);
const sameError = Boolean(errSig) && errSig === st.lastErrorSig;
if (errSig) st.lastErrorSig = errSig;
if (attempt) st.attempted = true;

// ---------- 3. Outcomes ----------
// "af: <what>" (review of 13 Nov, night, #57): the learner reports a finished part of work without a test,
// like `skill.mjs done`, without a "!" command. Only the learner's own message counts. The skill is the one of
// this prompt or session; in graded work a file there must have changed since the last task of that family (the
// part is in the repo), otherwise Claude asks the learner to save or show it first.
// Review of 17 Nov (#72): the harness guesses the skill from the words after "af:" (keywords) and from the newest
// changed file of the assignment, and always asks the learner to confirm, unless the message names it with #id. On 16
// and 17 Nov a C# part was logged for uml.klassendiagram: Program.cs belongs to no skill, so the search skipped it and
// took an older Markdown file with a class diagram.
const TAG = /#([a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+)/i;
const tagged = (() => { const id = prompt.match(TAG)?.[1]; const s = id ? findSkill(data, id.toLowerCase()) : null; return s && s.kind !== "zone" ? s : null; })();
let afMsg = null;
// The work the learner reports, without an id or the name of a part: { skill, part, files, sure } or null. First the words
// ("af: exception voor overlap"), and then the part whose files changed: that link the learner confirmed, so it is sure (test
// with a real assignment, 24 Dec: every class in one folder, and tasks named after a behaviour). Otherwise the harness asks.
function guessAf(what) {
  let word = null, best = 0;
  for (const [id, n] of keywordHits(what.toLowerCase(), keywordMap(data))) {
    const s = findSkill(data, id);
    const score = !s || s.kind === "zone" ? 0 : n * (isMicro(s) ? 2 : 1);
    if (score > best) { word = s; best = score; }
  }
  // The new code of this project says something about graded work only when this project is the assignment.
  const seen = !graded || G.here ? reportedSkill(data, { word, st }) : null;
  if (seen?.sure || word) return seen ?? { skill: word, part: null, sure: false };
  // The newest changed file only: a file without a skill is no reason to look at an older one.
  const newest = graded ? gradedChangedFiles(G, now - 14 * 86400000, { limit: 1, first: Boolean(st.gradedKey) })[0] : null;
  const s = newest ? skillForFile(data, newest.file)?.skill ?? seen?.skill : skill ?? seen?.skill;
  return s ? { skill: s, part: null, sure: false } : null;
}
// The task that is finished now: logged by completeTask, with the other skills in the learner's new code and the part.
// `also`: the skills the explanation can cover too (#84).
function finish(target, { source, what, part = null }) {
  const r = completeTask(data, st, { skill: target, source, what, session: sid, part, now, inGraded: graded && source === "af" ? st.gradedKey ?? true : false, ...(source === "chat" ? { level } : {}) });
  if (part && isWholePart(part, what)) finishPart(currentWork(data).key, part.name);
  if (r.delegated) ctx.push(t("pg.delegated", { part: part?.name ?? r.part?.name ?? target.title ?? target.id }));
  return r;
}
// True when a task was logged.
function logAfTask(target, what, part = null) {
  const latest = graded ? gradedChangedFiles(G, now - 14 * 86400000, { limit: 20, first: Boolean(st.gradedKey) }) : [];
  const famTasks = allTasks().filter((x) => familyIds(data, familyOf(target)).includes(x.skill));
  const lastAt = famTasks.length ? Math.max(...famTasks.map((x) => Date.parse(x.at) || 0)) : 0;
  // The part is finished, and everything in it is logged already (its green tests were the tasks): no second task for
  // the same code. Only when the harness knows that nothing is new: after a pull it does not.
  const key = workOfTask(data, { inGraded: graded ? st.gradedKey ?? true : false });
  const started = Boolean(part) && allTasks().some((x) => x.part === part.name && x.work === key);
  if (started && isWholePart(part, what)) {
    const delta = codeDelta(data);
    if (delta.known && delta.sinceTask && !delta.n) {
      finishPart(currentWork(data).key, part.name);
      logEvent({ type: "part-done", work: key, part: part.name, session: sid });
      ctx.push(t(claudeLinesIn(key, part.name) ? "pg.af.partDoneClaude" : "pg.af.partDone", { part: part.name }));
      return false;
    }
  }
  // The first task of a part: its own files changed lately, also when another part was reported a moment ago. After that
  // every task of it needs a newer change, like all other work.
  const firstOfPart = Boolean(part) && !started && (part.files?.length ? latest.some((f) => isInPart(part, rel(f.file))) : latest.length > 0);
  const evidence = !graded || latest.some((f) => f.mtime > lastAt) || firstOfPart;
  if (!evidence) {
    logEvent({ type: "af-refused", skill: target.id, what, why: "no-change", session: sid });
    ctx.push(t("pg.af.noEvidence", { what, id: target.id }));
    return false;
  }
  const lapsed = lapseTasks("other-exercise", (x) => familyOf(findSkill(data, x.skill)) === familyOf(target), sid);
  const r = finish(target, { source: "af", what, part });
  st.activeSkill = (r.skill ?? target).id;
  st.folderSkill = familyOf(r.skill ?? target); st.folderSkillAt = now;
  if (lapsed.length) ctx.push(t("pg.af.lapsed", { list: lapsed.map((x) => `${x.skill} [${x.tid}]`).join(", ") }));
  if (r.delegated) return false;
  const verdict = t(verdictKey(r.task), { rung: r.rung });
  ctx.push(t("pg.af.logged", { id: r.task.skill, tid: r.task.tid, rung: r.rung, verdict, what }));
  if (r.after.messages.length) ctx.push(t("pg.notices", { list: r.after.messages.join("\n") }));
  return true;
}
// The work of this moment, for the name of a part in "af: ..." and in the prompt.
const work = currentWork(data);
if (doneMatch) {
  const what = doneMatch[1].replace(new RegExp(TAG.source, "gi"), "").trim().replace(/\s+/g, " ").slice(0, 200);
  delete st.afPending;
  // A part of the work: its skills are known, so the harness does not have to ask (#86).
  const part = partByName(work.item, what, { short: true });
  const partSkill = part ? findSkill(data, part.skills[0]) : null;
  if (tagged) logAfTask(tagged, what, part);
  else if (partSkill) logAfTask(partSkill, what, part);
  else {
    const g = guessAf(what), guess = g?.skill ?? null;
    if (!guess) ctx.push(t("pg.af.noSkill", { what }));
    else if (g.sure) {
      if (logAfTask(guess, what, g.part)) ctx.push(t("pg.af.byFiles", { part: g.part ? t("pg.af.inPart", { part: g.part.name }) : "", files: g.files.slice(0, 3).join(", "), id: guess.id, what }));
    } else {
      st.afPending = { what, guess: guess.id, at: now };
      afMsg = t("pg.af.confirm", { what, id: guess.id, title: guess.title ?? guess.id });
      logEvent({ type: "af-asked", skill: guess.id, what, session: sid });
      ctx.push(t("pg.af.asked", { what, id: guess.id }));
    }
  }
} else if (st.afPending) {
  // The answer to the question of the harness: yes, or another skill with #id. Anything else drops it.
  const p = st.afPending;
  delete st.afPending;
  const pick = tagged ?? (agrees(prompt) ? findSkill(data, p.guess) : null);
  if (pick) logAfTask(pick, p.what);
  else { logEvent({ type: "af-dropped", skill: p.guess, what: p.what, session: sid }); ctx.push(t("pg.af.dropped", { what: p.what })); }
} else {
  // The learner names a part of the work: from now on that is what this session works on.
  const named = partByName(work.item, prompt);
  if (named) st.activePart = named.name;
  // Once per part: who builds it. Claude may only write a part with every skill on L4 (guard.mjs decides).
  const part = activePart(work, { st });
  const by = part ? builderOf(data, part, { at: work.at }) : null;
  if (part && st.partTold !== `${part.name}:${by}`) {
    st.partTold = `${part.name}:${by}`;
    ctx.push(t(`pg.work.part.${by === "claude" && work.graded ? "delegated" : by}`, { name: part.name, files: part.files?.length ? part.files.join(", ") : t("pg.work.noFiles"),
      skills: part.skills.map((id) => `#${id} ${effectiveLevel(data, findSkill(data, id))}`).join(", ") }));
  }
}
if (solved && skill) {
  // All help since the last task, plus review help about this task's concept (S3).
  const r = finish(skill, { source: "chat" });
  if (!r.delegated) {
    const tk = r.task, m = r.rung;
    // Honest words (#27, #63): independent only at rung 0; at rung 1-2 solved with help up to that rung.
    ctx.push(t("pg.taskLogged", { id: tk.skill, tid: tk.tid, rung: m, verdict: t(verdictKey(tk), { rung: m }) }));
    if (isSolved(tk)) {
      // What becomes possible once this task is explained (§9.2); the harness itself makes the proposal.
      const adv = levelAdvice(data, r.skill, { assume: [tk.tid] });
      ctx.push(t("pg.signal", {
        how: m === 0 ? t("pg.signal.noHint") : t("pg.signal.upTo", { rung: m }),
        advice: adv?.dir === "up" ? t("pg.signal.advice", { text: adv.text, id: adv.id, from: adv.from, to: adv.to })
          : adv?.dir === "transfer" ? t("pg.signal.transfer", { text: adv.text, show: adv.show }) : "",
      }));
    }
    if (!isMicro(skill) && microsOf(data, skill.id).length === 0) ctx.push(t("pg.noMicros", { id: skill.id }));
    if (r.after.messages.length) ctx.push(t("pg.notices", { list: r.after.messages.join("\n") }));
  }
}

// ---------- 3b. Explanation check (consolidation) ----------
const pending = pendingTasks();
if (pending.length) {
  const list = pending.slice(-5).map((x) => `${x.skill} [${x.tid}]${x.what ? ` (${x.what})` : ""}`).join("; ");
  ctx.push(t("pg.pending", { list }));
}
// The other skills in these tasks (#84). The explanation may cover them too, and at most two are worth asking about. Also
// for the task that was explained last, until the next one: then as a separate question.
{
  const last = st.lastTask ? allTasks().filter((x) => x.tid === st.lastTask.tid && x.explained) : [];
  for (const x of [...pending.slice(-2), ...last]) {
    const ask = askAbout(data, x);
    if (!ask.length) continue;
    ctx.push(t(x.explained ? "pg.uses.more" : "pg.uses", { tid: x.tid, list: titles(ask), ids: ask.map((s) => `#${s.id}`).join(" ") }));
  }
  // On L3 the same task in other work can be the transfer (#85), so the question goes to the design and its limits.
  if (pending.some((x) => [x.skill, ...(x.uses ?? []).map((u) => u.skill)].some((id) => findSkill(data, id)?.level === "L3"))) ctx.push(t("pg.uses.design"));
}

// ---------- 3c. Demotion analyst (S3a) ----------
// The criterion was met for a parent skill: Claude calls the read-only agent demotie-analist after
// the learner's current point, and puts its JSON in the marker [demotie {...}]. The Stop hook checks
// the JSON and that the agent really ran in that turn. Without that, nothing changes automatically.
// The evidence of NOW decides (setup review of 12 Nov, #32): a pending demotion whose criterion no longer
// holds is cancelled, and while an explanation of that family is open the analyst waits.
if (st.demotionPending && settings.autoDemote) {
  const parent = findSkill(data, st.demotionPending.skill);
  st.demotionPending = recheckDemotion(data, st.demotionPending, sid);
  if (!st.demotionPending && parent) ctx.push(t("pg.notices", { list: t("advice.auto.cancelled", { id: parent.id, level: parent.level }) }));
}
if (st.demotionPending && settings.autoDemote && !openOfFamily(data, findSkill(data, st.demotionPending.skill)).length) {
  const dp = st.demotionPending;
  const byTid = new Map(allTasks().map((x) => [x.tid, x]));
  const tests = new Map(readEvents().filter((e) => e.type === "test-green").map((e) => [e.tid, e.tests]));
  const tdir = input.transcript_path ? path.dirname(String(input.transcript_path)) : null;
  // gelukt and tredeInFamilie count the rung within the family (#34); hoogsteTrede is all help.
  const taken = (dp.tids ?? []).map((tid) => byTid.get(tid)).filter(Boolean).map((x) => ({
    tid: x.tid, wat: x.what ?? null, tests: tests.get(x.tid) ?? [], map: x.dir ?? null, hoogsteTrede: x.maxRung ?? 0,
    tredeInFamilie: familyRungOf(x), gelukt: solvedInFamily(x), sessie: x.session ?? null, tijd: x.at,
    transcript: tdir && x.session ? path.join(tdir, `${x.session}.jsonl`) : null,
  }));
  const micros = microsOf(data, dp.skill).map((m) => ({ id: m.id, titel: m.title, trefwoorden: m.keywords ?? [], niveau: m.level }));
  // Existing microskills of other families: the analyst may choose one as the target (#34).
  const others = data.skills.filter((m) => isMicro(m) && m.parent !== dp.skill).slice(0, 60)
    .map((m) => ({ id: m.id, titel: m.title, trefwoorden: m.keywords ?? [], niveau: m.level }));
  const analystInput = { ouder: dp.skill, niveau: findSkill(data, dp.skill)?.level ?? null, reden: dp.reason, taken, microvaardigheden: micros,
    andereMicrovaardigheden: others };
  ctx.push(t("pg.analyst", { id: dp.skill, input: JSON.stringify(analystInput) }));
}

// The exercise folders of an L3 skill have run out (#36): Claude points to an existing next exercise.
// Once per skill per session.
{
  const owner = skill && isMicro(skill) ? findSkill(data, skill.parent) : skill;
  st.nextExerciseNoticed = st.nextExerciseNoticed ?? [];
  if (owner && !st.nextExerciseNoticed.includes(owner.id) && needsNextExercise(data, owner)) {
    st.nextExerciseNoticed.push(owner.id);
    ctx.push(t("pg.nextExercise", { id: owner.id, progress: progressLine(progressOf(data, owner)) || "-" }));
  }
}

// ---------- 4. Hint ladder per level ----------
// A new skill (placement open, S4): try first. A rung only goes up when the learner says they are
// stuck, shares the same error or test outcome twice, or admits not knowing the concept; never on
// time. An explicit request for more explanation, after an own attempt, may go straight higher.
const placementWhy = () => {
  if (STUCK.test(prompt)) return t("pg.why.saysStuck");
  if (sameError) return t("pg.why.sameError");
  if (DONT_KNOW.test(prompt)) return t("pg.why.dontKnow");
  return null;
};
const asksMore = placementOpen && st.attempted && MORE_EXPLANATION.test(prompt);
st.placementNoticed = st.placementNoticed ?? [];
if (placementOpen && (wantsHint || asksMore) && !solved && level === "L2" && !st.placementNoticed.includes(skill.id)) {
  st.placementNoticed.push(skill.id);
  ctx.push(t("pg.placement", { id: skill.id }));
}
// An unlock belongs to one prompt (#68): the Stop hook judges it against the answer to that prompt only.
delete st.unlocked;
if ((wantsHint || asksMore) && !solved && st.transfer?.skill) {
  // During the transfer task no rung unlocks: help ends the transfer task instead (§9.4).
  logEvent({ type: "hint-hold", skill: skill?.id ?? null, rung: st.rung, session: sid, transfer: true });
  ctx.push(t("pg.transferHint", { id: st.transfer.skill }));
} else if ((wantsHint || asksMore) && !solved && graded && cap === 0) {
  // AI level 0: no help on this work at all (the line pg.graded.level0 above says so).
  logEvent({ type: "hint-hold", skill: skill?.id ?? null, rung: 0, session: sid, graded: true });
} else if ((wantsHint || asksMore) && !solved) {
  if (ladderLevel === "L2") {
    let why = null, ceilingOnly = false;
    // A rung above the ceiling of graded work never unlocks (an older rung of this session counts as the ceiling).
    // At the ceiling of graded work nothing new unlocks; outside graded work the old behaviour stays.
    if (graded && st.rung > cap) st.rung = cap;
    const below = !graded || st.rung < cap;
    // Before the unlock (#68): the Stop hook takes the unlock back when Claude gives less ([trede N] lower).
    if (typeof st.bareRung !== "number" && !(st.maxRung > 0)) st.bareRung = 0;
    const before = { rung: st.rung, maxRung: st.maxRung ?? 0, famRung: st.famRung, bareRung: st.bareRung };
    if (wantsSolution && st.rung >= 4 && !graded && !noSolution) { st.rung = 5; why = t("pg.why.solutionAfter4"); }
    else if (asksMore && st.rung < cap) { st.rung = cap; why = t("pg.why.asksMore"); ceilingOnly = true; }
    // ladder.gated off (settings page): every rung up to the ceiling is available at once; Claude marks what it gives.
    else if (!gated && st.rung < cap) { st.rung = cap; why = t("pg.why.ungated"); ceilingOnly = true; }
    else if (placementOpen) { const w = placementWhy(); if (w && below) { st.rung = Math.min(st.rung + 1, cap); why = w; } }
    else if (st.rung === 0) { st.rung = 1; why = t("pg.why.first"); }
    else if ((attempt || timerUp) && below) { st.rung = Math.min(st.rung + 1, cap); why = attempt ? attemptWhy : t("pg.why.stuck", { min: minutes, timer: T }); }

    if (why) {
      // A ceiling (asked for more explanation) is logged by the [trede N] Claude really gives, not by the ceiling.
      if (!ceilingOnly) {
        st.maxRung = Math.max(st.maxRung ?? 0, st.rung);
        // The ladder of the task's own skill: help within the family (#34).
        st.famRung = Math.max(typeof st.famRung === "number" ? st.famRung : st.maxRung, st.rung);
        // Help without an id until the answer says what it was about (#83, the Stop hook).
        if (typeof st.bareRung === "number") st.bareRung = Math.max(st.bareRung, st.rung);
        // An unlocked rung is the most Claude may give, not proof that it was given (#68): a message that only
        // looks like a hint request ("I think I'm done", "git was not working" in a diary answer) unlocked it.
        st.unlocked = { rung: st.rung, before, promptAt: now };
      }
      st.lastRungAt = now;
      st.lastRungActive = st.activeMs;
      logEvent({ type: "hint-unlock", skill: skill?.id ?? null, rung: st.rung, reason: why, session: sid });
      ctx.push(st.rung === 5 ? t("pg.rung5") : ceilingOnly ? t(gated ? "pg.unlockedUpTo" : "pg.ungated", { rung: st.rung, mark: t("pg.rungMark") })
        : t("pg.unlocked", { rung: st.rung, name: rungName(st.rung), why }));
    } else if (st.rung === 5 && !graded) {
      ctx.push(t("pg.rung5reached"));
    } else if (graded && st.rung >= cap) {
      logEvent({ type: "hint-hold", skill: skill?.id ?? null, rung: st.rung, session: sid, graded: true });
      ctx.push(t("pg.graded.cap", { rung: st.rung, name: rungName(st.rung) }));
    } else if (!gated) {
      ctx.push(t("pg.ungated", { rung: st.rung, mark: t("pg.rungMark") }));
    } else if (placementOpen) {
      logEvent({ type: "hint-hold", skill: skill?.id ?? null, rung: st.rung, session: sid, placement: true });
      ctx.push(t("pg.holdPlacement", { rung: st.rung, name: rungName(st.rung) }));
    } else {
      const left = Math.max(0, T - (minutes ?? 0));
      logEvent({ type: "hint-hold", skill: skill?.id ?? null, rung: st.rung, session: sid });
      ctx.push(timerOn ? t("pg.hold", { min: minutes, left, rung: st.rung, name: rungName(st.rung) }) : t("pg.holdNoTimer", { rung: st.rung, name: rungName(st.rung) }));
    }
    if (wantsSolution && graded) {
      logEvent({ type: "graded-solution-refused", skill: skill?.id ?? null, rung: st.rung, session: sid });
      ctx.push(t("pg.graded.noSolution", { rung: st.rung, max: cap }));
    } else if (wantsSolution && noSolution) ctx.push(t("pg.noSolution", { rung: st.rung }));
    else if (wantsSolution && st.rung < 5) ctx.push(t("pg.wantsSolution", { rung: st.rung }));
  } else if (level === "L3") {
    ctx.push((attempt ? t("pg.L3.attempt", { why: attemptWhy }) : t("pg.L3.noAttempt")) + " " + t("pg.L3.tail", { mark: t("pg.rungMark") }));
  } else if (level === "L1") {
    ctx.push(t("pg.L1", { mark: t("pg.rungMark") }));
  } else if (level === "L0") {
    ctx.push(t("pg.L0"));
  }
}

// ---------- 5. End of session & reflection nudge ----------
if (RESUME.test(prompt) && st.endRequested) {
  st.endRequested = false; st.reflectBlocks = 0; delete st.diaryAsked;
}
if (ending) {
  st.endRequested = true; st.reflectBlocks = 0;
  logEvent({ type: "end-request", session: sid });
  // session.diary off (settings page): the diary is an offer, not a condition for closing.
  const diary = ruleOn("session.diary", sessionMode(graded), cfg);
  ctx.push(t(diary ? "pg.end" : "pg.endNoDiary", { sid, pending: pending.length ? t("pg.end.pending", { n: pending.length }) : "" }));
  // The concepts the learner slipped on in this session come first in the check questions (review of 17 Nov, #80).
  const slips = [...new Set(readEvents().filter((e) => e.type === "concept-help" && e.session === sid).map((e) => e.skill))];
  if (slips.length) ctx.push(t("pg.end.concepts", { list: slips.join(", ") }));
} else if (!st.nudged && (st.activeMs ?? 0) > 60 * 60000 && ruleOn("session.hour-nudge", sessionMode(graded), cfg)) {
  st.nudged = true;
  ctx.push(t("pg.hour"));
}

// ---------- 6. Output ----------
if (skill || wantsHint || ctx.length) {
  const stats = skill ? taskStats(skill.id, 10, isMicro(skill) ? null : data) : null;
  const name = skill ? (isMicro(skill) ? t("pg.head.micro", { id: skill.id, parent: skill.parent }) : skill.id) : null;
  // The help given for this task so far (#23): the highest rung, with review help about this concept.
  // st.rung is only the unlocked rung of the L2 ladder; at L3 it stays 0 while [trede N] is logged.
  const given = skill ? taskRung(data, st, skill.id).rung : 0;
  const givenText = given ? t("pg.head.given", { rung: given }) : t("pg.head.givenNone");
  const head = skill
    ? t("pg.head", {
      name, level, levelName: levelName(level),
      help: ladderLevel === "L2" ? `${t("pg.head.unlocked", { rung: st.rung, rungName: rungName(st.rung) })} · ${givenText}` : givenText,
      stats: stats.n ? t("pg.head.stats", { ok: stats.ok, n: stats.n, solo: stats.solo, pct: Math.round(settings.targetSuccess * 100) }) : t("pg.head.noTasks"),
      pending: stats.pending ? t("pg.head.pending", { n: stats.pending }) : "",
    })
    : t("pg.head.unknown", { level });
  const systemMessage = [catchUpMsg, workMsg, afMsg, promotedMsg, microMsg].filter(Boolean).join("\n\n");
  process.stdout.write(JSON.stringify({
    ...(systemMessage ? { systemMessage } : {}),
    // After "af: ..." the lines below name the skill of the task; the skill of a moment ago, or none, would contradict them.
    hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: [...(doneMatch && ctx.length ? [] : [head]), ...ctx].join("\n") },
  }));
}
saveSession(sid, st);
