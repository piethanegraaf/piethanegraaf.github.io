// The rule catalog of the settings page, and the pure logic of the config (settings page of 23 Dec 2026).
// One source for two places: the harness (hooks, sync, install) and the settings page in the browser, which
// loads a byte copy as site-src/settings/ruleset.js (test/settings-config.test.mjs keeps the two identical).
// So: no imports, no Node APIs, no network, no eval.
//
// A rule is on or off per MODE:
//   L0 .. L4   the level of the skill (the effective level: a due L4 review counts as L3)
//   placement  a new skill whose placement is still open (it counts as L2 for the guard)
//   graded     graded work (settings.graded): in a graded session this column counts for every rule
// A session rule (scope "session") has the modes practice and graded.
//
// The config file (the learner's private repo, written by the settings page; validated by validateConfig):
//   { "schemaVersion": 1, "rules": { "<rule id>": { "<mode>": true|false } }, "updatedAt", "updatedBy", "history" }
// A mode the file does not name has the default of the catalog. A locked rule is always on. A rule or mode this
// version does not know is ignored with a warning (a newer settings page), never an error.

export const SCHEMA_VERSION = 1;
export const SETTINGS_PAGE = "https://piethanegraaf.github.io/settings/";
export const CONFIG_PATH = "config.json";
export const MODES = ["L0", "L1", "L2", "L3", "L4", "placement", "graded"];
export const SESSION_MODES = ["practice", "graded"];
export const ENFORCERS = ["guard", "prompt-gate", "stop-hook", "text"];

const ALL_LEVELS = ["L0", "L1", "L2", "L3", "L4", "placement"];
const PROTECTED_DEFAULT = { L0: false, L1: true, L2: true, L3: true, L4: false, placement: true };

export const MODE_LABELS = {
  nl: { L0: "L0 Voordoen", L1: "L1 Aanvullen", L2: "L2 Begeleid", L3: "L3 Zelfstandig", L4: "L4 Geautomatiseerd",
    placement: "Plaatsing open", graded: "Beoordeeld werk", practice: "Oefenen" },
  en: { L0: "L0 Demonstrate", L1: "L1 Complete", L2: "L2 Guided", L3: "L3 Independent", L4: "L4 Automated",
    placement: "Placement open", graded: "Graded work", practice: "Practice" },
};

export const ENFORCER_LABELS = {
  nl: { guard: "Guard-hook (vóór elke tool)", "prompt-gate": "Prompt-hook (bij elk bericht)", "stop-hook": "Stop-hook (na elk antwoord)",
    text: "Instructie aan Claude (leerharnas.md)" },
  en: { guard: "Guard hook (before every tool)", "prompt-gate": "Prompt hook (at every message)", "stop-hook": "Stop hook (after every answer)",
    text: "Instruction to Claude (leerharnas.md)" },
};

export const GROUPS = [
  { id: "guard", title: { nl: "Guard", en: "Guard" } },
  { id: "ladder", title: { nl: "Hintladder", en: "Hint ladder" } },
  { id: "graded", title: { nl: "Beoordeeld werk (OER art. 7.11)", en: "Graded work (exam rules art. 7.11)" } },
  // The gray zone of graded work at AI level 1 (decisions of 24 Dec 2026): three headings. Organise and Manual work
  // the learner switches on or off; Delegate also needs the teacher's approval, per skill.
  { id: "graded-order", title: { nl: "Beoordeeld werk: Ordenen", en: "Graded work: Organise" } },
  { id: "graded-hand", title: { nl: "Beoordeeld werk: Handwerk", en: "Graded work: Manual work" } },
  { id: "graded-delegate", title: { nl: "Beoordeeld werk: Uitbesteden (met de docent)", en: "Graded work: Delegate (with the teacher)" } },
  { id: "session", title: { nl: "Sessie", en: "Session" } },
  { id: "text", title: { nl: "Instructies aan Claude", en: "Instructions to Claude" } },
];

