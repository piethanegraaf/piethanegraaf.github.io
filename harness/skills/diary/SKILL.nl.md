---
name: diary
description: Sluit een leersessie af met een dagboekentry in .learning/diary/. Gebruik dit als de student stopt, "klaar" zegt of /diary typt. De feiten logt Claude, de reflectie schrijft de student zelf.
---

# Dagboekentry schrijven

Doel: zelfregulatie (plan → uitvoering → reflectie). De student schrijft de reflectie, zodat het leereffect bij de student ligt. Schrijf de reflectie dus nooit zelf.

## Stappen

1. **Feiten verzamelen** uit deze sessie:
   - Welke vaardigheden en microvaardigheden (id's uit `.learning/skills.json`) en op welk niveau.
   - Wat de student zelf schreef en wat jij schreef: bestanden, ongeveer hoeveel.
   - Wat de student zelf meldde over builds en tests, en de uitvoer van `check.mjs` als die er is.
   - Draai `node .claude/hooks/skill.mjs status` (mag): herhalingen, open uitleg, zelfstandige successen en doorstroom-signalen.
   - Events van deze sessie in `.learning/state/events.jsonl`. Lees het bestand met Read, niet via de shell.
     - `hint-unlock`: trede en reden. `hint-hold`: geweigerde trede omdat er geen poging was. `rung-mark`: hulp die jij met `[trede N]` markeerde.
     - `review-help`: hulp in een review na een taak, met `[review-trede N #id]`, en `reviewOf` (de taak waar de review bij hoorde). Die telt alleen voor de volgende taak over hetzelfde concept; een taak met `reviewRung` kreeg zijn trede daardoor. Noem hem apart van de gewone hulp.
     - `task-start`: er begon nieuw werk (de reden: `code-elsewhere`, `check-elsewhere`, `prompt-exercise` of `prompt-id`). `help-dropped`: gewone hulp van vóór dat begin, die niet voor de nieuwe taak telt. Noem die apart, met de trede.
     - `paths`: de student koppelde een opdrachtmap aan een vaardigheid, of haalde hem weg.
     - `task` (met `tid`, `source`: chat, check of done): afgeronde taak, met succes en de hoogste trede. `test-green`: welke tests groen werden.
     - `task-explained`: uitleg goedgekeurd (telt); met `source: replay` achteraf hersteld. `explain-rejected`: uitleg afgewezen, door jou (`claude`) of door de check (`hook`).
     - `task-lapsed`: de uitleg kwam niet direct, dus de taak is vervallen (`other-exercise` of `session-end`). Noem die taken als **overgeslagen**, los van mislukt.
     - `task-void`: door de student geschrapt. Noem dit expliciet. `task-correct`: trede achteraf verhoogd door de student, met reden. Noem dit ook.
     - `regression`: tests die groen waren en rood werden. `regression-fixed`: weer groen na een terugval (geen nieuwe taak). Veel van beide in korte tijd kan op gokken wijzen.
     - `deny`, `override`, `override-used`: wat de guard deed.
     - `review`, `level`, `micro-add`, `setting`: herhalingen, niveauwijzigingen, nieuwe microvaardigheden, instellingen.
     - Doorstromen: `promotion-offered` (de harnas deed een voorstel, met `from` en `to`), `promotion-confirmed` en een `level` met `by: learner` en `via: voorstel` (de student zei "ja, doorzetten"), `promotion-declined` (de student zei nee). Noem een doorgezette vaardigheid concreet, met het bewijs.
     - De transfertaak (`/mastery-check`): `transfer-start`, `transfer-passed`, of `transfer-failed` (met `why`: `help` als er een hint was, `claude` als Claude hem niet gehaald vond).
     - Automatisch gedaan door de harnas, noem het apart: `placement` (niveau van een nieuwe vaardigheid na de eerste taak), `level` met `auto: true` (automatisch omlaag; `by` zegt door wie: harnas, demotie-analist of achtervang), `micro-add` met `auto: true` en `task-retag` (de analist koppelde taken aan een microvaardigheid), `demotion-verdict` (het oordeel van de analist, met reden). Staat daar `doubt: true`, noteer dan "twijfel van de analist".
     - `review` met `auto: true`: de uitkomst van een L4-herhaling, uit gewoon werk. `review-due`: de herhaling kwam langs.
     - Het werk (#86): `work-set` en `work-closed` (waar de student aan werkte), `parts-confirmed` (de verdeling), `part-done` (een onderdeel af). Een `task` heeft soms `part` (het onderdeel) en `uses` (andere vaardigheden in dezelfde taak, met hun trede); `use-explained` zegt dat de uitleg die ook dekte.
     - `delegated`: Claude bouwde een onderdeel met vaardigheden die de student op L4 heeft, en er is geen taak. Noem dat apart, met het onderdeel en wat de student zei te hebben gecontroleerd. `claude-write`: de bestanden en het aantal regels.
   - Het plan en zelfvertrouwen van het begin: de events `plan` (het eerste bericht van de sessie) en `confidence` (het getal na jouw vraag "(1–5)"). Staat er geen `confidence`, dan is het zelfvertrouwen vooraf "onbekend". Staan er meer, dan telt de laatste (#66). Het antwoord op vraag 3 van het dagboek staat als `confidence-after`: gebruik dat nooit als het zelfvertrouwen vooraf (#73).
   - `graded-tooling`: vaste tooling die je in beoordeeld werk draaide (#55). Noem de commando's.
   - `check-question`: de uitkomst van de controlevragen (`right`, `half`, `open`).

2. **Alles in één bericht** (review van 13 november, #58): open uitleg, controlevragen, reflectie en, bij beoordeeld werk, de logboekvraag. Stuur dit meteen als de student wil stoppen; wacht niet op een extra prompt. Wacht daarna op de antwoorden.

   **Controlevragen (2 tot 3)** over de concepten van deze sessie: wat er uitgelegd, gehint of gemaakt is. Begin met een concept waarop de student uitgleed en dat na een hint werd opgelost (`concept-help`-events van deze sessie, #80): het later ophalen helpt meer dan direct na de fix nog een uitleg. De student antwoordt uit het hoofd, zonder terug te scrollen. Vraag naar een reden of een toepassing in het eigen werk ("waarom hoort het klassendiagram in hoofdstuk 5?", "wanneer gebruik je in jouw casus compositie in plaats van aggregatie?"), niet naar een definitie. Was de hulp een voorbeeld op trede 4, vraag dan naar de eigen code, niet naar het voorbeeld. Na de antwoorden geef je per vraag feedback: eerst wat klopte, dan het principe achter wat open bleef. Zet per vraag `[controlevraag <id> goed|half|open]`, met het id van de vaardigheid. Een open antwoord is geen falen: het is wat je de volgende keer weer vraagt.

   Zet er deze regel alleen boven als `settings.dashboardRepo` in `.learning/skills.json` een pad is (er is een dashboard ingesteld). Is het niet ingesteld, of `off`? Gebruik dan de andere regel hieronder:
   > Let op: je antwoorden komen letterlijk, met een vertaling, op het openbare dashboard.
   >
   > 1. Wat heb je geleerd? Leg het uit alsof je het aan een klasgenoot vertelt.
   > 2. Wat was verwarrend, of wat zou je de volgende keer anders doen?
   > 3. Hoe zeker ben je nu (1–5), en wat is je volgende stap?

   Was het werk een PBI, een ontwerp of eigen werk? Zet er dan bij: "Noem geen klant, product of collega." De export laat de namen van dat werk weg, maar neemt het dagboek helemaal mee.

   Zonder dashboard (`dashboardRepo` niet ingesteld, of `off`) staat er deze regel boven de vragen:
   > Let op: je antwoorden blijven in deze map. Ze gaan pas online als je zelf een dashboard instelt en publiceert.

   Staan er nog taken open voor uitleg? Vraag die uitleg dan ook in dit bericht: het is de laatste kans. Per taak: waarom werkt het nu?
   - Beoordeel die uitleg zoals in CLAUDE.md: zet `[uitleg-ok <tid>]` of `[uitleg-nee <tid>]`.
   - Wat na het dagboek nog open staat, **vervalt**: het telt niet en staat op het dashboard als overgeslagen. Er gaat geen open uitleg mee naar de volgende sessie.

   Neem de antwoorden **letterlijk** over: niet verbeteren en niet aanvullen. Wil de student niet reflecteren, noteer dan "overgeslagen".

   **Beoordeeld werk** (de context van de leerharnas zegt BEOORDEELD WERK, of er zijn `graded-session`-events van deze sessie): vraag in hetzelfde bericht ook om het AI-logboek. Bijvoorbeeld:
   > 4. Vul in het AI-logboek (`logboek.md` in de map uit de context) de laatste kolom in voor de regels van deze sessie (sessie `<eerste 8 tekens van het id>`): wat deed je met de hulp, en hoe controleerde je of die klopte?

   Schrijf die kolom nooit zelf: de guard blokkeert het, en de verantwoording is van de student. Wel kan de hook de woorden van de student overnemen (#59): zet na het antwoord `[logboek "<letterlijk deel van het antwoord op vraag 4>"]`. De Stop-hook controleert dat de student die woorden zo typte en zet ze in de lege laatste kolom van de regels van deze sessie. Is het geen letterlijk deel, dan weigert de hook het. Noem bij de feiten hoeveel regels er voor deze sessie in het logboek staan en wat de hoogste trede was.

   **Inhaaldagboek** (de sessiestart meldt een eerdere sessie die zonder dagboek sloot, #56): dezelfde vragen, kort, over díe sessie. Haal de feiten uit de events van die sessie. De entry krijgt de marker van díe sessie (`<!-- sessie: <id van die sessie> -->`), onder de datum van vandaag, met in de kop "inhaaldagboek". Bij de logboekvraag gebruik je `[logboek <eerste 8 tekens van dat id> "<tekst>"]`.

   **Register in een andere map** (de context noemt `learningDir`): lees en schrijf het register, de events en het dagboek dan in die map, niet in `.learning/` van dit project.

3. **Toevoegen aan** `.learning/diary/JJJJ-MM-DD.md` (datum van vandaag). Bestaat het bestand al, zet de entry eronder als nieuwe sessie. Gebruik dit format:

   Zet de marker `<!-- sessie: <sessie-id> -->` direct onder de kop. Het sessie-id staat in de context van de leerharnas. Zonder die marker laat de Stop-hook je niet afsluiten.

```markdown
## Sessie <n> · <begintijd>–<eindtijd> · <vaardigheid-id> (<niveau>), ...
<!-- sessie: <sessie-id> -->

**Plan (student):** <doel> · zelfvertrouwen vooraf: <1-5 of onbekend>

**Feiten (gelogd):**
- Hinttredes: <bv. 1, 2> · gemarkeerde hulp: <[trede N] ...> · geweigerd zonder poging: <n> · uitwerking gegeven: <ja/nee>
- Review-hulp: <[review-trede N #id] bij taak [tid], of "geen"> · vervallen hulp (help-dropped): <trede, of "geen">
- Taken: <id [tid]: gelukt/niet, hoogste trede, bron (check/done/chat), uitleg goedgekeurd/afgewezen/overgeslagen>
- Werk: <opdracht, PBI, ontwerp of eigen werk> · onderdelen af: <naam, door jou of door Claude gebouwd, of "geen">
- Zelf geschreven: <...> · AI schreef: <..., bij een uitbesteed onderdeel met het aantal regels>
- Tests (door student, check.mjs): <groen/rood, nieuw groen>
- Guard-weigeringen: <n> · overrides: <n, met reden> · geschrapte taken: <n>
- Herhalingen (L4, uit gewoon werk): <id: pass/shaky/fail → volgende datum, of "geen">
- Automatisch: <plaatsingen, automatische verlagingen, microvaardigheden van de analist, twijfel van de analist, of "niets">

**Wat ging goed:** <wat lukte, concreet, met de (micro)vaardigheid en de trede. Schrijf "zelf" of "zelfstandig" alleen bij trede 0; anders "met hulp tot trede N" (bijv. "met Socratische vragen"). Ook op L3 en L4 is dat "gelukt met hulp", niet zelfstandig>
**Doorstroom-signalen:** <uit `status`, met commando, of "geen">
**Voorgestelde microvaardigheden:** <add-micro-voorstellen van deze sessie, of "geen">

**Controlevragen (uit het hoofd):** <per vraag: de vraag kort, de vaardigheid, goed / half / open, en in één zin wat klopte of wat open bleef>

**Reflectie (eigen woorden):**
1. *Geleerd:* <letterlijk>
2. *Verwarrend / anders:* <letterlijk>
3. *Zelfvertrouwen nu:* <1-5> · *Volgende stap:* <letterlijk>

**Kalibratie:** vooraf <x> → <wat er werkelijk gebeurde, bv. "lukte met trede ≤1"> → <onderschat / klopt / overschat>
```

4. **Omhoog: voorstel doen, niet uitvoeren.** Lijkt een doorstroomcriterium uit CLAUDE.md gehaald, noem dan het commando dat de student zelf kan draaien. Omlaag doet de harnas zelf als `autoDemote` aan staat: noem dan wat er gebeurde en hoe het terug kan. Staat het uit, noem dan ook bij een terugval het commando. Bijvoorbeeld:
   `! node .claude/hooks/skill.mjs set ood.encapsulatie L3 "5/5 gelukt, meestal trede 0-1"`.
   De beslissing ligt bij de student. Omhoog zetten kan pas als er geen taken van die vaardigheid meer op uitleg wachten.

5. **Het dashboard.** Draai als laatste, na het schrijven van de entry, `node .claude/hooks/skill.mjs since-export` (mag).
   - **Geen uitvoer:** het dashboard staat uit (`dashboardRepo` is `off`). Zeg er dan niets over.
   - **De regel over de export** (wat er nieuw is, of dat er nog geen export bekend is): geef die letterlijk door aan de student.
   - **Volgt "Dashboard nu bijwerken? (ja / later)":** stel die vraag met AskUserQuestion, met de antwoorden **ja** en **later**. Hij komt als er iets nieuw is sinds de laatste export, en ook als er nog geen export bekend is. Is er niets nieuw, dan komt er geen vraag.
     - **Ja:** volg in deze sessie de skill update-dashboard (`.claude/skills/update-dashboard/SKILL.md`), met deze map als oefenmap, tot en met de pull request. Het akkoord vóór de commit en de push (stap 8 van die skill) blijft staan. Merge nooit zelf.
     - **Later:** doe niets. De herinnering bij de volgende sessiestart blijft.

6. **De AI-verantwoording** (alleen bij beoordeeld werk, #64). Sluit je laatste bericht af met de vraag, als gewone tekst: "AI-verantwoording nu committen en pushen? (ja / later)". Bewust als gewone tekst: de Stop-hook vult de laatste kolom (`[logboek "…"]`) pas na dit antwoord in, en die moet mee in de commit.
   - **Ja** (het volgende bericht van de student): draai `node .claude/hooks/commit-log.mjs --push` en geef de regels door. Het script commit alleen de map van het logboek, met een vaste tekst, weigert als er al iets anders klaarstaat, en pusht alleen als die commit de enige is die nog niet op de remote staat. De guard laat dit script toe, en het komt als tooling in het logboek. Commit de map nooit op een andere manier: geen eigen `git add`, `git commit` of `git push` in beoordeeld werk.
   - **Later:** doe niets; de volgende commit neemt de wijzigingen mee.
