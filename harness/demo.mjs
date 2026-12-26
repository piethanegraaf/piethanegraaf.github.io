#!/usr/bin/env node
// A made-up learner on the OOD map, exported with export.mjs: for the tests of the dashboard and its pictures in the docs.
// The dashboard itself has no demo, it only shows the learner's own data.
//   node harness/demo.mjs            writes harness/test/data/demo.nl.json and demo.en.json
// Deterministic (seeded), so the files only change when this script changes. Everything is made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HARNESS = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(HARNESS, "test", "data");
const ANCHOR = "2026-11-10";

const TEXT = {
  nl: {
    course: "Object-Oriented Design (C#)",
    notes: { down: "vast op void-methoden", up: "5/6 gelukt", micro: "aangemaakt", review: "herhalingen starten", placement: "plaatsing: hoogste trede 2 bij de eerste taak", auto: "automatisch: 0 van 3 gelukt (0%), laatste 2 niet" },
    micro: { "cs.basis.lussen": "lusgrenzen", "ood.klassen.veld-vs-lokaal": "veld vs lokale variabele", "ood.overerving.base-ctor": "constructor van de basisklasse" },
    explanations: [
      "De test faalde omdat mijn lus bij 1 begon, daardoor sloeg ik het eerste element over. Nu begint hij bij 0.",
      "Het werkt nu omdat de property een private set heeft, zodat alleen de klasse zelf de waarde kan veranderen.",
      "Ik moest base(naam) aanroepen, anders kreeg de basisklasse geen naam mee en bleef die leeg in de test.",
      "De lijst stond eerst als lokale variabele in de methode, daardoor was hij na elke aanroep weer leeg.",
      "Ik gooi nu een ArgumentException als de prijs negatief is, zodat een ongeldig object niet kan bestaan.",
      "Ik gebruik een Dictionary omdat ik op code wil zoeken in plaats van door de hele lijst te lopen.",
    ],
    rejections: ["te kort (7 woorden, minimaal 12 buiten code)", "geen waarom (gebruik bv. 'omdat', 'doordat', 'zodat', 'anders')"],
    corrections: ["er was meer hulp in de chat dan gelogd", "hint van een medestudent gekregen"],
    voidReason: "herstel van een eigen regressie, geen nieuwe taak",
    override: "tooling: de SDK opnieuw installeren",
    sessions: [
      ["opdracht 01 en 02 afmaken", "2", "lussen werken nu, ook met een while", "het verschil tussen return en Console.WriteLine", "3", "strings oefenen", "vooraf 2 → lukte met trede ≤1 → onderschat"],
      ["klassen met properties (05, 06)", "3", "private set gebruiken voor velden die niet van buiten mogen veranderen", "waarom mijn veld steeds leeg was", "3", "constructors", "vooraf 3 → twee keer trede 2 → klopt"],
      ["overerving (eigen oefening)", "4", "base() aanroepen in de constructor", "abstract tegenover virtual", "3", "nog een overervingsopdracht", "vooraf 4 → trede 3 nodig → overschat"],
      ["boeken en leden", "3", "een lijst van objecten in een klasse bijhouden", "wie de lijst moet aanmaken", "4", "aggregatie", "vooraf 3 → zelfstandig gelukt → onderschat"],
      ["de boete testen", "2", "grenswaarden testen: net onder, op en net boven de grens", "TestCase met meerdere waarden", "3", "soorten leden", "vooraf 2 → trede 1 → onderschat"],
      ["betalen", "3", "een saldo beschermen, zodat alleen een betaling het verandert", "of de controle in de setter hoort of in de methode", "4", "de opdracht nalopen", "vooraf 3 → één hint → klopt"],
    ],
    wentWell: "de foutmelding zelf gelezen en opgelost",
    libraryTitle: "Bibliotheek",
    library: {
      diagram: "Een uitlening hoort bij één lid en één boek, omdat je anders niet weet wie het boek heeft.",
      members: "De lijst met uitleningen staat bij het lid, zodat ik niet door alle boeken hoef te zoeken.",
      lending: "Ik gooi een eigen exception, omdat een lege return niet laat zien dat het boek al uitgeleend is.",
      fine: "Ik test op 21 en op 22 dagen, omdat de boete precies na dag 21 begint.",
      kinds: "Elk soort lid rekent zelf zijn boete uit, zodat ik geen if per soort nodig heb.",
      paying: "Het saldo heeft een private set, omdat het alleen door een betaling mag veranderen.",
    },
  },
  en: {
    course: "Object-Oriented Design (C#)",
    notes: { down: "stuck on void methods", up: "5/6 solved", micro: "created", review: "reviews start", placement: "placement: highest rung 2 at the first task", auto: "automatic: 0 of 3 solved (0%), last 2 not" },
    micro: { "cs.basis.lussen": "loop bounds", "ood.klassen.veld-vs-lokaal": "field vs local variable", "ood.overerving.base-ctor": "base class constructor" },
    explanations: [
      "The test failed because my loop started at 1, so I skipped the first element. Now it starts at 0.",
      "It works now because the property has a private set, so only the class itself can change the value.",
      "I had to call base(name), otherwise the base class got no name and it stayed empty in the test.",
      "The list was a local variable in the method first, so it was empty again after every call.",
      "I now throw an ArgumentException when the price is negative, so an invalid object cannot exist.",
      "I use a Dictionary because I want to look things up by code instead of walking the whole list.",
    ],
    rejections: ["too short (7 words, at least 12 outside code)", "no why (use e.g. 'because', 'so that', 'otherwise', 'instead of')"],
    corrections: ["there was more help in the chat than logged", "got a hint from a classmate"],
    voidReason: "repair of my own regression, not a new task",
    override: "tooling: reinstalling the SDK",
    sessions: [
      ["finish exercises 01 and 02", "2", "loops work now, also with a while", "the difference between return and Console.WriteLine", "3", "practise strings", "before 2 → solved with rung ≤1 → underestimated"],
      ["classes with properties (05, 06)", "3", "using a private set for fields that must not change from outside", "why my field was always empty", "3", "constructors", "before 3 → rung 2 twice → right"],
      ["inheritance (own exercise)", "4", "calling base() in the constructor", "abstract versus virtual", "3", "another inheritance exercise", "before 4 → needed rung 3 → overestimated"],
      ["books and members", "3", "keeping a list of objects in a class", "who should create the list", "4", "aggregation", "before 3 → solved independently → underestimated"],
      ["testing the fine", "2", "testing boundaries: just below, on and just above", "TestCase with several values", "3", "kinds of members", "before 2 → rung 1 → underestimated"],
      ["paying", "3", "protecting a balance, so only a payment changes it", "whether the check belongs in the setter or in the method", "4", "go through the assignment", "before 3 → one hint → right"],
    ],
    wentWell: "read the error message and fixed it myself",
    libraryTitle: "Library",
    library: {
      diagram: "A loan belongs to one member and one book, because otherwise you do not know who has the book.",
      members: "The list of loans is kept by the member, so that I do not have to search all the books.",
      lending: "I throw my own exception, because an empty return does not show that the book is already lent.",
      fine: "I test on 21 and on 22 days, because the fine starts right after day 21.",
      kinds: "Every kind of member calculates its own fine, so that I do not need an if per kind.",
      paying: "The balance has a private set, because only a payment may change it.",
    },
  },
};

