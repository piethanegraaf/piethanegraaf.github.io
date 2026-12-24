// Stop hook. Two jobs:
// 1. Read Claude's last answer and process the markers in it (both languages):
//    [trede N] / [rung N]                     -> honest logging of help given (also at L1/L3, where the hook does not unlock rungs)
//    [trede N #id] / [rung N #id]             -> the same, and help about a concept of another family is also logged for
//                                                that concept (concept-help; setup review of 11 Nov, afternoon, #26)
//    [micro-voorstel <id> "titel" "trefwoorden"] -> the harness shows a proposal for a microskill, when this session
//                                                has evidence of real help for that family (#22); "ja, toevoegen" adds it
//    [review-trede N #id] / [review-rung N #id] -> help in a review after a task: only counts for a next task about
//                                                that concept (setup review of 11 Nov, S3); otherwise an ordinary rung
//    [uitleg-ok <tid>] / [explain-ok <tid>]   -> task counts, but ONLY if the learner's own words since the task was
//                                                logged, together, also pass checkExplanation() (S1)
//    [uitleg-ok <tid> #id #id]                -> the same, and the explanation also covered those skills of the task: it
//                                                counts for them too, when the harness saw them in that task (review of 24 Dec, #84)
//    [onderdeel "naam" #id "globs"]           -> a part of the work the learner is doing: the harness checks it and shows who
//                                                builds what; it counts after the learner's own "ja, klopt" (#86)
//    [uitleg-nee <tid>] / [explain-no <tid>]  -> logged; task stays open
//    [transfer-start|ok|nee <id>]             -> the transfer task of /mastery-check (setup review §9.4);
//                                                ok only without help since the start AND when the learner's message passes checkExplanation()
//    Right after an explanation that meets a promotion criterion, the harness itself shows the
//    proposal to the learner (§9.2, §9.6). The learner confirms with "ja, doorzetten" (prompt-gate).
// 2. When the learner said they want to stop, Claude may only finish once the
//    diary entry (with reflection) for this session exists. Blocks at most 2x per stop request.
//
// The answer = the text in the transcript after the learner's last message PLUS the field
// last_assistant_message of the Stop input. Claude Code writes the transcript through a queue that
// is flushed every 100 ms and not before this hook, so the last text is often not in the file yet
// (setup review 3.1: 10 of 19 markers were missed). Counting twice is impossible: a rung is only
// logged when it is higher than maxRung, and an explanation marker has a dedupe key.
import {
  readStdin, loadSession, saveSession, sessionExists, diaryHasSession, logEvent, pendingTasks, checkExplanation,
  isLearnerEntry, learnerEntryText, entryText, readTranscript, loadSkills, findSkill, familyIds, autoDemote,
  applyVerdict, findVerdict, lapseTasks, promotionAdvice, offerIsNew, offerText, newWorkSignal, beginNewWork, explanationText,
  noteConceptHelp, checkMicroProposal, microOfferText, readEvents, isOtherFamily, familyOf, placeAfterExplanation, recheckDemotion,
  verdictFromAgent, t, gradedOf, gradedFor, gradedAt, gradedAbout, isGradedPath, isGradedDir, sessionWork, effectiveLevel, keywordHits, keywordMap, isMicro, allTasks,
} from "../core/lib.mjs";
import path from "node:path";
import { RUNG_MARK, GIVEN_MARK, PROSE_RUNG_MARK, PROSE_RUNG_RECAP, REVIEW_RUNG_MARK, GRAY_MARK, EXPLAIN_MARK, TRANSFER_MARK, MICRO_MARK, parseMicroMark, ASKS_CONFIDENCE, CHECK_MARK, LOG_MARK, idsIn } from "../core/patterns.mjs";
import { coveredUses, placeByUse, titles } from "../core/task.mjs";
import { currentWork, partsFrom, previewOffer, isNewOffer, workLines } from "../core/work.mjs";
import { logAnswer, logOpenRows, openRows, fillLastColumn, sid8 } from "../core/graded.mjs";
import { turnOf } from "../core/transcript.mjs";
import { codeFloor } from "../core/floor.mjs";
import { fromClaudeCode } from "./cc-transcript.mjs";
import { ruleOn, sessionMode } from "../core/config.mjs";
import { ruleById } from "../core/ruleset.mjs";

let input;
try { input = JSON.parse(await readStdin()); } catch { process.exit(0); }
const sid = input.session_id ?? "onbekend";
// No learner prompt in this session yet (prompt-gate creates the file): nothing to judge, and no
// empty session file either (setup review 3.5). Only the AI-use log goes on: an agent can have written in graded work.
if (!sessionExists(sid)) {
  try { logOpenRows(gradedOf(loadSkills())); } catch { /* the next session tries again */ }
  process.exit(0);
}
const st = loadSession(sid);
let data = null;
try { data = loadSkills(); } catch { /* messages stay in the default language */ }

