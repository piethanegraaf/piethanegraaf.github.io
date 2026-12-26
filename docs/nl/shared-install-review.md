---
title: "Review: één installatie van de leerharnas per gebruiker in plaats van een kopie per map"
description: "Waarom kopieën van de harnas uit elkaar lopen, vier manieren om haar één keer per gebruiker te installeren (een update-alles-commando, gedeelde code met kleine verwijsbestanden, een plugin voor Claude Code, hooks op gebruikersniveau), en de optie die gebouwd is: --shared."
---
# Review: één installatie per gebruiker in plaats van een kopie per map

*24 december 2026. Status: optie B is gebouwd, achter de optie `--shared`; een kopie per map blijft de standaard. Wat nog een test in een echte sessie nodig heeft, staat aan het eind.*

## Samenvatting

- **Het probleem.** `install.mjs` kopieert de harnas naar elke map: 37 bestanden, waarvan 32 code. Een update bereikt één map tegelijk, dus de mappen lopen uit elkaar. Op de computer van de auteur draaiden vier mappen met de harnas op 24 december 2026 drie versies van de code.
- **Vier opties:** A, een kopie per map met een commando "alles bijwerken"; B, de code één keer per gebruiker met een klein verwijsbestand per script in elke map; C, een plugin voor Claude Code; D, hooks op gebruikersniveau in `~/.claude/settings.json`.
- **Gebouwd: B, als keuze.** `install.mjs <map> --shared` zet de code één keer in `~/.claude/leerharnas/harness/`. De map houdt een verwijsbestand van ongeveer 1 KB voor elk van de negen scripts die starten, plus haar eigen regels, skills, instellingen en register. Eén update van de code bereikt elke map die haar gebruikt.
- **De regels blijven per map.** De regeltekst is ongeveer 40.000 tekens, en Claude Code begrenst de context die een hook kan toevoegen op 10.000. Ze blijft dus een bestand in de map, net als de skills. Na een update van de gedeelde code zegt de sessiestart van een andere map wanneer haar regels achterlopen.
- **Onveranderd:** de commando's (`node .claude/hooks/skill.mjs …`, `/diary`), het register in de map, het plan en de backup van de installer, de controle op lopende sessies (#30), en geen netwerkverkeer.
- **Een plugin (C) is de route voor andere studenten, later.** Die lost hetzelfde probleem op voor mensen die deze repo niet clonen, maar hij hernoemt de skills (`/leerharnas:diary`), zijn updates slaan het plan en de backup van de installer over, en hij kan de regeltekst ook niet meenemen.

## Het probleem

Bevinding 4 van de [architectuurreview van de instellingenpagina](architecture-review.md): de code wordt naar elk project gekopieerd, dus versies kunnen uit elkaar lopen.

Hoe het nu werkt: `node harness/install.mjs <map>` schrijft de hooks, de kern, de berichten, de skills, de agent, de regels en de hooks in `settings.json` naar de map. Een manifest houdt van elk bestand een vingerafdruk bij, en `--update` vervangt wat veranderd is, na een plan en met een backup. Dat gaat map voor map.

Waar dat toe leidde, op de computer van de auteur op 24 december 2026:

- Vier mappen met de harnas draaiden drie versies van de code.
- De oudste liep 24 commits van de harnas achter op `main`. Ze had nog de indeling van vóór 16 november, zonder `.claude/core/`.
- De repo van een beoordeelde opdracht heeft zijn 30 harnasbestanden in git, dus elke update is daar ook een commit.

De gevolgen: een fix in de guard bereikt een map pas als iemand daar `--update` draait. Een vergeten map houdt oude regels zonder dat iemand het ziet. En het register van één student mengt sessies onder verschillende versies van de regels, en dat telt voor het onderzoek.

```mermaid
flowchart LR
  R["De repo van de harnas"] -->|"install / --update, per map"| A
  R -->|"install / --update, per map"| B
  R -->|"install / --update, per map"| C
  subgraph A["Map 1"]
    A1["37 bestanden:<br/>hooks, kern, berichten,<br/>skills, regels"]
  end
  subgraph B["Map 2"]
    B1["37 bestanden, oudere versie"]
  end
  subgraph C["Map 3"]
    C1["37 bestanden, nog ouder"]
  end
```

