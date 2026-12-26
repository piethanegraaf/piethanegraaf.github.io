#!/usr/bin/env node
// Leerharnas CLI. You run it yourself (in Claude Code with a leading "!"):
//   node .claude/hooks/skill.mjs list                      overview, including microskills
//   node .claude/hooks/skill.mjs status                    reviews, open explanations, promotion signals
//   node .claude/hooks/skill.mjs work                      the work the harness recognises here, its parts and who builds them
//   node .claude/hooks/skill.mjs set <id> <L0..L4> ["note"]
//   node .claude/hooks/skill.mjs review <id> pass|shaky|fail
//   node .claude/hooks/skill.mjs add <id> "title" ["keyword1, keyword2"]   (a new main skill; its first task places it)
//   node .claude/hooks/skill.mjs add-micro <parent> <id> <L0..L4> "title" "keyword1, keyword2"
//   node .claude/hooks/skill.mjs done <id> "what worked"   (log a task; counts only after an explanation in your own words)
//   node .claude/hooks/skill.mjs untask <id>               (void the last logged task, e.g. logged by mistake)
//   node .claude/hooks/skill.mjs correct <task-id> trede|rung <1-5> "reason"   (more help than logged; only upwards)
//   node .claude/hooks/skill.mjs correct <task-id> schrap|void "reason"        (void one specific task)
//   node .claude/hooks/skill.mjs override <id|*> <minutes> "<reason>"
//   node .claude/hooks/skill.mjs setting <key> <value>     (examDate, stuckTimerMinutes, idleMinutes, defaultLevel, course, language,
//                                                           autoDemote, securityAnalyzer, codeExtensions, codeFiles,
//                                                           dashboardRepo <absolute path>|off)
//   node .claude/hooks/skill.mjs setting graded add|remove "<path>" | maxRung 0..4 | aiLevel 0|1 | logDir "<path>" | off
//                                                          (graded work: OER AI level 1, the hint ladder up to rung 4, Claude writes nothing there)
//   node .claude/hooks/skill.mjs setting graded teacher <GitHub user>|off | plan add|remove "<path>" | approvals "<path>"|off
//                                                          (the gray zone of 24 Dec 2026: the teacher of Delegate, the planning files)
//   node .claude/hooks/skill.mjs paths <id> add|remove "<glob>"   (which exercise folders belong to a skill)
//   node .claude/hooks/skill.mjs replay <transcript.jsonl> [--dry-run]   (recover explanations a hook missed)
//   node .claude/hooks/skill.mjs since-export              what is new since the last dashboard export, and after /diary
//                                                           the question "Update the dashboard now?" (nothing when it is off)
//   node .claude/hooks/skill.mjs setting configRepo <owner/name>|off   (the private repo of the settings page)
//   node .claude/hooks/skill.mjs sync                      the rules per mode now, and how to fetch new ones
//   node .claude/hooks/skill.mjs sync --from <file>|- [--yes]   check a config.json of the settings page (a file, or stdin
//                                                           from `gh api ...`) and show what changes; --yes takes it over
//                                                           (the harness itself never goes on the network: see core/config.mjs)
// The guard blocks Claude from running any command except list, status, work and since-export (they only read).
// There is deliberately NO command to mark a task as explained: that only happens via
// an explanation in your own words in the chat (checked by reflect-gate.mjs). `replay` does not
// change that: it runs the same two keys again on a saved transcript.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  loadSkills, saveSkills, findSkill, settingsOf, addOverride, loadOverrides, logEvent, today, taskStats,
  LEVELS, levelName, isMicro, microsOf, familyIds, familyOf, scheduleOnLevel, scheduleOnReview, dueReviews,
  pendingTasks, allTasks, levelAdvice, recentWins, pickSession, loadSession, saveSession, touch,
  lapseTasks, isReviewDue, isPlacementPending, effectiveLevel, adviceCommand, openOffer,
  readTranscript, isLearnerEntry, learnerEntryText, entryText, checkExplanation, t, language,
  sinceExportLine, dashboardAfterDiary, parseDashboardRepo, addMicro, conceptHelpOf, readEvents,
  recentUps, progressAll, progressLine, placeAfterExplanation, gradedOf, gradedKeys, readStdin,
} from "../core/lib.mjs";
import { EXPLAIN_MARK, idsIn } from "../core/patterns.mjs";
import { completeTask, coveredUses, placeByUse, askAbout, titles } from "../core/task.mjs";
import { currentWork, workLines, workForClaude, openParts, partByName, isWholePart, finishPart, workOfTask, needsNextExercise } from "../core/work.mjs";
import { HOST } from "../core/host.mjs";
import { loadConfig, syncConfig, changeLine, configRepoOf, deviationText } from "../core/config.mjs";
import { REPO_RE, SETTINGS_PAGE, syncCommand } from "../core/ruleset.mjs";
import { delegations, readApprovals, approvalPaths, USER_RE } from "../core/delegate.mjs";