// Automatic changes (demotion, verdict of the analyst): shown to the learner now, and passed to
// Claude with the next prompt (st.notices, read by prompt-gate).
const notices = [];
const notice = (m) => { if (m) { notices.push(m); st.notices = [...(st.notices ?? []), m].slice(-10); } };
// A proposal (promotion or transfer task): shown to the learner now, and passed to Claude with the
// next prompt as a proposal the learner answers (st.proposals), not as something already done.
const proposal = (m) => { if (m) { notices.push(m); st.proposals = [...(st.proposals ?? []), m].slice(-5); } };
const block = (reason) => {
  saveSession(sid, st);
  process.stdout.write(JSON.stringify({ decision: "block", reason, ...(notices.length ? { systemMessage: notices.join("\n\n") } : {}) }));
  process.exit(0);
};
const done = () => {
  saveSession(sid, st);
  if (notices.length) process.stdout.write(JSON.stringify({ systemMessage: notices.join("\n\n") }));
  process.exit(0);
};
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// ---------- 1. Markers in the last answer ----------
const lastMessage = typeof input.last_assistant_message === "string" ? input.last_assistant_message : null;
let entries = readTranscript(input.transcript_path);
// Without the field (older Claude Code): read the transcript again, 3x with 150 ms in between.
if (lastMessage === null) for (let k = 0; k < 3; k++) { sleep(150); entries = readTranscript(input.transcript_path); }

// Only messages the learner typed mark the start of "the last answer"; agent reports, task
// notifications and reminders in between do not (see isLearnerEntry in lib.mjs). The turn is read from the
// shared message shape (core/transcript.mjs), one message per entry, so lastPromptIdx is also an entry index.
const { idx: lastPromptIdx, answer, earlier: earlierClaude } = turnOf(fromClaudeCode(entries), lastMessage);
// The explanation is checked against the learner's message in the transcript, not against
// st.lastPrompt: "!" commands skip prompt-gate, so that can be an older prompt (setup review 3.6).
const learner = lastPromptIdx >= 0 ? entries[lastPromptIdx] : null;
const learnerMsg = (learner && learnerEntryText(learner)) ?? st.lastPrompt ?? "";
const promptKey = learner?.uuid ?? st.lastPromptAt ?? 0;

// A rung belongs to the skill of the folder; within that family the (more specific) active skill.
const folder = data && st.folderSkill ? findSkill(data, st.folderSkill) : null;
const rungSkill = folder && !(st.activeSkill && familyIds(data, folder.id).includes(st.activeSkill)) ? folder.id : st.activeSkill ?? null;
// `other`: help about a concept of another family (#34). It raises the rung of the task (honest), but not
// st.famRung, the rung that counts for the task's own family in automatic demotion and placement.
// `id`: the concept the marker names. What the help was about is settled when the task is logged (#83): st.labelled is
// the help with an id, st.bareRung the help without one. An older session file with help already in it keeps neither.
const knownId = (id) => { const s = id && data ? findSkill(data, id) : null; return s && s.kind !== "zone" ? s.id : null; };
const rungMark = (n, extra = {}, other = false, id = null) => {
  // During a transfer task every hint counts: the transfer only passes without any help (§9.4).
  if (st.transfer) st.transfer.maxRung = Math.max(st.transfer.maxRung ?? 0, n);
  if (typeof st.bareRung !== "number" && !(st.maxRung > 0)) st.bareRung = 0;
  if (id) st.labelled = [...(Array.isArray(st.labelled) ? st.labelled : []), { skill: id, rung: n }].slice(-40);
  else if (typeof st.bareRung === "number") st.bareRung = Math.max(st.bareRung, n);
  if (!other) st.famRung = Math.max(typeof st.famRung === "number" ? st.famRung : st.maxRung ?? 0, n);
  else if (typeof st.famRung !== "number") st.famRung = st.maxRung ?? 0;
  if (n > (st.maxRung ?? 0)) {
    st.maxRung = n;
    logEvent({ type: "rung-mark", skill: rungSkill, rung: n, session: sid, ...extra, ...(other ? { concept: other } : {}) });
  }
};
// [trede N #id]: the task keeps the rung (honest: it was made with that help), and help about a concept
// of another family is also logged for that concept (#26). Without a valid id it is an ordinary rung.
for (const m of answer.matchAll(RUNG_MARK)) {
  const n = Number(m[1]);
  const other = m[2] && data && isOtherFamily(data, m[2], rungSkill) ? findSkill(data, m[2]).id : false;
  rungMark(n, {}, other, knownId(m[2]));
  if (m[2] && data) noteConceptHelp(data, st, m[2], n, { taskSkill: rungSkill, session: sid });
}
// A rung in the text instead of a marker, "(trede 1)" (real session in opencode 2 with GLM, 18 Nov): the model gave a
// Socratic question and a tip that way, and neither was logged. It counts like [trede N], but only when the answer has
// no marker at all (a marker is the model's own count), and not after words of a recap such as "gelukt met hulp".
if (![...answer.matchAll(GIVEN_MARK)].length) {
  for (const m of answer.matchAll(PROSE_RUNG_MARK)) {
    if (PROSE_RUNG_RECAP.test(answer.slice(Math.max(0, m.index - 60), m.index))) continue;
    rungMark(Number(m[1]), { prose: true });
  }
}
// A hint of rung 2 or higher without an id that seems to be about a microskill of another family (review of 17 Nov, #80:
// "private" on a local variable was hinted as [trede 2], so the microskill ood.klassen.veld-vs-lokaal got no evidence).
// At least 2 of its keywords in the answer; once per microskill per session. The block only asks Claude to add the id.
let conceptBlock = null;
if (data && !input.stop_hook_active) {
  const bare = [...answer.matchAll(RUNG_MARK)].filter((m) => Number(m[1]) >= 2 && !m[2]);
  if (bare.length) {
    st.conceptWarned = Array.isArray(st.conceptWarned) ? st.conceptWarned : [];
    const hit = [...keywordHits(answer.toLowerCase(), keywordMap(data))]
      .map(([id, n]) => ({ s: findSkill(data, id), n }))
      .filter((x) => x.s && isMicro(x.s) && x.n >= 2 && !st.conceptWarned.includes(x.s.id) && (!rungSkill || isOtherFamily(data, x.s.id, rungSkill)))
      .sort((a, b) => b.n - a.n)[0];
    if (hit) {
      st.conceptWarned.push(hit.s.id);
      const rung = Math.max(...bare.map((m) => Number(m[1])));
      logEvent({ type: "concept-id-missing", skill: hit.s.id, rung, session: sid });
      conceptBlock = t("rg.conceptId", { id: hit.s.id, title: hit.s.title ?? hit.s.id, rung });
    }
  }
}

