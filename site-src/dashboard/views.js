// The views "Voor mij" and "Voor docenten" (review of 24 December 2026, #88): what model.js worked out, drawn with the
// helpers of app.js (ctx). "Voor mij" answers after an update: what did I learn, what is finished, and what can Claude do
// for me now. "Voor docenten" shows what was built, with how much help, and the learner's own words.
// All text from the data goes into the page with textContent (ctx.el), never innerHTML.
(function (root) {
  "use strict";
  const M = () => root.LearnModel;
  const STAGE = { L0: "build", L1: "build", L2: "build", L3: "solo", L4: "delegate" };
  // "één" gets its capital without the accent, as Dutch spells it: "Eén".
  const cap = (s) => (s.startsWith("één") ? `E${s.slice(1)}` : s.charAt(0).toUpperCase() + s.slice(1));
  // The short name of a skill, as the harness says it: "Unit tests (NUnit): grenswaarden, TDD" -> "Unit tests".
  const shortOf = (title) => String(title ?? "").split(/[:(,;]/)[0].trim() || String(title ?? "");
  const list = (items, and) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ${and} ${items[items.length - 1]}`);

  const TEXT = {
    nl: {
      views: "Weergave", mine: "Voor mij", teacher: "Voor docenten", all: "Alle gegevens",
      num: ["nul", "één", "twee", "drie", "vier", "vijf", "zes", "zeven", "acht", "negen", "tien"], and: "en",
      stage: { build: "Opbouwen", solo: "Zelfstandig", delegate: "Uitbesteden" }, stageSub: { build: "met hints", solo: "jij bouwt", delegate: "Claude bouwt" },
      kind: { exercises: "Oefeningen", graded: "Beoordeelde opdracht", pbi: "PBI", design: "Functioneel ontwerp", own: "Eigen werk", repo: "Eigen project" },
      tasks: (n) => (n === 1 ? "1 taak" : `${n} taken`),
      how: { solo: "zonder hint", hint: "met een hint", help: "met veel hulp", pending: "wacht op je uitleg", skipped: "telt niet mee, geen uitleg", built: "door Claude gebouwd" },
      // The headline of an update.
      upOne: (name, to) => (to === "L4" ? `${name} kun je nu uitbesteden` : to === "L3" ? `${name} kun je nu zelfstandig` : `${name} is een stap verder`),
      readyOne: (name, isNew) => (isNew ? `${name} is klaar om door te schuiven` : `${name} staat klaar om door te schuiven`),
      placedOne: (name) => `Nieuwe vaardigheid: ${name}`,
      supportOne: (name) => `${name} krijgt extra hulp`,
      ups: (w, n) => `${w} ${n === 1 ? "niveau" : "niveaus"} hoger`, placed: (w, n) => `${w} ${n === 1 ? "vaardigheid" : "vaardigheden"} erbij`, ready: (w) => `${w} klaar om door te schuiven`,
      noneParts: (n, w) => `Geen nieuw niveau, wel ${n === 1 ? "een onderdeel" : `${w} onderdelen`} af`, noneTasks: (n, w) => `Geen nieuw niveau, wel ${w} ${n === 1 ? "taak" : "taken"} gedaan`,
      builtOnly: (n, w) => `Claude bouwde ${w} ${n === 1 ? "onderdeel" : "onderdelen"} voor je`, builtParts: (n) => `${n} ${n === 1 ? "onderdeel" : "onderdelen"} door Claude gebouwd`,
      sub: (work, when, tasks, prev) => `${work ? `${work}, ` : ""}${when}. ${prev ? `${tasks} sinds je update van ${prev}.` : `${tasks}, je eerste update.`}`,
      older: "Vorige update", newer: "Volgende", updates: "Updates",
      learned: "Geleerd", ownWords: "In je eigen woorden", newMicros: (names) => `Nieuw om apart te oefenen: ${names}.`,
      moreCards: (n, names) => `Ook verder: ${names}.`,
      path: { new: "Nieuw", stays: (stage) => `Blijft ${stage}`, open: "Nog geen niveau", within: (parent) => `onderdeel van ${parent}` },
      evidence: (n, parts) => `Je laatste ${n === 1 ? "taak" : `${n} taken`}: ${parts}.`,
      places: (names) => `Zonder hint gelukt in ${names}.`, placesN: (w) => `Zonder hint gelukt op ${w} verschillende plekken.`,
      place: { exercises: "de oefeningen", graded: "de opdracht", pbi: "een PBI", design: "een ontwerp", own: "eigen werk", repo: "je eigen project" },
      readyBefore: "Stond al klaar bij je vorige update.", copyLabel: "Kopieer “ja, doorzetten”", copied: "Gekopieerd", copyText: (id) => `ja, doorzetten ${id}`, copyFail: (text) => `Kopiëren lukt niet in deze browser. Typ: ${text}`,
      paste: "Plak dit in je volgende sessie om het niveau vast te zetten.", wait: (next) => `Of wacht: ${next}, en je kunt in één keer naar Uitbesteden.`, confirmSelf: "Een nieuw niveau bevestig je altijd zelf, in een sessie.",
      confirmed: (date) => `Bevestigd op ${date}.`, setByHand: (date) => `Met de hand gezet op ${date}.`, delegateNow: "Claude mag dit nu voor je bouwen. Jij controleert.",
      placedText: "Je eerste taak bepaalde het niveau.", supportText: "De laatste taken kostten veel hulp. Je krijgt hier weer meer hints.", nextLabel: (next) => `Volgende stap: ${next}.`,
      // The next step of a skill, as short as it can be said.
      next: {
        placement: "je eerste taak bepaalt het niveau", met: "klaar om door te schuiven", maintain: "Claude bouwt, jij controleert", due: "bouw dit nu één keer zelf, als herhaling",
        l0: (k) => `nog ${k} ${k === 1 ? "voorbeeld" : "voorbeelden"} uitleggen en voorspellen`, l1: (k) => `nog ${k} ${k === 1 ? "gat" : "gaten"} vullen met hooguit één hint`,
        l2: (k) => `nog ${k} ${k === 1 ? "taak" : "taken"} met hooguit één hint`, l2far: "nog een paar taken met minder hulp",
        l3: (k) => `nog ${k === 1 ? "één" : k} keer zonder hint`, elsewhere: (k, where) => (k === 1 ? `nog één keer zonder hint, ${where}` : `nog ${k} keer zonder hint, waarvan één keer ${where}`),
        otherDay: ", op een andere dag",
        // Where the new situation is; like: an open part where the skill comes by.
        outside: (like) => `buiten de oefeningen${like ? `, zoals in ${like}` : ""}`, otherPart: (than, like) => `in een ander onderdeel${like ? `, zoals ${like}` : than ? ` dan ${than}` : ""}`,
        otherWork: (than) => `in ander werk${than ? ` dan ${than}` : ""}`, twoParts: (k, like) => `nog ${k} keer zonder hint, in ${k > 2 ? "minstens " : ""}twee onderdelen${like ? `, zoals ${like}` : ""}`,
      },
      done: "Afgerond", busy: "Nog bezig", made: "Gemaakt", nothingDone: "In deze update is geen onderdeel afgerond.", part: (n) => `Onderdeel ${n}`, byClaude: "Claude bouwde dit, jij controleerde.", namesHome: "De namen in een PBI of ontwerp blijven op je eigen computer.", allParts: (n, work) => `Alle ${n} onderdelen van ${work}`,
      moreTasks: (n) => `en nog ${n}`,
      perDay: "Taken per dag", perDayRegion: "Dagen, scrollbaar", perDayHint: "Elk blokje is een taak. Kies een dag om te zien wat je deed.", perDayTeacher: "Per week", noTasks: "Nog geen taken.",
      lastN: (n, where) => `Laatste ${n === 1 ? "taak" : `${n} taken`} ${where}`.trim(), inTitle: (title) => `in ${title}`,
      inKind: { exercises: "in de oefeningen", graded: "in de opdracht", pbi: "in deze PBI", design: "in dit ontwerp", own: "in eigen werk", repo: "in je eigen project" }, beforeN: (n) => `De ${n} daarvoor`, ofN: (z, n) => `${z} van ${n} zonder hint`,
      dayTitle: (date, tasks) => `${date}, ${tasks}`, dayAria: (date, tasks, solo) => `${date}: ${tasks}, ${solo} zonder hint`,
      board: "Op weg naar uitbesteden", boardHint: "De stand van nu. Wat je zelf kunt, schuift een vak door. Bij Uitbesteden bouwt Claude en controleer jij.",
      lastHelp: (skill, date) => (skill ? `Laatste hulp: ${skill}, ${date}` : `Laatste hulp op ${date}`), builtN: (n) => `${n} keer door Claude gebouwd`,
      emptyColumn: "Nog leeg.", emptyClose: (n, w) => (n === 1 ? "Eén vaardigheid is er nog één taak vandaan." : `${cap(w)} vaardigheden zijn er nog één taak vandaan.`),
      emptyHow: "Een vaardigheid komt hier na drie keer zonder hint, op twee dagen en in twee onderdelen of soorten werk. De harnas ziet dat vanzelf in je gewone werk.",
      gradedOne: (work) => `In ${work} geeft Claude alleen hints, omdat het beoordeeld wordt. Uitbesteden kan daar per vaardigheid, als je docent het goedkeurt.`, gradedTwo: (work, skills) => `Ook in ${work}, voor wat je docent goedkeurde: ${skills}.`, gradedZero: (work) => `In ${work} geeft Claude geen hulp (AI-niveau 0).`,
      none: (n) => (n === 1 ? "1 vaardigheid heeft nog geen taak." : `${n} vaardigheden hebben nog geen taak.`), show: "Toon ze", hide: "Verberg ze",
      // For teachers.
      progress: (course) => (course ? `Voortgang in ${course}` : "Voortgang"), period: (from, to, tasks) => `${from} tot en met ${to}, ${tasks}. Een taak telt pas als de student in eigen woorden uitlegt waarom de oplossing werkt.`,
      built: (work) => `Gebouwd in ${work}`, cPart: "Onderdeel", cWhen: "Wanneer", cTasks: "Taken", cSkills: "Vaardigheden", cWords: "In eigen woorden", noQuote: "nog geen uitleg", claudeBuilt: "Claude bouwde dit, de student controleerde", mixed: "deels door Claude gebouwd",
      busyTag: "nog bezig", weekNone: "geen taken", weekBuilt: (n) => `, ${n} door Claude gebouwd`,
      firstExercises: (date, work) => `Tot en met ${date} waren dat oefeningen. Daarna werkte de student aan ${work}.`, worksWere: (names) => `Gewerkt aan: ${names}.`,
      skills: "Vaardigheden", soloTeacher: "Zelfstandig", delegateTeacher: "Uitbesteden aan Claude", noneYet: "Nog geen.", teacherOne: "In beoordeeld werk bouwt Claude niets.", teacherTwo: (skills) => `In beoordeeld werk alleen wat een docent goedkeurde: ${skills}.`,
      reading: "Zo lees je dit",
      read: { solo: ["Zonder hint", "De student kreeg bij deze taak geen hulp van Claude."], hint: ["Met een hint", "Claude stelde een vraag of wees aan waar het antwoord te vinden is."], help: ["Met veel hulp", "Claude gaf een schets, of een klein voorbeeld over een ander onderwerp."],
        one: ["Code van Claude", "Geblokkeerd in beoordeeld werk. Alleen de vorm mag veranderen, zoals een naam of de opmaak. Elk antwoord en elke wijziging staat in het AI-logboek in de repo van de opdracht."], two: ["Code van Claude", "In beoordeeld werk alleen voor vaardigheden die de student daar eerst zelf liet zien en een docent goedkeurde. Het AI-logboek in de repo van de opdracht noemt elk bestand, met een link naar de goedkeuring."] },
      moreTeacher: "Meer zien?", linkAll: "Alle taken, afgewezen uitleg en het dagboek", linkDocs: "Uitleg voor docenten", docsHref: "../nl/for-educators/",
    },
    en: {
      views: "View", mine: "For me", teacher: "For teachers", all: "All data",
      num: ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"], and: "and",
      stage: { build: "Building up", solo: "On your own", delegate: "Delegate" }, stageSub: { build: "with hints", solo: "you build", delegate: "Claude builds" },
      kind: { exercises: "Exercises", graded: "Graded assignment", pbi: "Backlog item", design: "Functional design", own: "Own work", repo: "Own project" },
      tasks: (n) => (n === 1 ? "1 task" : `${n} tasks`),
      how: { solo: "without a hint", hint: "with a hint", help: "with a lot of help", pending: "waiting for your explanation", skipped: "does not count, no explanation", built: "built by Claude" },
      upOne: (name, to) => (to === "L4" ? `You can now delegate ${name}` : to === "L3" ? `${name}: now on your own` : `${name} is one step further`),
      readyOne: (name, isNew) => (isNew ? `${name} is ready to move up` : `${name} is still ready to move up`),
      placedOne: (name) => `New skill: ${name}`,
      supportOne: (name) => `${name} gets extra help`,
      ups: (w, n) => `${w} ${n === 1 ? "level" : "levels"} up`, placed: (w, n) => `${w} new ${n === 1 ? "skill" : "skills"}`, ready: (w) => `${w} ready to move up`,
      noneParts: (n, w) => `No new level, but ${n === 1 ? "one part" : `${w} parts`} finished`, noneTasks: (n, w) => `No new level, but ${w} ${n === 1 ? "task" : "tasks"} done`,
      builtOnly: (n, w) => `Claude built ${w} ${n === 1 ? "part" : "parts"} for you`, builtParts: (n) => `${n} ${n === 1 ? "part" : "parts"} built by Claude`,
      sub: (work, when, tasks, prev) => `${work ? `${work}, ` : ""}${when}. ${prev ? `${tasks} since your update of ${prev}.` : `${tasks}, your first update.`}`,
      older: "Previous update", newer: "Next", updates: "Updates",
      learned: "Learned", ownWords: "In your own words", newMicros: (names) => `New to practise separately: ${names}.`,
      moreCards: (n, names) => `Also further: ${names}.`,
      path: { new: "New", stays: (stage) => `Stays at ${stage}`, open: "No level yet", within: (parent) => `part of ${parent}` },
      evidence: (n, parts) => `Your last ${n === 1 ? "task" : `${n} tasks`}: ${parts}.`,
      places: (names) => `It worked without a hint in ${names}.`, placesN: (w) => `It worked without a hint in ${w} different places.`,
      place: { exercises: "the exercises", graded: "the assignment", pbi: "a backlog item", design: "a design", own: "own work", repo: "your own project" },
      readyBefore: "It was already ready at your previous update.", copyLabel: "Copy “yes, promote”", copied: "Copied", copyText: (id) => `yes, promote ${id}`, copyFail: (text) => `Copying does not work in this browser. Type: ${text}`,
      paste: "Paste this in your next session to confirm the level.", wait: (next) => `Or wait: ${next}, and you can go to Delegate in one go.`, confirmSelf: "You always confirm a new level yourself, in a session.",
      confirmed: (date) => `Confirmed on ${date}.`, setByHand: (date) => `Set by hand on ${date}.`, delegateNow: "Claude may build this for you now. You check it.",
      placedText: "Your first task set the level.", supportText: "The last tasks took a lot of help. You get more hints here again.", nextLabel: (next) => `Next step: ${next}.`,
      next: {
        placement: "your first task sets the level", met: "ready to move up", maintain: "Claude builds, you check", due: "build this yourself once now, as a review",
        l0: (k) => `explain and predict ${k} more ${k === 1 ? "example" : "examples"}`, l1: (k) => `fill ${k} more ${k === 1 ? "gap" : "gaps"} with at most one hint`,
        l2: (k) => `${k} more ${k === 1 ? "task" : "tasks"} with at most one hint`, l2far: "a few more tasks with less help",
        l3: (k) => (k === 1 ? "once more without a hint" : `${k} more times without a hint`), elsewhere: (k, where) => (k === 1 ? `once more without a hint, ${where}` : `${k} more times without a hint, once ${where}`),
        otherDay: ", on another day",
        outside: (like) => `outside the exercises${like ? `, such as in ${like}` : ""}`, otherPart: (than, like) => `in another part${like ? `, such as ${like}` : than ? ` than ${than}` : ""}`,
        otherWork: (than) => `in other work${than ? ` than ${than}` : ""}`, twoParts: (k, like) => `${k} more times without a hint, in ${k > 2 ? "at least " : ""}two parts${like ? `, such as ${like}` : ""}`,
      },
      done: "Finished", busy: "In progress", made: "Done", nothingDone: "No part was finished in this update.", part: (n) => `Part ${n}`, byClaude: "Claude built this, you checked it.", namesHome: "The names in a backlog item or design stay on your own computer.", allParts: (n, work) => `All ${n} parts of ${work}`,
      moreTasks: (n) => `and ${n} more`,
      perDay: "Tasks per day", perDayRegion: "Days, scrollable", perDayHint: "Every block is a task. Pick a day to see what you did.", perDayTeacher: "Per week", noTasks: "No tasks yet.",
      lastN: (n, where) => `Last ${n === 1 ? "task" : `${n} tasks`} ${where}`.trim(), inTitle: (title) => `in ${title}`,
      inKind: { exercises: "in the exercises", graded: "in the assignment", pbi: "in this backlog item", design: "in this design", own: "in own work", repo: "in your own project" }, beforeN: (n) => `The ${n} before that`, ofN: (z, n) => `${z} of ${n} without a hint`,
      dayTitle: (date, tasks) => `${date}, ${tasks}`, dayAria: (date, tasks, solo) => `${date}: ${tasks}, ${solo} without a hint`,
      board: "On the way to delegating", boardHint: "How things stand now. What you can do yourself moves one column on. Under Delegate, Claude builds and you check.",
      lastHelp: (skill, date) => (skill ? `Last help: ${skill}, ${date}` : `Last help on ${date}`), builtN: (n) => (n === 1 ? "built once by Claude" : `built ${n} times by Claude`),
      emptyColumn: "Still empty.", emptyClose: (n, w) => (n === 1 ? "One skill is one task away." : `${cap(w)} skills are one task away.`),
      emptyHow: "A skill gets here after three times without a hint, on two days and in two parts or kinds of work. The harness sees that by itself in your ordinary work.",
      gradedOne: (work) => `In ${work} Claude only gives hints, because it is graded. You can delegate a skill there once your teacher approves it.`, gradedTwo: (work, skills) => `Also in ${work}, for what your teacher approved: ${skills}.`, gradedZero: (work) => `In ${work} Claude gives no help (AI level 0).`,
      none: (n) => (n === 1 ? "1 skill has no task yet." : `${n} skills have no task yet.`), show: "Show them", hide: "Hide them",
      progress: (course) => (course ? `Progress in ${course}` : "Progress"), period: (from, to, tasks) => `${from} to ${to}, ${tasks}. A task only counts once the student explains in their own words why the solution works.`,
      built: (work) => `Built in ${work}`, cPart: "Part", cWhen: "When", cTasks: "Tasks", cSkills: "Skills", cWords: "In their own words", noQuote: "no explanation yet", claudeBuilt: "Claude built this, the student checked it", mixed: "partly built by Claude",
      busyTag: "in progress", weekNone: "no tasks", weekBuilt: (n) => `, ${n} built by Claude`,
      firstExercises: (date, work) => `Up to ${date} these were exercises. After that the student worked on ${work}.`, worksWere: (names) => `Worked on: ${names}.`,
      skills: "Skills", soloTeacher: "Independent", delegateTeacher: "Delegated to Claude", noneYet: "None yet.", teacherOne: "In graded work Claude builds nothing.", teacherTwo: (skills) => `In graded work only what a teacher approved: ${skills}.`,
      reading: "How to read this",
      read: { solo: ["Without a hint", "The student got no help from Claude with this task."], hint: ["With a hint", "Claude asked a question or pointed to where the answer can be found."], help: ["With a lot of help", "Claude gave an outline, or a small example about another subject."],
        one: ["Code by Claude", "Blocked in graded work. Only the form may change, such as a name or the layout. Every answer and every change is in the AI log in the repository of the assignment."], two: ["Code by Claude", "In graded work only for skills the student first showed there themselves and a teacher approved. The AI log in the repository of the assignment names every file, with a link to the approval."] },
      moreTeacher: "Want to see more?", linkAll: "All tasks, rejected explanations and the diary", linkDocs: "Explanation for teachers", docsHref: "../for-educators/",
    },
  };

  // What the learner chose on the page; it stays when the language changes, not when the data does.
  const state = { data: null, at: null, day: null, rest: false, scroll: null };

  // ---------- Names ----------
  function helpers(ctx, model) {
    const { el, data } = ctx, lang = ctx.lang, W = TEXT[lang];
    const both = (v) => (v && typeof v === "object" ? v[lang] ?? v.nl : v ? ctx.txs(v) : null);
    const byId = new Map(data.skills.map((s) => [s.id, s]));
    const skillName = (id) => both(model.history?.skills?.[id]) ?? (byId.get(id) ? shortOf(ctx.titleOf(byId.get(id))) : id);
    const workName = (w) => (w ? both(w.title) ?? W.kind[w.kind] ?? null : null);
    const inWork = (w) => (w?.kind !== "exercises" && w?.title ? W.inTitle(both(w.title)) : W.inKind[w?.kind] ?? "");
    const partName = (p) => both(p.name) ?? W.part(p.n);
    // The name of a situation: a part, or the work. null: the name of that part stays at home.
    const placeName = (x) => (x.part !== null ? both(x.work.parts?.[x.part]?.name) : x.work.kind === "exercises" ? W.place.exercises : both(x.work.title) ?? W.place[x.work.kind] ?? null);
    const word = (n) => W.num[n] ?? String(n);
    function taskName(x) {
      const own = both(model.history?.tasks?.[x.id]);
      if (own) return own;
      const r = M().readable(ctx.txs(x.what));
      return r ? r.text + (r.more ? ` (+${r.more})` : "") : skillName(x.skill);
    }
    const day = (iso) => ctx.fmtDate(iso, { day: "numeric", month: "long" });
    const time = (iso) => new Date(iso).toLocaleTimeString(lang === "nl" ? "nl-NL" : "en-GB", { hour: "2-digit", minute: "2-digit" });
    const short = (iso) => ctx.fmtDate(iso, { day: "numeric", month: "short" }).replace(".", "");
    function range(from, to) {
      const a = M().localDay(from), b = M().localDay(to);
      if (a === b) return short(from);
      return a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))}–${short(to)}` : `${short(from)}–${short(to)}`;
    }
    const counted = (keys) => { const n = {}; for (const k of keys) n[k] = (n[k] ?? 0) + 1; return n; };
    const inWords = (keys) => { const n = counted(keys); return list(["solo", "hint", "help", "pending", "skipped", "built"].filter((k) => n[k]).map((k) => `${n[k]} ${W.how[k]}`), W.and); };
    // A row of dots, one per task; open dots are what the next step still needs.
    const dots = (keys, open = 0, cls = "") => el("div", { class: `dots ${cls}`.trim(), role: "img", "aria-label": keys.length ? inWords(keys) : W.noTasks },
      keys.map((k) => el("span", { class: `d ${k}` })), Array.from({ length: open }, () => el("span", { class: "d open" })));
    const legend = (extra = false) => el("ul", { class: "key" }, ["solo", "hint", "help", ...(extra ? ["built"] : [])].map((k) => el("li", {}, el("span", { class: `d ${k}`, "aria-hidden": "true" }), W.how[k])));
    const bar = (c, total) => {
      const node = el("div", { class: "split", role: "img", "aria-label": inWords(["solo", "hint", "help"].flatMap((k) => Array(c[k]).fill(k))) || W.weekNone });
      for (const k of ["solo", "hint", "help"]) if (c[k]) { const s = el("span", { class: k }); s.style.width = `${(c[k] / total) * 100}%`; node.append(s); }
      return node;
    };
    const section = (id, title, cls, ...kids) => el("section", { class: cls, "aria-labelledby": `${id}-h` }, el("h2", { id: `${id}-h`, text: title }), kids);
    return { W, el, both, byId, skillName, workName, inWork, partName, placeName, word, taskName, day, time, short, range, inWords, dots, legend, bar, section };
  }

  // The next step in words: "nog één keer zonder hint, in een ander onderdeel, zoals Gebruikers".
  function nextText(h, model, item) {
    const { W } = h, N = W.next, st = item.step;
    if (!st) return null;
    if (st.kind === "placement") return N.placement;
    if (st.kind === "maintain") return item.due ? N.due : N.maintain;
    if (st.met) return N.met;
    if (st.kind === "rate") return st.more ? N.l2(st.more) : N.l2far;
    const left = Math.max(1, st.need - st.have);
    if (st.to === "L1") return N.l0(left);
    if (st.to === "L2") return N.l1(left);
    return soloText(h, model, item, st);
  }
  // What L4 still takes: how many times without a hint, and where.
  function soloText(h, model, item, st) {
    const { W } = h, N = W.next;
    // The day only matters while the tasks without a hint are all of the day of this update.
    const day = st.days === 1 && st.more === 1 && item.window.some((x) => M().evidenceBucket(x) === "solo" && String(x.at).slice(0, 10) === (item.today ?? model.today)) ? N.otherDay : "";
    if (!st.fresh) return N.l3(st.more) + day;
    const like = (item.ahead ?? []).map(h.placeName).filter(Boolean), one = st.situations[0];
    if (st.where === "parts") return N.twoParts(st.more, like.length > 1 ? list(like.slice(0, 2), W.and) : null);
    return N.elsewhere(st.more, st.where === "outside" ? N.outside(like[0]) : st.where === "part" ? N.otherPart(h.placeName(one), like[0]) : N.otherWork(h.both(one.work.title))) + day;
  }

  // ---------- Voor mij ----------
  function mine(ctx) {
    const { data, model } = ctx, h = helpers(ctx, model), { W, el } = h;
    if (state.data !== data) Object.assign(state, { data, at: null, day: null, rest: false, scroll: null });
    const updates = model.updates;
    if (!updates.length) return { title: W.mine, nodes: [el("div", { class: "view" }, el("h1", { text: W.noTasks }), board(ctx, h, model))] };
    if (state.at === null || state.at >= updates.length) state.at = updates.length - 1;

    const head = el("div", { class: "lead", "aria-live": "polite" });
    const older = el("button", { type: "button", class: "btn", text: W.older, onclick: () => go(-1) });
    const newer = el("button", { type: "button", class: "btn", text: W.newer, onclick: () => go(1) });
    const learned = el("section", { class: "learned", "aria-labelledby": "learned-h" });
    const done = el("section", { class: "done", "aria-labelledby": "done-h" });
    const chart = days(ctx, h, model);
    function go(step) {
      state.at = Math.min(updates.length - 1, Math.max(0, state.at + step));
      draw();
      chart.pick(lastDay());
    }
    const lastDay = () => { const u = updates[state.at], x = [...u.tasks, ...u.built].map((o) => o.at).sort().pop(); return x ? M().localDay(x) : null; };
    function draw() {
      const u = updates[state.at];
      const cards = M().cardsOf(data, model.tasks, u, model.workOf);
      older.disabled = state.at === 0;
      newer.disabled = state.at === updates.length - 1;
      head.replaceChildren(el("h1", { text: headline(h, u, cards) }), el("p", { text: subline(h, u) }));
      learned.hidden = !cards.length && !u.micros.length && !u.learned.length;
      learned.replaceChildren(...learnedKids(ctx, h, model, u, cards));
      done.replaceChildren(...doneKids(ctx, h, model, u));
    }
    draw();
    if (!state.day) state.day = lastDay();
    chart.pick(state.day);
    return { title: W.mine, mounted: chart.mounted, nodes: [el("div", { class: "view" },
      el("div", { class: "view-head" }, head, el("div", { class: "steps", role: "group", "aria-label": W.updates }, older, newer)),
      el("div", { class: "update" }, learned, done), chart.node, board(ctx, h, model))] };
  }

  function headline(h, u, cards) {
    const { W, word, skillName } = h, of = (type) => cards.filter((c) => c.type === type);
    const ups = of("up"), placed = of("placed"), ready = of("ready"), support = of("support");
    if (ups.length + placed.length + ready.length === 1) {
      const c = ups[0] ?? placed[0] ?? ready[0], name = skillName(c.skill.id);
      return cap(c.type === "up" ? W.upOne(name, c.to) : c.type === "placed" ? W.placedOne(name) : W.readyOne(name, c.isNew));
    }
    const said = [ups.length && W.ups(word(ups.length), ups.length), placed.length && W.placed(word(placed.length), placed.length), ready.length && W.ready(word(ready.length))].filter(Boolean);
    if (said.length) return cap(said.join(", "));
    if (support.length) return cap(W.supportOne(skillName(support[0].skill.id)));
    if (!u.tasks.length && u.built.length) return W.builtOnly(u.built.length, word(u.built.length));
    const finished = u.parts.filter((p) => p.finished).length;
    return finished ? W.noneParts(finished, word(finished)) : W.noneTasks(u.tasks.length, word(u.tasks.length));
  }
  function subline(h, u) {
    const { W } = h;
    const prev = u.prev ? (M().localDay(u.prev) === M().localDay(u.at) ? h.time(u.prev) : h.day(u.prev)) : null;
    return W.sub(h.workName(u.work), `${h.day(u.at)} ${h.time(u.at)}`, u.tasks.length || !u.built.length ? W.tasks(u.tasks.length) : W.builtParts(u.built.length), prev);
  }

  function learnedKids(ctx, h, model, u, cards) {
    const { W, el, skillName } = h;
    const shown = cards.slice(0, 4), rest = cards.slice(4);
    // The last sessions of the update; the diary in "Alle gegevens" has them all.
    const words = u.learned.slice(-3).map((x) => String(ctx.txs(x)).replace(/^["“]+|["”]+$/g, "").trim()).filter(Boolean);
    return [el("h2", { id: "learned-h", text: W.learned }),
      el("div", { class: "cards" }, shown.map((c) => cardNode(ctx, h, model, c))),
      rest.length ? el("p", { class: "soft", text: W.moreCards(rest.length, list(rest.map((c) => skillName(c.skill.id)), W.and)) }) : null,
      u.micros.length ? el("p", { class: "soft", text: W.newMicros(list(u.micros.map((s) => skillName(s.id)), W.and)) }) : null,
      words.length ? el("p", { class: "soft words" }, `${W.ownWords}: `, el("q", { text: words.join(" / ") })) : null].filter(Boolean);
  }
  function cardNode(ctx, h, model, c) {
    const { W, el, skillName } = h, s = c.skill, parent = s.parent ? h.byId.get(s.parent) : null;
    const stage = (l) => (STAGE[c.from] === STAGE[c.to] ? ctx.levelName(l) : W.stage[STAGE[l]]);
    const path = c.type === "placed" ? `${W.path.new} → ${W.stage[STAGE[c.to]]}` : c.type === "stay" ? (c.pending ? W.path.open : W.path.stays(W.stage[STAGE[c.to]])) : `${stage(c.from)} → ${stage(c.to)}`;
    const keys = c.dots.map(M().evidenceBucket);
    // To L4 also where it worked: that a new situation came by is checked off by the harness itself (#89).
    const names = [...new Set(c.places.map((x) => h.placeName(x) ?? W.place[x.work.kind]))];
    const where = c.places.length < 2 ? null : names.length === c.places.length ? W.places(list(names, W.and)) : W.placesN(h.word(c.places.length));
    const proof = keys.length ? [W.evidence(keys.length, h.inWords(keys)), where].filter(Boolean).join(" ") : null;
    const next = nextText(h, model, { step: c.step, window: c.dots, ahead: c.ahead, today: c.today });
    const open = ["placed", "stay"].includes(c.type) ? M().openDots(c.step) : 0;
    const step = next && !c.step?.met && c.step?.kind !== "maintain" ? W.nextLabel(next) : null;
    const when = c.at ? h.day(c.at) : null, hist = (s.history ?? []).find((x) => x.changedAt === c.at);
    const text = { ready: [c.isNew ? null : W.readyBefore, proof], up: [hist?.kind === "manual" ? W.setByHand(when) : W.confirmed(when), proof], placed: [W.placedText, proof], support: [W.supportText], stay: [proof] }[c.type].filter(Boolean).join(" ");
    // To L3 while only a new situation is missing for L4: waiting is quicker, because the count for L4 starts again there.
    const wait = c.type === "ready" && c.confirm && c.step.wait ? W.wait(soloText(h, model, { window: c.dots, ahead: c.ahead, today: c.today }, c.step.wait)) : null;
    const note = c.type === "ready" ? (c.confirm ? W.paste : W.confirmSelf) : c.type === "up" && c.to === "L4" ? W.delegateNow : step;
    const noteNode = note ? el("span", { class: "soft", "aria-live": "polite", text: note }) : null;
    const copy = c.type === "ready" && c.confirm ? el("button", { type: "button", class: "btn cta", text: W.copyLabel, onclick: async (e) => {
      const b = e.currentTarget, what = W.copyText(s.id);
      try { await navigator.clipboard.writeText(what); b.textContent = W.copied; } catch { noteNode.textContent = W.copyFail(what); }
    } }) : null;
    return el("div", { class: `card-l ${c.type}` },
      el("div", {}, el("h3", { text: cap(skillName(s.id)) }), el("p", { class: "path" }, path, parent ? `, ${W.path.within(skillName(parent.id))}` : null)),
      text ? el("p", { text }) : null,
      keys.length || open ? h.dots(keys, open, "big") : null,
      copy || noteNode ? el("div", { class: "foot-l" }, copy, noteNode) : null,
      wait ? el("p", { class: "soft", text: wait }) : null);
  }

  function doneKids(ctx, h, model, u) {
    const { W, el, skillName, partName, workName } = h;
    const item = ({ part: p, tasks }) => el("li", {},
      el("div", { class: "row" }, el("h3", { text: partName(p) }), p.req ? el("span", { class: "soft", text: p.req }) : null),
      tasks.length ? h.dots(tasks.map(M().bucketOf)) : null,
      p.byClaude || p.mixed ? el("p", { class: "soft", text: p.mixed ? `${cap(W.mixed)}.` : W.byClaude }) : null,
      p.skills.length ? el("p", { class: "soft", text: p.skills.map((id) => cap(skillName(id))).join(", ") }) : null);
    const finished = u.parts.filter((p) => p.finished), busy = u.parts.filter((p) => !p.finished);
    if (u.parts.length) {
      const graded = u.parts.find((p) => p.part.work.kind === "graded")?.part.work;
      const n = graded ? model.parts.filter((p) => p.work.id === graded.id).length : 0;
      return [el("h2", { id: "done-h", text: finished.length ? W.done : W.busy }), el("ul", { class: "parts" }, (finished.length ? finished : busy).map(item)),
        finished.length && busy.length ? [el("h3", { class: "sub-h", text: W.busy }), el("ul", { class: "parts" }, busy.map(item))] : null,
        u.parts.some((p) => !p.part.name) ? el("p", { class: "soft", text: W.namesHome }) : null,
        n > 1 ? el("p", {}, ctx.link("teacher", W.allParts(n, workName(graded)))) : null].flat().filter(Boolean);
    }
    const shown = u.tasks.slice(0, 8);
    return [el("h2", { id: "done-h", text: W.made }), el("ul", { class: "names" }, shown.map((x) => el("li", {}, el("span", { class: `d ${M().bucketOf(x)}`, "aria-hidden": "true" }), h.taskName(x), el("span", { class: "sr", text: `, ${W.how[M().bucketOf(x)]}` })))),
      u.tasks.length > shown.length ? el("p", { class: "soft", text: W.moreTasks(u.tasks.length - shown.length) }) : null].filter(Boolean);
  }

  // The days: one block per task, and what happened on the chosen day.
  function days(ctx, h, model) {
    const { W, el } = h, all = model.days, max = Math.max(1, ...all.map((d) => d.tasks.length + d.built.length));
    const anyBuilt = all.some((d) => d.built.length);
    const panel = el("div", { class: "picked", "aria-live": "polite" });
    const buttons = new Map();
    function pick(date) {
      const d = all.find((x) => x.date === date) ?? all.filter((x) => x.tasks.length || x.built.length).pop();
      if (!d) return;
      state.day = d.date;
      for (const [k, b] of buttons) b.setAttribute("aria-pressed", String(k === d.date));
      const rows = [...d.tasks.map((x) => ({ at: x.at, name: h.taskName(x), key: M().bucketOf(x) })),
        ...d.built.map((x) => { const p = model.parts.find((o) => o.built.includes(x)); return { at: x.at, name: p ? h.partName(p) : h.skillName(x.skill ?? x.skills[0]), key: "built" }; })].sort((a, b) => a.at.localeCompare(b.at));
      panel.replaceChildren(el("h3", { text: W.dayTitle(h.day(d.date), W.tasks(d.tasks.length)) }), el("ul", {}, rows.map((r) => el("li", {}, el("span", { class: `d ${r.key}`, "aria-hidden": "true" }), el("span", { class: "what", text: cap(r.name) }), el("span", { class: "soft", text: W.how[r.key] })))));
    }
    const cols = all.map((d) => {
      const keys = [...d.tasks.map(M().bucketOf), ...d.built.map(() => "built")];
      if (!keys.length) return el("div", { class: "col" });
      const b = el("button", { type: "button", class: "col", "aria-pressed": "false", "aria-label": W.dayAria(h.day(d.date), W.tasks(d.tasks.length), keys.filter((k) => k === "solo").length), onclick: () => pick(d.date) }, keys.map((k) => el("span", { class: `b ${k}` })));
      buttons.set(d.date, b);
      return b;
    });
    const plot = el("div", { class: "plot" }, cols);
    // The blocks shrink on a busy day, so the chart keeps its height.
    const block = Math.max(4, Math.min(14, Math.floor(196 / max) - 2));
    plot.style.setProperty("--block", `${block}px`);
    plot.style.setProperty("--plot", `${Math.max(4, max) * (block + 2) + 14}px`);
    const labels = el("div", { class: "labels", "aria-hidden": "true" }, all.map((d) => el("div", {}, d.monday ? el("span", { text: h.short(d.date) }) : null)));
    const under = el("div", { class: "stretches" }, model.stretches.map((s) => { const n = el("div", { class: s.work.kind }, el("span", { text: h.workName(s.work) })); n.style.flexGrow = String(s.n); return n; }));
    const wide = el("div", { class: "wide" }, plot, labels, model.stretches.length ? under : null);
    wide.style.minWidth = `${all.length * 18}px`;
    const scroller = el("div", { class: "scroller", tabindex: "0", role: "region", "aria-label": W.perDayRegion, onscroll: () => { state.scroll = scroller.scrollLeft; } }, wide);
    const c = model.compare;
    const row = (label, x) => el("div", {}, el("div", { class: "row" }, el("span", { text: label }), el("strong", { text: W.ofN(x.solo, x.n) })), h.bar(x, x.n));
    const compare = c ? el("div", { class: "compare" }, row(W.lastN(c.last.n, h.inWork(c.work)), c.last), c.prev ? row(W.beforeN(c.prev.n), c.prev) : null) : null;
    const node = el("section", { class: "days", "aria-labelledby": "days-h" },
      el("div", { class: "days-head" }, el("div", {}, el("h2", { id: "days-h", text: W.perDay }), el("p", { class: "soft", text: all.length ? W.perDayHint : W.noTasks }), h.legend(anyBuilt)), compare),
      all.length ? [scroller, panel] : null);
    // The newest days are at the right end; keep the place when the page is drawn again.
    return { node, pick, mounted: () => { scroller.scrollLeft = state.scroll ?? scroller.scrollWidth; } };
  }

  function board(ctx, h, model) {
    const { W, el, skillName } = h, b = model.board;
    const item = (x) => {
      const ready = Boolean(x.step?.met);
      const helped = x.help && !ready ? (x.help.skill !== x.s.id ? W.lastHelp(cap(skillName(x.help.skill)), h.short(x.help.at)) : STAGE[x.s.level] === "solo" ? W.lastHelp(null, h.short(x.help.at)) : null) : null;
      return el("li", { class: ready ? "ready" : null }, el("strong", { text: cap(skillName(x.s.id)) }), x.window.length || M().openDots(x.step) ? h.dots(x.window.map(M().evidenceBucket), M().openDots(x.step)) : null,
        el("span", { class: ready ? "go" : "soft", text: cap(nextText(h, model, x) ?? "") }), helped ? el("span", { class: "soft", text: helped }) : null, x.built ? el("span", { class: "soft", text: W.builtN(x.built) }) : null);
    };
    const graded = model.graded[model.graded.length - 1];
    const allowed = graded?.delegated?.length ? list(graded.delegated.map(skillName), W.and) : null;
    const gradedLine = graded ? el("p", { class: "soft", text: model.aiLevel === 0 ? W.gradedZero(h.workName(graded)) : allowed ? W.gradedTwo(h.workName(graded), allowed) : W.gradedOne(h.workName(graded)) }) : null;
    const column = (key, items) => el("div", { class: `column ${key}${items.length > 3 ? " many" : ""}` }, el("div", { class: "row" }, el("h3", { text: W.stage[key] }), el("span", { class: "soft", text: W.stageSub[key] })),
      items.length ? el("ul", {}, items.map(item)) : key === "delegate" ? null : el("p", { class: "soft", text: W.noneYet }),
      key !== "delegate" ? null : el("div", { class: "why" }, items.length ? null : el("p", { class: "big", text: b.closest.length ? `${W.emptyColumn} ${W.emptyClose(b.closest.length, h.word(b.closest.length))}` : W.emptyColumn }), items.length ? null : el("p", { class: "soft", text: W.emptyHow }), gradedLine));
    const names = el("p", { class: "soft", id: "rest-names", hidden: !state.rest, text: b.none.map((s) => cap(skillName(s.id))).join(", ") });
    const toggle = el("button", { type: "button", class: "linkish", "aria-expanded": String(state.rest), "aria-controls": "rest-names", text: state.rest ? W.hide : W.show, onclick: () => {
      state.rest = !state.rest; names.hidden = !state.rest; toggle.setAttribute("aria-expanded", String(state.rest)); toggle.textContent = state.rest ? W.hide : W.show;
    } });
    return h.section("board", W.board, "board", el("p", { class: "soft hint-l", text: W.boardHint }), el("div", { class: "columns" }, column("build", b.build), column("solo", b.solo), column("delegate", b.delegate)),
      b.none.length ? el("div", { class: "rest" }, el("div", {}, el("span", { class: "soft", text: W.none(b.none.length) }), toggle), names) : null);
  }

  // ---------- Voor docenten ----------
  function teacher(ctx) {
    const { data, model } = ctx, h = helpers(ctx, model), { W, el, skillName } = h;
    const counted = model.tasks.filter((x) => x.explained && !x.lapsed);
    const course = data.course ? ctx.txs(data.course) : h.both(model.history?.course);
    const long = (iso) => ctx.fmtDate(iso, { day: "numeric", month: "long", year: "numeric" });
    const sameYear = counted.length && M().localDay(counted[0].at).slice(0, 4) === M().localDay(counted[counted.length - 1].at).slice(0, 4);
    const period = counted.length ? W.period(sameYear ? h.day(counted[0].at) : long(counted[0].at), long(counted[counted.length - 1].at), W.tasks(counted.length)) : W.noTasks;

    // One sentence of the learner about a part: chosen by hand for the parts from before, otherwise a sentence with a reason.
    function wordsOf(p) {
      if (p.quote) { const l = ctx.showOriginal ? data.language ?? "nl" : ctx.lang; return p.quote[l] ? { text: p.quote[l], lang: null } : null; }
      const found = p.tasks.filter((x) => x.explained && x.explanation).map((x) => M().sentenceOf(ctx.txs(x.explanation))).filter(Boolean).sort((a, b) => b.length - a.length)[0];
      return found ? { text: found } : null;
    }
    const cell = (label, ...kids) => el("td", { role: "cell", "data-label": label }, kids);
    const parts = model.graded.map((w) => {
      const rows = model.parts.filter((p) => p.work.id === w.id);
      const heads = [W.cPart, W.cWhen, W.cTasks, W.cSkills, W.cWords];
      return h.section(`parts-${w.id}`, W.built(h.workName(w)), "built", h.legend(),
        el("table", { class: "t", role: "table" }, el("thead", { role: "rowgroup" }, el("tr", { role: "row" }, heads.map((x) => el("th", { scope: "col", role: "columnheader", text: x })))),
          el("tbody", { role: "rowgroup" }, rows.map((p) => {
            const q = wordsOf(p);
            return el("tr", { role: "row" }, el("th", { scope: "row", role: "rowheader" }, h.partName(p), p.req ? `, ${p.req}` : null, p.state !== "done" ? el("span", { class: "soft", text: ` (${W.busyTag})` }) : null),
              cell(W.cWhen, h.range(p.from, p.to)), cell(W.cTasks, p.tasks.length ? h.dots(p.tasks.map(M().bucketOf)) : null, p.byClaude || p.mixed ? el("span", { class: "soft by", text: p.mixed ? W.mixed : W.claudeBuilt }) : null),
              cell(W.cSkills, p.skills.map((id) => cap(skillName(id))).join(", ")), cell(W.cWords, q ? el("q", { text: q.text }) : el("span", { class: "soft", text: p.tasks.length ? W.noQuote : "" })));
          }))));
    });

    const max = Math.max(1, ...model.weeks.map((w) => w.n));
    const st = model.stretches;
    const about = st.length === 2 && st[0].work.kind === "exercises" ? W.firstExercises(h.day(st[0].to), h.workName(st[1].work)) : st.length > 1 ? W.worksWere(list(st.map((s) => `${h.workName(s.work)} (${h.range(s.from, s.to)})`), W.and)) : null;
    const weeks = h.section("weeks", W.perDayTeacher, "weeks", parts.length ? null : h.legend(), model.weeks.length ? el("ul", {}, model.weeks.map((w) => el("li", {}, el("span", { class: "soft", text: h.range(w.from, w.to) }), h.bar(w, max),
      el("span", { class: "n", text: (w.n ? W.ofN(w.solo, w.n) : W.weekNone) + (w.built ? W.weekBuilt(w.built) : "") })))) : el("p", { class: "soft", text: W.noTasks }), about ? el("p", { class: "soft", text: about }) : null);

    const allowed = [...new Set(model.graded.flatMap((w) => w.delegated ?? []))];
    const b = model.board, names = (items) => items.map((x) => cap(skillName(x.s.id))).join(", ") || W.noneYet;
    const def = (dt, dd) => el("div", {}, el("dt", { text: dt }), el("dd", { text: dd }));
    const skills = h.section("levels", W.skills, "levels", el("dl", {}, def(W.soloTeacher, names(b.solo)), def(W.stage.build, names(b.build)),
      def(W.delegateTeacher, `${names(b.delegate)}${/\.$/.test(names(b.delegate)) ? "" : "."}${model.graded.length ? ` ${allowed.length ? W.teacherTwo(list(allowed.map(skillName), W.and)) : W.teacherOne}` : ""}`)));

    const read = [W.read.solo, W.read.hint, W.read.help, ...(model.graded.length ? [allowed.length ? W.read.two : W.read.one] : [])];
    const reading = h.section("reading", W.reading, "reading", el("dl", {}, read.map(([a, c]) => def(a, c))),
      el("p", {}, `${W.moreTeacher} `, ctx.link("all", W.linkAll), " · ", el("a", { href: W.docsHref, text: W.linkDocs })));
    return { title: W.teacher, nodes: [el("div", { class: "view" }, el("div", { class: "lead" }, el("h1", { text: W.progress(course) }), el("p", { text: period })), parts, el("div", { class: "pair" }, weeks, skills), reading)] };
  }

  root.LearnViews = { mine, teacher, tabs: (lang) => { const W = TEXT[lang]; return { label: W.views, mine: W.mine, teacher: W.teacher, all: W.all }; }, TEXT };
})(typeof window !== "undefined" ? window : globalThis);