// The rules. `defaults` names every mode of `modes`. `locked`: always on, the page shows it but cannot change it.
export const RULES = [
  {
    id: "guard.write-code", group: "guard", scope: "mode", enforcedBy: "guard", modes: ALL_LEVELS, defaults: PROTECTED_DEFAULT,
    title: { nl: "De guard blokkeert het schrijven en verwijderen van code van de student",
      en: "The guard blocks writing and deleting the learner's code" },
    text: { nl: "Write, Edit en shellcommando's die codebestanden (settings.codeExtensions) van een vaardigheid in deze modus wijzigen, worden geweigerd. De student kan het met een override tijdelijk toestaan.",
      en: "Write, Edit and shell commands that change code files (settings.codeExtensions) of a skill in this mode are refused. The learner can still allow it for a while with an override." },
  },
  {
    id: "guard.build", group: "guard", scope: "mode", enforcedBy: "guard", modes: ALL_LEVELS, defaults: PROTECTED_DEFAULT,
    title: { nl: "De guard blokkeert het bouwen, uitvoeren en testen van code van de student",
      en: "The guard blocks building, running and testing the learner's code" },
    text: { nl: "Commando's uit settings.buildCommands (dotnet build, test, run …) en check.mjs worden voor een vaardigheid in deze modus geweigerd. De student draait ze zelf en deelt de uitkomst.",
      en: "Commands from settings.buildCommands (dotnet build, test, run …) and check.mjs are refused for a skill in this mode. The learner runs them and shares the outcome." },
  },
  {
    id: "guard.l1-todo", group: "guard", scope: "mode", enforcedBy: "guard", modes: ["L1"], defaults: { L1: true },
    title: { nl: "Op L1 mag een skelet met TODO(human)-gaten", en: "At L1, a skeleton with TODO(human) gaps is allowed" },
    text: { nl: "Claude mag een skelet schrijven zolang elk gat een // TODO(human) blijft en geen gat wordt gevuld of verwijderd. Uit: op L1 wordt elke schrijfactie in code van de student geweigerd, net als op L2.",
      en: "Claude may write a skeleton as long as every gap stays a // TODO(human) and no gap is filled or removed. Off: at L1 every write to the learner's code is refused, as at L2." },
  },
  {
    id: "ladder.gated", group: "ladder", scope: "mode", enforcedBy: "prompt-gate", modes: ["L2", "placement", "graded"],
    defaults: { L2: true, placement: true, graded: true },
    title: { nl: "Een nieuwe hinttrede komt pas vrij na een zichtbare poging", en: "A new hint rung only unlocks after a visible attempt" },
    text: { nl: "Eén trede tegelijk: na gewijzigde code, een gedeelde foutmelding of testuitkomst, een hypothese, of de vasttimer. Uit: bij een hulpvraag is elke trede tot en met 4 meteen beschikbaar; Claude markeert nog steeds de trede die het geeft.",
      en: "One rung at a time: after changed code, a shared error or test outcome, a hypothesis, or the stuck timer. Off: on a request for help every rung up to 4 is available at once; Claude still marks the rung it gives." },
  },
  {
    id: "ladder.timer", group: "ladder", scope: "mode", enforcedBy: "prompt-gate", modes: ["L2", "graded"], defaults: { L2: true, graded: true },
    title: { nl: "De vasttimer geeft de volgende trede vrij", en: "The stuck timer unlocks the next rung" },
    text: { nl: "Na settings.stuckTimerMinutes actieve minuten zonder voortgang (standaard 12) komt de volgende trede vrij, ook zonder nieuwe poging. Uit: alleen een zichtbare poging geeft een trede vrij. Bij een nieuwe vaardigheid (plaatsing open) telt tijd nooit.",
      en: "After settings.stuckTimerMinutes of active time without progress (default 12), the next rung unlocks without a new attempt. Off: only a visible attempt unlocks a rung. For a new skill (placement open) time never counts." },
  },
  {
    id: "ladder.no-solution", group: "ladder", scope: "mode", enforcedBy: "prompt-gate", modes: ["L2", "placement"], defaults: { L2: false, placement: false },
    title: { nl: "Geen uitwerking (trede 5), ook niet op verzoek", en: "No worked solution (rung 5), not even on request" },
    text: { nl: "Normaal kan na trede 4 een uitwerking, als de student erom vraagt en het bevestigt; de taak telt dan als niet gelukt. Aan: de ladder stopt bij trede 4. In beoordeeld werk bestaat trede 5 nooit.",
      en: "Normally a worked solution is possible after rung 4, when the learner asks for it and confirms; the task then counts as not succeeded. On: the ladder stops at rung 4. In graded work rung 5 never exists." },
  },
  {
    id: "graded.no-write", group: "graded", scope: "mode", enforcedBy: "guard", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Claude schrijft niets in beoordeeld werk", en: "Claude writes nothing in graded work" },
    text: { nl: "Geen code, tekst, diagram, pipeline, commit of push in de paden van settings.graded, ook buiten deze map. De keuzes onder Ordenen, Handwerk en Uitbesteden zijn de uitzonderingen. Uit: Claude mag daar schrijven. Code of tekst die AI maakt in beoordeeld werk kan als fraude gelden; elke wijziging van deze regel komt in het AI-logboek.",
      en: "No code, text, diagram, pipeline, commit or push in the paths of settings.graded, also outside this folder. The choices under Organise, Manual work and Delegate are the exceptions. Off: Claude may write there. Code or text made by AI in graded work can count as fraud; every change of this rule goes into the AI-use log." },
  },
  {
    id: "graded.no-build", group: "graded", scope: "mode", enforcedBy: "guard", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Claude bouwt en test beoordeeld werk niet", en: "Claude does not build or test graded work" },
    text: { nl: "Bouwen en testen van beoordeeld werk is een eigen stap van de student, zoals op L2. Uitzonderingen: dotnet format en de migraties onder Ordenen, en een uitbestede vaardigheid.",
      en: "Building and testing graded work is the student's own step, as at L2. Exceptions: dotnet format and the migrations under Organise, and a delegated skill." },
  },
  {
    id: "graded.tooling", group: "graded", scope: "mode", enforcedBy: "guard", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Vaste tooling mag in beoordeeld werk", en: "Fixed tooling is allowed in graded work" },
    text: { nl: "Generatoren en vaste commando's maken de inhoud, niet de AI: dotnet new met een vast sjabloon, dotnet sln add, dotnet add reference|package, git init, git remote add, git branch -m, mkdir en de arc42-scaffold. Elk ervan wordt een regel \"tooling (geen AI-inhoud)\" in het AI-logboek. Uit: ook deze worden geweigerd.",
      en: "Generators and fixed commands make the content, not the AI: dotnet new with a fixed template, dotnet sln add, dotnet add reference|package, git init, git remote add, git branch -m, mkdir and the arc42 scaffold. Each becomes a row \"tooling (no AI content)\" in the AI-use log. Off: these are refused too." },
  },
  {
    id: "graded.ladder", group: "graded", scope: "mode", enforcedBy: "prompt-gate", modes: ["graded"], defaults: { graded: true },
    title: { nl: "De hintladder van L2 geldt op elk niveau", en: "The hint ladder of L2 holds at every level" },
    text: { nl: "In beoordeeld werk krijgt elke vaardigheid de ladder van L2, tot settings.graded.maxRung (hooguit 4). Uit: het niveau van de vaardigheid bepaalt hoe Claude helpt; de hoogste trede blijft maxRung.",
      en: "In graded work every skill gets the L2 ladder, up to settings.graded.maxRung (at most 4). Off: the level of the skill decides how Claude helps; the highest rung stays maxRung." },
  },
  {
    id: "graded.ai-log", group: "graded", scope: "mode", enforcedBy: "stop-hook", modes: ["graded"], defaults: { graded: true }, locked: true,
    title: { nl: "Elk antwoord komt in het AI-logboek", en: "Every answer goes into the AI-use log" },
    text: { nl: "Een regel per antwoord met de trede en de soort hulp, plus een export van de sessie. Altijd aan: ook elke wijziging in de regels van beoordeeld werk komt hier.",
      en: "A row per answer with the rung and the kind of help, plus an export of the session. Always on: every change to the rules of graded work is logged here as well." },
  },
  // ---- The gray zone (24 Dec 2026). Only at AI level 1, only when the learner asks, every act a row in the AI-use log.
  // Organise: work organised without new content.
  {
    id: "graded.order.rename", group: "graded-order", scope: "mode", enforcedBy: "guard", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Hernoemen", en: "Renaming" },
    text: { nl: "Claude hernoemt een test, methode, klasse, property of variabele overal waar die voorkomt, naar de naam die je geeft, en mag namen voorstellen. De guard laat alleen een wijziging toe van namen die jouw code zelf maakt. Een naam die je van Claude overneemt, staat als voorstel in het AI-logboek.",
      en: "Claude renames a test, method, class, property or variable wherever it occurs, to the name you give, and may suggest names. The guard only allows a change of names that your own code makes. A name you take from Claude is in the AI-use log as a suggestion." },
  },
  {
    id: "graded.order.move", group: "graded-order", scope: "mode", enforcedBy: "guard", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Bestanden ordenen", en: "Organising files" },
    text: { nl: "Claude verplaatst of hernoemt bestanden naar de map of het project dat je aanwijst, met de namespaces, splitst een bestand met meerdere klassen in één klasse per bestand en past de volgorde van members aan. De code zelf verandert niet: de guard laat alleen toe wat code letterlijk verplaatst. Een klasse naar een andere laag verplaatsen is een ontwerpkeuze, daarom alleen op jouw aanwijzing.",
      en: "Claude moves or renames files to the folder or project you point out, with the namespaces, splits a file with several classes into one class per file and changes the order of members. The code itself does not change: the guard only allows what moves code literally. Moving a class to another layer is a design choice, so only when you say so." },
  },
  {
    id: "graded.order.format", group: "graded-order", scope: "mode", enforcedBy: "guard", modes: ["graded"], defaults: { graded: true },
    title: { nl: "dotnet format", en: "dotnet format" },
    text: { nl: "Claude draait dotnet format (inspringing, spaties, de volgorde van usings), ook als graded.no-build aan staat. De inhoud van de code verandert niet.",
      en: "Claude runs dotnet format (indentation, spaces, the order of usings), also when graded.no-build is on. The content of the code does not change." },
  },
  {
    id: "graded.order.remove", group: "graded-order", scope: "mode", enforcedBy: "guard", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Code weghalen die je aanwijst", en: "Removing code you point out" },
    text: { nl: "Dode code, uitgecommentarieerde code of NotImplemented-stubs die je aanwijst. De guard laat alleen een wijziging toe die regels weghaalt.",
      en: "Dead code, commented-out code or NotImplemented stubs you point out. The guard only allows a change that removes lines." },
  },
  {
    id: "graded.order.migrations", group: "graded-order", scope: "mode", enforcedBy: "guard", modes: ["graded"], defaults: { graded: true },
    title: { nl: "EF Core-migraties", en: "EF Core migrations" },
    text: { nl: "dotnet ef migrations add (met de naam die je geeft), migrations remove, migrations script en database update. Een generator schrijft de migratie uit jouw model.",
      en: "dotnet ef migrations add (with the name you give), migrations remove, migrations script and database update. A generator writes the migration from your model." },
  },
  {
    id: "graded.order.tools", group: "graded-order", scope: "mode", enforcedBy: "guard", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Hulptools", en: "Helper tools" },
    text: { nl: "dotnet tool install (bijvoorbeeld dotnet-ef of reportgenerator), dotnet remove package en dotnet user-secrets init. De waarden van secrets zet je zelf, zodat ze niet in het gesprek komen.",
      en: "dotnet tool install (for example dotnet-ef or reportgenerator), dotnet remove package and dotnet user-secrets init. You set the values of secrets yourself, so they stay out of the conversation." },
  },
  {
    id: "graded.order.project-settings", group: "graded-order", scope: "mode", enforcedBy: "guard", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Project- en IDE-instellingen", en: "Project and IDE settings" },
    text: { nl: "Eigenschappen in een .csproj (TargetFramework, Nullable, ImplicitUsings, LangVersion en dergelijke), instellingen in .vscode of .idea (json of xml), en launchSettings.json. Geen logica.",
      en: "Properties in a .csproj (TargetFramework, Nullable, ImplicitUsings, LangVersion and the like), settings in .vscode or .idea (json or xml), and launchSettings.json. No logic." },
  },
  {
    id: "graded.order.read-logs", group: "graded-order", scope: "mode", enforcedBy: "text", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Logs van pipeline en cloud lezen", en: "Reading pipeline and cloud logs" },
    text: { nl: "Claude leest de status en de logs van pipeline-runs en van de cloud-app (zoals gh run view --log) en toont wat er staat. Uitleg over wat misging loopt via de hintladder.",
      en: "Claude reads the status and the logs of pipeline runs and of the cloud app (such as gh run view --log) and shows what they say. Explaining what went wrong goes through the hint ladder." },
  },
  {
    id: "graded.order.text-layout", group: "graded-order", scope: "mode", enforcedBy: "guard", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Opmaak van je tekst", en: "Layout of your text" },
    text: { nl: "Markdown-tabellen, kopniveaus, lijsten en een inhoudsopgave, en omzetten met pandoc van een bestand dat al in de opdracht staat. De guard laat alleen een wijziging toe waarin de woorden, de codeblokken en de diagrammen gelijk blijven.",
      en: "Markdown tables, heading levels, lists and a table of contents, and converting with pandoc from a file that is already in the assignment. The guard only allows a change in which the words, the code blocks and the diagrams stay the same." },
  },
  {
    id: "graded.order.outline", group: "graded-order", scope: "mode", enforcedBy: "text", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Hoofdstukindeling voorstellen", en: "Suggesting a chapter outline" },
    text: { nl: "Claude stelt in de chat een indeling van het verslag voor: alleen koppen, geen tekst eronder (OER art. 7.11: structuur aanbrengen).",
      en: "Claude suggests an outline of the report in the chat: headings only, no text under them (exam rules art. 7.11: bringing structure)." },
  },
  {
    id: "graded.order.planning", group: "graded-order", scope: "mode", enforcedBy: "guard", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Planning", en: "Planning" },
    text: { nl: "Claude maakt of werkt een takenlijst of een planning per dag bij, in de chat of in het planningsbestand dat je aanwijst (settings.graded.planFiles). Andere bestanden blijven dicht.",
      en: "Claude makes or updates a task list or a planning per day, in the chat or in the planning file you point out (settings.graded.planFiles). Other files stay closed." },
  },
  // Manual work: work the learner can do but that takes time.
  {
    id: "graded.hand.test-ids", group: "graded-hand", scope: "mode", enforcedBy: "guard", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Testgeval-ID's koppelen", en: "Linking test case IDs" },
    text: { nl: "Claude zet de ID's uit jouw testplan in de naam van de test, of als [Category], [Property] of [Trait]. De guard laat alleen een naam of zo'n attribuut toe; de koppeling geef jij.",
      en: "Claude puts the IDs from your test plan in the name of the test, or as [Category], [Property] or [Trait]. The guard only allows a name or such an attribute; you give the mapping." },
  },
  {
    id: "graded.hand.spelling", group: "graded-hand", scope: "mode", enforcedBy: "guard", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Spelling en grammatica", en: "Spelling and grammar" },
    text: { nl: "Claude wijst fouten in je tekst aan en verbetert ze: alleen spelling en grammatica, geen andere woorden. De guard laat alleen kleine wijzigingen van woorden toe; getallen en woorden als \"niet\" blijven staan.",
      en: "Claude points out errors in your text and corrects them: spelling and grammar only, no other words. The guard only allows small changes to words; numbers and words such as \"not\" stay." },
  },
  {
    id: "graded.hand.apa", group: "graded-hand", scope: "mode", enforcedBy: "text", modes: ["graded"], defaults: { graded: true },
    title: { nl: "APA-vorm", en: "APA style" },
    text: { nl: "Claude zet in de chat jouw bronnen in APA-vorm: de literatuurlijst, de verwijzingen in de tekst, en de verwijzing naar Claude die de OER vraagt. Claude voegt geen bronnen toe.",
      en: "In the chat Claude puts your sources in APA style: the reference list, the citations in the text, and the reference to Claude the exam rules ask for. Claude adds no sources." },
  },
  {
    id: "graded.hand.sources", group: "graded-hand", scope: "mode", enforcedBy: "text", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Bronnen zoeken", en: "Finding sources" },
    text: { nl: "Claude draagt bronnen aan als links met een korte reden. Je leest en kiest zelf: of een bron betrouwbaar en recent is, blijft jouw oordeel.",
      en: "Claude suggests sources as links with a short reason. You read and choose: whether a source is reliable and recent stays your judgement." },
  },
  {
    id: "graded.hand.translate", group: "graded-hand", scope: "mode", enforcedBy: "text", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Vertalen", en: "Translating" },
    text: { nl: "Claude vertaalt in de chat jouw tekst of commentaar naar het Engels of het Nederlands. Een vertaling is door AI gemaakte tekst en staat zo in het AI-logboek.",
      en: "In the chat Claude translates your text or comments into English or Dutch. A translation is text made by AI and is logged as such in the AI-use log." },
  },
  {
    id: "graded.hand.feedback", group: "graded-hand", scope: "mode", enforcedBy: "text", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Feedback", en: "Feedback" },
    text: { nl: "Claude geeft feedback op je tekst of code langs het beoordelingsformulier: wat beter kan en bij welk criterium, zonder een verbeterde versie te schrijven.",
      en: "Claude gives feedback on your text or code along the grading form: what could be better and under which criterion, without writing an improved version." },
  },
  {
    id: "graded.hand.diagram", group: "graded-hand", scope: "mode", enforcedBy: "text", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Jouw diagram in code", en: "Your diagram in code" },
    text: { nl: "Claude zet in de chat jouw diagram om naar Mermaid of PlantUML, met precies de klassen, relaties en multipliciteiten die je opgeeft, en verbetert de syntax. Renderen (mmdc, plantuml) mag.",
      en: "In the chat Claude turns your diagram into Mermaid or PlantUML, with exactly the classes, relations and multiplicities you give, and fixes the syntax. Rendering (mmdc, plantuml) is allowed." },
  },
  {
    id: "graded.hand.overviews", group: "graded-hand", scope: "mode", enforcedBy: "text", modes: ["graded"], defaults: { graded: true },
    title: { nl: "Ruwe overzichten voor jezelf", en: "Raw overviews for yourself" },
    text: { nl: "Claude zet in de chat je eigen gegevens anders neer: testuitvoer als tabel, commits en issues als lijst, dekkingscijfers, regels zonder test. Zonder conclusies; in je testrapport komt alleen wat je zelf overneemt.",
      en: "In the chat Claude lays out your own data differently: test output as a table, commits and issues as a list, coverage figures, rules without a test. Without conclusions; your test report only gets what you take over yourself." },
  },
  // Delegate: per skill, with the teacher's approval (a pull request in the repo of the assignment).
  {
    id: "graded.delegate", group: "graded-delegate", scope: "mode", enforcedBy: "guard", modes: ["graded"], defaults: { graded: false },
    title: { nl: "Uitbesteden van een bewezen vaardigheid", en: "Delegating a proven skill" },
    text: { nl: "Claude bouwt en jij controleert, per vaardigheid uit het register. Daarvoor staat de vaardigheid op L4 (of op L3, met de keuze hieronder), heb je in het project een eigen taak ervan afgerond, en heeft de docent je verzoek goedgekeurd: een pull request in de repo van de opdracht zet de vaardigheid in het goedkeuringsbestand naast het AI-logboek. Dan maakt Claude code, diagrammen en testproducten van die vaardigheid, alleen in de bestanden die je noemt of in een onderdeel dat je bevestigde; verslagtekst blijft altijd van jou. Een actie in de cloud vraagt telkens eerst jouw ja. Elke handeling komt in het AI-logboek, met de link naar de goedkeuring.",
      en: "Claude builds and you check, per skill of the record. For that the skill is at L4 (or at L3, with the choice below), you finished a task of it yourself in the project, and the teacher approved your request: a pull request in the repo of the assignment adds the skill to the approvals file next to the AI-use log. Then Claude makes code, diagrams and test products of that skill, only in the files you name or in a part you confirmed; report text always stays yours. An action in the cloud asks for your yes first, every time. Every act goes into the AI-use log, with the link to the approval." },
  },
  {
    id: "graded.delegate-l3", group: "graded-delegate", scope: "mode", enforcedBy: "guard", modes: ["graded"], defaults: { graded: false },
    title: { nl: "Uitbesteden al vanaf L3", en: "Delegating from L3 already" },
    text: { nl: "Normaal kan een vaardigheid pas op L4 worden uitbesteed. Aan: ook op L3 (Zelfstandig). De goedkeuring van de docent en je eigen afgeronde taak blijven nodig.",
      en: "Normally a skill can only be delegated at L4. On: also at L3 (Independent). The teacher's approval and your own finished task are still needed." },
  },
  {
    id: "session.diary", group: "session", scope: "session", enforcedBy: "stop-hook", modes: SESSION_MODES, defaults: { practice: true, graded: true },
    title: { nl: "Afsluiten wacht op het dagboek", en: "Closing waits for the diary" },
    text: { nl: "Als de student wil stoppen, blokkeert de Stop-hook het afsluiten (hooguit twee keer) tot /diary de reflectie van deze sessie heeft geschreven. Uit: de sessie kan zonder dagboek sluiten.",
      en: "When the learner wants to stop, the Stop hook blocks closing (at most twice) until /diary has written the reflection of this session. Off: the session can close without a diary entry." },
  },
  {
    id: "session.hour-nudge", group: "session", scope: "session", enforcedBy: "prompt-gate", modes: SESSION_MODES, defaults: { practice: true, graded: true },
    title: { nl: "Na een uur afronden voorstellen", en: "After an hour, suggest wrapping up" },
    text: { nl: "Na een uur actieve tijd (pauzes tellen niet) stelt Claude één keer voor om af te ronden met /diary.",
      en: "After an hour of active time (breaks do not count) Claude suggests wrapping up with /diary, once per session." },
  },
  {
    id: "text.no-compiler", group: "text", scope: "mode", enforcedBy: "text", modes: ["L1", "L2", "L3", "placement", "graded"],
    defaults: { L1: true, L2: true, L3: true, placement: true, graded: true },
    title: { nl: "Wees niet de compiler", en: "Do not be the compiler" },
    text: { nl: "Vraagt de student om de code nog eens te controleren zonder bouw- of testuitvoer, dan vraagt Claude eerst zelf te bouwen of te testen en het resultaat te plakken. Zelf elke fout aanwijzen is hulp van trede 2 of hoger.",
      en: "When the learner asks to check the code again without build or test output, Claude first asks them to build or test themselves and paste the result. Pointing at each error is help of rung 2 or higher." },
  },
  {
    id: "text.one-problem", group: "text", scope: "mode", enforcedBy: "text", modes: ["L2", "L3", "placement", "graded"],
    defaults: { L2: true, L3: true, placement: true, graded: true },
    title: { nl: "Eén probleem per antwoord", en: "One problem per answer" },
    text: { nl: "Claude noemt alleen het meest fundamentele probleem, en geeft niets vooraf over onderdelen waar de student nog niet aan begon.",
      en: "Claude names only the most fundamental problem, and gives nothing up front about parts the learner has not started yet." },
  },
  {
    id: "text.secure-examples", group: "text", scope: "mode", enforcedBy: "text", modes: MODES,
    defaults: { L0: true, L1: true, L2: true, L3: true, L4: true, placement: true, graded: true },
    title: { nl: "Voorbeelden leren nooit een onveilig patroon", en: "Examples never teach an insecure pattern" },
    text: { nl: "Geen SQL die uit strings wordt opgebouwd, ongecodeerde invoer in HTML of een log, geheimen in code, System.Random voor een token of uitgezette certificaatcontrole, ook niet in korte voorbeelden. Een kortere weg wordt in commentaar benoemd.",
      en: "No SQL built from strings, unencoded user input in HTML or a log, secrets in code, System.Random for a token, or switched-off certificate checks, also not in short examples. A shortcut is named in a comment." },
  },
  {
    id: "text.review-offer", group: "text", scope: "mode", enforcedBy: "text", modes: ["L2", "L3", "L4", "placement"],
    defaults: { L2: true, L3: true, L4: true, placement: true },
    title: { nl: "Na een taak een korte review aanbieden", en: "Offer a short review after a task" },
    text: { nl: "Na een goedgekeurde uitleg mag Claude een optionele review aanbieden over de eigen code van de student, met een onderwerp en een tijdsinschatting. Uit: er wordt geen review aangeboden.",
      en: "After an approved explanation Claude may offer an optional review about the learner's own code, with a topic and a time estimate. Off: no review is offered." },
  },
  {
    id: "text.l4-approach-first", group: "text", scope: "mode", enforcedBy: "text", modes: ["L4"], defaults: { L4: true },
    title: { nl: "Op L4 eerst de verwachte aanpak vragen", en: "At L4, ask for the expected approach first" },
    text: { nl: "Voordat Claude op L4 code schrijft, vraagt het in één zin welke aanpak de student verwacht, en laat daarna een diff zien om te reviewen.",
      en: "Before Claude writes code at L4, it asks in one sentence which approach the learner expects, and then shows a diff to review." },
  },
  {
    id: "text.quiet-check-output", group: "text", scope: "mode", enforcedBy: "text", modes: ["L1", "L2", "L3", "L4", "placement", "graded"],
    defaults: { L1: false, L2: false, L3: false, L4: false, placement: false, graded: false },
    title: { nl: "Geen hint op kale testuitvoer", en: "No hint on bare test output" },
    text: { nl: "Draait de student alleen check.mjs of een build, zonder eigen vraag, dan bevestigt Claude hooguit in één regel (rood of groen) en wacht op een vraag. Een test die groen werd, wordt nog steeds als taak afgehandeld.",
      en: "When the learner only runs check.mjs or a build, without a question of their own, Claude confirms in one line at most (red or green) and waits for a question. A test that turned green is still handled as a task." },
  },
  {
    id: "text.debug-first", group: "text", scope: "mode", enforcedBy: "text", modes: ["L2", "L3", "placement", "graded"],
    defaults: { L2: false, L3: false, placement: false, graded: false },
    title: { nl: "Eerst debuggen, dan een hint", en: "Debug first, then a hint" },
    text: { nl: "Is een test rood of doet code iets onverwachts, dan wijst Claude eerst naar de debugger: de student kiest een breekpunt, stapt door en vergelijkt de waarden met wat die verwachtte. Pas als de student vertelt wat de debugger liet zien en nog vastzit, volgt een hint. Hoe de debugger werkt is tooling en mag direct worden uitgelegd.",
      en: "When a test is red or code behaves unexpectedly, Claude first points to the debugger: the learner picks a breakpoint, steps through and compares the values with what they expected. A hint only follows when the learner tells what the debugger showed and is still stuck. How the debugger works is tooling and may be explained directly." },
  },
];