// An unlock that was not used (#68). prompt-gate counts an unlocked rung as given help, so that an unmarked
// hint on L2 is still logged. But when Claude's answer to that prompt says honestly that it gave less
// ([trede N] lower than the unlocked rung, also [trede 0]), the unlock is taken back: the ladder, the task's
// rung and the family rung go back to what was really given. Without a mark the unlock stays given.
// The same when the answer only judges an explanation ([uitleg-ok] or [uitleg-nee], no rung and no code): an explanation with
// "ik denk" or "exception" in it looked like a hint request, and the next task then started with a hint nobody gave (#83).
if (st.unlocked) {
  const marks = [...answer.matchAll(GIVEN_MARK)].map((m) => ({ n: Number(m[1]), id: knownId(m[2]), other: m[2] && data && isOtherFamily(data, m[2], rungSkill) }));
  const judged = !marks.length && [...answer.matchAll(EXPLAIN_MARK)].length > 0 && ![...answer.matchAll(PROSE_RUNG_MARK)].length && !codeFloor(answer, data).rung;
  if (marks.length || judged) {
    const given = Math.max(0, ...marks.map((m) => m.n));
    const { rung, before } = st.unlocked;
    // The unlock counted as help about the task itself. When the answer says what it was about, that decides (#83):
    // [trede 3 #cs.basis.datum-tijd] is help about dates, also when rung 3 was unlocked for it.
    if (typeof st.bareRung === "number") st.bareRung = Math.max(Number(before.bareRung) || 0, 0, ...marks.filter((m) => !m.id).map((m) => m.n));
    if (given < rung) {
      st.rung = Math.max(before.rung, given);
      st.maxRung = Math.max(before.maxRung, given);
      const fam = marks.filter((m) => !m.other).map((m) => m.n);
      st.famRung = typeof before.famRung === "number" || fam.length ? Math.max(typeof before.famRung === "number" ? before.famRung : before.maxRung, ...fam) : before.famRung;
      if (st.transfer) st.transfer.maxRung = Math.max(st.transfer.maxRung ?? 0, given);
      logEvent({ type: "hint-unused", skill: rungSkill, rung, given, session: sid });
    }
  }
  delete st.unlocked;
}

// The rung floor (opencode plan): at L2 and L3 a code block in the learner's language is rung 4 or 5, whatever the
// marker says (core/floor.mjs). It only ever raises the rung.
{
  const s = data && rungSkill ? findSkill(data, rungSkill) : null;
  const lv = s ? effectiveLevel(data, s) : null;
  if (lv === "L2" || lv === "L3") {
    const f = codeFloor(answer, data);
    if (f.rung > (st.maxRung ?? 0)) {
      // The one concept the answer names is what the block was about (#83); without an id it counts for the task itself.
      const ids = [...new Set([...answer.matchAll(RUNG_MARK)].map((m) => knownId(m[2])))];
      const id = ids.length === 1 ? ids[0] : null;
      rungMark(f.rung, { floor: true, lines: f.lines }, id && isOtherFamily(data, id, rungSkill) ? id : false, id);
      if (id) noteConceptHelp(data, st, id, f.rung, { taskSkill: rungSkill, session: sid });
    }
  }
}

