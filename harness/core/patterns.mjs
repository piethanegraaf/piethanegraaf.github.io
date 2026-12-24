// Recognition patterns for prompts and explanations. Dutch and English are ALWAYS both active,
// whatever settings.language says: learners mix languages, and a setting must never hide a signal.
// To support another language, add its alternatives here (and a test in test/patterns.test.mjs).
const any = (...alternatives) => new RegExp(alternatives.map((a) => `(?:${a})`).join("|"), "i");

// Asking for help.
export const HINT = any(
  String.raw`\b(hint|tip|help|hulp|vast|loop vast|zit vast|snap (het |er )?niets?|begrijp (het )?niet|weet niet hoe|hoe \w+ ik|wat doe ik fout|waarom werkt|werkt (nog )?niet|kom niet verder)\b`,
  String.raw`\b(stuck|i'?m stuck|doesn'?t work|how do i|i don'?t (get|understand)|no idea how|what am i doing wrong|why (does|doesn'?t|isn'?t) (it|this|my)|not working|can'?t figure( it)? out|confused)\b`,
);

// Asking for the solution itself.
export const SOLUTION = any(
  String.raw`\b(oplossing|uitwerking|voorzeggen|schrijf (het|de code|het maar)|geef (me |mij )?(de |het )?(code|antwoord))\b`,
  String.raw`\b(just (write|give)|solution|write it for me|give me the (code|answer)|show me the (code|answer|solution)|write the code|do it for me)\b`,
);

// Solved, strong: always about tests.
export const SOLVED_STRONG = any(
  String.raw`\b(tests? (zijn |is )?groen|alle tests? (slagen|geslaagd|groen)|test(s)? (slaagt|slagen) nu)\b`,
  String.raw`\b(all (the )?tests (pass|passed|are green|are passing)|tests? (are |is )?(green|passing)( now)?|the tests? pass(es)? now)\b`,
);

// Solved, weak: only counts with code or test context.
export const SOLVED_WEAK = any(
  String.raw`\b(gelukt|het werkt|werkt nu|opgelost)\b`,
  String.raw`\b(it works|solved|works now|it'?s working|got it working|fixed it)\b`,
);

export const CODE_CONTEXT = any(
  String.raw`\b(test|tests|methode|klasse|code|opdracht|functie|compileert|build|bouwt)\b`,
  String.raw`\b(method|class|function|exercise|assignment|compiles)\b`,
);

export const NOT_SOLVED = any(
  String.raw`\b(niet gelukt|werkt (nog )?niet|niet opgelost)\b`,
  String.raw`\b(not work|doesn'?t work|still (fails|failing|broken)|not (solved|fixed|working))\b`,
);

// The learner wants to stop (at the start of the message).
export const END = any(
  String.raw`^\s*(klaar( voor vandaag)?|ik (ben )?klaar|ik stop|stoppen|stop voor vandaag|einde sessie|tot (morgen|later)|doei)\b`,
  String.raw`^\s*(done for today|i'?m done|that'?s (it|all) for today|i'?m (finished|stopping)|stop for today|end (of )?(the )?session|see you( tomorrow| later)?|bye)\b`,
);

// The learner wants to stop, said in other words (review of 13 Nov, night, #58): "ik wil stoppen", "laten we
// afronden", "I want to finish this session". The phrase must END the message (only "voor vandaag", "voor nu",
// "hiermee", "ermee" or "(met) deze sessie" may follow), and the message is short (isEnd): "ik wil stoppen met
// de lus als x > 5" or "hoe laat ik de loop stoppen" are not a stop request.
const END_PHRASE = any(
  String.raw`\b(ik wil|ik ga|ik zou (graag )?willen|laten we|we gaan|wil)\s+(nu\s+|maar\s+|even\s+|graag\s+)?(stoppen|afsluiten|afronden|ophouden|eindigen)(\s+(voor vandaag|voor nu|hiermee|ermee|(met\s+)?(deze|de)\s+sessie))?`,
  String.raw`\b(de|deze)\s+sessie\s+(afsluiten|afronden|beëindigen|stoppen)`,
  String.raw`\b(i want to|i'?d like to|let'?s|i'?m going to|i will|i'?ll|we can)\s+(stop|finish|wrap up|end|call it a day|close)(\s+(for today|for now|here|this session|the session))?`,
  String.raw`\b(finish|end|close|wrap up)\s+(this|the)\s+session`,
);
const END_TAIL = new RegExp(`(?:${END_PHRASE.source})[\\s.!]*$`, "i");
export function isEnd(text) {
  const s = String(text ?? "").trim();
  if (END.test(s)) return true;
  return s.split(/\s+/).length <= 12 && END_TAIL.test(s);
}