const BY_ID = new Map(RULES.map((r) => [r.id, r]));
export const ruleById = (id) => BY_ID.get(id) ?? null;
export const ID_RE = /^[a-z]+(\.[a-z0-9-]+)+$/;
const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

// The default matrix: { <rule id>: { <mode>: boolean } } for every mode of every rule.
export function defaults() {
  const out = {};
  for (const r of RULES) out[r.id] = Object.fromEntries(r.modes.map((m) => [m, Boolean(r.defaults[m])]));
  return out;
}

// Check a config object (parsed JSON). Returns { ok, errors, warnings, rules } where `rules` holds only the
// explicit values of known rules and modes ({ id: { mode: boolean } }). Warnings are machine words plus the
// rule or mode, so both the harness (i18n) and the page can show them: [{ code, rule?, mode? }].
export function validateConfig(cfg) {
  const errors = [], warnings = [], rules = {};
  if (!isObject(cfg)) return { ok: false, errors: [{ code: "not-object" }], warnings, rules };
  if (cfg.schemaVersion !== SCHEMA_VERSION) {
    errors.push({ code: typeof cfg.schemaVersion === "number" && cfg.schemaVersion > SCHEMA_VERSION ? "schema-newer" : "schema-version", value: cfg.schemaVersion ?? null });
  }
  if (!isObject(cfg.rules)) errors.push({ code: "no-rules" });
  else {
    for (const [id, modes] of Object.entries(cfg.rules)) {
      if (!ID_RE.test(id)) { errors.push({ code: "bad-id", rule: String(id).slice(0, 80) }); continue; }
      const r = ruleById(id);
      if (!r) { warnings.push({ code: "unknown-rule", rule: id }); continue; }
      if (!isObject(modes)) { errors.push({ code: "bad-modes", rule: id }); continue; }
      for (const [m, v] of Object.entries(modes)) {
        if (!r.modes.includes(m)) { warnings.push({ code: "unknown-mode", rule: id, mode: String(m).slice(0, 20) }); continue; }
        if (typeof v !== "boolean") { errors.push({ code: "not-boolean", rule: id, mode: m }); continue; }
        if (r.locked && v === false) { warnings.push({ code: "locked", rule: id, mode: m }); continue; }
        (rules[id] ??= {})[m] = v;
      }
    }
  }
  for (const k of ["updatedAt", "updatedBy"]) if (cfg[k] !== undefined && (typeof cfg[k] !== "string" || cfg[k].length > 80)) errors.push({ code: "bad-field", field: k });
  if (cfg.history !== undefined && !Array.isArray(cfg.history)) errors.push({ code: "bad-field", field: "history" });
  // hash, appliedAt and source: the fields of the local cache that skill.mjs sync writes (core/config.mjs).
  const known = new Set(["schemaVersion", "rules", "updatedAt", "updatedBy", "history", "$schema", "hash", "appliedAt", "source"]);
  for (const k of Object.keys(cfg)) if (!known.has(k)) warnings.push({ code: "unknown-field", field: String(k).slice(0, 40) });
  return { ok: errors.length === 0, errors, warnings, rules };
}