// Help in a review after a task: [review-trede N #id] (setup review of 11 Nov, S3/S16). It counts as
// review help only right after a logged task, without a signal of new work since, and with a concept
// id from skills.json. Then it does not raise st.maxRung: it only counts for the next task when that
// task is about the same concept. Otherwise it is an ordinary [trede N] (the cautious side).
const reviewMarks = [...answer.matchAll(REVIEW_RUNG_MARK)];
if (reviewMarks.length && st.lastTask && data) {
  const why = newWorkSignal(data, st, { scanCode: true });
  if (why) beginNewWork(st, why, { session: sid });
}
for (const m of reviewMarks) {
  const n = Number(m[1]);
  const concept = m[2] && data ? findSkill(data, m[2]) : null;
  if (!concept || concept.kind === "zone" || !st.lastTask) { rungMark(n, { review: true }); continue; }
  if (st.transfer) st.transfer.maxRung = Math.max(st.transfer.maxRung ?? 0, n);
  st.reviewHelp = st.reviewHelp ?? [];
  const before = st.reviewHelp.filter((r) => r.skill === concept.id).reduce((a, r) => Math.max(a, r.rung), 0);
  if (n > before) {
    st.reviewHelp.push({ skill: concept.id, rung: n, at: Date.now() });
    logEvent({ type: "review-help", skill: concept.id, rung: n, reviewOf: st.lastTask.tid, session: sid });
  }
}

const pending = new Map(pendingTasks().map((task) => [task.tid, task]));
st.explainChecked = st.explainChecked ?? [];
const explainedSkills = new Set();
// The task also counts for the other skills the explanation covered (#84): say so, place a skill that had no level yet,
// and look for a proposal for each of them (1b).
const countsFor = (task, ids) => {
  if (!ids.length) return;
  notice(t("rg.countsFor", { list: titles(ids.map((id) => findSkill(data, id)).filter(Boolean)) }));
  placeByUse(data, task, ids).forEach(notice);
  ids.forEach((id) => explainedSkills.add(id));
};
// The task that was explained last, with a second explanation about another skill in it: "[uitleg-ok <tid> #id]" again,
// after a new message of the learner and before the next task.
function explainUses(tid, ids) {
  const task = allTasks().find((x) => x.tid === tid && x.explained && !x.lapsed);
  if (!task || st.lastTask?.tid !== tid || st.explainedAt === `${tid}:${promptKey}`) return;
  const { covered, short } = coveredUses(data, task, ids, learnerMsg, { base: 4 });
  if (!covered.length && !short.length) return;
  const chk = checkExplanation(learnerMsg, earlierClaude);
  if (!chk.ok) {
    logEvent({ type: "explain-rejected", tid, by: "hook", skills: ids, reasons: chk.reasons, session: sid });
    if (!input.stop_hook_active) block(t("rg.badUse", { tid, ids: ids.map((id) => `#${id}`).join(" "), reasons: chk.reasons.join("; ") }));
    return;
  }
  st.explainedAt = `${tid}:${promptKey}`;
  logEvent({ type: "use-explained", tid, skills: covered, text: learnerMsg.slice(0, 600), session: sid });
  countsFor(task, covered);
}
for (const m of answer.matchAll(EXPLAIN_MARK)) {
  const verdict = m[1].toLowerCase() === "ok" ? "ok" : "nee";
  const tid = m[2];
  const ids = data ? idsIn(m[3]) : [];
  // Evaluate each (marker, learner message) pair once; a new explanation attempt is checked again.
  const key = `${verdict}:${tid}:${promptKey}`;
  if (st.explainChecked.includes(key)) continue;
  if (!pending.has(tid)) {
    if (verdict === "ok" && ids.length) { st.explainChecked = [...st.explainChecked.slice(-50), key]; explainUses(tid, ids); }
    continue;
  }
  st.explainChecked = [...st.explainChecked.slice(-50), key];
  if (verdict === "nee") { logEvent({ type: "explain-rejected", tid, by: "claude", session: sid }); continue; }
  // All of the learner's own messages since the task was logged, judged together (setup review of
  // 11 Nov, S1): the same requirements, on the whole answer instead of the last message only.
  const text = explanationText(st, tid, learnerMsg);
  const chk = checkExplanation(text, earlierClaude);
  if (chk.ok) {
    const task = pending.get(tid);
    const skillId = task.skill;
    const { covered, short, unseen } = data ? coveredUses(data, task, ids, text) : { covered: [], short: [], unseen: [] };
    if (short.length || unseen.length) logEvent({ type: "use-not-counted", tid, short, unseen, session: sid });
    logEvent({ type: "task-explained", tid, skill: skillId, text: text.slice(0, 1000), ...(covered.length ? { skills: covered } : {}), session: sid });
    st.explainedAt = `${tid}:${promptKey}`;
    if (st.explainWords) delete st.explainWords[tid];
    pending.delete(tid);
    explainedSkills.add(skillId);
    if (data) {
      // A new skill is placed now, at the approved explanation (setup review of 12 Nov, #44), with its
      // own message that names the evidence (#31: up is loud).
      notice(placeAfterExplanation(data, skillId, task));
      countsFor(task, covered);
      // A pending demotion of this family is judged again on the evidence of now (#32).
      const s = findSkill(data, skillId);
      if (st.demotionPending && s && familyIds(data, familyOf(s)).includes(st.demotionPending.skill)) {
        const parent = findSkill(data, st.demotionPending.skill);
        st.demotionPending = recheckDemotion(data, st.demotionPending, sid);
        if (!st.demotionPending && parent) notice(t("advice.auto.cancelled", { id: parent.id, level: parent.level }));
      }
      // Explained tasks are the evidence for automatic demotion (S3): a microskill goes down now,
      // for a parent the demotion analyst decides first. Not while another explanation of the family
      // is open (#32).
      const r = autoDemote(data, skillId);
      for (const m of r?.messages ?? []) notice(m);
      if (r?.pending && !st.demotionPending) { st.demotionPending = r.pending; logEvent({ type: "demotion-pending", skill: r.pending.skill, tids: r.pending.tids, session: sid }); }
    }
  } else {
    logEvent({ type: "explain-rejected", tid, by: "hook", reasons: chk.reasons, session: sid });
    if (!input.stop_hook_active) block(t("rg.badExplain", { tid, reasons: chk.reasons.join("; ") }));
  }
}

