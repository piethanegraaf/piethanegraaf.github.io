// The end of a task, in one place (review of 24 December 2026, #84-#87). check.mjs (a test turned green), "af: ..." and
// "it works" in the chat, and `skill.mjs done` all call completeTask(): it settles what the help was about, finds the
// other skills in the learner's new code and the part of the work, and logs the task.
import {
  logTask, logEvent, afterTask, taskRung, taskLogged, settleHelp, effectiveLevel, findSkill, familyIds, familyOf, isMicro, LEVELS,
  activeMinutesSince, startTask, hintConcepts, promotionAdvice, progressOf, isPlacementPending, placeAfterExplanation, wordCount, readEvents,
} from "./lib.mjs";
import { codeDelta, claudeDelta, learnerChanged, saveBaseline, taskUses, skillsIn, hasPattern } from "./code-skills.mjs";
import { currentWork, workOfTask, activePart, claudeLinesIn, shortTitle, buildLevel, openParts, isInPart } from "./work.mjs";
import { ruleOn, skillMode } from "./config.mjs";

// Could Claude have written this skill since the last task? What it may build: L4, or delegated in graded work (`at`). Also at a
// level where the learner switched the guard off (settings page), or with an override.
const couldBeClaudes = (data, s, at, since) => buildLevel(data, s, { at }) === "L4" || !ruleOn("guard.write-code", skillMode(data, s, effectiveLevel(data, s)))
  || readEvents().some((e) => e.type === "override-used" && (e.skill === s.id || e.skill === "*") && Date.parse(e.at) >= since);
// Whose work is this green? Without code of Claude since the last task it is the learner's. With it, and nothing changed by
// the learner, it is Claude's, whatever the level: an existing test that turns green on Claude's code is no success of the
// learner. When the learner reports the work ("af: ...", done), that only holds for the part Claude wrote in; other work can
// be without a file here (a design on paper). Otherwise: a task about a skill the guard keeps closed for Claude is the
// learner's. A skill Claude could write must be in the learner's own new lines. If it is not, the task is about the skill the
// learner did type, or it is Claude's work: null.
function ownSkill(data, skill, delta, { byClaude, inPart, reported, at }) {
  // Written since the last task in any session, or in an earlier one for this part.
  // When Claude only changed the form (a line it took out) and the learner changed nothing, a green test shows nothing either.
  if (!byClaude.files && !inPart) return byClaude.form && !reported && learnerChanged(data) === false ? null : skill;
  if ((!reported || inPart) && learnerChanged(data) === false) return null;
  const could = (s) => couldBeClaudes(data, s, at, byClaude.since);
  if (!could(skill)) return skill;
  if (!delta.known || delta.big || !delta.n) return null;
  if (!hasPattern(skill)) return skill;
  const mine = skillsIn(data, delta.files).map((x) => findSkill(data, x.id)).filter(Boolean);
  const family = new Set(familyIds(data, familyOf(skill)));
  if (mine.some((s) => family.has(s.id))) return skill;
  const lowest = mine.sort((a, b) => LEVELS.indexOf(effectiveLevel(data, a)) - LEVELS.indexOf(effectiveLevel(data, b)))[0] ?? null;
  return lowest && !could(lowest) ? lowest : null;
}

// "af: negatieve duur weigeren": the learner names the behaviour, not the skill or the part. What does the new code say? The
// open part whose files changed since the last task, and of its skills the first one that the new lines show (else its first
// one). `word`: a skill the words point at, which then picks the part. Returns { skill, part, files, sure } or null. sure: the
// learner confirmed that these files belong to a part with that skill. Otherwise it is a guess, and the harness asks.
export function reportedSkill(data, { word = null, st = null } = {}) {
  const delta = codeDelta(data);
  if (!delta.known || delta.big || !delta.n) return null;
  const files = delta.files.map((f) => f.file), work = currentWork(data);
  const same = (a, b) => familyOf(a) === familyOf(b);
  const skillsOf = (p) => p.skills.map((id) => findSkill(data, id)).filter((s) => s && s.kind !== "zone");
  const inWord = (p) => skillsOf(p).find((s) => same(s, word));
  const touched = openParts(work.item).filter((p) => files.some((f) => isInPart(p, f)) && (!word || inWord(p)));
  const part = activePart({ item: { parts: touched } }, { files, st });
  const where = { part, files: part ? files.filter((f) => isInPart(part, f)) : files };
  if (word) return { ...where, sure: touched.length > 0, skill: touched.length && !isMicro(word) ? inWord(part ?? touched[0]) : word };
  const seen = skillsIn(data, delta.files).map((x) => findSkill(data, x.id)).filter(Boolean);
  if (part) { const own = skillsOf(part), skill = own.find((s) => seen.some((x) => same(x, s))) ?? own[0]; return skill ? { ...where, sure: true, skill } : null; }
  // More than one part, or none: the lowest skill in the new lines, of those parts when it can.
  const theirs = touched.flatMap(skillsOf), known = seen.filter((s) => theirs.some((x) => same(x, s)));
  const lowest = [...(known.length ? known : seen)].sort((a, b) => LEVELS.indexOf(effectiveLevel(data, a)) - LEVELS.indexOf(effectiveLevel(data, b)))[0] ?? theirs[0];
  return lowest ? { ...where, sure: false, skill: lowest } : null;
}