// Explicit values on top of the defaults; a locked rule is always on.
export function effective(explicit = {}) {
  const out = defaults();
  for (const r of RULES) {
    for (const m of r.modes) {
      const v = explicit?.[r.id]?.[m];
      if (typeof v === "boolean") out[r.id][m] = v;
      if (r.locked) out[r.id][m] = true;
    }
  }
  return out;
}

// Is a rule on in a mode? A mode the rule does not apply to is "not on" (false).
export function isOn(matrix, id, mode) {
  const r = ruleById(id);
  if (!r) throw new Error(`unknown rule ${id}`);
  if (!r.modes.includes(mode)) return false;
  if (r.locked) return true;
  const v = matrix?.[id]?.[mode];
  return typeof v === "boolean" ? v : Boolean(r.defaults[mode]);
}

// The changes between two matrices, in catalog order: [{ rule, mode, from, to }].
export function diff(before, after) {
  const out = [];
  for (const r of RULES) {
    for (const m of r.modes) {
      const a = isOn(before, r.id, m), b = isOn(after, r.id, m);
      if (a !== b) out.push({ rule: r.id, mode: m, from: a, to: b });
    }
  }
  return out;
}

// What differs from the default: [{ rule, on: [modes switched on], off: [modes switched off] }].
export function deviations(matrix) {
  const out = [];
  for (const r of RULES) {
    const on = [], off = [];
    for (const m of r.modes) {
      const v = isOn(matrix, r.id, m);
      if (v !== Boolean(r.defaults[m]) && !r.locked) (v ? on : off).push(m);
    }
    if (on.length || off.length) out.push({ rule: r.id, on, off });
  }
  return out;
}

