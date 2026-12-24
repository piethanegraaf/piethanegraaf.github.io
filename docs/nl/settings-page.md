---
title: "Instellingenpagina: de regels van de harnas per niveau en voor beoordeeld werk"
description: "Zet de regels van de leerharnas aan of uit per niveau, voor een nieuwe vaardigheid en voor beoordeeld werk. Opgeslagen in je eigen privérepo op GitHub; de harnas zelf gaat nooit online."
---
# Instellingenpagina

[Open de instellingenpagina](/settings/?lang=nl){ .md-button }

Op de instellingenpagina kies je welke regels van de harnas gelden, per **modus**: per niveau van een vaardigheid (L0 tot L4), voor een nieuwe vaardigheid waarvan de plaatsing nog open is, voor beoordeeld werk, en voor de oefensessie als geheel. Je slaat het resultaat op in je eigen privérepo op GitHub en haalt het met één commando je oefenmap in. Iedere gebruiker heeft eigen instellingen; er is geen docentenrol.

Er verandert niets tot je de instellingen in de oefenmap overneemt: de harnas laat eerst zien wat er verandert, en voert het pas door met `--yes`.

## De modi

| Modus | Wanneer die telt |
|---|---|
| L0 tot L4 | Het effectieve niveau van de vaardigheid waar het werk bij hoort (de map beslist, zie [Hoe het werkt](how-it-works.md)). Een herhaling op L4 die klaarstaat, telt als L3. |
| Plaatsing open | Een nieuwe vaardigheid waarvan de eerste taak het niveau nog niet heeft bepaald. Voor de guard telt die als L2: eerst zelf proberen. |
| Beoordeeld werk | Een sessie over de paden van `settings.graded`. In zo'n sessie telt deze kolom voor **elke** regel, wat het niveau ook is. |
| Oefensessie | Elke sessie die niet over beoordeeld werk gaat. Alleen de sessieregels (het dagboek, de melding na een uur) hebben deze modus. |

## Aan de slag

1. **Maak een privérepo** voor je instellingen, bijvoorbeeld `leerharnas-config`. De knop op de pagina opent het formulier van GitHub al ingevuld, of gebruik de GitHub CLI: `gh repo create leerharnas-config --private`. Een openbare repo weigert de pagina.
2. **Maak een fine-grained personal access token** voor alleen die repo. De knop op de pagina vult de naam, 90 dagen geldigheid en het recht *Contents: read and write* in. Je kiest zelf nog *Repository access: Only select repositories* en je instellingenrepo. GitHub toont het token één keer.
3. **Koppel** op de pagina: je repo als `eigenaar/naam`, en het token. De pagina controleert dat de repo privé is en laadt `config.json` (of begint met de standaard als die er nog niet is).
4. **Pas de regels aan** in de tabbladen en **sla op**. De pagina schrijft de hele matrix, met een korte geschiedenis van wat er veranderde.
5. **In je oefenmap** koppel je de repo één keer, en daarna neem je de instellingen over:

    ```text
    ! node .claude/hooks/skill.mjs setting configRepo <eigenaar>/leerharnas-config
    ! gh api repos/<eigenaar>/leerharnas-config/contents/config.json -H "Accept: application/vnd.github.raw+json" | node .claude/hooks/skill.mjs sync --from -
    ```

    Het tweede commando laat zien wat er zou veranderen. Zet er `--yes` achter om het over te nemen. `node .claude/hooks/skill.mjs sync` zonder argumenten toont de instellingen die gelden, en dit commando met jouw repo al ingevuld.

Het token blijft alleen in het geheugen van de pagina: na herladen plak je het opnieuw. Het gaat alleen naar `api.github.com`; de pagina heeft geen andere host in haar Content Security Policy, laadt niets van elders en meet niets. Gebruik je de pagina niet meer, trek het token dan in bij je GitHub-instellingen.

### Zonder GitHub

Alles op de pagina werkt ook zonder token: pas de regels aan, klik op *config.json downloaden* en draai

```text
! node .claude/hooks/skill.mjs sync --from <pad naar config.json> --yes
```

Een gedownload bestand laad je later weer op de pagina om het aan te passen.