// ---------- 1a. Transfer task (/mastery-check, setup review §9.4) ----------
// [transfer-start <id>] starts it (only on L2 or L3). From then on every [trede N] counts against
// it. [transfer-ok <id>] passes it only without any help and when the learner's own message (the
// answers to the why-questions) passes the same check as an explanation. [transfer-nee <id>] ends it.
// A refused marker blocks only after the proposals (1b), so a proposal from the same turn is not lost.
let transferBlock = null;
for (const m of answer.matchAll(TRANSFER_MARK)) {
  const kind = m[1].toLowerCase(), s = data ? findSkill(data, m[2]) : null;
  const key = `transfer:${kind}:${m[2]}:${promptKey}`;
  if (!s || s.kind === "zone" || st.explainChecked.includes(key)) continue;
  st.explainChecked = [...st.explainChecked.slice(-50), key];
  if (kind === "start") {
    if (!["L2", "L3"].includes(s.level)) {
      logEvent({ type: "transfer-rejected", skill: s.id, why: "level", level: s.level, session: sid });
      transferBlock = transferBlock ?? t("rg.transferLevel", { id: s.id, level: s.level });
      continue;
    }
    st.transfer = { skill: s.id, startedAt: Date.now(), maxRung: 0 };
    logEvent({ type: "transfer-start", skill: s.id, session: sid });
    continue;
  }
  if (st.transfer?.skill !== s.id) continue;
  if (kind === "ok") {
    const rung = st.transfer.maxRung ?? 0;
    if (rung > 0) {
      logEvent({ type: "transfer-failed", skill: s.id, why: "help", rung, session: sid });
      st.transfer = null;
      notice(t("rg.transferHelp", { id: s.id, rung }));
      continue;
    }
    const chk = checkExplanation(learnerMsg, earlierClaude);
    if (!chk.ok) {
      logEvent({ type: "transfer-rejected", skill: s.id, why: "explanation", reasons: chk.reasons, session: sid });
      transferBlock = transferBlock ?? t("rg.transferBad", { id: s.id, reasons: chk.reasons.join("; ") });
      continue;
    }
    logEvent({ type: "transfer-passed", skill: s.id, text: String(learnerMsg).slice(0, 600), session: sid });
    st.transfer = null;
    notice(t("rg.transferPassed", { id: s.id }));
    explainedSkills.add(s.id);
  } else {
    logEvent({ type: "transfer-failed", skill: s.id, why: "claude", session: sid });
    st.transfer = null;
    notice(t("rg.transferFailed", { id: s.id }));
  }
}

// ---------- 1b. Promotion proposal right after the explanation (setup review §9.2, §9.6) ----------
// The harness shows it to the learner itself, with the evidence. Promoting stays the learner's
// decision: prompt-gate only promotes on the learner's own "ja, doorzetten".
if (data) {
  const seen = new Set();
  for (const id of explainedSkills) {
    const s = findSkill(data, id);
    for (const x of [s, s?.parent ? findSkill(data, s.parent) : null]) {
      if (!x || seen.has(x.id)) continue;
      seen.add(x.id);
      const a = promotionAdvice(data, x);
      if (!a || !offerIsNew(x, a)) continue;
      if (a.dir === "up") {
        const text = offerText(a);
        proposal(text);
        st.lastOffer = { skill: x.id, from: a.from, to: a.to, lastTid: a.lastTid, fresh: true };
      } else proposal(t("offer.transfer", { text: a.text, show: a.show }));
      logEvent({ type: "promotion-offered", skill: x.id, from: x.level, to: a.to ?? "transfer", lastTid: a.lastTid, session: sid });
    }
  }
}