// The matrix as a stable string (catalog order) and a short hash of it (FNV-1a, 32 bits: change detection only).
export function canonical(matrix) {
  return JSON.stringify(RULES.map((r) => [r.id, r.modes.map((m) => (isOn(matrix, r.id, m) ? 1 : 0)).join("")]));
}
export function hashOf(matrix) {
  const s = canonical(matrix);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

// The config file the settings page writes: every known rule with every mode, plus the history of changes.
export function configFile(matrix, { now = new Date().toISOString(), previous = null, changes = [] } = {}) {
  const rules = {};
  for (const r of RULES) rules[r.id] = Object.fromEntries(r.modes.map((m) => [m, isOn(matrix, r.id, m)]));
  const history = Array.isArray(previous?.history) ? previous.history.filter(isObject).slice(-49) : [];
  if (changes.length) history.push({ at: now, changes: changes.map((c) => ({ rule: c.rule, mode: c.mode, from: c.from, to: c.to })) });
  return { schemaVersion: SCHEMA_VERSION, rules, updatedAt: now, updatedBy: "settings-page", history };
}

// The command the learner runs in the practice folder to bring the settings in (the harness itself does not go on
// the network: the learner's own `gh` fetches the file and the harness reads it from stdin).
export function syncCommand(repo, { host = "claude-code", apply = true } = {}) {
  const cli = host === "opencode" ? ".opencode/hooks/skill.mjs" : ".claude/hooks/skill.mjs";
  return `gh api repos/${repo}/contents/${CONFIG_PATH} -H "Accept: application/vnd.github.raw+json" | node ${cli} sync --from -${apply ? " --yes" : ""}`;
}
export const REPO_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;

// ---- The section "Your settings" at the end of .claude/leerharnas.md (generated; never edit it by hand) ----
export const SECTION_BEGIN = "<!-- leerharnas:settings:begin";
export const SECTION_END = "<!-- leerharnas:settings:end -->";

const SECTION_TEXT = {
  nl: {
    head: "## Je instellingen (instellingenpagina)",
    intro: "De student heeft deze regels op de instellingenpagina veranderd (toegepast met `skill.mjs sync` op {date}). Ze gaan vóór de tekst hierboven. *Plaatsing open* = een nieuwe vaardigheid zonder plaatsing; *beoordeeld werk* = de paden van settings.graded, waar deze kolom voor elke regel geldt; *oefenen* = elke sessie die geen beoordeeld werk is.",
    on: "**Aan** bij {modes}", off: "**Uit** bij {modes}",
  },
  en: {
    head: "## Your settings (settings page)",
    intro: "The learner changed these rules on the settings page (applied with `skill.mjs sync` on {date}). They take precedence over the text above. *Placement open* = a new skill without a placement; *graded work* = the paths of settings.graded, where this column counts for every rule; *practice* = every session that is not graded work.",
    on: "**On** at {modes}", off: "**Off** at {modes}",
  },
};
const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : String(vars[k])));
const lang2 = (lang) => (lang === "en" ? "en" : "nl");
export const modeList = (modes, lang) => modes.map((m) => MODE_LABELS[lang2(lang)][m] ?? m).join(", ");