function rng(seed) { // mulberry32
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}
const day = (offset) => { const d = new Date(`${ANCHOR}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
const tidAt = (row, k) => `demo${String(row + 1).padStart(2, "0")}${k + 1}`;
// The days of the diary sessions, in the order of TEXT.sessions.
const SESSION_DAYS = [-34, -30, -26, -20, -13, -6];
const at = (offset, hh, mm = 0) => `${day(offset)}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00.000Z`;

// The story: five weeks, first exercises, then a graded assignment (a library) and a backlog item at work. A row is
// [day, skill, work, part, tasks]; a task is [rung, name, explanation (index) and extras]. The levels below follow from it.
const EX = "exercises", LIB = "graded:bibliotheek", PBI = "pbi:webwinkel/4127";
const PLAN = [
  [-34, "cs.basis", EX, null, [[2, "Laatste drie getallen", "Last three numbers", { corrected: 3 }], [1, "Even getallen", "Even numbers"]]],
  [-33, "cs.basis.lussen", EX, null, [[1, "Som van een reeks", "Sum of a series"], [0, "Tafel van zeven", "Times table of seven"]]],
  [-32, "ood.klassen-properties", EX, null, [[3, "Boek met titel en schrijver", "Book with title and author"], [1, "Rechthoek met omtrek", "Rectangle with perimeter"]]],
  [-31, "ood.klassen.veld-vs-lokaal", EX, null, [[2, "Teller onthoudt zijn stand", "Counter keeps its value"], [1, "Thermostaat", "Thermostat"]]],
  [-30, "ood.klassen-properties", EX, null, [[1, "Bankrekening", "Bank account"], [0, "Student met cijfers", "Student with grades"], [0, "Kaartje met prijs", "Ticket with a price"]]],
  [-29, "cs.basis", EX, null, [[0, "Woorden omkeren", "Reverse words"], [0, "Hoogste cijfer", "Highest grade"], [1, "Gemiddelde", "Average"]]],
  [-28, "ood.klassen-properties", EX, null, [[0, "Winkelmand", "Shopping basket"], [0, "Temperatuur instellen", "Set a temperature"]]],
  [-27, "cs.basis", EX, null, [[0, "Woorden tellen", "Count words"], [0, "Kwadraten", "Squares"]]],
  [-26, "ood.overerving", EX, null, [[3, "Dieren en geluiden", "Animals and sounds"], [2, "Voertuigen", "Vehicles"]]],
  [-25, "ood.overerving.base-ctor", EX, null, [[3, "Werknemer met naam", "Employee with a name"], [5, "Vormen met kleur", "Shapes with a colour"]]],
  [-24, "ood.associaties", EX, null, [[2, "Docent met studenten", "Teacher with students"], [0, "Passagier op een vlucht", "Passenger on a flight"]]],
  [-22, "uml.klassendiagram", LIB, 0, [[1, "Klassendiagram: boek en lid", "Class diagram: book and member", { say: "diagram" }], [0, "Klassendiagram: uitlening", "Class diagram: loan", { say: "diagram" }]]],
  [-21, "ood.klassen-properties", LIB, 1, [[0, "Boek met status", "Book with a status", { say: "members" }]]],
  [-20, "ood.associaties", LIB, 1, [[0, "Lid leent een boek", "Member borrows a book", { say: "members" }], [1, "Uitleningen van een lid", "Loans of a member", { say: "members" }]]],
  [-18, "ood.exceptions", LIB, 2, [[3, "Uitgeleend boek weigeren", "Refuse a book that is lent", { say: "lending" }], [1, "Te veel uitleningen", "Too many loans", { say: "lending" }]]],
  [-17, "test.unit-tests", LIB, 2, [[2, "Test: boek uitlenen", "Test: lend a book", { say: "lending" }], [1, "Test: boek terugbrengen", "Test: return a book", { say: "lending" }], [0, "Test: uitgeleend boek", "Test: book that is lent", { say: "lending" }]]],
  [-14, "cs.basis", LIB, 3, [[0, "Dagen te laat", "Days late", { say: "fine" }]]],
  [-13, "test.unit-tests", LIB, 3, [[1, "Test: op tijd terug", "Test: back in time", { say: "fine" }], [0, "Test: één dag te laat", "Test: one day late", { say: "fine" }]]],
  [-10, "ood.overerving", LIB, 5, [[2, "Studentlid leent langer", "Student member borrows longer", { say: "kinds" }], [1, "Medewerker zonder boete", "Staff without a fine", { say: "kinds" }]]],
  [-7, "test.unit-tests", LIB, 5, [[0, "Test: studentlid", "Test: student member", { say: "kinds" }], [0, "Test: medewerker", "Test: staff", { say: "kinds", uses: "ood.overerving" }]]],
  [-6, "ood.encapsulatie", LIB, 6, [[1, "Saldo verandert alleen door betalen", "The balance only changes by paying", { say: "paying" }], [0, "Geen negatieve boete", "No negative fine", { say: "paying" }]]],
  [-3, "ood.exceptions", PBI, 2, [[1, "Voorraad te laag", "Stock too low"]]],
  [-2, "test.unit-tests", PBI, 3, [[0, "Test: lege winkelmand", "Test: empty basket"], [0, "Test: korting", "Test: discount", { lapsed: true }]]],
  [0, "ood.associaties", PBI, 3, [[0, "Bestelling met regels", "Order with lines"]]],
  [0, "ood.exceptions", PBI, 2, [[1, "Betaling mislukt", "Payment failed", { pending: true }]]],
];
// The parts of the work: [name, skills, days (first and last) or null while it is still open].
const PARTS = {
  [LIB]: [["Klassendiagram", "Class diagram", ["uml.klassendiagram"], -22], ["Boeken en leden", "Books and members", ["ood.klassen-properties", "ood.associaties"], -20],
    ["Uitlenen en terugbrengen", "Lending and returning", ["ood.exceptions", "test.unit-tests"], -17], ["Boete berekenen", "Calculating the fine", ["cs.basis", "test.unit-tests"], -13],
    ["Ledenlijst exporteren", "Exporting the member list", ["cs.basis", "ood.klassen-properties"], -12], ["Soorten leden", "Kinds of members", ["ood.overerving", "test.unit-tests"], -7],
    ["Betalen", "Paying", ["ood.encapsulatie"], -6]],
  [PBI]: [["Filter op prijs", "Filter by price", ["cs.basis"], -4], ["Productkaart", "Product card", ["ood.klassen-properties"], -4], ["Bestellen", "Ordering", ["ood.exceptions"], null], ["Bestelregels", "Order lines", ["test.unit-tests", "ood.associaties"], null]],
};
// What Claude may build in the graded assignment: approved by a made-up teacher.
const DELEGATED = ["cs.basis", "ood.klassen-properties"];
// What Claude built, for skills on L4: [day, work, part, lines].
const BUILT = [[-12, LIB, 4, 46], [-4, PBI, 0, 28], [-4, PBI, 1, 35]];
// The moments the dashboard was updated.
const EXPORTS = [[-33, 17], [-31, 17], [-28, 18], [-24, 17], [-21, 21], [-17, 18], [-14, 21], [-12, 17], [-10, 17], [-6, 17], [-4, 17], [-2, 17]];

function makeProject(lang) {
  const X = TEXT[lang];
  const random = rng(42);
  const map = JSON.parse(fs.readFileSync(path.join(HARNESS, "maps", "ood", "skills.json"), "utf8"));
  const pick = (v) => (v && typeof v === "object" ? v[lang] ?? v.nl : v);
  const level = {
    "cs.basis": "L4", "ood.klassen-properties": "L4", "test.unit-tests": "L3", "ood.exceptions": "L1", "ood.generics-dictionary": "L0",
    "pattern.strategy": "L0", "pattern.factory": "L0", "pattern.observer": "L0", "debug.zonder-foutmelding": "L1", "ood.interfaces": "L1", "ood.aggregatie-compositie": "L1",
  };
  const skills = map.skills.map((s) => ({ ...s, title: pick(s.title), level: s.kind === "zone" ? s.level : level[s.id] ?? "L2" }));
  const find = (id) => skills.find((s) => s.id === id);
  const tasksOf = (id) => PLAN.flatMap(([, skill, , , list], i) => list.map((_, k) => ({ skill, tid: tidAt(i, k) }))).filter((x) => x.skill === id);
  // Promotions the learner confirmed after a proposal of the harness (#45: the dashboard shows how).
  const change = (offset, hh, from, to, extra) => ({ at: day(offset), atIso: at(offset, hh), from, to, ...extra });
  const up = (offset, hh, from, to) => change(offset, hh, from, to, { note: X.notes.up, by: "learner", via: "voorstel" });
  // A new skill is placed by its first task, at its explanation (S4, #44).
  const placed = (offset, id, from, to) => change(offset, 13, from, to, { atIso: at(offset, 13, 12), note: X.notes.placement, placement: true, tid: tasksOf(id)[0].tid });
  Object.assign(find("cs.basis"), { history: [up(-29, 17, "L2", "L3"), up(-14, 17, "L3", "L4")], nextReview: day(2), intervalIndex: 1 });
  Object.assign(find("ood.klassen-properties"), { history: [up(-30, 17, "L2", "L3"), up(-21, 17, "L3", "L4")], nextReview: day(5), intervalIndex: 2 });
  find("uml.klassendiagram").history = [placed(-22, "uml.klassendiagram", "L2", "L2")];
  find("ood.exceptions").history = [placed(-18, "ood.exceptions", "L2", "L1")];
  find("test.unit-tests").history = [placed(-17, "test.unit-tests", "L2", "L2"), up(-13, 17, "L2", "L3")];
  find("ood.encapsulatie").history = [placed(-6, "ood.encapsulatie", "L2", "L2")];
  const micros = [
    { id: "cs.basis.lussen", parent: "cs.basis", level: "L3", history: [{ at: day(-33), atIso: at(-33, 12), to: "L3", note: X.notes.micro }] },
    { id: "ood.klassen.veld-vs-lokaal", parent: "ood.klassen-properties", level: "L2", history: [{ at: day(-31), atIso: at(-31, 12), to: "L2", note: X.notes.micro }] },
    { id: "ood.overerving.base-ctor", parent: "ood.overerving", level: "L0", history: [{ at: day(-26), atIso: at(-26, 16), to: "L1", note: X.notes.micro }, { at: day(-25), atIso: at(-25, 16), from: "L1", to: "L0", note: X.notes.auto, auto: true }] },
  ];
  for (const m of micros) skills.splice(skills.findIndex((s) => s.id === m.parent) + 1, 0, { ...m, title: X.micro[m.id], keywords: [], placement: "done" });

  // The tasks: mostly explained, with some rejections, one correction and one voided task.
  const events = [];
  const sid = (offset) => `demo-sessie-${100 + offset}`;
  let n = 0;
  PLAN.forEach(([offset, skill, work, part, list], i) => {
    const partName = part === null ? null : PARTS[work][part][lang === "nl" ? 0 : 1];
    list.forEach(([rung, nl, en, extra = {}], k) => {
      n++;
      const tid = tidAt(i, k), base = 13 + k, session = sid(offset);
      for (let r = 1; r <= Math.min(rung, 4); r++) events.push({ at: at(offset, base - 1, r * 5), type: "hint-unlock", skill, rung: r, reason: "demo", session });
      if (random() < 0.3) events.push({ at: at(offset, base - 1, 40), type: "hint-hold", skill, rung: Math.max(1, rung), session });
      events.push({ at: at(offset, base), type: "task", tid, skill, success: rung < 5, maxRung: rung, familyRung: rung, minutes: 10 + Math.round(random() * 30), source: random() < 0.75 ? "check" : "done",
        what: lang === "nl" ? nl : en, session, work, ...(partName ? { part: partName } : {}), ...(extra.uses ? { uses: [{ skill: extra.uses, rung: 0, by: "code", level: "L2" }] } : {}) });
      if (extra.pending) return; // still waiting for an explanation
      if (extra.lapsed) { events.push({ at: at(offset, base + 2), type: "task-lapsed", tid, skill, reason: "other-exercise", session }); return; } // not explained right away (S1)
      if (random() < 0.3) events.push({ at: at(offset, base, 5), type: "explain-rejected", tid, by: random() < 0.5 ? "hook" : "claude", reasons: [X.rejections[n % 2]], session });
      events.push({ at: at(offset, base, 10), type: "task-explained", tid, skill, text: extra.say ? X.library[extra.say] : X.explanations[n % X.explanations.length], ...(extra.uses ? { skills: [extra.uses] } : {}), session });
      if (extra.corrected) events.push({ at: at(offset, base, 30), type: "task-correct", tid, skill, from: rung, maxRung: extra.corrected, reason: X.corrections[0] });
    });
  });
  // What Claude built for skills on L4 (#86, #87); in the graded assignment with the teacher's approval.
  for (const [offset, work, part, lines] of BUILT) {
    const [nl, en, ids] = PARTS[work][part], name = lang === "nl" ? nl : en;
    events.push({ at: at(offset, 14, 10 * part), type: "claude-write", file: "demo.cs", lines, part: name, work, built: true, session: sid(offset) });
    events.push({ at: at(offset, 14, 10 * part), type: "delegated", skill: ids[0], part: name, skills: ids, work, what: name, lines, files: 1, source: "af", session: sid(offset) });
  }
  events.push({ at: at(-28, 16), type: "deny", tool: "Write", session: sid(-28) }, { at: at(-24, 16), type: "deny", tool: "Bash", session: sid(-24) });
  events.push({ at: at(-24, 15), type: "regression", tests: ["A", "B"], dir: "ood-opdrachten-01/09-studenten-docenten", session: sid(-24) });
  events.push({ at: at(-24, 15, 30), type: "regression-fixed", tests: ["A", "B"], dir: "ood-opdrachten-01/09-studenten-docenten", session: sid(-24) });
  events.push({ at: at(-20, 15, 50), type: "task", tid: "demo900", skill: "ood.associaties", success: true, maxRung: 0, source: "check", what: "TestHerstel", session: sid(-20), work: LIB });
  events.push({ at: at(-20, 15, 55), type: "task-void", tid: "demo900", skill: "ood.associaties", reason: X.voidReason });
  // Help in a review after a task, and help that did not count because new work began (S3, 11 Nov).
  const paid = tasksOf("ood.encapsulatie")[0].tid;
  events.push({ at: at(-6, 14, 40), type: "review-help", skill: "ood.encapsulatie", rung: 2, reviewOf: paid, session: sid(-6) });
  events.push({ at: at(-6, 15, 10), type: "task-start", reason: "check-elsewhere", after: paid, session: sid(-6) });
  events.push({ at: at(-6, 15, 10), type: "help-dropped", skill: "ood.associaties", rung: 1, after: paid, session: sid(-6) });
  // Help about another concept during a task, and two proposals for a microskill (11 Nov, afternoon, #26, #22).
  events.push({ at: at(-7, 14, 20), type: "concept-help", skill: "ood.overerving", rung: 2, taskSkill: "test.unit-tests", taskTid: tasksOf("test.unit-tests")[5].tid, session: sid(-7) });
  events.push({ at: at(-7, 14, 50), type: "micro-offered", skill: "ood.overerving.override", parent: "ood.overerving", level: "L2", evidence: "concept", rung: 2, session: sid(-7) });
  events.push({ at: at(-7, 14, 51), type: "micro-declined", skill: "ood.overerving.override", parent: "ood.overerving", session: sid(-7) });
  events.push({ at: at(-3, 15, 30), type: "micro-offered", skill: "ood.exceptions.eigen-type", parent: "ood.exceptions", level: "L1", evidence: "task", rung: 2, session: sid(-3) });
  events.push({ at: at(-13, 12), type: "override", skill: "test.unit-tests", minutes: 20, reason: X.override });
  events.push({ at: at(-13, 12, 5), type: "override-used", skill: "test.unit-tests", session: sid(-13) });
  // L4 reviews as the outcome of the next task in real work (S2), and one automatic demotion (S3).
  events.push({ at: at(-13, 10), type: "review", skill: "ood.klassen-properties", result: "pass", nextReview: day(5), auto: true });
  events.push({ at: at(-5, 10), type: "review", skill: "cs.basis", result: "shaky", nextReview: day(2), auto: true });
  events.push({ at: at(-25, 16), type: "level", skill: "ood.overerving.base-ctor", from: "L1", to: "L0", auto: true, by: "harnas", reason: X.notes.auto });
  for (const s of skills) for (const h of (s.history ?? []).filter((x) => x.placement)) events.push({ at: h.atIso, type: "placement", skill: s.id, rung: 2, from: h.from, to: h.to, tid: h.tid });
  events.sort((a, b) => a.at.localeCompare(b.at));

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "leerharnas-demo-"));
  const learn = path.join(root, ".learning");
  fs.mkdirSync(path.join(learn, "state"), { recursive: true });
  fs.mkdirSync(path.join(learn, "diary"), { recursive: true });
  const graded = { paths: ["/demo/bibliotheek"], aiLevel: 1 };
  fs.writeFileSync(path.join(learn, "skills.json"), JSON.stringify({ settings: { ...map.settings, course: X.course, language: lang, examDate: "2027-01-20", graded }, skills }, null, 2));
  fs.writeFileSync(path.join(learn, "state", "events.jsonl"), events.map((e) => JSON.stringify(e)).join("\n") + "\n");
  const items = Object.entries(PARTS).map(([key, list]) => ({ key, kind: key.split(":")[0], title: key === LIB ? X.libraryTitle : "4127", ref: null,
    parts: list.map(([nl, en, ids, done]) => ({ name: lang === "nl" ? nl : en, skills: ids, files: [], state: done === null ? "open" : "done", doneAt: done === null ? null : Date.parse(at(done, 16)) })) }));
  fs.writeFileSync(path.join(learn, "state", "work.json"), JSON.stringify({ items, current: {}, asked: {} }, null, 2));
  X.sessions.forEach(([planText, before, learned, confusing, after, next, calib], i) => {
    const d = SESSION_DAYS[i];
    const heading = lang === "nl"
      ? `## Sessie 1 · 13:00–14:30 · ${PLAN.find((p) => p[0] === d)?.[1] ?? "cs.basis"}\n<!-- sessie: ${sid(d)} -->\n\n**Plan (student):** ${planText} · zelfvertrouwen vooraf: ${before}\n\n**Wat ging goed (zelfstandig):**\n- ${X.wentWell}\n\n**Reflectie (eigen woorden):**\n1. *Geleerd:* ${learned}\n2. *Verwarrend / anders:* ${confusing}\n3. *Zelfvertrouwen nu:* ${after} · *Volgende stap:* ${next}\n\n**Kalibratie:** ${calib}\n`
      : `## Session 1 · 13:00–14:30 · ${PLAN.find((p) => p[0] === d)?.[1] ?? "cs.basis"}\n<!-- session: ${sid(d)} -->\n\n**Plan (learner):** ${planText} · confidence before: ${before}\n\n**What went well (independently):**\n- ${X.wentWell}\n\n**Reflection (own words):**\n1. *Learned:* ${learned}\n2. *Confusing / different:* ${confusing}\n3. *Confidence now:* ${after} · *Next step:* ${next}\n\n**Calibration:** ${calib}\n`;
    fs.writeFileSync(path.join(learn, "diary", `${day(d)}.md`), `# ${day(d)}\n\n${heading}`);
  });
  return root;
}