// ---------- 1d. Proposal for a microskill (setup review of 11 Nov, afternoon, #22) ----------
// Claude names it; the harness checks the marker and the evidence of this session, and shows it to
// the learner. Only the learner's own "ja, toevoegen" adds it (prompt-gate). A proposal that is still
// open, or that the learner declined in this session, is not shown again.
let microBlock = null;
if (data) {
  for (const m of answer.matchAll(MICRO_MARK)) {
    const key = `micro:${m[1].trim()}:${promptKey}`;
    if (st.explainChecked.includes(key)) continue;
    st.explainChecked = [...st.explainChecked.slice(-50), key];
    const r = checkMicroProposal(data, sid, parseMicroMark(m[1]));
    if (!r.ok) {
      logEvent({ type: "micro-rejected", marker: m[0].slice(0, 200), why: r.error, session: sid });
      microBlock = microBlock ?? t("rg.microBad", { error: r.error });
      continue;
    }
    const o = r.offer;
    const open = Array.isArray(st.microOffers) ? st.microOffers : [];
    if (open.some((x) => x.id === o.id)) continue;
    if (readEvents().some((e) => e.type === "micro-declined" && e.skill === o.id && e.session === sid)) continue;
    st.microOffers = [...open, { ...o, fresh: true, at: Date.now() }].slice(-3);
    proposal(microOfferText(data, o));
    logEvent({ type: "micro-offered", skill: o.id, parent: o.parent, level: o.level, title: o.title, keywords: o.keywords, evidence: o.why.kind, rung: o.why.rung, session: sid });
  }
}
// ---------- 1g. The parts of the work (review of 24 Dec, #86) ----------
// Claude names them; the harness checks them, works out who builds what from the levels of now, and shows it. Only the
// learner's own "ja, klopt" makes them count (prompt-gate).
let partBlock = null;
{
  // After a refusal Claude answers again in the same turn, with every part once more: then only that last answer counts, or the
  // refused marker of the first one would keep the new division away from the learner.
  const again = Boolean(input.stop_hook_active) && data && lastMessage ? partsFrom(data, lastMessage) : null;
  const found = again ?? (data ? partsFrom(data, answer) : null);
  const key = found ? `parts${again ? 2 : ""}:${JSON.stringify(found).length}:${found.parts.map((p) => p.name).join("|").slice(0, 200)}:${promptKey}` : null;
  if (found && !st.explainChecked.includes(key)) {
    st.explainChecked = [...st.explainChecked.slice(-50), key];
    const work = currentWork(data);
    if (work.kind === "exercise") partBlock = t("rg.partExercise");
    else if (found.errors.length) {
      logEvent({ type: "parts-rejected", errors: found.errors, session: sid });
      partBlock = t("rg.partBad", { error: found.errors.join("; ") });
      if (input.stop_hook_active) notices.push(t("rg.partBadAgain", { error: found.errors.join("; ") })); // a second time is not blocked
    } else if (!isNewOffer(work, found.parts)) {
      // Claude names the parts the learner confirmed already: shown, but not asked again.
      delete st.planOffer;
      notices.push(workLines(data, work));
    } else {
      st.planOffer = { parts: found.parts, fresh: true, at: Date.now() };
      const text = workLines(data, previewOffer(work, found.parts), { ask: true });
      if (text) notices.push(text);
      logEvent({ type: "parts-offered", work: work.key, n: found.parts.length, session: sid });
    }
  }
}
if (transferBlock && !input.stop_hook_active) block(transferBlock);
if (partBlock && !input.stop_hook_active) block(partBlock);
if (conceptBlock && !input.stop_hook_active) block(conceptBlock);
if (microBlock && !input.stop_hook_active) block(microBlock);

// ---------- 1c. Verdict of the demotion analyst (S3a) ----------
// Only with a pending demotion. The harness reads the verdict from the agent's own report (setup review
// of 12 Nov, #31: no JSON in the chat): the result of the Agent call, or the report a background agent
// hands back. The report itself proves that the agent ran. The marker [demotie {...}] in Claude's answer
// still works, but only when the agent demonstrably ran in this turn.
if (st.demotionPending && data) {
  const fromAgent = verdictFromAgent(entries, Number(st.demotionPending.at) || 0);
  if (fromAgent) {
    const r = fromAgent.json ? applyVerdict(data, st.demotionPending, fromAgent.json) : { ok: false, error: fromAgent.error };
    if (r.ok) { r.messages.forEach(notice); st.demotionPending = null; }
    else {
      // Not Claude's mistake: no block. The demotion stays pending; a new report can still settle it.
      logEvent({ type: "demotion-rejected", why: r.error, source: "agent-report", session: sid });
      st.demotionPending = { ...st.demotionPending, at: Date.now() };
    }
  }
}
if (st.demotionPending && data) {
  const found = findVerdict(answer);
  if (found) {
    const turn = entries.slice(lastPromptIdx + 1);
    const agentRan = turn.some((e) => e.type === "assistant" && Array.isArray(e.message?.content) && e.message.content.some((p) =>
      p.type === "tool_use" && ["Task", "Agent"].includes(p.name) && p.input?.subagent_type === "demotie-analist"));
    if (!agentRan) {
      logEvent({ type: "demotion-rejected", why: "no-agent", session: sid });
      if (!input.stop_hook_active) block(t("rg.verdictNoAgent"));
    } else {
      const r = found.json ? applyVerdict(data, st.demotionPending, found.json) : { ok: false, error: found.error };
      if (r.ok) { r.messages.forEach(notice); st.demotionPending = null; }
      else {
        logEvent({ type: "demotion-rejected", why: r.error, session: sid });
        if (!input.stop_hook_active) block(t("rg.verdictBad", { error: r.error }));
      }
    }
  }
}