// One line per rule that differs from the default. A rule switched on gets its instruction text (Claude needs it);
// a rule switched off only its title (the text above describes it).
export function deviationLines(matrix, lang = "nl") {
  const L = lang2(lang), T = SECTION_TEXT[L];
  const lines = [];
  for (const d of deviations(matrix)) {
    const r = ruleById(d.rule);
    if (d.off.length) lines.push(`- ${fill(T.off, { modes: modeList(d.off, L) })}: ${r.title[L]} (\`${r.id}\`).`);
    if (d.on.length) lines.push(`- ${fill(T.on, { modes: modeList(d.on, L) })}: ${r.title[L]} (\`${r.id}\`). ${r.text[L]}`);
  }
  return lines;
}

export function section(matrix, { lang = "nl", date = "" } = {}) {
  const L = lang2(lang), T = SECTION_TEXT[L];
  const lines = deviationLines(matrix, L);
  const body = lines.length ? ["", T.head, "", fill(T.intro, { date: date || "-" }), "", ...lines, ""] : [];
  return [`${SECTION_BEGIN} hash=${hashOf(matrix)} -->`, ...body, SECTION_END].join("\n");
}

// The hash in the section of a rules file, or null when it has none.
export function sectionHash(text) {
  const m = String(text ?? "").match(/<!-- leerharnas:settings:begin hash=([0-9a-f]{8}) -->/);
  return m ? m[1] : null;
}