## Randvoorwaarden

| Gebied | Regel | Gevolg |
|---|---|---|
| Harnas | Geen netwerkverkeer, geen `eval`, geen shell-interpolatie van invoer; `install.mjs` overschrijft nooit zonder backup en toont eerst wat er gebeurt | Een update blijft een stap die de student zelf start en ziet |
| Regels | De regeltekst van een map hangt af van haar kaart, taal en instellingen, en is ongeveer 40.000 tekens | Ze kan niet uit een hook komen (grens van 10.000 tekens), dus ze blijft een bestand in de map, geïmporteerd vanuit `CLAUDE.md` |
| Commando's | `node .claude/hooks/skill.mjs …` en `/diary` staan in de regels, de skills, de docs en de gewoontes van de student | Ze moeten blijven werken zoals ze zijn |
| Guard | De eigen bestanden van de harnas en het register zijn dicht voor Claude; `~/.claude/leerharnas/` is al dicht (#61) | Gedeelde code moet net zo dicht zijn |
| Sessies | Een update mag de code onder een lopende sessie niet zonder waarschuwing veranderen (#30) | Met gedeelde code geldt dat voor elke map die haar gebruikt |
| opencode | Experimenteel, met een eigen indeling | Mag niet stukgaan; mag zijn kopie houden |
| Privacy | Geen paden van de computer in gepubliceerde inhoud | Een map in git mag geen pad van een thuismap krijgen |

## Opties

### A. Een kopie per map, met "alles bijwerken"

De installer houdt een lijst van mappen bij, en één commando werkt ze allemaal bij.

- **Voor:** er verandert niets aan hoe de code laadt. Elke map werkt op zichzelf, ook op een andere computer of als zip.
- **Tegen:** nog steeds één kopie per map, dus een map die gemist wordt of offline is, loopt weer achter. De kopieën in git blijven. Het bestrijdt het symptoom.

### B. De code één keer per gebruiker, een verwijsbestand per script in de map (gebouwd)

De code gaat naar `~/.claude/leerharnas/harness/`. In de map wordt elk script dat start (de vijf hooks, plus `skill.mjs`, `check.mjs`, `scaffold.mjs` en `commit-log.mjs`) een verwijsbestand van ongeveer 1 KB. Dat vertelt het gedeelde script voor welke map het werkt, en start het dan.

- **Voor:** één kopie, dus elke map draait meteen dezelfde code. De commando's blijven hetzelfde, net als de hooks in `settings.json`. De regels, skills en het register blijven per map. De installer houdt zijn plan, zijn backup en zijn controle op lopende sessies. Een verwijsbestand bevat geen pad van de computer, dus een map in git bevat niets persoonlijks.
- **Tegen:** een map hangt af van `~/.claude/leerharnas/harness/`. Een nieuwe computer of een verse clone heeft daar eerst de installatie nodig; tot die tijd staat de harnas in die map uit, en de sessiestart zegt dat. Een update van de gedeelde code merkt elke map tegelijk, dus de controle op lopende sessies moet ze allemaal bekijken. De regels en skills volgen nog per map.

### C. Een plugin voor Claude Code

Een plugin is een map met `.claude-plugin/plugin.json`, `hooks/hooks.json`, `skills/` en `agents/`, geïnstalleerd vanuit een marketplace. Op gebruikersniveau geïnstalleerd staat hij in elk project aan. De feiten die hier tellen (bronnen aan het eind):

- Claude Code kopieert de plugin naar `~/.claude/plugins/cache/<marketplace>/<plugin>/<versie>/`. `${CLAUDE_PLUGIN_ROOT}` wijst naar die versie en verandert bij elke update; `${CLAUDE_PLUGIN_DATA}` is een map die updates overleeft.
- Die variabelen worden ingevuld in hookcommando's en in de tekst van skills, maar niet in commando's die Claude met de Bash-tool draait. De map `bin/` van een plugin staat op het `PATH` van de Bash-tool.
- Skills van een plugin krijgen een voorvoegsel: `/diary` zou `/leerharnas:diary` worden.
- Automatische updates staan standaard uit voor andere marketplaces dan de officiële. Een `version` in `plugin.json` houdt elke gebruiker op die versie.
- Hooks van een plugin komen bij de hooks van de gebruiker en het project, en passende hooks draaien tegelijk.
- De context die een hook toevoegt, is begrensd op 10.000 tekens.

- **Voor:** de gewone manier om de harnas aan andere mensen te geven, met een vertrouwenswaarschuwing bij de installatie en updates via `/plugin`.
- **Tegen:** de regeltekst moet nog steeds in elke map geschreven worden, dus een installatie per map blijft. De namen van de skills veranderen, en daarmee de regels, de docs en de gewoontes. Updates komen van Claude Code, zonder het plan, de backup en de sessiecontrole van de installer. Op gebruikersniveau draaien de hooks in elk project, dus ze moeten zelf uitzoeken of een map de harnas gebruikt. opencode valt erbuiten. En het vraagt een openbare marketplace: een beslissing over verspreiding.

### D. Hooks op gebruikersniveau

De vijf hooks gaan in `~/.claude/settings.json` en wijzen naar de gedeelde code, zoals de poort voor beoordeeld werk (#61).

- **Voor:** geen verwijsbestanden en geen hooks in de `settings.json` van de map.
- **Tegen:** de hooks draaien in elk project, dus ze moeten per map beslissen of ze iets doen. De commando's van de skills hebben nog steeds een pad in de map nodig. Een fout in de gebruikersinstellingen zet de harnas overal tegelijk stil. Het is niet eenvoudiger dan B.

### Vergeleken

| | A | B | C | D |
|---|---|---|---|---|
| Eén kopie van de code | nee | **ja** | ja | ja |
| Commando's en skillnamen onveranderd | ja | **ja** | nee | deels |
| Plan, backup en sessiecontrole bij een update | ja | **ja** | nee | ja |
| Een map werkt zonder de installatie per gebruiker | ja | nee, waarschuwt | nee | nee |
| Regeltekst per map | ja | **ja** | nog nodig | ja |
| Voor mensen die de repo niet clonen | nee | nee | **ja** | nee |

## Het ontwerp (B, zoals gebouwd)

### Wat waar staat

| Waar | Wat |
|---|---|
| `~/.claude/leerharnas/harness/` | De code: `hooks/*.mjs`, `hooks/i18n/*.json`, `core/*.mjs`, `hosts/opencode/messages.mjs` (voor `replay --opencode`), en `leerharnas.json` met een vingerafdruk per bestand en een hash van het geheel |
| `~/.claude/leerharnas/folders.json` | De mappen die haar gebruiken, voor het plan en de sessiecontrole |
| `<map>/.claude/hooks/` | Eén verwijsbestand per script dat start (negen) |
| `<map>/.claude/` | Zoals voorheen: `leerharnas.md`, de skills, de agent, `settings.json`, en `leerharnas.json` met `shared: true` en de hash van de code waarmee haar regels geschreven zijn (`codeHash`) |
| `<map>/.learning/` | Het register, zoals voorheen |

```mermaid
flowchart LR
  subgraph U["~/.claude/leerharnas/ (één keer per gebruiker)"]
    CODE["harness/<br/>hooks, kern, berichten"]
    LIST["folders.json"]
  end
  subgraph F1["Map 1"]
    S1["9 verwijsbestanden"]
    T1["regels, skills,<br/>instellingen, register"]
  end
  subgraph F2["Map 2"]
    S2["9 verwijsbestanden"]
    T2["regels, skills,<br/>instellingen, register"]
  end
  S1 -->|"start, voor map 1"| CODE
  S2 -->|"start, voor map 2"| CODE
  CODE -->|"leest en schrijft"| T1
  CODE -->|"leest en schrijft"| T2
```

### Het verwijsbestand

```js
const target = path.join(os.homedir(), ".claude", "leerharnas", "harness", "hooks", "skill.mjs");
process.env.LEERHARNAS_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
process.env.LEERHARNAS_HOST = "claude-code";
if (!fs.existsSync(target)) { console.error(missing); process.exit(1); }
const real = fs.realpathSync(target);
process.argv[1] = real;
await import(pathToFileURL(real).href);
```

Het vindt de map vanuit zijn eigen plek, dus het bevat geen pad van de computer en verandert niet bij een update. Door `process.argv[1]` zien `commit-log.mjs` en `scaffold.mjs` zichzelf als direct gestart. Zonder de gedeelde code vertelt het verwijsbestand van de sessiestart aan Claude en de student dat de harnas uit staat en hoe je haar terugzet. De andere hooks laten dan elke actie door, zoals in een map zonder de harnas. De CLI stopt met een fout.

### Commando's

```bash
node harness/install.mjs ../mijn-oefenmap --shared --dry-run   # een nieuwe map: toon het plan
node harness/install.mjs ../mijn-oefenmap --update --shared    # een bestaande map: overstappen
node harness/install.mjs ../mijn-oefenmap --update             # houdt de keuze
node harness/install.mjs ../mijn-oefenmap --update --copy      # terug naar een kopie in de map
```

`--shared` en `--copy` zijn er voor Claude Code; opencode houdt een kopie per map.

### Een update

1. Het plan toont de gedeelde bestanden als `~/.claude/leerharnas/harness/…`, met de andere mappen die ze gebruiken.
2. De controle op lopende sessies (#30) bekijkt elke map in `folders.json` als de gedeelde code verandert. Een sessie die in een andere map actief is, stopt de update, behalve met `--force`.
3. Vervangen gedeelde bestanden gaan naar `~/.claude/leerharnas/backup/<tijd>/`, net als die van de poort.
4. De map die de update draait, krijgt meteen haar regels en skills. Een andere map krijgt ze bij haar eigen `--update`; tot dan zegt haar sessiestart dat haar regels achterlopen (haar `codeHash` wijkt af van de hash van de code).

### De guard

- Schrijven in `~/.claude/leerharnas/` werd al geweigerd (#61); dat dekt nu ook de gedeelde code.
- Nieuw: een script van de gedeelde code direct starten wordt geweigerd. Het zou zonder zijn map draaien, dus zonder het register. Lezen blijft vrij.
- Nieuw: een commando dat `LEERHARNAS_ROOT`, `LEERHARNAS_DATA` of `LEERHARNAS_HOST` noemt, wordt geweigerd, behalve als de regel alleen leest (`grep -rn LEERHARNAS_ROOT`). Met die variabelen kun je een script op een andere map richten.

## Overstappen

Er verandert niets tot een map `--shared` krijgt. Per map:

1. `node harness/install.mjs <map> --update --shared --dry-run` toont het plan: de verwijsbestanden, de gedeelde code, en het weghalen van `.claude/core/` en `.claude/hooks/i18n/` (met een backup).
2. Draai het nog eens zonder `--dry-run`. De volgende map krijgt alleen verwijsbestanden; de gedeelde code staat er al.

Een map die op zichzelf moet werken, bijvoorbeeld een repo die ook op een andere computer gecloned wordt, kan een kopie houden. Een repo die zijn harnasbestanden in git heeft, ziet bij de volgende commit het weghalen van de kopieën en negen kleine verwijsbestanden.

## Risico's en wat blijft

| Risico | Maatregel |
|---|---|
| De gedeelde code ontbreekt (nieuwe computer, weggehaald) | De harnas staat in die map uit; de sessiestart zegt dat en geeft het commando dat het herstelt. Dit is fail-open: een guard die alles weigert, zou ook zijn eigen herstel weigeren als Claude dat draait. |
| Een update vanuit een oudere kopie van de repo zet oudere code in elke map | Het plan toont elk gedeeld bestand en de mappen die het gebruiken, en vraagt het eerst. Versies worden nog niet vergeleken: werk bij vanuit een actuele checkout. |
| Een update bereikt sessies in andere mappen | De sessiecontrole bekijkt elke map in `folders.json`. |
| De regels van een andere map lopen achter op de code | De sessiestart daar zegt het, tot haar eigen `--update`. |
| De guard leest de tekst van een commando, niet code die er een bouwt | `node -e "import(…)"`, of een variabelenaam die uit stukken bestaat, ziet hij niet. Dat gold al voor de kopie in de map: de guard is een zelfbindingsmiddel, geen sandbox (zie [SECURITY.md](https://github.com/piethanegraaf/piethanegraaf.github.io/blob/main/SECURITY.md)). |
| Een thuismap achter een link, of gesynchroniseerd tussen computers | Het verwijsbestand start het echte pad van het script. Een thuismap die tussen computers gesynchroniseerd wordt, is niet getest. |

## Tests

`harness/test/shared-install.test.mjs` draait elk geval met een eigen nep-thuismap:

- een nieuwe map met `--shared`: de verwijsbestanden zonder paden van de computer, geen kopie van de code, de manifesten en `folders.json`, en een tweede run die niets verandert;
- de verwijsbestanden draaien de gedeelde code op het eigen register van de map: de sessiestart, de guard, de CLI, `scaffold.mjs` en `commit-log.mjs`;
- een tweede map deelt de code; een update vervangt een ouder gedeeld bestand met een backup, en de andere map hoort dat haar regels achterlopen;
- een update wacht op een lopende sessie in een andere map, behalve met `--force`;
- zonder de gedeelde code: de waarschuwing bij de sessiestart, hooks die doorlaten, een CLI die stopt, en het herstel;
- van een kopie naar gedeeld en terug, met backups;
- `--shared` alleen voor Claude Code, en niet met `--copy` of `--user-guard`;
- de guard op de variabelen van de harnas en op het direct starten van de gedeelde code.

## Nog te testen in een echte sessie

De automatische tests starten de hooks zoals Claude Code dat doet, maar niet in Claude Code zelf. Nog te proberen op Windows:

1. Een echte sessie in een map met `--shared`: het bericht bij de start, een geweigerde schrijfactie naar het register, de Stop-poort, en `/diary`, dat `node .claude/hooks/skill.mjs` draait.
2. Een overgezette oefenmap: eerst `--dry-run`, dan de update, dan een sessie.
3. Een update terwijl in een tweede map een sessie openstaat: de update moet stoppen.

## Beslissingen voor de student

1. Welke mappen overstappen op `--shared`, en of de repo van de beoordeelde opdracht zijn kopie houdt.
2. Een plugin (C) voor andere studenten: later, samen met een beslissing over verspreiding.

## Bronnen

Gelezen op 23 en 24 december 2026:

- Claude Code, [Plugin manifest reference](https://code.claude.com/docs/en/plugins-reference): de indeling, `${CLAUDE_PLUGIN_ROOT}` en `${CLAUDE_PLUGIN_DATA}`, de variabelen die de Bash-tool niet krijgt, `bin/`, en de voorvoegsels.
- Claude Code, [Install and manage plugins](https://code.claude.com/docs/en/discover-plugins): niveaus van installatie en automatische updates.
- Claude Code, [Create a marketplace](https://code.claude.com/docs/en/plugin-marketplaces): bronnen en vastzetten op een versie.
- Claude Code, [hoe plugins laden](https://code.claude.com/docs/en/plugins/loading): de cache op schijf, versies en updates.
- Claude Code, [Hooks](https://code.claude.com/docs/en/hooks): hoe hooks samenkomen en tegelijk draaien, en de grens van 10.000 tekens.
- Claude Code, [Skills](https://code.claude.com/docs/en/skills): waar skills staan en de namen van plugins.
- opencode, [Plugins](https://opencode.ai/docs/plugins/) en [Config](https://opencode.ai/docs/config/): globale plugins en er een per project uitzetten.