// ---------- 1e. Graded work: the AI-use log (setup of 13 Nov, #50) ----------
// A session is about graded work when prompt-gate saw that (this project, the working folder, or a prompt
// that names the folder), or when Claude used a tool on a graded path in this turn (it read a file there).
// Then every answer gets a row in the log, and the export of the session is written again.
const setting = data ? gradedOf(data) : null;
if (setting?.here && !st.graded) { st.graded = true; logEvent({ type: "graded-session", why: "project", session: sid }); }
if (setting && !setting.here) {
  // From another project: the assignment Claude read or named in this turn gets the row, else the one of the prompt.
  let touched = false;
  for (const e of entries.slice(lastPromptIdx + 1)) for (const p of e.type === "assistant" && Array.isArray(e.message?.content) ? e.message.content : []) {
    if (p.type !== "tool_use") continue;
    const x = p.input ?? {}, file = [x.file_path, x.notebook_path, x.path].find((v) => typeof v === "string" && isGradedPath(data, v, input.cwd ?? undefined, setting));
    const at = file ? gradedAt(setting, file, input.cwd ?? undefined) : typeof x.command === "string" ? gradedAbout(setting, { prompt: x.command, names: false }) : null;
    if (file || at) touched = true;
    if (at) st.gradedKey = at.key;
  }
  const why = st.graded ? null : touched ? "tool" : input.cwd && isGradedDir(data, input.cwd, undefined, setting) ? "cwd" : null;
  if (why) { st.graded = true; st.gradedKey = st.gradedKey ?? gradedAbout(setting, { cwd: input.cwd })?.key; logEvent({ type: "graded-session", why, session: sid }); }
}
const G = setting?.here ? setting : gradedFor(setting, st.gradedKey);
if (G && st.graded) {
  const rungs = [...answer.matchAll(RUNG_MARK)].map((m) => Number(m[1]));
  const reviews = [...answer.matchAll(REVIEW_RUNG_MARK)].map((m) => Number(m[1]));
  const rung = Math.max(0, ...rungs, ...reviews);
  const review = reviews.length > 0 && Math.max(...reviews) >= Math.max(0, ...rungs);
  // A worked solution is never allowed in graded work: say so to the student. The row says it honestly.
  if (rung > G.maxRung) {
    logEvent({ type: "graded-over-max", rung, max: G.maxRung, session: sid });
    notice(t("rg.graded.overMax", { rung, max: G.maxRung }));
  }
  // Help from the gray zone in the chat ([grijs <id>]): a row each; a choice that is off says so in its row.
  const chatGray = [...new Set([...answer.matchAll(GRAY_MARK)].map((m) => `graded.${m[1].toLowerCase()}`))]
    .filter((id) => ruleById(id)).map((id) => ({ rule: id, chat: true, ...(ruleOn(id, "graded") && G.aiLevel === 1 ? {} : { off: true }) }));
  const r = logAnswer(G, st, { sid, entries, lastMessage, key: String(promptKey), skill: rungSkill, rung, review, chatGray });
  if (!r.ok) logEvent({ type: "graded-log-error", error: r.error, session: sid });
  // An older README of the log says that Claude wrote nothing here. Once, after the first act that makes that untrue.
  if (r.readme && !readEvents().some((e) => e.type === "graded-readme-note" && e.work === G.list[0].key)) {
    logEvent({ type: "graded-readme-note", work: G.list[0].key, session: sid });
    notice(t("rg.graded.readme", { file: "README.md" }));
  }
  if (r.ok && st.endRequested && openRows(G, sid) > 0 && !st.gradedReminded) {
    st.gradedReminded = true;
    notice(t("rg.graded.fillIn", { n: openRows(G, sid), file: path.basename(r.log) }));
  }
}