// The rules file without the section (the installer's manifest hashes this: the hooks rewrite the section).
export function stripSection(text) {
  const src = String(text ?? "");
  const a = src.indexOf(SECTION_BEGIN);
  const b = a === -1 ? -1 : src.indexOf(SECTION_END, a);
  if (a === -1 || b === -1) return src;
  return (src.slice(0, a) + src.slice(b + SECTION_END.length)).replace(/\s*$/, "\n");
}

// The rules file with the section replaced (or added at the end). Idempotent.
export function applySection(text, matrix, opts = {}) {
  const src = String(text ?? "");
  const next = section(matrix, opts);
  const a = src.indexOf(SECTION_BEGIN);
  const b = a === -1 ? -1 : src.indexOf(SECTION_END, a);
  if (a !== -1 && b !== -1) return src.slice(0, a) + next + src.slice(b + SECTION_END.length);
  return src.replace(/\s*$/, "\n\n") + next + "\n";
}

// ---- The JSON Schema of config.json (draft 2020-12), built from the catalog ----
// harness/schema/config.schema.json and site-src/settings/config.schema.json are this object (node harness/settings-copy.mjs
// writes them; a test checks they are up to date). It describes the same as validateConfig: a rule or mode this
// version does not know is allowed (a newer page), a value is always true or false.
export function schema() {
  const ruleSchema = (r) => ({
    type: "object",
    description: `${r.title.en} (${r.enforcedBy}${r.locked ? ", always on" : ""}). ${r.text.en}`,
    properties: Object.fromEntries(r.modes.map((m) => [m, { type: "boolean", default: Boolean(r.defaults[m]) }])),
    additionalProperties: { type: "boolean" },
  });
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: `${SETTINGS_PAGE}config.schema.json`,
    title: "Learning harness: settings per mode (config.json)",
    description: "Written by the settings page in the learner's private repo; read by `skill.mjs sync`. Modes: L0-L4 (the level of a skill), placement (a new skill whose placement is open) and graded (graded work); session rules have practice and graded. A mode the file leaves out has its default.",
    type: "object",
    required: ["schemaVersion", "rules"],
    properties: {
      $schema: { type: "string" },
      schemaVersion: { const: SCHEMA_VERSION },
      rules: {
        type: "object",
        propertyNames: { pattern: ID_RE.source },
        properties: Object.fromEntries(RULES.map((r) => [r.id, ruleSchema(r)])),
        additionalProperties: { type: "object", additionalProperties: { type: "boolean" } },
      },
      updatedAt: { type: "string", maxLength: 80 },
      updatedBy: { type: "string", maxLength: 80 },
      history: {
        type: "array",
        maxItems: 50,
        items: {
          type: "object",
          required: ["at", "changes"],
          properties: {
            at: { type: "string", maxLength: 80 },
            changes: {
              type: "array",
              items: {
                type: "object",
                required: ["rule", "mode", "from", "to"],
                properties: { rule: { type: "string" }, mode: { type: "string" }, from: { type: "boolean" }, to: { type: "boolean" } },
              },
            },
          },
        },
      },
    },
  };
}
