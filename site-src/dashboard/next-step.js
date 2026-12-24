// The step to the next level, for the dashboard: the same criteria and the same tasks as the harness
// (harness/core/lib.mjs: evidenceTasks, promotionWindow and stepUp). harness/test/next-step.test.mjs checks on
// exported data that this file and the harness agree, so the dashboard never promises a proposal the
// harness does not make. No DOM here: app.js and views.js draw it.
(function (root) {
  "use strict";
  var LEVELS = ["L0", "L1", "L2", "L3", "L4"];
  // The help about the skill itself (review of 24 Dec, #83): help about another concept in the same task does not count.
  // Older exports have no familyRung: then all help counts.
  var known = function (v) { return v !== null && v !== undefined; };
  var rung = function (x) { return (known(x.familyRung) ? x.familyRung : x.maxRung) || 0; };
  var within = function (x, max) { return (Boolean(x.success) || known(x.familyRung)) && rung(x) <= max; };
  var solved = function (x) { return within(x, 2); };

  // The task as evidence for this family: its own, or a task of another skill that used it (#84). A use counts when the
  // explanation covered it, and with much help (rung 3 or higher) always, as not solved.
  function evidence(x, family) {
    if (family.has(x.skill)) return x;
    var mine = (x.uses || []).filter(function (u) { return family.has(u.skill); });
    if (!mine.length) return null;
    var top = mine.reduce(function (a, u) { return (u.rung || 0) > (a.rung || 0) ? u : a; });
    if ((top.rung || 0) < 3 && !mine.some(function (u) { return u.explained; })) return null;
    return Object.assign({}, x, { skill: top.skill, maxRung: top.rung || 0, familyRung: null, success: (top.rung || 0) < 5, level: top.level || null, usedIn: x.skill });
  }

  // The situations these tasks were in (transfer, #89; situationsOf in the harness): [{ work, part }]. A situation is another
  // part of the same work, or another kind of work. All exercises together are one. A task without a part only says which work
  // it was for, so next to a task of that work with a part it is no second situation. Neither is "repo", a project without a
  // known piece of work, next to a known piece of work from the same project.
  function situationsOf(tasks, workOf) {
    var parts = [], works = [];
    tasks.forEach(function (x) {
      var w = workOf(x);
      if (!w) return;
      if (!works.some(function (o) { return o.id === w.id; })) works.push(w);
      if (w.kind !== "exercises" && known(x.part) && !parts.some(function (p) { return p.work.id === w.id && p.part === x.part; })) parts.push({ work: w, part: x.part });
    });
    return parts.concat(works.filter(function (w) {
      return !parts.some(function (p) { return p.work.id === w.id; }) && (w.kind !== "repo" || !works.some(function (o) { return o !== w && o.repo === w.repo; }));
    }).map(function (w) { return { work: w, part: null }; }));
  }
  // What is still missing for a second situation when the learner goes on in the work of now: { fresh, where }. fresh is how
  // many of the next tasks have to be in a new situation. "outside": outside the exercises. "part": in another part. "work": the
  // work of now is other work already. "parts": in two parts, because the tasks so far do not say in which part they were.
  function missing(situations, current) {
    if (situations.length >= 2) return { fresh: 0, where: null };
    var one = situations[0] || null;
    if (one ? one.work.kind === "exercises" : current && current.kind === "exercises") return { fresh: 1, where: "outside" };
    if (one && one.part !== null) return { fresh: 1, where: "part" };
    if (one && current && one.work.id !== current.id) return { fresh: 1, where: "work" };
    return { fresh: 2, where: "parts" };
  }

  // The moment of the last level change. Newer exports give it as windowSince (the harness's own
  // lastLevelChange); older exports give changedAt per history entry, or only the day.
  function lastChange(s) {
    if (s.windowSince !== undefined) return s.windowSince;
    var h = (s.history || []).filter(function (x) { return x.to; })
      .map(function (x) { return x.changedAt || x.atIso || x.at; }).filter(Boolean).sort();
    return h.length ? h[h.length - 1] : null;
  }

  // The evidence: the last 10 explained tasks of the family since the last level change, plus the task
  // that placed the skill (setup review of 12 Nov, #36 a).
  function windowOf(s, tasks, family) {
    var since = lastChange(s);
    var placed = s.placementTask || null;
    return tasks.filter(function (x) {
      return x.explained && !x.lapsed && !x.void && (!since || String(x.at) > since || (placed && x.id === placed));
    }).map(function (x) { return evidence(x, family); }).filter(Boolean).slice(-10);
  }

  // L2 -> L3: at least 5 tasks, about 85% solved (rung <= 2), and at least half with hint 0-1.
  function l2(tasks, target) {
    var n = tasks.length;
    var ok = tasks.filter(solved).length;
    var low = tasks.filter(function (x) { return within(x, 1); }).length;
    return { n: n, ok: ok, low: low, enough: n >= 5, rate: n > 0 && ok / n >= target, half: n > 0 && low * 2 >= n,
      met: n >= 5 && ok / n >= target && low * 2 >= n };
  }

  // L3 -> L4: three times independent (rung 0), on at least 2 days (#36) and in at least 2 situations (#85, #89). more: how many
  // tasks without a hint that still takes, fresh: how many of those in a new situation. current: the work of now.
  function l3(tasks, workOf, current) {
    var solo = tasks.filter(function (x) { return within(x, 0); });
    var days = {};
    solo.forEach(function (x) { days[String(x.at).slice(0, 10)] = true; });
    var nDays = Object.keys(days).length;
    var situations = situationsOf(solo, workOf);
    var miss = missing(situations, current);
    var left = Math.max(3 - solo.length, miss.fresh, nDays < 2 ? 1 : 0);
    return { have: Math.min(solo.length, 3), need: 3, solo: solo.length, days: nDays, situations: situations, transfer: situations.length >= 2,
      transferNext: situations.length < 2 && solo.length >= 2, more: left, fresh: miss.fresh, where: miss.where, met: left === 0 };
  }

  // { kind: "placement" | "maintain" | "count" | "rate", to, since, met, ... } or null (a zone). opts.tasks: every task, the
  // last one last. opts.works: the works of the export, or opts.workOf: the work of a task (model.js knows older ones too).
  function nextStep(s, opts) {
    var tasks = opts.tasks || [], family = opts.family, target = opts.target || 0.85, works = opts.works || [];
    var workOf = opts.workOf || function (x) { return works.filter(function (w) { return w.id === x.work; })[0] || null; };
    if (!s || s.kind === "zone") return null;
    if (s.placement === "pending") return { kind: "placement" };
    if (s.level === "L4" || LEVELS.indexOf(s.level) < 0) return { kind: "maintain" };
    var since = lastChange(s);
    var win = windowOf(s, tasks, family);
    var to = LEVELS[LEVELS.indexOf(s.level) + 1];
    var current = tasks.length ? workOf(tasks[tasks.length - 1]) : null;
    if (s.level === "L0") {
      // Two examples explained and predicted correctly: two explained, successful tasks.
      var ex = win.filter(function (x) { return x.success || known(x.familyRung); }).length;
      return { kind: "count", to: to, since: since, have: Math.min(ex, 2), need: 2, met: ex >= 2 };
    }
    if (s.level === "L1") {
      // Three gaps filled with at most one hint each: three tasks at rung 0-1.
      var gaps = win.filter(function (x) { return within(x, 1); }).length;
      return { kind: "count", to: to, since: since, have: Math.min(gaps, 3), need: 3, met: gaps >= 3 };
    }
    if (s.level === "L2") {
      var r = l2(win, target);
      // How many more tasks with hint 0-1 it takes (older tasks drop out of the last 10).
      var more = 0;
      for (var k = 1; !r.met && k <= 10; k++) {
        var sim = win.concat(Array.from({ length: k }, function () { return { success: true, maxRung: 0 }; })).slice(-10);
        if (l2(sim, target).met) { more = k; break; }
      }
      // From L2 the same tasks may carry a jump to L4 (§9.6), not when one of them had help up front (a microskill on L0 or L1).
      // wait: only a new situation is missing for that, so the learner can also wait with L3 (the count for L4 starts there again).
      var next = r.met && !win.some(function (x) { return x.level && LEVELS.indexOf(x.level) < 2; }) ? l3(win, workOf, current) : null;
      if (next && next.met) return Object.assign({ kind: "count", to: "L4", since: since }, next);
      return { kind: "rate", to: to, since: since, n: r.n, ok: r.ok, low: r.low, enough: r.enough, rate: r.rate, half: r.half,
        target: target, more: more, met: r.met, wait: next && next.transferNext ? next : null };
    }
    return Object.assign({ kind: "count", to: to, since: since }, l3(win, workOf, current));
  }

  root.NextStep = { nextStep: nextStep, lastChange: lastChange, windowOf: windowOf, situationsOf: situationsOf, rungOf: rung, solved: solved };
})(typeof window !== "undefined" ? window : globalThis);