// ---------- 1f. Start and end of a session (review of 13 Nov, night, #56, #58b, #59) ----------
// Claude asked for the confidence ("(1–5)"): prompt-gate logs the number in the learner's next message. Asked after a
// stop request it is the confidence AFTER the session (/diary, question 3), never the one of the start (review of 17 Nov,
// #73: "3 level 2" in a diary answer was logged as the confidence beforehand).
if (ASKS_CONFIDENCE.test(answer)) st.awaitConfidence = st.endRequested ? "after" : true;
// [controlevraag <id> goed|half|open]: the result of a check question at the end of the session. Evidence for a
// proposal for a microskill, never for a level.
for (const m of answer.matchAll(CHECK_MARK)) {
  const s = data ? findSkill(data, m[1].toLowerCase()) : null;
  // One key per mark, not per skill (#69): three check questions about the same skill in one answer are three
  // results. The position in the answer stays the same when the Stop hook judges the same answer again.
  const key = `check:${m[1].toLowerCase()}:${promptKey}:${m.index}`;
  if (!s || st.explainChecked.includes(key)) continue;
  st.explainChecked = [...st.explainChecked.slice(-50), key];
  const result = { goed: "right", right: "right", half: "half", open: "open" }[m[2].toLowerCase()];
  logEvent({ type: "check-question", skill: s.id, result, session: sid });
}
// The learner answered the diary questions, but Claude's feedback has no [controlevraag] marks (review of 17 Nov, #79:
// on 16 Nov the check questions were asked and answered, and no result was logged). Once per session.
if (st.diaryAsked && st.diaryAsked !== String(promptKey) && !st.checkWarned && !input.stop_hook_active
  && ![...answer.matchAll(CHECK_MARK)].length && !readEvents().some((e) => e.session === sid && e.type === "check-question")) {
  st.checkWarned = true;
  logEvent({ type: "check-marks-missing", session: sid });
  block(t("rg.checkMarks"));
}
// [logboek "<text>"]: the learner's own words for the last column of the AI-use log. The hook writes them, word
// for word, in the empty last column of the rows of that session, but only when the text is part of what the
// learner typed (two keys: Claude picks the part, the hook checks it). Claude never writes there itself.
if (G) {
  for (const m of answer.matchAll(LOG_MARK)) {
    const key = `log:${m[1] ?? ""}:${m[2].length}:${promptKey}`;
    if (st.explainChecked.includes(key)) continue;
    st.explainChecked = [...st.explainChecked.slice(-50), key];
    const norm = (s) => String(s).replace(/[“”„]/g, "\"").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
    const own = norm(learnerMsg);
    const text = norm(m[2]);
    if (text.length < 10 || !own.includes(text)) {
      logEvent({ type: "log-fill-refused", why: text.length < 10 ? "short" : "not-verbatim", session: sid });
      if (!input.stop_hook_active) block(t("rg.log.notVerbatim"));
      continue;
    }
    const n = fillLastColumn(G, m[1] ?? sid, text);
    logEvent({ type: "log-filled", rows: n, of: m[1] ?? sid8(sid), session: sid });
    notice(t(n ? "rg.log.filled" : "rg.log.none", { n }));
  }
}

// ---------- 2. End of session: diary ----------
if (input.stop_hook_active || !st.endRequested) done();
// A session that only updated the dashboard needs no diary (setup review of 14 Nov, #65).
if (!sessionWork(sid, st).has && readEvents().some((e) => e.session === sid && e.type === "dashboard-export")) {
  st.endRequested = false;
  done();
}

if (diaryHasSession(sid)) {
  // The session ends: explanations are only asked right away, so open tasks lapse now (S1). A
  // pending demotion that the analyst did not judge in this session changes nothing (S3a).
  lapseTasks("session-end", (x) => x.session && x.session !== sid, sid);
  st.demotionPending = null;
  st.endRequested = false;
  delete st.diaryAsked;
  done();
}

// The diary questions are asked in this answer (/diary: everything in one message, with "(1–5)" in question 3): the
// session waits for the learner's answers, so no block now (review of 17 Nov, #74: the block made Claude write a
// diary entry with "waiting for an answer" before the learner had answered). The next answer is judged as before.
if (ASKS_CONFIDENCE.test(answer) && st.diaryAsked !== String(promptKey)) {
  st.diaryAsked = String(promptKey);
  logEvent({ type: "diary-asked", session: sid });
  done();
}

// session.diary off (settings page): closing does not wait for the diary. A diary the learner still writes counts
// as before (above: open tasks lapse, the end request ends).
if (!ruleOn("session.diary", sessionMode(Boolean(G && st.graded)))) {
  if (!st.diaryOptional) { st.diaryOptional = true; logEvent({ type: "diary-optional", session: sid }); }
  done();
}

// Never nag endlessly: at most 2 blocks per stop request.
st.reflectBlocks = (st.reflectBlocks ?? 0) + 1;
if (st.reflectBlocks > 2) { st.endRequested = false; st.reflectBlocks = 0; done(); }
logEvent({ type: "reflect-block", session: sid });
block(t("rg.diary", { sid }));