const [cmd, ...args] = process.argv.slice(2);
const data = loadSkills();
const exit = (key, vars) => { console.error(t(key, vars)); process.exit(1); };

function need(id) {
  const s = findSkill(data, id);
  if (!s) exit("cli.unknownSkill", { id, list: data.skills.map((x) => x.id).join(", ") });
  return s;
}

function row(s, indent = "") {
  const st = taskStats(s.id, 10, isMicro(s) ? null : data);
  const rate = st.n ? t("cli.row.rate", { ok: st.ok, n: st.n, solo: st.solo }) : "";
  const pend = st.pending ? t("cli.row.pending", { n: st.pending }) : "";
  // Neutral: a due review is not "late", it waits until the skill comes by in real work (S2).
  const due = isReviewDue(s) ? t("cli.row.due") : "";
  const place = isPlacementPending(data, s) ? t("cli.row.placement") : "";
  return `${s.level} ${levelName(s.level).padEnd(15)} ${(indent + s.id).padEnd(34)} ${(rate + pend).padEnd(24)} ${s.title}` +
    `${place}${due}`;
}

function status() {
  const due = dueReviews(data);
  const pend = pendingTasks();
  console.log(t("cli.status.today", { day: today() }) +
    (data.settings?.examDate ? t("cli.status.exam", { exam: data.settings.examDate }) : t("cli.status.noExam")));
  // The rules of the settings page, when the learner changed any (skill.mjs sync shows them).
  const cfg = loadConfig();
  const changed = deviationText(cfg).length;
  if (cfg.invalid) console.log(t("cli.sync.invalid"));
  else if (changed) console.log(t("cli.status.settings", { n: changed }));
  // Delegate in graded work (24 Dec 2026): every skill with an approval, and whether it is in force now.
  const G = gradedOf(data);
  for (const at of G?.list ?? []) {
    const dl = delegations(data, G, { cfg, at }), problems = readApprovals(G, at).problems;
    if (!dl.length && !problems.length) continue;
    console.log("\n" + t("cli.status.delegate.head") + (G.list.length > 1 ? ` ${at.name}` : ""));
    for (const d of dl) console.log(t("cli.status.delegate.row", { skill: d.id, state: t(`delegate.state.${d.code}`), teacher: d.approval?.teacher ?? "-",
      pr: d.approval?.pr ?? "-", until: d.approval?.until ? t("cli.status.delegate.until", { until: d.approval.until }) : "" }));
    for (const p of problems) console.log(t("cli.status.delegate.problem", { file: p.file.split("/").pop(), code: p.code }));
  }
  console.log("\n" + t("cli.status.reviews", { list: due.length ? due.map((s) => s.id).join(", ") : t("cli.none") }));
  const lapsed = allTasks().filter((x) => x.lapsed).slice(-5);
  if (lapsed.length) console.log(t("cli.status.lapsed", { list: lapsed.map((x) => `${x.skill} [${x.tid}]`).join(", ") }));
  console.log(t("cli.status.pending", { list: pend.length ? pend.map((x) => `${x.skill} [${x.tid}] ${x.what ?? ""}`.trim()).join("; ") : t("cli.none") }));
  const wins = recentWins(data);
  console.log(t("cli.status.wins", { list: wins.length ? wins.map((w) => `${w.id} ${w.n}x`).join(", ") : "-" }));
  // Up is loud (setup review of 12 Nov, #31), and how far the next level is, in steps (#35).
  const ups = recentUps(data);
  if (ups.length) console.log(t("cli.status.ups", { list: ups.map((u) => `↑ ${u.id} → ${u.to} (${u.at})`).join(", ") }));
  const progress = progressAll(data);
  console.log(t("cli.status.progress", { list: progress.length ? "" : t("cli.none") }));
  for (const p of progress) {
    console.log("  " + progressLine(p));
    if (needsNextExercise(data, findSkill(data, p.id))) console.log(t("cli.status.nextExercise"));
  }
  // Help about a skill during tasks of another family (setup review of 11 Nov, afternoon, #26): shown
  // only. It is no task of that skill and does not count in its success rate (still open).
  const events = readEvents();
  const help = data.skills.filter((s) => s.kind !== "zone" && !isMicro(s)).map((s) => ({ s, h: conceptHelpOf(data, s, events) })).filter((x) => x.h);
  if (help.length) console.log(t("cli.status.conceptHelp", { list: help.map((x) => t("cli.status.conceptHelp.item", { id: x.s.id, n: x.h.n, rung: x.h.max })).join(", ") }));
  const adv = data.skills.filter((s) => s.kind !== "zone").map((s) => levelAdvice(data, s)).filter(Boolean);
  console.log(t("cli.status.signals", { list: adv.length ? "" : t("cli.none") }));
  for (const a of adv) {
    if (a.dir === "up") {
      // A proposal: confirm in the chat ("ja, doorzetten <id>") or with set (setup review §9.6).
      const declined = openOffer(data, findSkill(data, a.id))?.declined ? t("cli.status.declined") : "";
      console.log(`  ↑ ${a.text} (${a.from} → ${a.to})${declined}\n    ${t("cli.status.confirm", { id: a.id })} · ${adviceCommand(a)}${a.next ? t("offer.wait", { next: a.next }).replace("\n  ", "\n    ") : ""}`);
    } else console.log(a.dir === "down" ? `  ↓ ${a.text}\n    ${adviceCommand(a)}` : `  → ${a.text}`);
  }
  if (adv.some((a) => a.dir === "transfer")) console.log("  " + t("cli.status.almost"));
}

