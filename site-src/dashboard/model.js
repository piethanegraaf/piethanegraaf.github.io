// What the views "Voor mij" and "Voor docenten" show, worked out from the export (review of 24 December 2026, #88). No DOM
// and no sentences here: views.js draws it. harness/test/dashboard-model.test.mjs tests this file on made-up data and on the
// real export.
//
// data      data/progress.json. Older exports without works, parts and update moments work too.
// history   data/history.json, only for the real data: readable names, parts and moments from before the harness kept
//           those itself. It is ignored when it does not belong to this data.
(function (root) {
  "use strict";
  const LEVELS = ["L0", "L1", "L2", "L3", "L4"];
  const DAY = 86400000;
  const NS = () => root.NextStep;
  const localDay = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? String(iso).slice(0, 10) : d.toLocaleDateString("sv-SE"); };
  const slug = (s) => String(s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const byTime = (a, b) => String(a.at).localeCompare(String(b.at));
  const dayOf = (iso) => String(iso ?? "").slice(0, 10); // as the harness counts days

  // How much help a whole task cost: "solo" (rung 0), "hint" (1-2) or "help" (3-5); "pending" and "skipped" do not count.
  const bucketOf = (x) => (x.lapsed ? "skipped" : !x.explained ? "pending" : (x.maxRung || 0) === 0 ? "solo" : x.maxRung <= 2 ? "hint" : "help");
  // The same for the help about one skill in it, as the harness counts it (#83).
  const evidenceBucket = (x) => { const r = NS().rungOf(x); return r === 0 ? "solo" : r <= 2 ? "hint" : "help"; };
  const count = (tasks) => tasks.reduce((n, x) => { n[bucketOf(x)] += 1; return n; }, { solo: 0, hint: 0, help: 0, pending: 0, skipped: 0 });

  const matches = (data, history) => Boolean(history && history.tasks && data.tasks.some((x) => history.tasks[x.id]));

  // ---------- The work a task belongs to ----------
  // history.json names the works from before; the first work of that kind in the export is the same one.
  function worksOf(data, history) {
    const out = new Map();
    const used = new Set();
    for (const w of data.works ?? []) {
      const old = used.has(w.kind) ? null : (history?.works ?? []).find((o) => o.kind === w.kind);
      used.add(w.kind);
      // delegated: graded work, what the teacher approved for Claude. repo and parts: for the situations a skill was used in.
      const more = { delegated: Array.isArray(w.delegated) ? w.delegated : [], repo: w.repo ?? null, parts: w.parts ?? [] };
      out.set(w.id, old ? { id: `h-${w.kind}`, kind: w.kind, title: old.title, ...more } : { id: w.id, kind: w.kind, title: w.title ?? null, ...more });
    }
    return out;
  }
  function workOf(x, works, history) {
    if (x.work && works.has(x.work)) return works.get(x.work);
    let r = null;
    for (const o of history?.works ?? []) if (!o.from || String(x.at) >= o.from) r = o;
    return r ? { id: `h-${r.kind}`, kind: r.kind, title: r.title } : null;
  }

  // ---------- Parts ----------
  // The parts of the works with their tasks, the last one first. A part from history.json and one with the same name in the
  // export are one part.
  function partsOf(data, history, tasks, works) {
    const byId = new Map(tasks.map((x) => [x.id, x]));
    const out = (history?.parts ?? []).map((p) => {
      const w = (history.works ?? []).find((o) => o.title?.nl === p.work) ?? { kind: "graded", title: { nl: p.work, en: p.work } };
      return { key: `h-${slug(p.name.nl)}`, name: p.name, n: null, req: p.req ?? null, tasks: p.tasks.map((id) => byId.get(id)).filter(Boolean), skills: p.skills, quote: p.quote ?? null,
        state: "done", doneAt: null, builder: "learner", claudeLines: 0, built: [], work: { id: `h-${w.kind}`, kind: w.kind, title: w.title } };
    }).filter((p) => p.tasks.length);
    for (const w of data.works ?? []) {
      const work = works.get(w.id);
      (w.parts ?? []).forEach((p, i) => {
        if (p.state === "gone") return; // no longer in the division; it only counts as a situation (next-step.js)
        const own = tasks.filter((x) => x.work === w.id && x.part === i);
        const built = (data.delegated ?? []).filter((x) => x.work === w.id && x.part === i);
        const same = p.name ? out.find((o) => o.work.id === work.id && slug(o.name?.nl) === slug(p.name)) : null;
        if (same) {
          same.tasks = [...new Set([...same.tasks, ...own])].sort(byTime);
          Object.assign(same, { state: p.state, doneAt: p.doneAt ?? null, builder: p.builder ?? "learner", claudeLines: p.claudeLines ?? 0, built });
        } else out.push({ key: `${w.id}-${i}`, name: p.name ?? null, n: i + 1, req: null, tasks: own, skills: p.skills ?? [], quote: null, state: p.state, doneAt: p.doneAt ?? null,
          builder: p.builder ?? "learner", claudeLines: p.claudeLines ?? 0, built, work });
      });
    }
    for (const p of out) {
      const times = [...p.tasks.map((x) => x.at), ...p.built.map((x) => x.at), p.doneAt].filter(Boolean).sort();
      p.from = times[0] ?? null;
      p.to = times[times.length - 1] ?? null;
      // Built by Claude, or partly: next to a task of the learner Claude's lines are always said too.
      const claude = p.built.length > 0 || p.claudeLines > 0;
      p.byClaude = claude && !p.tasks.length;
      p.mixed = claude && p.tasks.length > 0;
    }
    return out.filter((p) => p.to).sort((a, b) => b.to.localeCompare(a.to) || b.from.localeCompare(a.from));
  }

  // ---------- A skill at an earlier moment ----------
  const changedAt = (h) => h.changedAt || (h.at ? `${h.at}T12:00:00.000Z` : "");
  function changesOf(s) {
    const list = (s.history ?? []).filter((h) => h.to && h.from !== h.to).map((h) => ({ ...h, t: changedAt(h) }));
    // A placement that left the skill on the level where it started is not in the history: placed has it, and before
    // 24 December the start of the window with its task.
    const p = s.placed ?? (s.placement === "done" && s.placementTask && s.windowSince ? { at: s.windowSince, to: s.level, task: s.placementTask } : null);
    if (p?.at && !list.some((h) => h.placement)) list.push({ from: p.to, to: p.to, placement: true, kind: "placement", task: p.task, t: p.at });
    return list.filter((h) => h.t).sort((a, b) => a.t.localeCompare(b.t));
  }
  function skillAt(s, at) {
    const all = changesOf(s), past = all.filter((h) => h.t <= at), next = all.find((h) => h.t > at);
    const last = past[past.length - 1];
    if (!last && next && !next.from && !next.placement) return null; // a microskill that did not exist yet
    const placed = all.find((h) => h.placement);
    return { ...s, level: last ? last.to : next ? next.from ?? s.level : s.level, placement: s.placement === "pending" || (placed && placed.t > at) ? "pending" : "done",
      windowSince: last ? last.t : null, placementTask: last?.placement ? last.task ?? null : null };
  }
  const familyOf = (data, s) => new Set(s.parent ? [s.id] : [s.id, ...data.skills.filter((m) => m.parent === s.id).map((m) => m.id)]);
  // { skill, step, window } at a moment; without a moment: as the export says it. workOf: the work of a task, older ones too.
  function standOf(data, s, tasks, at = null, workOf = undefined) {
    const skill = at ? skillAt(s, at) : s;
    if (!skill) return null;
    const known = at ? tasks.filter((x) => x.at <= at && (!x.explained || (x.explainedAt ?? x.at) <= at)) : tasks;
    const family = familyOf(data, s);
    const step = NS().nextStep(skill, { tasks: known, works: data.works ?? [], workOf, family, target: data.settings?.targetSuccess ?? 0.85 });
    return { skill, step, window: NS().windowOf(skill, known, family) };
  }
  // The open parts of the work of now where this skill comes by: there the next situation is, without a separate exercise.
  function aheadOf(data, s, step, tasks, workOf) {
    const now = tasks.length && workOf ? workOf(tasks[tasks.length - 1]) : null, family = familyOf(data, s);
    return (now?.parts ?? []).map((p, part) => ({ p, work: now, part })).filter(({ p, part }) => p.state === "open" && (p.skills ?? []).some((id) => family.has(id))
      && !(step?.situations ?? step?.wait?.situations ?? []).some((x) => x.work.id === now.id && x.part === part));
  }

  // ---------- Updates: what is new since the previous one ----------
  // [{ at, diary }], oldest first; diary is the number of diary sessions at that moment.
  function momentsOf(data, history) {
    const last = data.exportedAt ?? (data.generatedAt ? `${String(data.generatedAt).slice(0, 10)}T23:59:59.000Z` : null);
    const map = new Map();
    for (const x of [...(history?.exports ?? []), ...(data.exports ?? []), ...(last ? [{ at: last, diary: (data.diary ?? []).length }] : [])])
      if (x?.at && (!last || x.at <= last)) map.set(x.at, Number.isFinite(x.diary) ? x.diary : map.get(x.at) ?? null);
    return [...map].map(([at, diary]) => ({ at, diary })).sort(byTime);
  }
  const isUp = (h) => Boolean(h.placement) || Boolean(h.from && LEVELS.indexOf(h.to) > LEVELS.indexOf(h.from));
  const isSupport = (h) => Boolean(h.from) && (["analyst", "auto", "backstop"].includes(h.kind) || h.auto === true) && LEVELS.indexOf(h.to) < LEVELS.indexOf(h.from);
  const EMPTY = /^["“]?\s*(niet genoemd|not mentioned|overgeslagen|skipped|geen|none|n\.?v\.?t\.?|n\/a|-|–)?\s*\.?["”]?$/i;
  function updatesOf(data, history, tasks, parts, work, works) {
    const skills = data.skills.filter((s) => s.kind !== "zone");
    const moments = momentsOf(data, history);
    const last = moments[moments.length - 1]?.at;
    const readyAt = (at) => new Map(skills.map((s) => [s.id, standOf(data, s, tasks, at === last ? null : at, work)]).filter(([, x]) => x?.step?.met));
    const out = [];
    moments.forEach((m, i) => {
      const { at } = m, prev = i ? moments[i - 1] : null;
      const inside = (t) => Boolean(t) && (!prev || t > prev.at) && t <= at;
      const own = tasks.filter((x) => inside(x.at));
      const built = (data.delegated ?? []).filter((x) => inside(x.at));
      const changes = skills.flatMap((s) => changesOf(s).filter((h) => inside(h.t)).map((h) => ({ s, h })));
      const touched = parts.filter((p) => p.tasks.some((x) => inside(x.at)) || p.built.some((x) => inside(x.at)) || inside(p.doneAt))
        .map((p) => ({ part: p, tasks: p.tasks.filter((x) => inside(x.at)), finished: p.state === "done" && inside(p.doneAt ?? p.to) }));
      const lastOne = own[own.length - 1] ?? null;
      const u = { at, prev: prev?.at ?? null, tasks: own, built, work: lastOne ? work(lastOne) : built.length ? works.get(built[built.length - 1].work) ?? null : null, parts: touched, ups: changes.filter((c) => isUp(c.h)), support: changes.filter((c) => isSupport(c.h)),
        micros: changes.filter((c) => c.s.parent && !c.h.from && !c.h.placement).map((c) => c.s),
        learned: m.diary !== null && (!prev || prev.diary !== null) ? (data.diary ?? []).slice(prev?.diary ?? 0, m.diary).map((d) => d.reflection?.learned).filter((x) => x && !EMPTY.test(x.trim())) : [] };
      if (own.length || built.length || touched.length || u.ups.length || u.support.length) out.push(u);
    });
    // What the learner can confirm: newly reached since the previous moment, and in the last update also what is still open.
    out.forEach((u, i) => {
      u.last = i === out.length - 1;
      const now = readyAt(u.last ? last : u.at), before = u.prev ? readyAt(u.prev) : new Map();
      u.ready = [...now].filter(([id]) => u.last || !before.has(id)).map(([id, x]) => ({ s: skills.find((s) => s.id === id), from: x.skill.level, step: x.step, window: x.window, isNew: !before.has(id) }));
    });
    return out;
  }

  // The cards of an update: what went up, what can be confirmed, what was new, and extra support. Without any of these: the
  // skill that was practised most.
  function cardsOf(data, tasks, u, workOf = undefined) {
    const cards = [];
    const before = (t) => new Date(Date.parse(t) - 1).toISOString();
    const now = (s) => standOf(data, s, tasks, u.last ? null : u.at, workOf);
    for (const { s, h } of u.ups) {
      const after = now(s);
      cards.push(h.placement ? { type: "placed", skill: s, from: null, to: h.to, dots: after?.window ?? [], step: after?.step ?? null }
        : { type: "up", skill: s, from: h.from, to: h.to, dots: standOf(data, s, tasks, before(h.t))?.window ?? [], step: after?.step ?? null, at: h.t });
    }
    for (const r of u.ready) {
      const same = cards.find((c) => c.skill.id === r.s.id);
      if (same) cards.splice(cards.indexOf(same), 1);
      cards.push({ type: "ready", skill: r.s, from: r.from, to: r.step.to, dots: r.window, step: r.step, isNew: r.isNew, confirm: u.last });
    }
    for (const { s, h } of u.support) {
      const after = now(s);
      if (!cards.some((c) => c.skill.id === s.id)) cards.push({ type: "support", skill: s, from: h.from, to: h.to, dots: standOf(data, s, tasks, before(h.t))?.window ?? [], step: after?.step ?? null });
    }
    if (!cards.length) {
      const n = new Map();
      for (const x of u.tasks) { const s = data.skills.find((o) => o.id === x.skill); const id = s?.parent ?? s?.id; if (id) n.set(id, (n.get(id) ?? 0) + 1); }
      const id = [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
      const s = data.skills.find((o) => o.id === id);
      const after = s ? now(s) : null;
      if (after) cards.push({ type: "stay", skill: s, from: null, to: after.skill.level, pending: after.skill.placement === "pending", dots: after.window, step: after.step });
    }
    // Where the next situation is, and for L4 the situations it worked in without a hint: what the harness checked off.
    const byId = workOf ?? ((x) => (data.works ?? []).find((w) => w.id === x.work) ?? null);
    for (const c of cards) {
      c.ahead = aheadOf(data, c.skill, c.step, tasks, workOf);
      c.today = dayOf(u.at);
      c.places = c.to === "L4" ? NS().situationsOf(c.dots.filter((x) => evidenceBucket(x) === "solo"), byId) : [];
    }
    const order = { up: 0, ready: 1, placed: 2, support: 3, stay: 4 };
    return cards.sort((a, b) => order[a.type] - order[b.type]);
  }
  // How many more tasks the next step needs, as open dots behind the ones that are there.
  function openDots(step) {
    if (!step || step.met) return 0;
    if (step.kind === "rate") return step.more || 0;
    return step.kind === "count" ? step.more ?? Math.max(1, step.need - step.have) : 0;
  }

  // ---------- The board: what the learner builds up, does alone and can leave to Claude ----------
  const missing = (st) => (!st ? 99 : st.met ? 0 : st.kind === "rate" ? st.more || 9 : st.kind === "count" ? st.more ?? Math.max(1, st.need - st.have) : 50);
  function boardOf(data, tasks, workOf) {
    const now = String(data.exportedAt ?? data.generatedAt ?? "");
    const today = localDay(now);
    const out = { build: [], solo: [], delegate: [], none: [] };
    for (const s of data.skills.filter((x) => x.kind !== "zone" && !x.parent)) {
      const family = familyOf(data, s);
      if (s.placement === "pending") { out.none.push(s); continue; }
      const { step, window } = standOf(data, s, tasks, null, workOf);
      const due = s.level === "L4" && Boolean(s.nextReview) && s.nextReview <= today;
      // The last help about this skill or one of its microskills in the last three weeks: where to practise.
      const help = [...(data.conceptHelp ?? []).filter((x) => family.has(x.skill) && x.rung >= 2), ...tasks.filter((x) => family.has(x.skill) && NS().rungOf(x) >= 2)]
        .filter((x) => Date.parse(now) - Date.parse(x.at) < 21 * DAY).sort(byTime).pop() ?? null;
      const item = { s, step, window, due, ahead: aheadOf(data, s, step, tasks, workOf), help: help ? { skill: help.skill, at: help.at } : null, missing: missing(step),
        built: (data.delegated ?? []).filter((x) => x.skill === s.id || (x.skills ?? []).includes(s.id)).length };
      if (s.level === "L4" && !due) out.delegate.push(item);
      else if (s.level === "L4" || s.level === "L3") out.solo.push(item);
      else out.build.push(item);
    }
    for (const k of ["build", "solo", "delegate"]) out[k].sort((a, b) => a.missing - b.missing || b.window.length - a.window.length || a.s.id.localeCompare(b.s.id));
    // The closest to leaving to Claude: on L3 and one task away.
    out.closest = out.solo.filter((x) => x.step?.to === "L4" && x.missing === 1);
    return out;
  }

  // ---------- Over time ----------
  function daysOf(tasks, built = []) {
    const map = new Map();
    const put = (at, key, x) => { const d = localDay(at); if (!map.has(d)) map.set(d, { tasks: [], built: [] }); map.get(d)[key].push(x); };
    for (const x of tasks) put(x.at, "tasks", x);
    for (const x of built) put(x.at, "built", x);
    const dates = [...map.keys()].sort();
    if (!dates.length) return [];
    const out = [], last = Date.parse(`${dates[dates.length - 1]}T12:00:00Z`);
    for (let t = Date.parse(`${dates[0]}T12:00:00Z`); t <= last; t += DAY) {
      const date = new Date(t).toISOString().slice(0, 10);
      out.push({ date, monday: new Date(t).getUTCDay() === 1, ...(map.get(date) ?? { tasks: [], built: [] }) });
    }
    return out;
  }
  // The stretches of work under the days: "exercises", then the assignment. None when they alternate a lot.
  function stretchesOf(days, work, works) {
    const out = [];
    days.forEach((d, i) => {
      const w = d.tasks.length ? work(d.tasks[d.tasks.length - 1]) : d.built.length ? works.get(d.built[0].work) ?? null : null;
      const cur = out[out.length - 1];
      if (w && (!cur || cur.work.id !== w.id)) out.push({ work: w, n: out.length ? 1 : i + 1, from: d.date, to: d.date });
      else if (cur) { cur.n += 1; if (w) cur.to = d.date; }
    });
    return out.length <= 4 ? out : [];
  }
  function weeksOf(days) {
    const out = [];
    for (const d of days) {
      if (!out.length || d.monday) out.push({ from: d.date, to: d.date, tasks: [], built: 0 });
      const w = out[out.length - 1];
      w.to = d.date;
      w.tasks.push(...d.tasks);
      w.built += d.built.length;
    }
    return out.map((w) => { const c = count(w.tasks); return { from: w.from, to: w.to, built: w.built, solo: c.solo, hint: c.hint, help: c.help, n: c.solo + c.hint + c.help }; });
  }
  // The last 10 explained tasks against the 10 before them, within the same work: another kind of work is harder or easier.
  function compareOf(tasks, work) {
    const done = tasks.filter((x) => x.explained && !x.lapsed);
    if (!done.length) return null;
    const w = work(done[done.length - 1]);
    const same = done.filter((x) => (work(x)?.id ?? null) === (w?.id ?? null));
    const pack = (list) => { const c = count(list); return { n: list.length, solo: c.solo, hint: c.hint, help: c.help }; };
    const prev = same.slice(-20, -10);
    return { work: w, last: pack(same.slice(-10)), prev: prev.length >= 5 ? pack(prev) : null };
  }

  // ---------- Words the export has, made readable ----------
  // "UT_VRSetDefective, UT_VRSetInMaintanace" -> { text: "VR set defective", more: 1 }. A text with spaces was written by a
  // person and stays as it is.
  const WORDS = /\p{Lu}\d+(?!\p{Ll})|\d+D(?!\p{Ll})|\d+|\p{Lu}{2,}(?!\p{Ll})|\p{Lu}?\p{Ll}+|\p{Lu}/gu;
  function readable(what) {
    const s = String(what ?? "").replace(/\s*#[a-z][\w.-]+/gi, "").replace(/\s+/g, " ").trim();
    if (!s) return null;
    const names = s.split(/,\s*/);
    if (!names.every((p) => /^[\p{L}\d_.()]+$/u.test(p))) return { text: s, more: 0 };
    const words = (names[0].replace(/\(.*$/, "").split(".").pop().replace(/^(UT|Tests?)(?=_|\p{Lu})_?/u, "").match(WORDS) ?? []).map((w) => (/\d/.test(w) || /^\p{Lu}{2,}$/u.test(w) ? w : w.toLowerCase())).join(" ");
    return { text: words ? words[0].toUpperCase() + words.slice(1) : names[0], more: names.length - 1 };
  }
  // One sentence of an explanation that gives a reason, not too long.
  const REASON = /\b(omdat|want|doordat|zodat|daardoor|daarom|anders|because|since|so that|otherwise|therefore|instead of)\b/i;
  function sentenceOf(text, max = 170) {
    const list = String(text ?? "").split(/\n+|(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => x.length >= 30);
    if (!list.length) return null;
    const good = list.filter((x) => REASON.test(x) && x.length <= max).sort((a, b) => b.length - a.length)[0];
    if (good) return good;
    const first = list.find((x) => REASON.test(x)) ?? list[0];
    return first.length <= max ? first : `${first.slice(0, max).replace(/\s+\S*$/, "")} …`;
  }

  // The assignments with at least one part. The work of the export knows what was approved, a part from history.json does not.
  function gradedOf(parts, works) {
    const known = new Map([...works.values()].map((w) => [w.id, w]));
    return [...new Set(parts.filter((p) => p.work.kind === "graded").map((p) => p.work.id))].map((id) => known.get(id) ?? parts.find((p) => p.work.id === id).work);
  }

  // ---------- Everything together ----------
  function build(data, history = null) {
    const h = matches(data, history) ? history : null;
    const tasks = data.tasks.filter((x) => !x.void).slice().sort(byTime);
    const works = worksOf(data, h);
    const cache = new Map();
    const work = (x) => { if (!cache.has(x)) cache.set(x, workOf(x, works, h)); return cache.get(x); };
    const parts = partsOf(data, h, tasks, works);
    const days = daysOf(tasks, data.delegated ?? []);
    return { history: h, tasks, works, parts, updates: updatesOf(data, h, tasks, parts, work, works), days, stretches: stretchesOf(days, work, works), weeks: weeksOf(days), compare: compareOf(tasks, work),
      board: boardOf(data, tasks, work), workOf: work, graded: gradedOf(parts, works), aiLevel: data.graded?.aiLevel ?? 1, today: dayOf(data.exportedAt ?? data.generatedAt) };
  }

  root.LearnModel = { build, bucketOf, evidenceBucket, cardsOf, openDots, standOf, skillAt, readable, sentenceOf, momentsOf, localDay, count };
})(typeof window !== "undefined" ? window : globalThis);