// The learner reports a finished part of work without a test (review of 13 Nov, night, #57): a message that
// starts with "af: <what>" (or "done: <what>"). It is the learner's own key, like `skill.mjs done`.
export const DONE_PREFIX = /^\s*(?:af|done)\s*:\s*(\S[\s\S]{0,199})/i;

// The learner's confidence (1-5) as an answer to Claude's question (#56): a bare number ("3", "3/5", "een 4"),
// or a number with "zelfvertrouwen", "zeker", "confidence", "/5", "van de 5" or "out of 5".
// The words are matched loosely (#70): "i am convidence level 4" (a typo) was not logged. Any word that starts
// with "conf"/"conv", "zeker" or "vertrouw", and "level"/"niveau", count; a bare "opdracht 3" still does not.
const CONF_WORD = String.raw`(?:zelfvertrouwen|vertrouw\w*|zeker\w*|con[fv]\w*|level|niveau)`;
export function confidenceOf(text) {
  const s = String(text ?? "").trim().toLowerCase();
  let m = s.match(/^(?:een|a|zo'?n|about|ongeveer|rond)?\s*([1-5])(?:\s*(?:\/|van de|uit|out of|op)\s*5)?\s*[.!]*$/);
  if (m) return Number(m[1]);
  m = s.match(/\b([1-5])\s*(?:\/|van de|out of|op)\s*5\b/) ?? s.match(new RegExp(String.raw`\b${CONF_WORD}\b[^0-9]{0,20}\b([1-5])\b`))
    ?? s.match(new RegExp(String.raw`\b([1-5])\b[^0-9]{0,12}\b${CONF_WORD}\b`));
  return m ? Number(m[1]) : null;
}
// Claude asked for the confidence: "(1–5)" or "(1-5)" in its answer.
export const ASKS_CONFIDENCE = /\(\s*1\s*[–-]\s*5\s*\)/;

// The learner takes the stop request back.
export const RESUME = any(
  String.raw`\b(toch niet|ga (toch )?door|nog niet klaar)\b`,
  String.raw`\b(never ?mind|not done yet|keep going|let'?s continue|actually,? no)\b`,
);

// A visible attempt in the message: code, an error, a test outcome or a hypothesis.
export const ATTEMPT = any(
  String.raw`\x60\x60\x60|\bCS\d{4}\b|exception|\berror\b|\bassert|expected|but was|\bfailed\b`,
  String.raw`foutmelding|geprobeerd|ik denk|volgens mij|hypothese|test(en)? (faalt|falen|rood)`,
  String.raw`\bi tried\b|\bi think\b|my guess|maybe it'?s|hypothesis|\bi changed\b|stack ?trace|tests? (fail|fails|failing|is red|are red)`,
);

// New skill, placement open (setup review S4): only these signals raise a rung, never the clock.
// The learner says they are stuck.
export const STUCK = any(
  String.raw`\b(zit vast|loop vast|ik weet niet hoe|weet niet hoe ik|kom niet verder|snap (het |er )?niets?|ik snap het niet)\b`,
  String.raw`\b(i'?m stuck|i am stuck|no idea how|can'?t figure( it)? out|i don'?t know how|i'?m lost)\b`,
);
// The learner admits not knowing the concept (e.g. "weet ik niet" to a Socratic question).
export const DONT_KNOW = any(
  String.raw`\b(weet ik niet|geen idee|ken ik niet|nooit van gehoord|wat (is|betekent) (een |dat |dit )?\w+\s*\?)`,
  String.raw`\b(i don'?t know|no idea|never heard of|what (is|does) (a |an |that |this )?\w+( mean)?\s*\?)`,
);
// The learner asks for more explanation (allowed straight to a higher rung, after an own attempt).
export const MORE_EXPLANATION = any(
  String.raw`\b(meer uitleg|leg (het |dit |dat )?(eens |maar )?uit|uitleg (graag|aub|alsjeblieft)|kun je (het |dit )?uitleggen)\b`,
  String.raw`\b(explain (it|this|that)( to me)?|more explanation|can you explain|explain more|more detail)\b`,
);
// A comparable signature of an error or test outcome: compiler codes, exception types, Expected/But was.
export function errorSignature(text) {
  const s = String(text ?? "");
  const parts = new Set([...s.matchAll(/\bCS\d{4}\b/g)].map((m) => m[0]));
  for (const m of s.matchAll(/\b(\w+Exception)\b/g)) parts.add(m[1]);
  const eb = s.match(/Expected:?\s*([^\s,;]+)[\s\S]{0,80}?But was:?\s*([^\s,;]+)/i);
  if (eb) parts.add(`${eb[1]}≠${eb[2]}`);
  return parts.size ? [...parts].sort().join("|") : null;
}

// A question about whether something works ("is it solved?" is not "it is solved").
export const CHECKING = any(
  String.raw`\b(of het werkt|kijken of|checken of|testen of)\b`,
  String.raw`\b(whether it works|check (if|whether)|see if|test (if|whether))\b`,
);

// A "why" in an explanation. A conditional with its consequence also reasons about why: "als er een
// set zou zijn, dan zou het BSN kunnen veranderen" (setup review of 12 Nov, #38). Within one sentence.
export const CAUSAL = any(
  String.raw`\b(omdat|want|doordat|zodat|daardoor|waardoor|daarom|dus|anders|in plaats van)\b`,
  String.raw`\b(because|since|so that|otherwise|instead of|therefore|which means|that'?s why|due to|as a result|hence)\b`,
  String.raw`\b(als|wanneer|zodra)\b[^.!?\n]{2,160}?\b(dan|zou|zouden)\b`,
  String.raw`\b(if|when)\b[^.!?\n]{2,160}?\b(then|would)\b`,
);

// The learner's answer to a promotion proposal (setup review §9.6). Only the learner's own prompt
// counts, and only at its start: "ja, doorzetten" (optionally with the skill id) confirms. A bare
// "nee" or "later" declines, but prompt-gate only listens for that right after a proposal.
const PROMOTE_YES = any(
  String.raw`^\s*(ja|jep|jup|yep),?\s*(doorzetten|zet\s+(het\s+|maar\s+)?door)\b`,
  String.raw`^\s*(yes|yep|yeah),?\s*(promote|go up)\b`,
);
const PROMOTE_NO = any(
  String.raw`^\s*(nee|later|nee,?\s+later|nee,?\s+niet\s+doorzetten|niet\s+doorzetten|nog\s+niet)[\s.!]*$`,
  String.raw`^\s*(no|not now|no,?\s+later|not yet|don'?t promote)[\s.!]*$`,
);
const SKILL_ID = /#?\b([a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+)\b/i;
// A doubt, a condition or a "not" behind the yes: "ja, doorzetten lijkt me nog te vroeg" (review of 24 Dec). Then it is no
// yes ("unclear") and the harness asks again. "Ja, doorzetten maar" and "ja, doorzetten en verder met 09" are.
const DOUBT = any(
  String.raw`\b(niet|nog|geen|niets|behalve|liever|eerst|later|straks|morgen|vroeg|wacht|twijfel\w*|misschien|lijkt|denk|alleen|pas|tenzij|als|mits|toch|bijna)\b|\bmaar\s+[a-z]`,
  String.raw`\b(not|yet|but|except|rather|first|later|tomorrow|early|wait|maybe|perhaps|think|only|unless|if|almost|however)\b|n't\b`,
);
// Without the id of the skill: "cs.basis.if-else" and "linq.first-or-default" have such a word in it.
const yesOrDoubt = (s, re) => { const m = s.match(re); return !m ? null : DOUBT.test(s.slice(m.index + m[0].length).replace(SKILL_ID, " ")) ? "unclear" : "yes"; };
export function promotionAnswer(text) {
  const s = String(text ?? "");
  const yes = yesOrDoubt(s, PROMOTE_YES);
  if (yes) return { answer: yes, id: s.match(SKILL_ID)?.[1]?.toLowerCase() ?? null };
  if (PROMOTE_NO.test(s)) return { answer: "no", id: null };
  return null;
}

// The learner's answer to a proposal for a microskill (setup review of 11 Nov, afternoon, #22): "ja,
// toevoegen" (optionally with the id) adds it; a bare "nee" right after the proposal declines it.
const MICRO_YES = any(
  String.raw`^\s*ja,?\s+(toevoegen|voeg\s+(hem\s+|het\s+|maar\s+)?toe)\b`,
  String.raw`^\s*yes,?\s+add\b`,
);
export function microAnswer(text) {
  const s = String(text ?? "");
  const yes = yesOrDoubt(s, MICRO_YES);
  if (yes) return { answer: yes, id: s.match(SKILL_ID)?.[1]?.toLowerCase() ?? null };
  if (PROMOTE_NO.test(s)) return { answer: "no", id: null };
  return null;
}

// The learner's answer to the catch-up diary offer that the harness shows itself (review of 17 Nov, #77): "ja, inhalen"
// or "yes, catch up"; a bare "ja"/"yes" only counts as the very first message of the session (prompt-gate decides).
const CATCHUP_YES = any(
  String.raw`^\s*ja,?\s+(inhalen|haal\s+(het\s+|maar\s+)?in)\b`,
  String.raw`^\s*yes,?\s+catch\s*(it\s+)?up\b`,
);
const BARE_YES = /^\s*(ja|yes|ok[eé]?|graag|sure)[\s.!]*$/i;
// "ja", "klopt" or "that's right" as the answer to a question of the harness, without a "not" or a doubt behind it.
const AGREES = any(String.raw`^\s*((ja|jep|jup),?\s*)?((dat|dit|het)\s+)?klopt\b`, String.raw`^\s*((yes|yep|yeah),?\s*)?(that'?s\s+)?(correct|right)\b`);
export const agrees = (text) => BARE_YES.test(String(text ?? "")) || yesOrDoubt(String(text ?? ""), AGREES) === "yes";
export function catchUpAnswer(text, { first = false } = {}) {
  const s = String(text ?? "");
  if (CATCHUP_YES.test(s) || (first && BARE_YES.test(s))) return { answer: "yes" };
  if (PROMOTE_NO.test(s)) return { answer: "no" };
  return null;
}

// Markers Claude puts in an answer. Both languages are accepted.
// [trede N] for help given. With a concept id, [trede N #id], the help was about that concept (setup
// review of 11 Nov, afternoon, #26): the task keeps the rung, and help about a concept of another
// family is also logged for that concept. The same shape as the review marker below.
export const RUNG_MARK = /\[(?:trede|rung) ([1-5])(?:\s+#([\w.-]+))?\]/gi;
// The same mark with 0 (#68): only to take back an unlocked rung that Claude did not give.
export const GIVEN_MARK = /\[(?:trede|rung) ([0-5])(?:\s+#([\w.-]+))?\]/gi;
// A rung written in the text instead of as a marker: "een vraag (trede 1):" (GLM in opencode 2, real session of 18 Nov).
// Only the exact form in round brackets, so a sentence like "geef de trede aan jezelf" never counts. The Stop hook uses it
// only when the answer has no [trede N] at all, and skips a recap of help that was already logged (PROSE_RUNG_RECAP).
export const PROSE_RUNG_MARK = /\((?:trede|rung) ([1-5])\)/gi;
// The words just before such a mark that make it a recap ("gelukt met hulp tot (trede 2)") rather than new help.
export const PROSE_RUNG_RECAP = /\b(?:hulp\s+tot|help\s+up\s+to|hoogste|highest|gelukt|lukte|solved|succeeded|eerlijk|honest(?:ly)?)\b[^.!?\n]{0,30}$/i;
// A proposal for a microskill that Claude asks the harness to show (#22):
// [micro-voorstel <id> "titel" "trefwoord1, trefwoord2"]. The hook checks the body (parseMicroMark).
export const MICRO_MARK = /\[(?:micro-voorstel|micro-proposal)\b([^\]]*)\]/gi;
export function parseMicroMark(body) {
  const m = String(body ?? "").match(/^\s+#?([a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+)\s+"([^"]*)"\s+"([^"]*)"\s*$/i);
  if (!m) return null;
  return { id: m[1].toLowerCase(), title: m[2].trim(), keywords: m[3].split(",").map((k) => k.trim().toLowerCase()).filter(Boolean) };
}
// Help during an optional review after a task (setup review of 11 Nov, S3): [review-trede N #id].
// The concept id is required. The pattern also matches a marker without an id, so the Stop hook can
// count that one as an ordinary [trede N] (the cautious side) instead of dropping it.
export const REVIEW_RUNG_MARK = /\[(?:review-trede|review-rung) ([1-5])(?:\s+#([\w.-]+))?\]/gi;
// With skill ids after the task id, the explanation also covered those skills of the task (review of 24 Dec, #84):
// [uitleg-ok <tid> #cs.basis.datum-tijd]. The Stop hook only counts an id it saw in that task itself.
export const EXPLAIN_MARK = /\[(?:uitleg|explain)-(ok|nee|no) ([a-z0-9]+)((?:\s+#[\w.-]+)*)\s*\]/gi;
export const idsIn = (text) => [...String(text ?? "").matchAll(/#([\w.-]+)/g)].map((m) => m[1].toLowerCase().replace(/\.+$/, ""));
// Help from the gray zone of graded work in the chat (24 Dec 2026): [grijs hand.translate], [gray order.outline]. The
// id of a rule under Organise or Manual work, with or without "graded."; the Stop hook gives it a row in the AI-use log.
export const GRAY_MARK = /\[(?:grijs|gray|grey)\s+(?:graded\.)?((?:order|hand)\.[a-z][a-z-]{1,40})\]/gi;
// The transfer task of /mastery-check (§9.4): start, passed or not passed, with the skill id.
export const TRANSFER_MARK = /\[transfer-(start|ok|nee|no) ([a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*)\]/gi;
// A check question at the end of a session (review of 13 Nov, night, #58b): [controlevraag <id> goed|half|open]
// or [check-question <id> right|half|open]. The id is a skill id; the hook logs the result as an event.
export const CHECK_MARK = /\[(?:controlevraag|check-question)\s+#?([a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+)\s+(goed|right|half|open)\]/gi;
// The learner's own words for the last column of the AI-use log (#59): [logboek "<text>"] or [log "<text>"],
// optionally with the first 8 characters of a session id: [logboek abcdef12 "<text>"]. The hook only takes the
// text when it is, word for word, part of what the learner typed since Claude asked for it.
export const LOG_MARK = /\[(?:logboek|log)(?:\s+([0-9a-f]{8}))?\s+"([^"\]]{1,800})"\]/gi;
// The diary marker <!-- sessie: <id> --> (or <!-- session: <id> -->).
export const sessionMarker = (sid) => new RegExp(`(?:sessie|session):\\s*${String(sid).replace(/[^\w-]/g, "")}(?![\\w-])`, "i");

// ---- The work the learner is doing (review of 24 Dec, #86) ----
// The learner says what the work is: "werk: 4127 Reservering annuleren", "werk: docs/ontwerp.md", "werk: <title>", or
// "werk: klaar" to close it. Only at the start of the learner's own message.
export const WORK_PREFIX = /^\s*(?:werk|work)\s*:\s*(\S[\s\S]{0,199})/i;
export const WORK_CLOSED = /^(?:klaar|af|afgerond|gereed|done|finished|closed)[\s.!]*$/i;
// A part of that work, which Claude puts in its answer and the harness shows to the learner:
// [onderdeel "naam" #id #id "glob, glob"] or [part "name" #id "globs"]; [onderdeel "naam" vervalt] drops it.
export const PART_MARK = /\[(?:onderdeel|part)\s+"([^"\]\r\n]{1,120})"([^\]\r\n]*)\]/gi;
export function parsePartMark(name, body) {
  const files = (String(body ?? "").match(/"([^"]*)"/) ?? [])[1] ?? "";
  const rest = String(body ?? "").replace(/"[^"]*"/g, " ");
  return { name: String(name).replace(/\s+/g, " ").trim(), ids: [...new Set(idsIn(rest))], drop: /(^|\s)(vervalt|dropped)(\s|$)/i.test(rest),
    files: globsIn(files) };
}
// "src/{User,Staff}.cs" is two files: a choice between braces is written out, and the comma in it separates no files. A
// project with every class in one folder needs it. A list that is too long comes back one longer than the limit, so the
// caller can refuse it; `steps` keeps "{,}{,}{,}..." from running on.
export const MAX_GLOBS = 40;
export function globsIn(text) {
  const parts = [""], out = [];
  let depth = 0, steps = 2000;
  for (const c of String(text ?? "").replace(/\\/g, "/")) {
    if (c === "{") depth++;
    if (c === "}") depth = Math.max(0, depth - 1);
    if (c === "," && !depth) parts.push(""); else parts[parts.length - 1] += c;
  }
  const add = (g) => {
    if (out.length > MAX_GLOBS || steps-- <= 0) return;
    const m = g.match(/\{([^{}]*)\}/);
    if (!m) { if (g.trim()) out.push(g.trim()); return; }
    for (const x of m[1].split(",")) add(g.slice(0, m.index) + x.trim() + g.slice(m.index + m[0].length));
  };
  parts.forEach(add);
  return out.length > MAX_GLOBS || steps < 0 ? Array(MAX_GLOBS + 1).fill(out[0] ?? "") : [...new Set(out)];
}
// The learner's answer to the parts the harness showed. It opens files for Claude, so a yes is a message that says nothing
// else: "ja, klopt" or "yes, correct" (review of 24 Dec: "ja klopt, behalve Gebruikers" confirmed everything). A yes with
// something added, or a bare "ja", is "unclear"; a yes later than the next message is "again". Then the harness asks.
const PLAN_YES = any(
  String.raw`^\s*((ja|jep|jup|yep|ok[eé]?),?\s*)*((dat|dit|het|zo|alles|allemaal)\s+)?klopt(\s+(ja|zo|helemaal|allemaal|precies|hoor))?(\W+(dank\s?je(\s?wel)?|bedankt|top|prima|mooi|super|perfect))?[^a-z0-9?]*$`,
  String.raw`^\s*((yes|yep|yeah|ok(ay)?),?\s*)*((that|this|it)('?s|\s+is)\s+)?(all\s+)?(correct|right)(\W+(yes|thanks|thank\s+you|great|perfect))?[^a-z0-9?]*$`,
);
const PLAN_LIKE = any(String.raw`^\s*((ja|jep|jup)\b[^?]{0,40}\bklopt\b|(dat\s+)?klopt\s*([,.!]|(maar|behalve|bijna|niet)\b))`, String.raw`^\s*((yes|yep|yeah)\b[^?]{0,40}|that'?s\s+)\b(right|correct)\b`);
export function planAnswer(text, { fresh = false } = {}) {
  const s = String(text ?? "");
  if (PLAN_YES.test(s)) return { answer: fresh ? "yes" : "again" };
  if (PLAN_LIKE.test(s) || (fresh && BARE_YES.test(s))) return { answer: "unclear" };
  if (fresh && PROMOTE_NO.test(s)) return { answer: "no" };
  return null;
}