## Wat `sync` doet

- Het leest het bestand (hooguit 256 KB) en controleert het tegen het [schema](/settings/config.schema.json): `schemaVersion` 1, en per regel en modus alleen `true` of `false`. Een bestand dat niet door de controle komt, verandert niets.
- Een regel of modus die deze versie van de harnas niet kent (van een nieuwere instellingenpagina), slaat het over met een waarschuwing. Een regel die altijd aan staat, blijft aan.
- Het toont elke wijziging, als *modus: regel: aan → uit*. Zonder `--yes` stopt het daar.
- Met `--yes` schrijft het de lokale kopie `state/config.json` in het register (in `.learning/`, of de map van `--learning-dir`), logt het het event `config-sync` met de wijzigingen, en maakt het het blok *Je instellingen* aan het eind van `.claude/leerharnas.md` opnieuw. De hooks gebruiken de nieuwe instellingen vanaf het volgende bericht.
- Elke wijziging in de kolom *beoordeeld werk* wordt ook een regel in het AI-logboek van je beoordeelde werk (zie hieronder).

Is de lokale kopie onleesbaar, dan heeft elke regel zijn standaard en zegt de sessiestart dat. De harnas zelf gaat nooit het netwerk op: je eigen `gh` haalt het bestand op, `sync` leest alleen wat jij het geeft.

Claude kan geen instellingen voor je overnemen: de guard weigert `skill.mjs sync`, zoals elk commando dat het register wijzigt, en de lokale kopie hoort bij het beschermde register. Staat `configRepo` ingesteld, dan weigert de guard ook commando's die die repo schrijven, klonen of verwijderen, en `gh auth token`. Een vastberaden omweg blijft mogelijk (het is je eigen GitHub-login); de diff bij `sync`, de geschiedenis in de repo en het AI-logboek maken een wijziging zichtbaar.

## Beoordeeld werk

De regels van beoordeeld werk kun je aanpassen, maar **elke wijziging wordt gelogd**: bij de `sync` die haar overneemt, wordt elke wijziging een regel in het AI-logboek, met in de sessiekolom *instellingenpagina* en een lege laatste kolom voor je eigen reden. Het AI-logboek zelf staat altijd aan (`graded.ai-log`), en Claude mag nooit in de logboekmap schrijven, ook niet als je `graded.no-write` uitzet.

Code of tekst die AI maakt in beoordeeld werk kan volgens de OER als fraude gelden. Zet een regel van beoordeeld werk alleen uit als de opdracht het toestaat, en noteer in het logboek waarom.

### De grijze zone (besluiten van 24 december 2026)

Op AI-niveau 1 staat de OER GenAI toe als hulpmiddel, "bijvoorbeeld om ideeën te genereren of structuur aan te brengen". Sommig werk in beoordeeld werk is alleen vorm, geen inhoud: een betere naam, een bestand in een andere map, de opmaak van een tekst. Dat is de grijze zone. Op de instellingenpagina heeft die drie kopjes:

- **Ordenen** (standaard aan): Claude brengt orde in je eigen werk. Hernoemen, verplaatsen of opsplitsen, opmaken, hele regels weghalen, migraties, vaste tools, project- en IDE-instellingen, de opmaak van een tekst, je planningsbestand. Logs lezen en een opzet van je eigen punten blijven in de chat.
- **Handwerk** (standaard aan): werk dat je zelf kunt, maar dat veel tijd kost. Test-ID's koppelen en tikfouten verbeteren in bestanden; APA-verwijzingen, bronnen, vertalen, feedback op tekst, je eigen diagram in Mermaid of PlantUML, en overzichten in de chat.
- **Uitbesteden** (standaard uit): voor een vaardigheid die je in dit project zelfstandig liet zien, op L4 (of L3 met `graded.delegate-l3`), mag Claude bouwen in de bestanden die je noemt, of in een [onderdeel](how-it-works.md#werk-en-onderdelen) dat je bevestigde. Alleen nadat je docent het goedkeurde (zie hieronder).

Voor elke keuze geldt: alleen op AI-niveau 1, alleen als je erom vraagt, en elke handeling wordt een regel in het AI-logboek. De guard controleert elke wijziging van Ordenen en Handwerk: alleen de vorm mag veranderen. Een hernoeming verandert alleen namen die je code zelf maakt, overal hetzelfde, in namen die nog niet in het bestand stonden; een splitsing kopieert alleen code die al in de opdracht staat en die Claude niet schreef; een tekst houdt zijn woorden, getallen, codeblokken en diagrammen. Al het andere weigert hij, net als zonder grijze zone. Hulp in de chat krijgt een regel via de markering `[grijs <id>]` in het antwoord van Claude.

Nooit in de grijze zone: nieuwe code of tekst, het AI-logboek zelf, een commit of push (behalve via Uitbesteden voor de vaardigheid Git), en `dotnet user-secrets set`.

### Uitbesteden: de goedkeuring van de docent

1. Je zet `graded.delegate` aan en noemt het GitHub-account van je docent: `node .claude/hooks/skill.mjs setting graded teacher <account>`.
2. Je vraagt per vaardigheid om goedkeuring met een pull request in de repo van de opdracht, vanuit een branch die een regel toevoegt aan `goedkeuringen.json` (of `approvals.json`) naast het AI-logboek: `{ "approvals": [ { "skill": "<id van de vaardigheid>", "teacher": "<account>", "pr": "https://github.com/<eigenaar>/<repo>/pull/<n>", "until": "2027-01-31" } ] }`. Vraag je docent als reviewer, bijvoorbeeld met `gh pr create --reviewer <account>`; GitHub mailt het verzoek. Zet daarna de link van de pull request in `pr` en push nog een keer. `until` is niet verplicht; `"revoked": true` zet een regel uit. Deze pull request maak je zelf: Claude mag niet in de map van het logboek schrijven.
3. Je docent bekijkt en merget hem. Vanaf dan accepteert de harnas de vaardigheid, als ook de voorwaarde van de taak klopt: een uitgelegde taak van die vaardigheid in dit project, zonder hint.
4. In een sessie begin je met "uitbesteden", en dan de vaardigheid en de bestanden, bijvoorbeeld "uitbesteden ood.props: Domain/Bank.cs". Claude mag dan in die bestanden bouwen, en daar bouwen en testen. Een vraag erover opent niets, en met "niet uitbesteden" neem je het terug. Of je verdeelt de opdracht in [onderdelen](how-it-works.md#werk-en-onderdelen): is elke vaardigheid van een onderdeel goedgekeurd, dan bouwt Claude het na je "ja, klopt". Zit er in de regels een vaardigheid die niet is uitbesteed, dan weigert de guard ze. Verslagtekst nooit, en van de diagrammen alleen de soort die is goedgekeurd. Git alleen voor de vaardigheid Git, en dan nog niet: de geschiedenis overschrijven (`push --force`), controles overslaan of een patch van buiten. Een actie in de cloud, een pull request mergen en een wijziging van de repo zelf vragen je elke keer om een ja.

Elke opdracht heeft haar eigen goedkeuringen: het bestand naast haar eigen AI-logboek, en een eigen taak in die opdracht. Delen opdrachten met `logDir` of `approvals` één bestand, dan staat Uitbesteden daar uit. `! node .claude/hooks/skill.mjs status` laat per vaardigheid zien wat er nog ontbreekt.

De harnas leest het bestand met goedkeuringen offline: hij kan op GitHub niet zien of je docent echt heeft goedgekeurd. Daarom staat bij elke regel van Uitbesteden in het AI-logboek de link naar de pull request, zodat je docent het kan nagaan, en telt alleen het gemergde bestand in de repo.

## Alle regels

De instructies (*instructie*) zijn tekst voor Claude in `.claude/leerharnas.md` en in de context van elk bericht: Claude volgt ze, maar geen hook dwingt ze af. De andere regels dwingt een hook af.


### Guard

| Regel | Wat | Modi (standaard aan) | Wie dwingt af |
|---|---|---|---|
| `guard.write-code` | **De guard blokkeert het schrijven en verwijderen van code van de student.** Write, Edit en shellcommando's die codebestanden (settings.codeExtensions) van een vaardigheid in deze modus wijzigen, worden geweigerd. De student kan het met een override tijdelijk toestaan. | L1, L2, L3, plaatsing; uit: L0, L4 | guard |
| `guard.build` | **De guard blokkeert het bouwen, uitvoeren en testen van code van de student.** Commando's uit settings.buildCommands (dotnet build, test, run …) en check.mjs worden voor een vaardigheid in deze modus geweigerd. De student draait ze zelf en deelt de uitkomst. | L1, L2, L3, plaatsing; uit: L0, L4 | guard |
| `guard.l1-todo` | **Op L1 mag een skelet met TODO(human)-gaten.** Claude mag een skelet schrijven zolang elk gat een // TODO(human) blijft en geen gat wordt gevuld of verwijderd. Uit: op L1 wordt elke schrijfactie in code van de student geweigerd, net als op L2. | L1 | guard |

### Hintladder

| Regel | Wat | Modi (standaard aan) | Wie dwingt af |
|---|---|---|---|
| `ladder.gated` | **Een nieuwe hinttrede komt pas vrij na een zichtbare poging.** Eén trede tegelijk: na gewijzigde code, een gedeelde foutmelding of testuitkomst, een hypothese, of de vasttimer. Uit: bij een hulpvraag is elke trede tot en met 4 meteen beschikbaar; Claude markeert nog steeds de trede die het geeft. | L2, plaatsing, beoordeeld | prompt-hook |
| `ladder.timer` | **De vasttimer geeft de volgende trede vrij.** Na settings.stuckTimerMinutes actieve minuten zonder voortgang (standaard 12) komt de volgende trede vrij, ook zonder nieuwe poging. Uit: alleen een zichtbare poging geeft een trede vrij. Bij een nieuwe vaardigheid (plaatsing open) telt tijd nooit. | L2, beoordeeld | prompt-hook |
| `ladder.no-solution` | **Geen uitwerking (trede 5), ook niet op verzoek.** Normaal kan na trede 4 een uitwerking, als de student erom vraagt en het bevestigt; de taak telt dan als niet gelukt. Aan: de ladder stopt bij trede 4. In beoordeeld werk bestaat trede 5 nooit. | geen; uit: L2, plaatsing | prompt-hook |

### Beoordeeld werk (OER art. 7.11)

| Regel | Wat | Modi (standaard aan) | Wie dwingt af |
|---|---|---|---|
| `graded.no-write` | **Claude schrijft niets in beoordeeld werk.** Geen code, tekst, diagram, pipeline, commit of push in de paden van settings.graded, ook buiten deze map. De keuzes onder Ordenen, Handwerk en Uitbesteden zijn de uitzonderingen. Uit: Claude mag daar schrijven. Code of tekst die AI maakt in beoordeeld werk kan als fraude gelden; elke wijziging van deze regel komt in het AI-logboek. | beoordeeld | guard |
| `graded.no-build` | **Claude bouwt en test beoordeeld werk niet.** Bouwen en testen van beoordeeld werk is een eigen stap van de student, zoals op L2. Uitzonderingen: dotnet format en de migraties onder Ordenen, en een uitbestede vaardigheid. | beoordeeld | guard |
| `graded.tooling` | **Vaste tooling mag in beoordeeld werk.** Generatoren en vaste commando's maken de inhoud, niet de AI: dotnet new met een vast sjabloon, dotnet sln add, dotnet add reference\|package, git init, git remote add, git branch -m, mkdir en de arc42-scaffold. Elk ervan wordt een regel "tooling (geen AI-inhoud)" in het AI-logboek. Uit: ook deze worden geweigerd. | beoordeeld | guard |
| `graded.ladder` | **De hintladder van L2 geldt op elk niveau.** In beoordeeld werk krijgt elke vaardigheid de ladder van L2, tot settings.graded.maxRung (hooguit 4). Uit: het niveau van de vaardigheid bepaalt hoe Claude helpt; de hoogste trede blijft maxRung. | beoordeeld | prompt-hook |
| `graded.ai-log` | **Elk antwoord komt in het AI-logboek.** Een regel per antwoord met de trede en de soort hulp, plus een export van de sessie. Altijd aan: ook elke wijziging in de regels van beoordeeld werk komt hier. | beoordeeld (altijd aan) | Stop-hook |

### Beoordeeld werk: Ordenen

| Regel | Wat | Modi (standaard aan) | Wie dwingt af |
|---|---|---|---|
| `graded.order.rename` | **Hernoemen.** Claude hernoemt een test, methode, klasse, property of variabele overal waar die voorkomt, naar de naam die je geeft, en mag namen voorstellen. De guard laat alleen een wijziging toe van namen die jouw code zelf maakt. Een naam die je van Claude overneemt, staat als voorstel in het AI-logboek. | beoordeeld | guard |
| `graded.order.move` | **Bestanden ordenen.** Claude verplaatst of hernoemt bestanden naar de map of het project dat je aanwijst, met de namespaces, splitst een bestand met meerdere klassen in één klasse per bestand en past de volgorde van members aan. De code zelf verandert niet: de guard laat alleen toe wat code letterlijk verplaatst. Een klasse naar een andere laag verplaatsen is een ontwerpkeuze, daarom alleen op jouw aanwijzing. | beoordeeld | guard |
| `graded.order.format` | **dotnet format.** Claude draait dotnet format (inspringing, spaties, de volgorde van usings), ook als graded.no-build aan staat. De inhoud van de code verandert niet. | beoordeeld | guard |
| `graded.order.remove` | **Code weghalen die je aanwijst.** Dode code, uitgecommentarieerde code of NotImplemented-stubs die je aanwijst. De guard laat alleen een wijziging toe die regels weghaalt. | beoordeeld | guard |
| `graded.order.migrations` | **EF Core-migraties.** dotnet ef migrations add (met de naam die je geeft), migrations remove, migrations script en database update. Een generator schrijft de migratie uit jouw model. | beoordeeld | guard |
| `graded.order.tools` | **Hulptools.** dotnet tool install (bijvoorbeeld dotnet-ef of reportgenerator), dotnet remove package en dotnet user-secrets init. De waarden van secrets zet je zelf, zodat ze niet in het gesprek komen. | beoordeeld | guard |
| `graded.order.project-settings` | **Project- en IDE-instellingen.** Eigenschappen in een .csproj (TargetFramework, Nullable, ImplicitUsings, LangVersion en dergelijke), instellingen in .vscode of .idea (json of xml), en launchSettings.json. Geen logica. | beoordeeld | guard |
| `graded.order.read-logs` | **Logs van pipeline en cloud lezen.** Claude leest de status en de logs van pipeline-runs en van de cloud-app (zoals gh run view --log) en toont wat er staat. Uitleg over wat misging loopt via de hintladder. | beoordeeld | instructie (logregel: Stop-hook) |
| `graded.order.text-layout` | **Opmaak van je tekst.** Markdown-tabellen, kopniveaus, lijsten en een inhoudsopgave, en omzetten met pandoc van een bestand dat al in de opdracht staat. De guard laat alleen een wijziging toe waarin de woorden, de codeblokken en de diagrammen gelijk blijven. | beoordeeld | guard |
| `graded.order.outline` | **Hoofdstukindeling voorstellen.** Claude stelt in de chat een indeling van het verslag voor: alleen koppen, geen tekst eronder (OER art. 7.11: structuur aanbrengen). | beoordeeld | instructie (logregel: Stop-hook) |
| `graded.order.planning` | **Planning.** Claude maakt of werkt een takenlijst of een planning per dag bij, in de chat of in het planningsbestand dat je aanwijst (settings.graded.planFiles). Andere bestanden blijven dicht. | beoordeeld | guard |

### Beoordeeld werk: Handwerk

| Regel | Wat | Modi (standaard aan) | Wie dwingt af |
|---|---|---|---|
| `graded.hand.test-ids` | **Testgeval-ID's koppelen.** Claude zet de ID's uit jouw testplan in de naam van de test, of als [Category], [Property] of [Trait]. De guard laat alleen een naam of zo'n attribuut toe; de koppeling geef jij. | beoordeeld | guard |
| `graded.hand.spelling` | **Spelling en grammatica.** Claude wijst fouten in je tekst aan en verbetert ze: alleen spelling en grammatica, geen andere woorden. De guard laat alleen kleine wijzigingen van woorden toe; getallen en woorden als "niet" blijven staan. | beoordeeld | guard |
| `graded.hand.apa` | **APA-vorm.** Claude zet in de chat jouw bronnen in APA-vorm: de literatuurlijst, de verwijzingen in de tekst, en de verwijzing naar Claude die de OER vraagt. Claude voegt geen bronnen toe. | beoordeeld | instructie (logregel: Stop-hook) |
| `graded.hand.sources` | **Bronnen zoeken.** Claude draagt bronnen aan als links met een korte reden. Je leest en kiest zelf: of een bron betrouwbaar en recent is, blijft jouw oordeel. | beoordeeld | instructie (logregel: Stop-hook) |
| `graded.hand.translate` | **Vertalen.** Claude vertaalt in de chat jouw tekst of commentaar naar het Engels of het Nederlands. Een vertaling is door AI gemaakte tekst en staat zo in het AI-logboek. | beoordeeld | instructie (logregel: Stop-hook) |
| `graded.hand.feedback` | **Feedback.** Claude geeft feedback op je tekst of code langs het beoordelingsformulier: wat beter kan en bij welk criterium, zonder een verbeterde versie te schrijven. | beoordeeld | instructie (logregel: Stop-hook) |
| `graded.hand.diagram` | **Jouw diagram in code.** Claude zet in de chat jouw diagram om naar Mermaid of PlantUML, met precies de klassen, relaties en multipliciteiten die je opgeeft, en verbetert de syntax. Renderen (mmdc, plantuml) mag. | beoordeeld | instructie (logregel: Stop-hook) |
| `graded.hand.overviews` | **Ruwe overzichten voor jezelf.** Claude zet in de chat je eigen gegevens anders neer: testuitvoer als tabel, commits en issues als lijst, dekkingscijfers, regels zonder test. Zonder conclusies; in je testrapport komt alleen wat je zelf overneemt. | beoordeeld | instructie (logregel: Stop-hook) |

### Beoordeeld werk: Uitbesteden (met de docent)

| Regel | Wat | Modi (standaard aan) | Wie dwingt af |
|---|---|---|---|
| `graded.delegate` | **Uitbesteden van een bewezen vaardigheid.** Claude bouwt en jij controleert, per vaardigheid uit het register. Daarvoor staat de vaardigheid op L4 (of op L3, met de keuze hieronder), heb je in het project een eigen taak ervan afgerond, en heeft de docent je verzoek goedgekeurd: een pull request in de repo van de opdracht zet de vaardigheid in het goedkeuringsbestand naast het AI-logboek. Dan maakt Claude code, diagrammen en testproducten van die vaardigheid, alleen in de bestanden die je noemt of in een onderdeel dat je bevestigde; verslagtekst blijft altijd van jou. Een actie in de cloud vraagt telkens eerst jouw ja. Elke handeling komt in het AI-logboek, met de link naar de goedkeuring. | geen; uit: beoordeeld | guard |
| `graded.delegate-l3` | **Uitbesteden al vanaf L3.** Normaal kan een vaardigheid pas op L4 worden uitbesteed. Aan: ook op L3 (Zelfstandig). De goedkeuring van de docent en je eigen afgeronde taak blijven nodig. | geen; uit: beoordeeld | guard |

### Sessie

| Regel | Wat | Modi (standaard aan) | Wie dwingt af |
|---|---|---|---|
| `session.diary` | **Afsluiten wacht op het dagboek.** Als de student wil stoppen, blokkeert de Stop-hook het afsluiten (hooguit twee keer) tot /diary de reflectie van deze sessie heeft geschreven. Uit: de sessie kan zonder dagboek sluiten. | oefenen, beoordeeld | Stop-hook |
| `session.hour-nudge` | **Na een uur afronden voorstellen.** Na een uur actieve tijd (pauzes tellen niet) stelt Claude één keer voor om af te ronden met /diary. | oefenen, beoordeeld | prompt-hook |

### Instructies aan Claude

| Regel | Wat | Modi (standaard aan) | Wie dwingt af |
|---|---|---|---|
| `text.no-compiler` | **Wees niet de compiler.** Vraagt de student om de code nog eens te controleren zonder bouw- of testuitvoer, dan vraagt Claude eerst zelf te bouwen of te testen en het resultaat te plakken. Zelf elke fout aanwijzen is hulp van trede 2 of hoger. | L1, L2, L3, plaatsing, beoordeeld | instructie |
| `text.one-problem` | **Eén probleem per antwoord.** Claude noemt alleen het meest fundamentele probleem, en geeft niets vooraf over onderdelen waar de student nog niet aan begon. | L2, L3, plaatsing, beoordeeld | instructie |
| `text.secure-examples` | **Voorbeelden leren nooit een onveilig patroon.** Geen SQL die uit strings wordt opgebouwd, ongecodeerde invoer in HTML of een log, geheimen in code, System.Random voor een token of uitgezette certificaatcontrole, ook niet in korte voorbeelden. Een kortere weg wordt in commentaar benoemd. | L0, L1, L2, L3, L4, plaatsing, beoordeeld | instructie |
| `text.review-offer` | **Na een taak een korte review aanbieden.** Na een goedgekeurde uitleg mag Claude een optionele review aanbieden over de eigen code van de student, met een onderwerp en een tijdsinschatting. Uit: er wordt geen review aangeboden. | L2, L3, L4, plaatsing | instructie |
| `text.l4-approach-first` | **Op L4 eerst de verwachte aanpak vragen.** Voordat Claude op L4 code schrijft, vraagt het in één zin welke aanpak de student verwacht, en laat daarna een diff zien om te reviewen. | L4 | instructie |
| `text.quiet-check-output` | **Geen hint op kale testuitvoer.** Draait de student alleen check.mjs of een build, zonder eigen vraag, dan bevestigt Claude hooguit in één regel (rood of groen) en wacht op een vraag. Een test die groen werd, wordt nog steeds als taak afgehandeld. | geen; uit: L1, L2, L3, L4, plaatsing, beoordeeld | instructie |
| `text.debug-first` | **Eerst debuggen, dan een hint.** Is een test rood of doet code iets onverwachts, dan wijst Claude eerst naar de debugger: de student kiest een breekpunt, stapt door en vergelijkt de waarden met wat die verwachtte. Pas als de student vertelt wat de debugger liet zien en nog vastzit, volgt een hint. Hoe de debugger werkt is tooling en mag direct worden uitgelegd. | geen; uit: L2, L3, plaatsing, beoordeeld | instructie |

## Het bestand

`config.json` in je repo (gewone ASCII, dus de pipe werkt in elke shell):

```json
{
  "schemaVersion": 1,
  "rules": {
    "guard.build": { "L0": false, "L1": true, "L2": false, "L3": true, "L4": false, "placement": true },
    "ladder.timer": { "L2": true, "graded": true }
  },
  "updatedAt": "2026-12-23T10:00:00.000Z",
  "updatedBy": "settings-page",
  "history": [
    { "at": "2026-12-23T10:00:00.000Z", "changes": [{ "rule": "guard.build", "mode": "L2", "from": true, "to": false }] }
  ]
}
```

De pagina schrijft elke regel met elke modus. Een modus die het bestand weglaat, heeft zijn standaard, dus je kunt ook met de hand een kort bestand schrijven. Het [JSON Schema](/settings/config.schema.json) beschrijft de vorm; de catalogus van regels is `harness/core/ruleset.mjs` (de pagina laadt er een kopie van).

## Grenzen

- Eén set instellingen per gebruiker, niet per vak of project. Een oefenmap die haar register deelt met een andere map (`--learning-dir`), deelt ook de instellingen.
- De pagina slaat de regels op die ze kent. Een regel van een nieuwere versie van de pagina die deze pagina niet kent, valt weg als je hier opslaat.
- Instructies sturen Claude; alleen de regels van de guard, de prompt-hook en de Stop-hook worden afgedwongen.

Het ontwerp en de afgewogen opties staan in de [architectuurreview](architecture-review.md).