// Logs a finished task. Returns { task, after, rung, uses, part } or, when Claude built it, { delegated: true, part }:
// no task, no explanation, no evidence, only an event for the dashboard and the log.
// `inGraded`: seen from another project, the task was about the graded assignment (prompt-gate).
export function completeTask(data, st, { skill, source, what = undefined, session = null, dir = null, level = null, part = null, inGraded = false, now = Date.now() }) {
  const delta = codeDelta(data);
  const files = delta.files.map((f) => f.file);
  const work = currentWork(data, { dir });
  const p = part ?? activePart(work, { text: what ?? "", files, st });
  const key = workOfTask(data, { dir, inGraded });
  const byClaude = claudeDelta();
  // What the learner reports ("af: ...", done) is only about a part when it names that part.
  const reported = source === "af" || source === "done";
  const partLines = claudeLinesIn(work.key, (reported ? part : p)?.name);
  const own = ownSkill(data, skill, delta, { byClaude, inPart: partLines > 0, reported, at: work.at ?? null });
  if (!own) {
    const lines = Math.max(byClaude.lines, partLines);
    logEvent({ type: "delegated", skill: skill.id, ...(p ? { part: p.name, skills: p.skills } : {}), work: key, what, lines, files: byClaude.files, source, session });
    if (st) startTask(st, now);
    saveBaseline(data, now);
    return { delegated: true, task: null, part: p, after: { messages: [], pending: null } };
  }
  if (st) settleHelp(data, st, own.id, { session });
  const { rung, reviewRung, familyRung } = st ? taskRung(data, st, own.id) : { rung: 0, reviewRung: 0, familyRung: 0 };
  const uses = taskUses(data, st, own.id, { delta, part: p, familyRung });
  const task = logTask({
    skill: own.id, success: rung < 5, maxRung: rung, minutes: st ? activeMinutesSince(st, st.taskStartedActive) : null, source, what, session, dir: dir || undefined,
    level: own === skill && level ? level : effectiveLevel(data, own), reviewRung: reviewRung > (st?.maxRung ?? 0) ? reviewRung : 0, tid: st?.openTid, familyRung,
    uses, work: key, part: p?.name ?? null,
  });
  const after = afterTask(data, own.id, task);
  if (st) {
    if (after.pending) st.demotionPending = after.pending;
    taskLogged(st, task, now);
  }
  saveBaseline(data, now);
  return { task, after, rung, uses, part: p, skill: own };
}

// ---------- What the explanation should also cover ----------
// At most two other skills of a task to ask about: the ones closest to a next level first, then a skill without a level
// yet. Skills that are explained already, that needed much help or that are on L4 are left out.
export function askAbout(data, task, { limit = 2 } = {}) {
  const auto = new Set(hintConcepts(task));
  const steps = (s) => {
    if (isPlacementPending(data, s)) return 1.5;
    if (promotionAdvice(data, s, { assume: [task.tid] })?.dir === "up") return 0;
    const pr = progressOf(data, s, { assume: [task.tid] });
    return pr ? 1 + Math.max(...pr.items.map((x) => x.need - x.have)) : 99;
  };
  return (task?.uses ?? []).filter((u) => !u.explained && !auto.has(u.skill) && (Number(u.rung) || 0) < 3).map((u) => findSkill(data, u.skill))
    .filter((s) => s && effectiveLevel(data, s) !== "L4")
    .map((s) => ({ s, n: Math.min(steps(s), isMicro(s) ? steps(findSkill(data, s.parent)) : 99) }))
    .sort((a, b) => a.n - b.n).slice(0, limit).map((x) => x.s);
}
export const titles = (list) => list.map((s) => shortTitle(s)).join(", ");

// The skills an approved explanation covers: the concept of the highest hint always, and the ids Claude named, when the
// harness saw them in that task and the explanation is long enough: 12 words, and 8 more for every named skill.
export function coveredUses(data, task, ids, text, { base = 12 } = {}) {
  const uses = (task?.uses ?? []).filter((u) => !u.explained);
  const auto = hintConcepts(task).filter((id) => uses.some((u) => u.skill === id));
  const named = [], unseen = [];
  for (const id of ids) {
    const fam = familyOf(findSkill(data, id));
    const u = uses.find((x) => x.skill === id) ?? uses.find((x) => fam && familyOf(findSkill(data, x.skill)) === fam);
    if (!u) { if (!fam || fam !== familyOf(findSkill(data, task?.skill))) unseen.push(id); continue; }
    if (!auto.includes(u.skill) && !named.includes(u.skill)) named.push(u.skill);
  }
  const room = Math.max(0, Math.floor((wordCount(text) - base) / 8));
  return { covered: [...auto, ...named.slice(0, room)], short: named.slice(room), unseen };
}

// A skill without a level yet that was used with at most two hints and explained: that use places it, like a first task
// (up only: after more help the placement stays open for a task about the skill itself). Returns the messages.
export function placeByUse(data, task, ids) {
  return ids.map((id) => {
    const u = (task.uses ?? []).find((x) => x.skill === id);
    if (!u || u.by === "part" || (Number(u.rung) || 0) > 2 || !isPlacementPending(data, findSkill(data, id))) return null;
    return placeAfterExplanation(data, id, { tid: task.tid, maxRung: Number(u.rung) || 0 });
  }).filter(Boolean);
}
