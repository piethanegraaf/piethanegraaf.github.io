---
title: "Hoe het werkt: niveaus L0–L4 en hints in stappen"
description: "Vijf niveaus per vaardigheid, van L0 (voordoen) tot L4 (geautomatiseerd). Op L1–L3 blokkeert een hook AI-code; hulp komt in vijf treden, van een vraag tot een uitgewerkte oplossing."
---
# Hoe het werkt

De harnas bestaat uit vijf hooks van Claude Code (bij de sessiestart, bij elke prompt, vóór elke tool, als Claude stopt en bij het sessie-einde; zie de [referentie](reference.md#hooks)), een vaardighedenregister en een paar commando's die alleen jij draait.

```mermaid
flowchart LR
  P[Jouw prompt] --> G1[prompt-gate<br/>vaardigheid, trede, open uitleg]
  G1 --> C[Claude]
  C -->|wil code schrijven, verwijderen, bouwen of testen| G2{guard}
  G2 -->|L1-L3: geblokkeerd| C
  G2 -->|L0, L4 of geen code| T[tool]
  C --> S[reflect-gate<br/>markers, dagboek]
  S --> R[(.learning/)]
  G1 --> R
  C -.->|omlaag voor een hoofdvaardigheid| A[demotie-analist<br/>alleen lezen]
  A -.->|rapport met het oordeel| S
  S -.->|controleert opnieuw op het bewijs van nu| R
  S -.->|uitleg goedgekeurd:<br/>plaatsing van een nieuwe vaardigheid| R
  S -.->|uitleg haalt criterium:<br/>voorstel om door te zetten| J[Jij]
  J -.->|ja, doorzetten| G1
```

In de harnas gaat elke prompt door de prompt-gate, en bij L1–L3 blokkeert de guard dat Claude code schrijft, verwijdert, bouwt of test (op L1 laat hij alleen een skelet met `TODO(human)`-gaten door). Een niveau gaat nooit vanzelf omhoog: je bevestigt het voorstel van de reflect-gate met "ja, doorzetten", of je zet het zelf.

<a id="niveaus-per-vaardigheid"></a>

## Leerfasen per vaardigheid

Elke vaardigheid zit in een van vijf **leerfasen**, L0 tot L4 (haar niveau). De fase bepaalt wat Claude voor die vaardigheid mag doen, en verandert over dagen en weken. Hoeveel hulp je binnen één taak krijgt, is iets anders: de [hintladder](#de-hintladder-l2). Zie [hoe de twee samenwerken](#leerfasen-en-de-hintladder).

| Niveau | Claude | Jij |
|---|---|---|
| **L0 Voordoen** | maakt een uitgewerkt voorbeeld met een ander onderwerp; bij een nieuwe vaardigheid pas na jouw poging | legt het uit en voorspelt de uitvoer |
| **L1 Aanvullen** | schrijft een skelet, de kern blijft `TODO(human)`; bij een nieuwe vaardigheid pas na jouw poging | vult de gaten, bouwt en test |
| **L2 Begeleid** | geeft geen oplossingscode, alleen hints uit de ladder; trede 5, een uitgewerkte oplossing, alleen na jouw bevestiging | schrijft alles zelf |
| **L3 Zelfstandig** | niets vooraf; feedback pas na jouw poging | maakt en verdedigt het |
| **L4 Geautomatiseerd** | mag het direct doen | superviseert; is de herhaling aan de beurt, dan doe je het zelf |

**Hoe de tabel en de guard samengaan.** Op L1 blokkeert de guard het skelet niet: hij laat een schrijfactie door als die `TODO(human)`-gaten houdt of toevoegt, en weigert er een die ze invult of weghaalt. Op L2 is de uitgewerkte oplossing van trede 5 een uitzondering waar je zelf om vraagt. Claude laat hem in de chat zien, de guard houdt Claude nog steeds uit je bestanden, dus je typt hem zelf over, en de taak telt als niet gelukt.

Een vaardigheid kan **microvaardigheden** hebben: deelpatronen met een eigen niveau. Lijsten filteren kan al op L3 staan, terwijl void-methoden chainen nog op L2 staat.

**Een nieuwe vaardigheid** (zonder taken en zonder geschiedenis) heeft nog geen vaste plaats. Je probeert het eerst zelf, met de hintladder van L2. De hoogste trede van je eerste taak bepaalt het niveau: trede 0 → L3, 1–2 → L2, 3–4 → L1, 5 → L0. Dat gebeurt als je uitleg van die taak is goedgekeurd; vervalt de uitleg, dan blijft de plaatsing open. Hulp over een ander concept telt hier niet mee. Een plaatsing omhoog naar L3 krijgt een eigen melding met het bewijs. Plaatst de harnas je te laag, dan zet je het zelf hoger.

## De hintladder (L2)

1. Een Socratische vraag.
2. Waar het staat, of welk concept het is.
3. Pseudocode of een schets van de structuur.
4. Een klein voorbeeld van hooguit 5 regels, met een ander onderwerp.
5. Een uitwerking, alleen na bevestiging. De taak is dan afgerond, maar telt als **niet gelukt**.

De hoogste trede van een taak bepaalt hoe hij telt. Elke gelogde taak is **afgerond**, op elke trede. Trede 0 is **zelfstandig**. Trede 1–2 is **gelukt** met hulp tot trede N. Trede 3–4 is afgerond met hulp tot trede N, maar telt als **niet gelukt**. Trede 5 is afgerond met een uitwerking: niet gelukt.

In [beoordeeld werk](#beoordeeld-werk) stopt de ladder bij trede 4: een uitwerking is daar niet beschikbaar.

De eerste hint mag meteen. Een volgende trede komt pas na een **zichtbare poging**: gewijzigde code, een foutmelding of testuitkomst, of een hypothese. Of na 12 minuten vastzitten. Dat zijn minuten **actieve tijd**: een pauze van meer dan 20 minuten (`idleMinutes`) telt niet mee. Na het eten krijg je dus niet vanzelf een hogere trede.

Bij een **nieuwe vaardigheid** telt de tijd niet. Een trede gaat pas omhoog als je zegt dat je vastzit, twee keer dezelfde foutmelding of testuitkomst deelt, of het concept niet kent. Vraag je na een eigen poging zelf om meer uitleg, dan mag Claude meteen naar een hogere trede, en die trede wordt eerlijk gelogd.

## Leerfasen en de hintladder

Het zijn twee verschillende schalen, en ze meten verschillende dingen:

| | Leerfase (L0–L4) | Hintladder (trede 0–5) |
|---|---|---|
| **Wat het zegt** | Wat Claude voor een vaardigheid mag doen | Hoeveel hulp je bij één taak nodig had |
| **Hoe lang het duurt** | Dagen tot weken, per vaardigheid | Eén taak: de volgende taak begint weer op trede 0 |
| **Wie het verandert** | Omhoog: alleen jij, na een voorstel van de harnas. Omlaag: de harnas, als `autoDemote` aan staat | Gaat binnen de taak omhoog, na een zichtbare poging of na 12 minuten actieve tijd vastzitten |
| **Waar je het ziet** | De sessiestart, `status`, de leerfasen op het dashboard | De regel `[leerharnas] … gegeven hulp: trede N`, en de kleur van de stippen op het dashboard |

Ze werken samen in een kringloop: **de fase bepaalt hoe de hulp komt, en de treden die je nodig had bepalen de volgende fase.**

1. **De fase bepaalt de rol van de ladder.**
    - Op **L2** *is* de ladder de hulp: Claude begint met een vraag en geeft de volgende trede pas vrij na een poging.
    - Op **L0** en **L1** komt de hulp vooraf, als uitgewerkt voorbeeld of als skelet. Op **L3** komt er niets vooraf, alleen feedback na je poging. Op **L4** mag Claude het doen. In die fasen gaat er geen trede stap voor stap open, maar alle echte hulp wordt nog steeds als trede gelogd. Op L3 telt bijvoorbeeld een vraag die je verder helpt terwijl je nog vastzit als trede 1, en uitleg van een concept als trede 2 of hoger. Feedback op werk dat al slaagt telt als trede 0.
    - Een **nieuwe vaardigheid** heeft nog geen fase: je probeert het eerst zelf met de ladder van L2.
    - In **[beoordeeld werk](#beoordeeld-werk)** geldt de ladder voor elke vaardigheid, in elke fase, tot trede 4.
2. **De treden bepalen de fase.** Elke taak wordt gelogd met de hoogste trede die je nodig had. Dat is het bewijs:
    - De eerste taak van een nieuwe vaardigheid bepaalt de startfase: trede 0 → L3, 1–2 → L2, 3–4 → L1, 5 → L0.
    - **Afgerond** is elke gelogde taak, op elke trede. **Gelukt** betekent hooguit trede 2. **Zelfstandig** betekent trede 0.
    - Omhoog: L1 → L2 na drie taken op trede 0–1. L2 → L3 na ongeveer 85% gelukt over minstens 5 taken, de helft daarvan op trede 0–1. L3 → L4 na drie keer trede 0, op minstens 2 dagen en in 2 situaties: twee onderdelen van een opdracht, of twee soorten werk. Alleen L0 → L1 gebruikt geen treden: daarvoor leg je twee uitgewerkte voorbeelden goed uit en voorspel je de uitvoer.
    - Omlaag (met `autoDemote`): minder dan 70% gelukt over minstens 4 uitgelegde taken, of de laatste 2 niet gelukt. Dat geldt ook op L4.
    - Op L4 bepaalt de trede van de volgende taak in je eigen werk de herhaling: trede 0 is geslaagd, 1–2 is wankel, 3–5 is mislukt.

**Een voorbeeld.** Overerving staat op L2. Bij je eerste taak heb je een vraag en een vindplaats nodig: trede 2, gelukt met hulp. De volgende vier taken kosten trede 1, 0, 1 en 0. Dat is 5 van de 5 gelukt, waarvan 4 op trede 0–1, dus de harnas stelt L3 voor en jij bevestigt. Op L3 krijg je vooraf geen hints. Heb je toch uitleg van een concept nodig? Dan telt die taak als trede 2: gelukt, maar niet zelfstandig, dus hij telt niet mee voor L4.

### Omhoog of omlaag? Een beslisboom

Begin bij **START** en beantwoord de vragen; de cirkel waar je uitkomt is de uitkomst. Elke vraag gaat over de hoogste trede die je per taak nodig had.

```mermaid
flowchart LR
  START(["START"]) --> Q0["Is de vaardigheid nieuw?<br/>(nog geen taken)"]
  Q0 -->|" ja "| QP["Hoeveel hulp had je<br/>eerste taak nodig?"]
  QP -->|" trede 0 "| P3((" L3 "))
  QP -->|" trede 1-2 "| P2((" L2 "))
  QP -->|" trede 3-4 "| P1((" L1 "))
  QP -->|" trede 5 "| P0((" L0 "))
  Q0 -->|" nee "| QF["In welke fase<br/>zit hij nu?"]
  QF -->|" L0 "| A0["Heb je 2 uitgewerkte<br/>voorbeelden uitgelegd en<br/>de uitvoer voorspeld?"]
  A0 -->|" ja "| U1((" ↑ L1 "))
  A0 -->|" nee "| S0((" blijft "))
  QF -->|" L1 "| A1["3 taken op<br/>trede 0-1?"]
  A1 -->|" ja "| U2((" ↑ L2 "))
  A1 -->|" nee "| D1["Gaat het moeizaam? Onder 70%<br/>gelukt over 4+ taken, of de<br/>laatste 2 niet gelukt?"]
  D1 -->|" ja "| DN0((" ↓ L0 "))
  D1 -->|" nee "| S1((" blijft "))
  QF -->|" L2 "| A2["5+ taken, ongeveer 85%<br/>gelukt, de helft<br/>op trede 0-1?"]
  A2 -->|" ja "| U3((" ↑ L3 "))
  A2 -->|" nee "| D2["Gaat het moeizaam? Onder 70%<br/>gelukt over 4+ taken, of de<br/>laatste 2 niet gelukt?"]
  D2 -->|" ja "| DN1((" ↓ L1 "))
  D2 -->|" nee "| S2((" blijft "))
  QF -->|" L3 "| A3["3 keer trede 0, op<br/>2+ dagen en in<br/>2 situaties?"]
  A3 -->|" ja "| U4((" ↑ L4 "))
  A3 -->|" nee "| D3["Gaat het moeizaam? Onder 70%<br/>gelukt over 4+ taken, of de<br/>laatste 2 niet gelukt?"]
  D3 -->|" ja "| DN2((" ↓ L2 "))
  D3 -->|" nee "| S3((" blijft "))
  QF -->|" L4 "| D4["Gaat het moeizaam? Onder 70%<br/>gelukt over 4+ taken, of de<br/>laatste 2 niet gelukt?"]
  D4 -->|" ja "| DN3((" ↓ L3 "))
  D4 -->|" nee "| A4["Herhaling aan de beurt:<br/>hoeveel hulp had je<br/>volgende taak nodig?"]
  A4 -->|" trede 0 "| PASS((" geslaagd "))
  A4 -->|" trede 1-2 "| SHAKY((" wankel "))
  A4 -->|" trede 3-5 "| F["Tweede keer op rij<br/>mislukt?"]
  F -->|" ja "| DN3
  F -->|" nee "| S4([" blijft, herhaling eerder "])
  classDef q fill:transparent,stroke:transparent
  classDef place fill:#EEEDFE,stroke:#534AB7,color:#26215C
  classDef up fill:#EAF3DE,stroke:#3B6D11,color:#173404
  classDef down fill:#FCEBEB,stroke:#A32D2D,color:#501313
  classDef stay fill:#F1EFE8,stroke:#888780,color:#444441
  classDef shaky fill:#FAEEDA,stroke:#854F0B,color:#412402
  class Q0,QP,QF,A0,A1,A2,A3,A4,D1,D2,D3,D4,F q
  class START,P0,P1,P2,P3 place
  class U1,U2,U3,U4,PASS up
  class DN0,DN1,DN2,DN3 down
  class S0,S1,S2,S3,S4 stay
  class SHAKY shaky
```

De hintladder: hoeveel hulp je in één taak nodig had. Je hoogste trede is waar de vragen hierboven over gaan.

```mermaid
flowchart LR
  subgraph G0["zelfstandig"]
    R0["trede 0<br/>geen hint"]
  end
  subgraph G1["gelukt met hulp"]
    R1["trede 1<br/>een Socratische vraag"] --> R2["trede 2<br/>waar je moet kijken,<br/>welk concept"]
  end
  subgraph G2["niet gelukt"]
    R3["trede 3<br/>pseudocode<br/>of een schets"] --> R4["trede 4<br/>klein voorbeeld,<br/>ander onderwerp"] --> R5["trede 5<br/>uitgewerkte oplossing"]
  end
  R0 --> R1
  R2 --> R3
  classDef indep fill:#EAF3DE,stroke:#3B6D11,color:#173404
  classDef succeeded fill:#FAEEDA,stroke:#854F0B,color:#412402
  classDef notsucceeded fill:#FCEBEB,stroke:#A32D2D,color:#501313
  class R0 indep
  class R1,R2 succeeded
  class R3,R4,R5 notsucceeded
```

- **Paars:** de startfase van een nieuwe vaardigheid. **Groen ↑:** omhoog. **Rood ↓:** omlaag. **Grijs:** je blijft waar je bent.
- **Elke ↑ is een voorstel:** hij gebeurt pas als jij "ja, doorzetten" typt. **Elke ↓** gebeurt alleen als `autoDemote` aanstaat.
- **Een sprong:** vanaf L2 mag het bewijs een sprong dragen, bijvoorbeeld L2 → L4, als ook het volgende criterium op dezelfde taken klopt (voor L4 dus in twee situaties). Vanaf L0 en L1 gaat het per stap.
- **In [beoordeeld werk](#beoordeeld-werk)** geldt de hintladder op elk niveau en stopt hij bij trede 4 (`graded.maxRung`). "Trede 5 → L0" kan daar dus niet.

## De guard

Bij L1–L3 blokkeert `guard.mjs` dat Claude code schrijft, verwijdert, bouwt of test. Op L1 laat hij een skelet door: een schrijfactie die `TODO(human)`-gaten houdt of toevoegt, niet een die ze invult. Welke bestanden code zijn en welke commando's bouwen, staat in de [instellingen](configuration.md). De guard beschermt ook:

- het register en de state in `.learning/`, ook als het register in een andere map staat (`--learning-dir`);
- de paden van [beoordeeld werk](#beoordeeld-werk) en het AI-logboek daarvan, op elk niveau, zonder override, ook buiten het project;
- de harnas zelf: de hooks, `.claude/settings.json`, de skills diary en update-dashboard, en de regels, ook als hele map (`rm -rf .claude/hooks`);
- de bestanden op gebruikersniveau die de harnas installeert: `~/.claude/settings.json` en `~/.claude/leerharnas/`.

De guard leest een commando zoals de shell het doet: aanhalingstekens en escapes weg, `~` en variabelen als `${HOME}` ingevuld, en het echte pad achter een link of een korte Windows-naam. Kan hij een pad niet oplossen terwijl er beoordeeld werk is ingesteld, dan weigert hij het. Zo kwam het uit de [securityreview van 13 november](https://github.com/piethanegraaf/piethanegraaf.github.io/blob/main/research/security-review-2026-11-13.md).

Een shell-commando splitst de guard eerst in losse commando's. Hij kijkt naar het programma dat draait, niet naar woorden in de argumenten: `grep "msbuild"` is geen build, maar `bash -c "dotnet test"` wel.

Eén programma laat de guard bewust toe, ook al schrijft het in `.learning/state/`: de dashboardexport `node <repo>/harness/export.mjs <oefenmap>`, om het dashboard na `/diary` bij te werken. Die schrijft in je oefenmap alleen `last-export.json` (een moment en drie totalen), en nooit met `--out` in je oefenmap.

Wil je toch dat Claude iets doet, dan zet je zelf een override: `! node .claude/hooks/skill.mjs override ood.overerving 30 "reden"`. Die wordt gelogd en staat in het dagboek.

## Werk en onderdelen

De harnas kijkt waar je aan werkt, en zegt dat bij de start van een sessie. Een **oefening** herkent hij aan de map, **beoordeeld werk** aan het pad dat je één keer opgaf, een **PBI** aan het nummer in je branch. Weet hij het niet, dan vraagt hij het één keer. Je kunt het ook zelf zeggen, met een PBI, het pad naar een functioneel ontwerp of een titel:

```text
werk: 4127 Reservering annuleren
```

Een groter stuk werk wordt verdeeld in onderdelen. Claude stelt ze voor, de harnas rekent uit wie wat bouwt, en jij zegt of het klopt:

```text
[leerharnas] PBI 4127 Reservering annuleren
  Claude bouwt: Gebruikersscherm (Web/**)
  jij bouwt: Overlap weigeren (Datum en tijd, Unit tests)
  probeer eerst zelf: Kosten per type (Polymorfie, nieuw)
  Klopt dit? ja: typ "ja, klopt" · anders: zeg wat er anders is
```

- **Claude bouwt** een onderdeel alleen als je élke vaardigheid erin op L4 hebt. In beoordeeld werk moet je docent elke vaardigheid ook hebben goedgekeurd ([Uitbesteden](#beoordeeld-werk)). Claude vraagt eerst welke aanpak je verwacht, schrijft alleen in de bestanden die achter het onderdeel staan en laat je de wijziging zien. Zit er toch iets in dat nog niet op L4 staat, dan weigert de guard die regels en blijft daar een `TODO(human)` staan voor jou. Regels van jou met zo'n vaardigheid haalt Claude ook niet weg. Claude schrijft er alleen met Edit of Write, niet via de shell: zo weet de harnas welke regels van wie zijn.
- **Jij bouwt** de rest, met de hulp die bij het niveau hoort. Zit er een vaardigheid in zonder niveau, dan probeer je het eerst zelf.
- De verdeling geldt pas na jouw eigen "ja, klopt": een bericht zonder iets erbij, meteen na de verdeling. Zeg je meer, zoals "ja, behalve de kosten", of komt je ja later, dan geldt er nog niets en vraagt de harnas het opnieuw. Klopt er later iets niet meer, zeg het dan; Claude past het onderdeel aan en de harnas vraagt het opnieuw.
- Met `af: <onderdeel>` meld je een onderdeel af, met `werk: klaar` het hele werk. Noem je alleen wat je maakte, zoals `af: te laat terugbrengen weigeren`, dan kiest de harnas het onderdeel waarvan je de bestanden wijzigde, met de vaardigheid die in je nieuwe code staat. De code van een eis werkt ook: `af: R2: boete na 21 dagen`. Weet de harnas het niet zeker, dan vraagt hij het je. `! node .claude/hooks/skill.mjs work` laat zien hoe het ervoor staat.
- **Aan de onderdelen ziet de harnas ook dat iets in een nieuwe situatie lukt.** Lukt een vaardigheid zonder hint in een tweede onderdeel, dan telt dat voor L4 (zie [Doorstromen](#doorstromen-en-herhalingen)). Verdeel daarom liever per functie (bestellen, betalen) dan per soort product (klassendiagram, tests).

Een oefening heeft geen onderdelen: daar bepaalt de map de vaardigheid. In beoordeeld werk noem je de onderdelen zelf, of neemt Claude de eisen van de opdracht letterlijk over. De titel, de onderdelen, de taaknamen en je uitleg van een PBI, een ontwerp of eigen werk blijven op je computer; naar het dashboard gaan alleen de cijfers.

## Beoordeeld werk

Sommig werk wordt beoordeeld, bijvoorbeeld de eindopdracht van een vak. Je instelling bepaalt hoeveel AI daar mag helpen. Bij CHE staat de OER (art. 7.11) bijvoorbeeld AI-niveau 1 toe: AI als hulpmiddel, "bijvoorbeeld om ideeën te genereren of structuur aan te brengen", met een verantwoording van hoe je het gebruikte. Code of tekst die AI maakte in beoordeeld werk geldt als fraude. De harnas herkent beoordeeld werk niet vanzelf: je noemt de paden van dat werk één keer zelf, bijvoorbeeld de map van de repo:

```text
! node .claude/hooks/skill.mjs setting graded add "C:/Users/<jij>/source/repos/<opdracht>"
```

In die paden:

- **Geldt de hintladder van L2 voor elke vaardigheid**, ook voor een op L3 of L4, met de vasttimer. Hij gaat tot trede 4 (`setting graded maxRung` kan hem lager zetten). Een uitwerking (trede 5) is daar nooit beschikbaar. Vraag je erom, dan weigert Claude, met een verwijzing naar de OER.
- **Is trede 4 een voorbeeld van hooguit 5 regels over een ander onderwerp.** Het implementeert niets wat de opdracht vraagt. Je typt je eigen code, en je plakt het voorbeeld nooit.
- **Schrijft Claude geen inhoud**, op geen enkel niveau: geen code, tekst, diagram, Dockerfile of pipeline, en geen commit of push (versiebeheer wordt ook beoordeeld). De enige uitzondering is het AI-logboek: na `/diary` vraagt Claude "AI-verantwoording nu committen en pushen?", en na jouw ja draait het `commit-log.mjs`, dat alleen de logmap commit, met een vaste boodschap, en weigert als er iets anders gestaged staat. Je eigen werk commit je zelf. Claude bouwt of test daar niet. De guard blokkeert het, ook vanuit een sessie in een andere map, en er is geen override. Jij typt alles en draait de tests zelf. Lezen mag. De uitzonderingen zijn de vaste tooling en de grijze zone, hieronder.
- **Mag vaste tooling wel.** Daar maakt een generator of een officieel sjabloon de inhoud, niet de AI: `dotnet new` (sln, console, classlib, nunit, xunit, gitignore), `dotnet sln add`, `dotnet add reference` of `package`, `git init`, `git remote add`, `git branch -m`, `mkdir`, en `node .claude/hooks/scaffold.mjs arc42 <map> --from <zip>`. Dat laatste zet het officiële [arc42](https://arc42.org)-sjabloon ongewijzigd in een nieuwe of lege map, gecontroleerd met een vaste sha256. De harnas downloadt de zip niet zelf; zonder `--from` toont het script de link en het `curl`-commando, naar een tijdelijke map buiten de opdracht. Elk zo'n commando krijgt een regel "tooling (geen AI-inhoud)" in het logboek. Al het andere blijft geblokkeerd.
- **Geldt de grijze zone zoals jij die kiest.** Sommig werk is alleen vorm, geen inhoud: een betere naam, een bestand in een andere map, de opmaak van je tekst, de ID's van je testplan bij je tests. Op de [instellingenpagina](settings-page.md#de-grijze-zone-besluiten-van-24-december-2026) kies je wat Claude daar mag, onder *Ordenen* en *Handwerk* (allebei standaard aan). Alleen op AI-niveau 1, alleen als je erom vraagt, en elke handeling wordt een regel in het AI-logboek. De guard controleert elke wijziging: alleen de vorm mag veranderen, nooit de inhoud. Onder *Uitbesteden* (standaard uit) mag Claude bouwen voor een vaardigheid die je in dit project zelfstandig liet zien, zodra je docent het goedkeurde met een pull request in de repo van de opdracht (zie hieronder).
- **Tellen taken en uitleg in eigen woorden gewoon mee.** Wie de eigen code kan uitleggen, kan die ook verdedigen.
- **Komt elk antwoord in een AI-logboek**, in `ai-verantwoording/` in de repo. De hooks schrijven het, nooit Claude:
    - `logboek.md`: een regel per antwoord, met de tijd, de sessie, de vaardigheid, de trede en de soort hulp (vraag, concept, schets, codevoorbeeld, review, tooling). De laatste kolom is van jou: wat je ermee deed en hoe je het controleerde. `/diary` vraagt erom, en je antwoord komt letterlijk in die kolom. De hook controleert eerst dat de woorden van jou zijn; Claude schrijft daar nooit.
    - `sessies/<datum>-<sessie>.md`: je prompts en de tekst van Claude in die sessie, zonder de uitvoer van tools. Claude Code heeft geen deellink naar een sessie, dus deze export komt daarvoor in de plaats. Een privacyfilter haalt e-mailadressen, je thuismap (wordt `~`) en de berichten van de hooks weg.
    - `README.md`: het AI-niveau, de ladder, een APA-verwijzing en hoe de export tot stand komt. Hij wordt één keer geschreven; daarna is hij van jou.

**Dicht vanuit andere mappen.** Een vraag over de opdracht die je in een andere map stelt, bijvoorbeeld in de repo van deze site, krijgt geen trede-grens en geen regel in het logboek. Dat gat sluit je met een poort op gebruikersniveau:

```text
node harness/install.mjs <map met de harnas> --user-guard
```

Die schrijft alleen in `~/.claude/`, nadat hij het plan heeft laten zien. Vanaf dan wordt in elke andere map een prompt die de opdracht noemt tegengehouden, en elke tool op de paden ervan geweigerd, ook lezen. De setup zelf (`.claude/` en `CLAUDE.md` daar) blijft open. Met `--remove` haal je hem weer weg. Een algemene vraag zonder de naam, zoals "hoe werkt een Mermaid-klassendiagram?", ziet een hook niet. Daarom vraagt een regel in `~/.claude/CLAUDE.md` Claude om eerst na te gaan of het over de opdracht gaat.

**Werk tussen sessies.** Werkte je in je IDE aan de opdracht terwijl er geen sessie liep? Dan noemt de volgende sessiestart de gewijzigde bestanden, met de vaardigheid waar ze bij horen: via de paden van een vaardigheid, of via de inhoud (een Mermaid-`classDiagram` hoort bij `uml.klassendiagram`). Claude stelt dan per afgerond onderdeel een taak voor.

**Uitbesteden: Claude bouwt wat jij al kunt, als je docent het goedkeurt.** Dit staat uit. Zet je het aan op de [instellingenpagina](settings-page.md#uitbesteden-de-goedkeuring-van-de-docent), dan mag Claude in de opdracht bouwen voor een vaardigheid waarbij dit alle drie klopt:

1. Je hebt haar op L4 (of op L3, als je dat daar kiest).
2. Je maakte in deze opdracht zelf een taak ervan, zonder hint over die vaardigheid, en je uitleg is goedgekeurd.
3. Je docent keurde haar goed, met een pull request in de repo van de opdracht.

Je vraagt erom op een van twee manieren. Je begint een bericht met "uitbesteden", de vaardigheid en de bestanden: "uitbesteden ood.klassen-properties: Domain/Bank.cs". Met "niet uitbesteden" neem je het terug. Of je werkt met [onderdelen](#werk-en-onderdelen): is elke vaardigheid van een onderdeel goedgekeurd, dan staat het bij *Claude bouwt*, en dat geldt na je "ja, klopt".

Claude schrijft daar alleen regels die bij het uitbestede horen. Zit er een andere vaardigheid in, dan weigert de guard die regels. In een tekst verandert Claude alleen het diagram, nooit je zinnen. Claude mag zijn eigen werk ook bouwen, testen en draaien; `check.mjs` blijft van jou, en git mag alleen via de vaardigheid Git. Elk bestand staat met het aantal regels en de link naar de pull request in het AI-logboek, ook als een sessie halverwege stopt. Staat in de `README.md` van dat logboek nog dat Claude niets schreef, pas dat dan zelf aan: de harnas zegt het je één keer.

Elke opdracht heeft haar eigen onderdelen, logboek en goedkeuringen, dus een volgende opdracht begint weer dicht. Dekt het pad dat je opgaf meer projecten, zoals een map met al je opdrachten? Voeg dan eerst de map van de opdracht zelf toe.

Op AI-niveau 0 (`setting graded aiLevel 0`) geeft Claude bij dat werk geen enkele hulp. Vraag je docent welke delen van een assessment op niveau 0 zijn en welke op niveau 1. Het onderzoek legt de keuzes uit in [§10.8](research/build-log.md#108-herziening-van-13-november-2026-beoordeeld-werk-volgens-de-oer).

## Taken en uitleg in eigen woorden

**Een taak begint** als je aan nieuw werk begint. De harnas gaat alleen af op vaste signalen, nooit op een trefwoord: code gewijzigd in een andere opdrachtmap, `check.mjs` in een andere map, of de volledige naam van een andere opdrachtmap (zoals `10-artsen-en-patienten`) of een `#id` van een andere vaardigheidsfamilie in je bericht. Dan beginnen de hintladder en de tijd van de taak opnieuw. Gewone hulp sinds de vorige taak hoorde bij werk dat je niet afmaakte: die telt niet voor de nieuwe taak, maar wordt gelogd als `help-dropped`, zodat je hem nog ziet.

**Draai eerst `check.mjs`.** Kies je een opdracht, dan geeft Claude je `! node .claude/hooks/check.mjs <map>`. Draai hem vóór je code schrijft: die eerste run is het begin. Schreef je de code toch eerst, en is de eerste run meteen helemaal groen? Dan telt het toch als taak, zolang je de code in deze sessie hebt gewijzigd.

Een taak wordt gelogd als een test van rood naar groen gaat (`check.mjs`), als je hem zelf afmeldt (`done`, of een bericht dat begint met `af: <onderdeel>`, zonder commando), of als je in de chat zegt dat de tests groen zijn. Werk zonder test, zoals een klassendiagram, knip je op in **onderdelen met een naam**: "de klasse Product", "de overerving naar de producttypes". Elk afgerond onderdeel is een eigen taak, met een eigen uitleg. Kleine stappen met een naam helpen het leren en een eerlijk beeld van wat je kunt; opknippen om meer taken te krijgen niet ([onderzoek §10.10](research/build-log.md#1010-herziening-van-13-november-2026-nacht-de-eerste-sessies-aan-de-eindopdracht)). Zonder `#id` in dat bericht kiest de harnas de vaardigheid zelf als je een onderdeel noemt, of als je bestanden wijzigde van een onderdeel dat je bevestigde. Anders gokt hij (uit je woorden, daarna uit het nieuwste gewijzigde bestand) en vraagt hij je eerst om te bevestigen: "ja", een andere vaardigheid met `#id`, of "nee". Bij beoordeeld werk telt `af:` alleen als er sinds de vorige taak van die vaardigheid een bestand in de opdracht is gewijzigd. Hij telt pas mee na een uitleg **in je eigen woorden**, met twee sleutels:

1. Claude beoordeelt de inhoud en zet `[uitleg-ok <tid>]` of `[uitleg-nee <tid>]`. Bij `uitleg-nee` noemt Claude eerst wat al klopt, en stelt dan één vervolgvraag die naar het gat wijst: een vervolgvraag, geen afwijzing. De eis blijft even streng. De vraag hangt af van wat er gebeurde. Na hulp (trede 1 of hoger): over het concept van de hoogste hint, want daar zat je vast. Na een mislukte poging zonder hint (rood of een compileerfout): waarom werkt het nu, en waarom de eerste poging niet? Meteen groen: één vraag naar het principe van de opdracht. Claude vraagt door tot het principe klopt.
2. De Stop-hook controleert je eigen woorden: **al je berichten sinds de taak is gelogd, samen**. Een antwoord in drie korte berichten telt als één. Samen moeten ze minstens 12 woorden buiten code hebben, een *waarom* (omdat, doordat, zodat …, of een redenering "als …, dan/zou …" in één zin), en ze mogen niet uit Claude's tekst zijn overgenomen. Een bericht van vóór het loggen telt niet mee.

**Een taak telt voor elke vaardigheid die erin zit.** Een test die slaagt omdat je een lus, een datum en een eigen exception goed gebruikt, laat meer zien dan "unit tests". De harnas ziet dat aan je code, aan een hint die over een begrip ging en aan het onderdeel, en noemt er hooguit twee. Legt jouw uitleg ook die keuzes uit, dan telt de taak daar ook voor; ongeveer één zin per vaardigheid is genoeg. Had je er veel hulp bij nodig (trede 3 of hoger), dan telt de taak daar altijd mee, als niet gelukt.

De uitleg hoort **direct** na het groen worden. Een volgende taak in dezelfde map mag eerst, en één bericht mag meer taken uitleggen. Begin je aan een andere opdracht, of eindigt de sessie, dan **vervalt** de taak: hij telt niet mee en staat op het dashboard als overgeslagen. Ging een goedgekeurde uitleg verloren door een fout van de harnas, dan herstel je hem met `replay`.

Een test die al eens groen was, rood werd en weer groen is, is **herstel van een regressie** en telt niet als nieuwe taak.

**Eerst lof, in eerlijke woorden.** Na een groen zegt `check.mjs` eerst wat lukte en welke vaardigheid, en nodigt daarna uit tot de uitleg. "Zelfstandig" betekent alleen trede 0. Op trede 1–2 zegt de harnas "gelukt met hulp tot trede N"; op trede 3–4 "afgerond met hulp tot trede N", en dat telt als niet gelukt. In beide gevallen zegt hij waar het leren zat: het concept van de hoogste hint. Moeite is hier het doel, geen falen; dat zegt de harnas één keer, bij je eerste sessiestart. Een uitwerking (trede 5) is afgerond, maar telt als niet gelukt: dan leg je de uitwerking terug uit.

**Hulp over een ander concept** wordt ook bij dat concept gelogd. Stel dat Claude je helpt met de syntax van een lus, tijdens een opdracht over overerving. Dan zet Claude `[trede N #id]`, met het id van de vaardigheid van de lus. De taak houdt die trede, want je maakte hem met die hulp. Maar voor je niveau telt die hulp bij de lus, niet bij overerving: omhoog en omlaag kijken alleen naar hulp over de vaardigheid zelf. Het concept krijgt een eigen event, `concept-help`: `status` laat het zien, en het telt als bewijs voor een voorstel voor een microvaardigheid. De statusregel die Claude bij elke prompt ziet, toont de gegeven hulp voor deze taak, ook op L3 (`gegeven hulp: trede N`); op L2 ook de ontgrendelde trede.

**Een review na een taak** is een keuze, en gaat alleen over je eigen code. Claude biedt hem aan met een onderwerp en een tijdsinschatting, en jij kiest. Een vraag over een alternatief wordt een experiment: je bouwt het om, draait `check.mjs` en zet het terug, zodat de uitkomst echte feedback is. Er komt geen review na de melding van een uur actieve tijd, of als de taak al trede 2 of hoger kostte. Na één fout antwoord, of als je zegt dat je het niet snapt, geeft Claude direct het concept in plaats van nog een vraag. Hulp in een review wordt gemarkeerd met `[review-trede N #id]`, met het id van het concept. Die telt niet voor je volgende taak over iets anders, maar wel voor de volgende taak over hetzelfde concept: hetzelfde id, de hoofdvaardigheid of een microvaardigheid ervan. Zonder geldig id, of als je intussen aan nieuw werk begon, telt hij als een gewone trede.

**Een voorstel voor een microvaardigheid** komt van de harnas zelf, net als een voorstel om door te zetten. Daarvoor is bewijs uit deze sessie nodig dat je bij dat deel echte hulp nodig had: hulp op trede 2 of hoger in een review of over een ander concept, of een taak die trede 2 of hoger kostte. Claude noemt het deel en de trefwoorden; de harnas controleert ze en laat je zien:

```
[leerharnas] Microvaardigheid toevoegen? ood.associaties.<deel> (titel) onder ood.associaties, op L2 Begeleid
  waarom: taak <tid> van ood.associaties kostte trede 2
  trefwoorden: …
  wat verandert: dit deel krijgt een eigen niveau en een eigen hintladder; ood.associaties blijft op L3
  ja: typ "ja, toevoegen" · nee: typ "nee"
```

Alleen jouw eigen "ja, toevoegen" (of "yes, add") voegt hem toe, op het niveau van de hoofdvaardigheid min 1. Er gaat niets automatisch omlaag: één moeilijk moment is zwak bewijs, dus jij beslist.

## Doorstromen en herhalingen

- **Omhoog** beslis jij, op bewijs. Het bewijs is de laatste 10 uitgelegde taken **sinds de vorige niveauwijziging**, plus de taak die de vaardigheid plaatste, zodat dezelfde taken nooit twee promoties dragen. Taken van een andere vaardigheid waarin je deze gebruikte, tellen mee als je uitleg dat deel dekte. Alleen hulp over de vaardigheid zelf telt.
  - **L0 → L1:** twee voorbeelden goed uitgelegd en voorspeld.
  - **L1 → L2:** drie taken met hooguit trede 1 (gaten gevuld).
  - **L2 → L3:** ongeveer 85% gelukt (hooguit trede 2) over minstens 5 taken, en minstens de helft met hint 0–1.
  - **L3 → L4:** drie keer trede 0, op minstens 2 dagen en in **2 situaties**. Een andere situatie is een ander onderdeel van hetzelfde werk, zoals eerst Bestellen en later Betalen, of een ander soort werk: de oefeningen, je eindopdracht, een PBI, een ontwerp of eigen werk. Alle oefeningen samen zijn één situatie.
  - **Een nieuwe situatie vinkt de harnas zelf af.** Lukt de vaardigheid daar zonder hint en keurt Claude je uitleg goed, dan is dat genoeg. Je maakt er geen aparte oefening voor. Een taak zonder onderdeel telt naast een onderdeel van hetzelfde werk niet als nieuwe situatie: verdeel een opdracht dus eerst.
  - **Het ontwerpdoel:** wie dagelijks oefent en de stof beheerst, haalt L4 in ongeveer 3 sessies op 2 dagen. Een test bewaakt dat.
  - **Zijn de opdrachtmappen van een vaardigheid op L3 op en heb je geen ander werk,** dan wijst Claude een bestaande volgende oefening aan: een andere opdracht van het vak, of een vraag uit een oefentoets. Een oefentoetsvraag telt mee als je hem zonder hulp maakt, nakijkt met het antwoordmodel, uitlegt en afmeldt met `done`. Noem je de oefentoets eerst als werk (`werk: oefentoets 1`), dan is dat ook een nieuwe situatie. Claude verzint nooit zelf een opdracht.
  - **Sprong:** vanaf L2 mag het bewijs een sprong dragen als ook het volgende criterium klopt, bijvoorbeeld L2 → L4 als de vaardigheid in twee situaties zonder hint lukte. Zit je er dicht bij, dan zegt de harnas dat bij het voorstel voor L3: na "ja, doorzetten" begint het tellen voor L4 opnieuw, dus wachten kan sneller zijn. Vanaf L0 en L1 gaat het per stap, omdat een voorbeeld of skelet hulp vooraf was.
- **Het voorstel** komt direct na de uitleg die het criterium haalt. De harnas laat het zelf zien, met het bewijs en wat er verandert:

  ```
  [leerharnas] Doorzetten? ood.klassen-properties L2 → L3
    bewijs: 5 van 5 gelukt (trede 1, 1, 2, 1, 1), op 1 dag(en), in 05-de-auto, 06-studenten
    wat verandert: geen hintladder meer: Claude geeft niets vooraf en geeft pas feedback na je poging
    ja: typ "ja, doorzetten" · nee: typ "nee" · terugdraaien kan altijd met set
  ```

  Typ je "ja, doorzetten", dan zet de harnas het niveau en meldt het met ↑ en het bewijs. Dat werkt alleen op jouw eigen prompt, nooit op tekst van Claude. Zeg je "nee" of "later", dan komt het voorstel pas terug na een nieuwe taak die het criterium opnieuw haalt. `set` werkt ook nog.
- **Hoe ver is het volgende niveau?** Na elke taak, bij `status` en bij de sessiestart toont de harnas dat in stappen, nooit als percentage:

  ```
  ↗ ood.encapsulatie L3 → L4: zonder hint 2/3 · dagen 2/2 ✓ · nieuwe situatie ○
  ```

  Ontbreekt alleen de nieuwe situatie nog, dan zegt de harnas waar je die vindt ("nog één keer zonder hint, in een ander onderdeel of in ander werk"). Lukt het daar, dan zie je dat meteen:

  ```
  [leerharnas] ✓ Nieuwe situatie: Encapsulatie lukte zonder hint in Bestellen (Webwinkel) en Betalen (Webwinkel). Die stap naar L4 is afgevinkt.
  ```

- **Omlaag** volgt het bewijs, als `autoDemote` aan staat: bij minstens 4 uitgelegde taken met minder dan 70% gelukt, of de laatste 2 niet gelukt. "Gelukt" telt de hulp binnen de eigen familie: hulp over een ander concept (`[trede N #id]`) is geen mislukking van deze vaardigheid. Omlaag wacht tot er geen uitleg van die familie meer openstaat, en wordt opnieuw gecontroleerd op het bewijs van dat moment. Een microvaardigheid zakt meteen één niveau. Bij een hoofdvaardigheid beslist eerst de **demotie-analist**: een agent die alleen leest, de testuitvoer, je code en het transcript bekijkt, en bepaalt of het probleem in één deelpatroon zit (dan zakt of ontstaat alleen die microvaardigheid) of breed is (dan zakt de hoofdvaardigheid). Ging de hulp eigenlijk over een bestaande microvaardigheid van een andere familie, dan mag de analist die kiezen. De harnas leest het oordeel zelf uit het rapport van de analist: geen JSON in de chat. Zakken er binnen 14 dagen twee microvaardigheden van dezelfde ouder, dan zakt de ouder ook. Je krijgt één rustige regel, "extra steun voor …", en kunt het terugdraaien met `set`.
- **Herhalingen** krijg je alleen op L4, met Fibonacci-intervallen: 1, 2, 3, 5, 8, 13 … dagen. Er zijn geen losse herhaaloefeningen. Komt zo'n vaardigheid langs in je werk als de herhaling klaarstaat, dan doe je dat deel zelf, zonder AI. Je eerstvolgende taak bepaalt de uitkomst: trede 0 is geslaagd (een stap verder), trede 1–2 wankel (gelijk), meer hulp is mislukt (twee stappen terug). Komt hij niet langs, dan gebeurt er niets; de oefentoetsen zijn het vangnet.

## Het dagboek

**Voor de start is geen commando nodig.** De hooks starten de sessie zelf als je Claude Code opent. Je eerste bericht wordt gelogd als het plan, en het getal dat je geeft als Claude naar je zelfvertrouwen (1–5) vraagt, als je zelfvertrouwen vooraf. Het dagboek vergelijkt dat getal met wat er gebeurde.

Als je stopt, schrijft `/diary` de feiten van de sessie op, en jij de reflectie: wat je leerde, wat verwarrend was, en hoe zeker je bent. Je hoeft nergens om te vragen: "klaar", "ik wil stoppen" of "laten we afronden" is genoeg. Claude vraagt dan alles in **één bericht**: open uitleg, 2 tot 3 **controlevragen** over de concepten van deze sessie, de drie reflectievragen, en bij beoordeeld werk de logboekvraag. Controlevragen beantwoord je uit het hoofd, en ze vragen naar een reden of een toepassing in je eigen werk. Je krijgt per antwoord feedback; een open antwoord is geen falen, maar wat de volgende keer terugkomt. Zonder dagboekentry laat de Stop-hook de sessie niet sluiten (hooguit twee keer per stopverzoek).

Sloot je een sessie zonder dagboek, bijvoorbeeld door het venster te sluiten? Dan biedt de volgende start een kort inhaaldagboek aan voor die sessie: de harnas toont het aanbod zelf ("ja, inhalen" of "nee"). Het telt alleen als aangeboden in een sessie waarin je iets schreef; na je antwoord komt het niet terug.

Met een dashboard (`dashboardRepo` staat op het pad van je clone) staat er boven de drie reflectievragen een waarschuwing: *"Let op: je antwoorden komen letterlijk, met een vertaling, op het openbare dashboard."* Een privé-optie is er dan niet. Wat niet online mag, zet je in `.learning/private.json`. Zonder dashboard (`dashboardRepo` niet ingesteld, of `off`) zegt de regel juist dat je antwoorden in je map blijven: er gaat niets online tot je zelf een dashboard instelt en publiceert.

Daarna vraagt Claude: **Dashboard nu bijwerken?** Bij ja werkt Claude het dashboard in dezelfde sessie bij, tot en met een pull request, en die merge je zelf. Bij later gebeurt er niets. Zie [Na het dagboek](progress-dashboard.md#na-het-dagboek), ook als je geen dashboard gebruikt.

Waarom het zo werkt, staat in het [onderzoek](research/index.md), vooral §2 en §5.