const parseLevel = (raw) => {
  const lvl = String(raw ?? "").toUpperCase();
  if (!LEVELS.includes(lvl)) exit("cli.badLevel");
  return lvl;
};
const stats = (id) => taskStats(id, 10, isMicro(need(id)) ? null : data);

switch (cmd) {
  case "list":
  case undefined: {
    for (const s of data.skills.filter((x) => !isMicro(x))) {
      console.log(row(s));
      for (const m of microsOf(data, s.id)) console.log(row(m, "  ↳ "));
    }
    const o = loadOverrides();
    if (o.length) console.log("\n" + t("cli.list.overrides", { list: o.map((x) => t("cli.list.override", { skill: x.skill, until: x.until.slice(11, 16), reason: x.reason })).join("; ") }));
    break;
  }
  case "status": status(); break;
  // Read-only: the work the harness recognises in this project, and who builds which part (#86).
  case "work": {
    const work = currentWork(data);
    const lines = workLines(data, work);
    console.log(lines || t(work.kind === "exercise" ? "cli.work.exercises" : "cli.work.none"));
    if (openParts(work.item).length) console.log("\n" + workForClaude(data, work));
    break;
  }
  // Read-only. The line after an export (also when nothing is new), or that no export is known yet;
  // then the question of /diary when something is new or nothing is known (second review of 11 Nov, S8).
  // Nothing at all when the learner has no dashboard (dashboardRepo off).
  case "since-export": {
    const d = dashboardAfterDiary(data);
    if (d.off) break;
    if (d.since) console.log(sinceExportLine(d.since));
    else console.log(t("cli.since.none") + (settingsOf(data).dashboardRepo ? "" : " " + t("cli.since.offHint")));
    if (d.ask) console.log(t("cli.since.ask"));
    break;
  }

  case "set": {
    const [id, lvlRaw, ...note] = args;
    const s = need(id);
    const lvl = parseLevel(lvlRaw);
    const from = s.level;
    // No promotion while tasks of this skill (or its microskills) still wait for an explanation.
    const ids = new Set(familyIds(data, s.id));
    const open = pendingTasks().filter((x) => ids.has(x.skill));
    if (LEVELS.indexOf(lvl) > LEVELS.indexOf(from) && open.length) {
      exit("cli.set.pending", { n: open.length, id: s.id, tids: open.map((x) => x.tid).join(", ") });
    }
    s.level = lvl;
    scheduleOnLevel(data, s);
    s.history = [...(s.history ?? []), { at: today(), atIso: new Date().toISOString(), from, to: lvl, note: note.join(" ") || undefined, ...(note.length ? { work: workOfTask(data) } : {}) }];
    if (s.placement === "pending") s.placement = "done";
    saveSkills(data);
    logEvent({ type: "level", skill: s.id, from, to: lvl, note: note.join(" ") });
    console.log(t("cli.set.done", { id: s.id, from, to: lvl, name: levelName(lvl) }) + (s.nextReview ? t("cli.set.firstReview", { date: s.nextReview }) : ""));
    break;
  }
  case "review": {
    const [id, result] = args;
    const s = need(id);
    if (!["pass", "shaky", "fail"].includes(result)) exit("cli.review.bad");
    const advice = scheduleOnReview(data, s, result);
    s.lastReview = { at: today(), result };
    saveSkills(data);
    logEvent({ type: "review", skill: s.id, result, nextReview: s.nextReview });
    console.log(t(`cli.review.${result}`, { id: s.id, date: s.nextReview }));
    if (advice) console.log(advice);
    break;
  }
  case "add": {
    // A new main skill, e.g. for a part of the exam that the map does not have yet. It starts with an
    // open placement: the first task sets the level. Folders with `paths`, microskills with `add-micro`.
    const [id, title, kws] = args;
    if (!id || !/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/.test(id)) exit("cli.add.badId");
    if (findSkill(data, id)) exit("cli.micro.exists", { id });
    const parent = data.skills.find((x) => !isMicro(x) && x.kind !== "zone" && id.startsWith(x.id + "."));
    if (parent) exit("cli.add.isMicro", { id, parent: parent.id });
    if (!title || !String(title).trim() || String(title).length > 80 || /[\r\n<>]/.test(title)) exit("cli.add.noTitle");
    const s = { id, title: String(title).trim(), level: settingsOf(data).defaultLevel, keywords: String(kws ?? "").split(",").map((k) => k.trim()).filter(Boolean), paths: [] };
    data.skills.push(s);
    saveSkills(data);
    logEvent({ type: "skill-add", skill: id });
    console.log(t("cli.add.done", { id, title: s.title, keywords: s.keywords.join(", ") || "-" }));
    break;
  }
  case "add-micro": {
    const [parentId, id, lvlRaw, title, kws] = args;
    const parent = need(parentId);
    if (isMicro(parent)) exit("cli.micro.nested");
    if (!id || !/^[a-z0-9.-]+$/i.test(id)) exit("cli.micro.badId");
    if (findSkill(data, id)) exit("cli.micro.exists", { id });
    const lvl = parseLevel(lvlRaw);
    if (!title) exit("cli.micro.noTitle");
    const m = addMicro(data, parent, { id, title, level: lvl, keywords: String(kws ?? "").split(",").map((k) => k.trim()).filter(Boolean) });
    console.log(t("cli.micro.done", { id, level: lvl, name: levelName(lvl), parent: parent.id, keywords: m.keywords.join(", ") || "-" }));
    break;
  }
  case "done": {
    const [id, ...what] = args;
    const s = need(id);
    const sid = pickSession(familyIds(data, familyOf(s)), data);
    const st = sid ? touch(loadSession(sid), Date.now(), data) : null;
    // All help since the last logged task counts, whatever skill the session detected (see check.mjs),
    // plus help in the review of the previous task when it was about this concept (setup review of
    // 11 Nov, S3). `done` reports finished work, so the help since the last task is not dropped here:
    // work without code (design, UML) gives no other signal, and dropping it would hide real help (R2).
    // A task of another family: the learner started another exercise, so open tasks lapse (S1).
    const lapsed = lapseTasks("other-exercise", (x) => familyOf(findSkill(data, x.skill)) === familyOf(s), sid);
    // A part of the work with exactly this name is finished with it (#86).
    const work = currentWork(data);
    const text = what.join(" ") || undefined;
    const part = text ? partByName(work.item, text, { short: true }) : null;
    const r = completeTask(data, st, { skill: s, source: "done", what: text, session: sid, part });
    if (isWholePart(part, text)) finishPart(work.key, part.name);
    if (st) {
      // The family of this task is what the learner works on now (setup review 3.3).
      st.folderSkill = familyOf(s); st.folderSkillAt = Date.now();
      saveSession(sid, st);
    }
    if (r.delegated) { console.log(t("check.delegated", { part: part?.name ?? s.title })); break; }
    console.log(t("cli.done", { id: r.skill.id, tid: r.task.tid, rung: r.rung }));
    const also = askAbout(data, r.task);
    if (also.length) console.log(t("check.alsoIn", { list: titles(also) }));
    if (lapsed.length) console.log(t("cli.lapsed", { list: lapsed.map((x) => `${x.skill} [${x.tid}]`).join(", ") }));
    for (const m of r.after.messages) console.log(m);
    break;
  }
  case "replay": {
    // Recover explanations that were approved in the chat but never logged (setup review §5): read a
    // saved transcript, find Claude's [uitleg-ok <tid>] markers and check the learner's message they
    // answer with the same checkExplanation(). Only what passes both keys is logged, with source "replay".
    const [file, ...flags] = args.filter((a) => a !== "--opencode");
    if (!file) exit("cli.replay.usage");
    const dry = flags.includes("--dry-run");
    if (!fs.existsSync(path.resolve(file))) exit("cli.replay.noFile", { file });
    // --opencode: the output of `opencode session export` (opencode plan, parity row 23), mapped to the same entries.
    const entries = args.includes("--opencode") ? await opencodeEntries(path.resolve(file)) : readTranscript(path.resolve(file));
    const session = path.basename(file).replace(/\.(jsonl|json)$/i, "");
    // Open and lapsed tasks: a lapsed task whose marker a bug lost was not really skipped (S1).
    const open = new Map(allTasks().filter((x) => !x.explained).map((x) => [x.tid, x]));
    const results = new Map(); // tid -> { ok, reasons, text }
    let lastLearner = -1;
    entries.forEach((e, i) => {
      if (isLearnerEntry(e)) { lastLearner = i; return; }
      if (e.type !== "assistant" || lastLearner < 0) return;
      for (const m of entryText(e).matchAll(EXPLAIN_MARK)) {
        const tid = m[2];
        if (m[1].toLowerCase() !== "ok" || results.get(tid)?.ok) continue;
        const text = learnerEntryText(entries[lastLearner]) ?? "";
        const earlier = entries.slice(0, lastLearner).filter((x) => x.type === "assistant").map(entryText);
        results.set(tid, { ...checkExplanation(text, earlier), text, ids: idsIn(m[3]) });
      }
    });
    if (!results.size) { console.log(t("cli.replay.none", { file })); break; }
    let logged = 0;
    for (const [tid, r] of results) {
      const task = open.get(tid);
      if (!task) { console.log("  " + t("cli.replay.notOpen", { tid })); continue; }
      if (!r.ok) { console.log("  " + t("cli.replay.failed", { tid, id: task.skill, reasons: r.reasons.join("; ") })); continue; }
      const { covered } = coveredUses(data, task, r.ids, r.text);
      if (!dry) logEvent({ type: "task-explained", tid, skill: task.skill, text: r.text.slice(0, 600), ...(covered.length ? { skills: covered } : {}), session, source: "replay" });
      logged++;
      console.log("  " + t(dry ? "cli.replay.wouldLog" : "cli.replay.logged", { tid, id: [task.skill, ...covered].join(", ") }));
      // The placement of a new skill happens at the explanation (#44), also when replay recovers it.
      const placed = dry ? [] : [placeAfterExplanation(data, task.skill, task), ...placeByUse(data, task, covered)].filter(Boolean);
      for (const m of placed) console.log("  " + m);
    }
    console.log(t(dry ? "cli.replay.dryRun" : "cli.replay.done", { n: logged }));
    break;
  }
  case "untask": {
    const [id] = args;
    const s = need(id);
    const open = pendingTasks().filter((x) => x.skill === s.id).pop();
    logEvent({ type: "task-void", skill: s.id, tid: open?.tid });
    const st = stats(s.id);
    console.log(t("cli.untask", { id: s.id, tid: open ? ` [${open.tid}]` : "", ok: st.ok, n: st.n }));
    break;
  }
  case "correct": {
    // Set the log straight for ONE task. Rungs can only go up (more help than logged): lowering
    // them would make the evidence look better than it was. Logged, and shown in the diary.
    const [tid, what, ...rest] = args;
    const task = allTasks().find((x) => x.tid === tid);
    if (!task) exit("cli.correct.unknown", { tid: tid ?? "" });
    if (what === "trede" || what === "rung") {
      const n = Number(rest[0]);
      const reason = rest.slice(1).join(" ");
      if (!Number.isInteger(n) || n < 1 || n > 5) exit("cli.correct.usageRung");
      if (n <= (task.maxRung ?? 0)) exit("cli.correct.onlyUp", { tid, rung: task.maxRung ?? 0 });
      if (!reason) exit("cli.correct.usageRung");
      logEvent({ type: "task-correct", tid, skill: task.skill, from: task.maxRung ?? 0, maxRung: n, reason });
      const st = stats(task.skill);
      console.log(t("cli.correct.rung", { id: task.skill, tid, from: task.maxRung ?? 0, to: n, failed: n >= 5 ? t("cli.correct.nowFailed") : "", ok: st.ok, n: st.n }));
    } else if (what === "schrap" || what === "void") {
      const reason = rest.join(" ");
      if (!reason) exit("cli.correct.usageVoid");
      logEvent({ type: "task-void", skill: task.skill, tid, reason });
      const st = stats(task.skill);
      console.log(t("cli.correct.void", { id: task.skill, tid, ok: st.ok, n: st.n }));
    } else {
      exit("cli.correct.usage");
    }
    break;
  }
  case "override": {
    const [id, minRaw, ...reason] = args;
    if (id !== "*") need(id);
    const minutes = Math.max(1, Math.min(240, Number(minRaw) || 30));
    if (!reason.length) exit("cli.override.noReason");
    const o = addOverride(id, minutes, reason.join(" "));
    logEvent({ type: "override", skill: id, minutes, reason: o.reason, work: workOfTask(data) });
    console.log(t("cli.override.done", { id, until: new Date(o.until).toLocaleTimeString(language() === "en" ? "en-GB" : "nl-NL") }));
    break;
  }
  case "paths": {
    // Which exercise folders belong to a skill (setup review of 11 Nov, S5). The folder decides the
    // skill of a task and the level the guard uses, so a wrong mapping is fixed here, by the learner.
    const [id, action, glob] = args;
    if (!id || !["add", "remove"].includes(action) || !glob) exit("cli.paths.usage");
    const s = need(id);
    if (isMicro(s)) exit("cli.paths.micro", { id: s.id, parent: s.parent });
    const g = String(glob).trim().replace(/\\/g, "/");
    if (!g || g.startsWith("/") || /^[a-z]:/i.test(g) || g.split("/").includes("..") || /[\r\n"<>|]/.test(g)) exit("cli.paths.bad", { glob });
    const list = s.paths ?? [];
    if (action === "add") {
      if (list.includes(g)) exit("cli.paths.exists", { id: s.id, glob: g });
      s.paths = [...list, g];
    } else {
      if (!list.includes(g)) exit("cli.paths.missing", { id: s.id, glob: g, list: list.join(", ") || "-" });
      s.paths = list.filter((x) => x !== g);
    }
    saveSkills(data);
    logEvent({ type: "paths", skill: s.id, action, glob: g });
    console.log(t(action === "add" ? "cli.paths.added" : "cli.paths.removed", { id: s.id, glob: g, list: s.paths.join(", ") || "-" }));
    const others = action === "add" ? data.skills.filter((x) => x !== s && (x.paths ?? []).includes(g)).map((x) => x.id) : [];
    if (others.length) console.log(t("cli.paths.also", { list: others.join(", "), glob: g }));
    break;
  }
  case "setting": {
    const [key, ...rest] = args;
    const value = rest.join(" ");
    if (key === "dashboardRepo") {
      // The clone of the repo with the dashboard, for /update-dashboard from this folder (S8), or off.
      const r = parseDashboardRepo(value);
      if (r.error) exit(r.error, r.vars);
      data.settings = data.settings ?? {};
      data.settings.dashboardRepo = r.value;
      saveSkills(data);
      logEvent({ type: "setting", key, value: r.value });
      console.log(`${key} = ${r.value}`);
      break;
    }
    if (key === "configRepo") {
      // The private repo of the settings page (settings page of 23 Dec 2026): owner/name (or its GitHub URL), or off.
      // The event does not name it: a repo name holds a user name.
      const v = value.trim().replace(/^https:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
      if (v !== "off" && !REPO_RE.test(v)) exit("cli.setting.badConfigRepo", { value });
      data.settings = data.settings ?? {};
      data.settings.configRepo = v === "off" ? null : v;
      saveSkills(data);
      logEvent({ type: "setting", key, value: v === "off" ? "off" : "set" });
      console.log(`${key} = ${v}`);
      if (v !== "off") console.log(t("cli.sync.how", { cmd: syncCommand(v, { host: HOST }), page: SETTINGS_PAGE }));
      break;
    }
    if (key === "graded") {
      // Graded work (setup of 13 Nov, #49, #50, #54): only the learner sets it, and it is logged.
      //   setting graded add|remove "<path or glob>"   absolute (also outside this project), or relative to it
      //   setting graded maxRung 0..4 | aiLevel 0|1 | logDir "<absolute path>" | off
      //   setting graded teacher <GitHub user>|off | plan add|remove "<path>" | approvals "<absolute path>"|off (24 Dec 2026)
      const [sub, ...vals] = rest;
      const val = vals.join(" ").trim().replace(/^["']|["']$/g, "");
      const g = data.settings?.graded && typeof data.settings.graded === "object" ? { ...data.settings.graded } : {};
      g.paths = Array.isArray(g.paths) ? g.paths : [];
      const [planSub, ...planVals] = sub === "plan" ? vals : [];
      const planVal = planVals.join(" ").trim().replace(/^["']|["']$/g, "");
      const clean = (p) => p.replace(/\\/g, "/").replace(/(.)\/+$/, "$1");
      if (sub === "off") {
        data.settings = data.settings ?? {};
        data.settings.graded = null;
      } else if (sub === "add" || sub === "remove") {
        if (!val || /[\r\n<>|"]/.test(val) || val.length > 260) exit("cli.graded.usage");
        const p = clean(val);
        if (sub === "add" && !g.paths.includes(p)) g.paths.push(p);
        if (sub === "remove") g.paths = g.paths.filter((x) => x !== p);
        g.keys = gradedKeys(g.paths, g.keys);
      } else if (sub === "maxRung" && /^[0-4]$/.test(val)) g.maxRung = Number(val);
      else if (sub === "aiLevel" && /^[01]$/.test(val)) g.aiLevel = Number(val);
      else if (sub === "logDir" && val && !/[\r\n<>|"*?]/.test(val) && (path.isAbsolute(val) || /^\/[a-z]\//i.test(val))) g.logDir = clean(val);
      else if (sub === "teacher" && (val === "off" || USER_RE.test(val))) { if (val === "off") delete g.teacher; else g.teacher = val; }
      else if (sub === "approvals" && (val === "off" || (val && !/[\r\n<>|"*?]/.test(val) && (path.isAbsolute(val) || /^\/[a-z]\//i.test(val))))) { if (val === "off") delete g.approvals; else g.approvals = clean(val); }
      else if (sub === "plan" && (planSub === "add" || planSub === "remove") && planVal && !/[\r\n<>|"]/.test(planVal) && planVal.length <= 260) {
        const p = clean(planVal);
        const list = Array.isArray(g.planFiles) ? g.planFiles.filter((x) => x !== p) : [];
        g.planFiles = planSub === "add" ? [...list, p] : list;
      }
      else exit("cli.graded.usage");
      if (sub !== "off") {
        data.settings = data.settings ?? {};
        data.settings.graded = { aiLevel: 1, maxRung: 4, ...g };
      }
      saveSkills(data);
      logEvent({ type: "setting", key, value: sub === "off" ? "off" : `${sub} ${val}`.trim() });
      const G = gradedOf(data);
      console.log(G ? t("cli.graded.now", { paths: G.paths.join(", "), level: G.aiLevel, max: G.maxRung, log: G.logDir })
        + "\n" + t("cli.graded.extra", { teacher: G.teacher ?? "-", plan: G.planFiles.length ? G.planFiles.join(", ") : "-", approvals: approvalPaths(G)[0] })
        : t("cli.graded.off"));
      break;
    }
    const allowed = {
      examDate: /^\d{4}-\d{2}-\d{2}$/, stuckTimerMinutes: /^\d+$/, idleMinutes: /^[1-9]\d*$/, defaultLevel: /^L[0-4]$/,
      course: /^[^\r\n<>]{1,80}$/, language: /^(nl|en)$/, autoDemote: /^(true|false)$/, securityAnalyzer: /^(true|false)$/,
      // Which files are the learner's code (the guard protects them at L1-L3): comma-separated.
      codeExtensions: /^\.?[a-z0-9]{1,10}(\s*,\s*\.?[a-z0-9]{1,10})*$/i, codeFiles: /^[\w.*-]{1,60}(\s*,\s*[\w.*-]{1,60})*$/,
      // opencode (opencode plan): MCP tools the guard lets through (comma-separated action names, or *), and the quiet
      // spell after which an open session counts as closed for the catch-up diary.
      allowedMcp: /^(\*|[\w-]{1,80}(\s*,\s*[\w-]{1,80})*)$/, sessionGapMinutes: /^[1-9]\d*$/,
    };
    if (!allowed[key] || !allowed[key].test(value)) exit("cli.setting.usage");
    data.settings = data.settings ?? {};
    const list = (v) => v.split(",").map((x) => x.trim()).filter(Boolean).map((x) => (key === "codeExtensions" ? x.replace(/^\./, "") : x));
    data.settings[key] = ["stuckTimerMinutes", "idleMinutes", "sessionGapMinutes"].includes(key) ? Number(value) : ["autoDemote", "securityAnalyzer"].includes(key) ? value === "true"
      : ["codeExtensions", "codeFiles", "allowedMcp"].includes(key) ? list(value) : value;
    saveSkills(data);
    logEvent({ type: "setting", key, value });
    console.log(`${key} = ${value}`);
    break;
  }
  case "sync": {
    // The rules per mode from the settings page (core/config.mjs). The harness does not go on the network: the
    // learner's own gh fetches the file (or the learner downloads it from the page), sync only reads it.
    const k = args.indexOf("--from");
    const apply = args.includes("--yes");
    const unknown = args.filter((a, i) => /^-/.test(a) && a !== "-" && !["--from", "--yes"].includes(a) && !(k !== -1 && i === k + 1));
    if (unknown.length) exit("cli.sync.usage");
    if (k === -1) {
      const cfg = loadConfig();
      const repo = configRepoOf(data);
      console.log(cfg.invalid ? t("cli.sync.invalid") : cfg.synced ? t("cli.sync.state", { day: String(cfg.appliedAt ?? "").slice(0, 10) || "-", hash: cfg.hash }) : t("cli.sync.never"));
      const lines = deviationText(cfg);
      // "never" and "invalid" already say that every rule has its default.
      if (lines.length) console.log(t("cli.sync.deviations", { n: lines.length }) + "\n" + lines.join("\n"));
      else if (cfg.synced && !cfg.invalid) console.log(t("cli.sync.defaults"));
      console.log("\n" + (repo ? t("cli.sync.how", { cmd: syncCommand(repo, { host: HOST }), page: SETTINGS_PAGE }) : t("cli.sync.noRepo", { page: SETTINGS_PAGE })));
      break;
    }
    const from = args[k + 1];
    if (!from) exit("cli.sync.usage");
    let text = null;
    try {
      if (from === "-") text = await readStdin();
      else {
        const file = path.resolve(from);
        const st = fs.statSync(file);
        if (st.isFile() && st.size <= 256 * 1024) text = fs.readFileSync(file, "utf8");
      }
    } catch { text = null; }
    if (text === null) exit("cli.sync.badFile", { file: from });
    const r = syncConfig(data, text, { apply, source: from === "-" ? "stdin" : "file" });
    for (const w of r.warnings) console.log(t("cli.sync.warning", { text: w }));
    if (!r.ok) {
      for (const e of r.errors) console.error(t("cli.sync.error", { text: e }));
      process.exit(1);
    }
    if (r.changes.length) {
      console.log(t("cli.sync.changes", { n: r.changes.length }));
      for (const c of r.changes) console.log("  " + changeLine(c));
    } else console.log(t(r.applied ? "cli.sync.firstSync" : "cli.sync.upToDate"));
    if (!apply) {
      if (r.changes.length) console.log("\n" + t("cli.sync.dryRun"));
      break;
    }
    if (r.applied) {
      console.log("\n" + t("cli.sync.applied", { hash: r.hash }));
      if (r.logged) console.log(t("cli.sync.logged", { n: r.logged }));
      for (const f of r.files) console.log(t("cli.sync.rulesFile", { file: f }));
    }
    break;
  }
  default:
    exit("cli.usage");
}

// A session exported from opencode: a JSON array of messages, an object with `messages`, or JSON lines. The mapping
// lives with the opencode plugin: .opencode/plugins/leerharnas/messages.mjs when installed, hosts/opencode/ in the repo.
async function opencodeEntries(file) {
  const text = fs.readFileSync(file, "utf8");
  let messages;
  try {
    const v = JSON.parse(text);
    messages = Array.isArray(v) ? v : Array.isArray(v?.messages) ? v.messages : [];
  } catch {
    messages = text.split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  }
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const rel of ["../plugins/leerharnas/messages.mjs", "../hosts/opencode/messages.mjs"]) {
    const p = path.resolve(here, rel);
    if (fs.existsSync(p)) return (await import(pathToFileURL(p).href)).toClaudeEntries(messages);
  }
  exit("cli.replay.noOpencode");
}