const target = process.argv.includes("--lang") ? [process.argv[process.argv.indexOf("--lang") + 1]] : null;
if (target) {
  // Child process: one language per process, because export.mjs loads lib.mjs for one data folder.
  const lang = target[0];
  const root = makeProject(lang);
  try {
    const { build } = await import("./export.mjs");
    const { out } = await build(root);
    out.generatedAt = ANCHOR;
    // Deterministic: a fixed export moment, and no translation table (each language has its own file).
    out.exportedAt = `${ANCHOR}T16:00:00.000Z`;
    // The approvals are of that moment too: a review that falls due later would take one away.
    for (const w of out.works) if (w.kind === "graded") w.delegated = DELEGATED;
    out.exports = [...EXPORTS.map(([d, hh]) => ({ at: at(d, hh), diary: SESSION_DAYS.filter((x) => x <= d).length })), { at: out.exportedAt, diary: SESSION_DAYS.length }];
    delete out.translations;
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUT_DIR, `demo.${lang}.json`), JSON.stringify(out, null, 2) + "\n");
    console.log(`demo.${lang}.json: ${out.skills.length} vaardigheden, ${out.tasks.length} taken, ${out.diary.length} dagboeksessies`);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
} else {
  for (const lang of ["nl", "en"]) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--lang", lang], { stdio: "inherit" });
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
}
