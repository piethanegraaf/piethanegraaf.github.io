---
title: "Architectuurreview: een instellingenpagina met GitHub-login voor de leerharnas"
description: "Opties, afwegingen en de aanbeveling voor eigen instellingen per gebruiker van de leerharnas: een statische instellingenpagina, een privérepo per gebruiker, een offline sync, en wat dat betekent voor de veiligheidsregels."
---
# Architectuurreview: instellingenpagina met GitHub-login

*23 december 2026, met de beslissingen van 24 december. Status: v1 is gebouwd (zie [Instellingenpagina](settings-page.md)); de beslissingen staan aan het eind.*

## Samenvatting

- **Inloggen:** een statische pagina kan de OAuth-login van GitHub niet zelf afmaken: het inwisselen van de code voor een token vraagt een client secret, en de login-endpoints van GitHub sturen geen CORS-headers. v1 gebruikt daarom een **fine-grained personal access token** dat de student maakt voor één privérepo (*Contents: read and write*, met een vervaldatum). Geen backend, geen geheim.
- **Opslag:** een **privérepo per gebruiker** met één `config.json`, die de pagina via de GitHub-API schrijft.
- **De harnas blijft offline:** de hooks halen nooit iets op. `skill.mjs sync` leest het bestand uit een pipe (`gh api … |`) of een download, toont de wijzigingen, en schrijft met `--yes` een lokale kopie in het register. De regel "geen netwerkverkeer in de harnas" blijft overeind.
- **Eén regelcatalogus** stuurt de hooks, de gegenereerde regeltekst en de pagina. De standaardwaarden zijn het gedrag van vóór de pagina, dus er verandert niets tot een student synchroniseert.
- **Beoordeeld werk:** de regels zijn aan te passen, elke wijziging wordt bij de sync een regel in het AI-logboek, en het logboek zelf staat altijd aan.

## Uitgangspunten

De beslissingen van 23 december 2026:

1. Iedere gebruiker logt in met een eigen GitHub-account en heeft eigen instellingen. Er is geen docentenrol.
2. De modi zijn de niveaus L0–L4 (plus *plaatsing open*) en **beoordeeld werk** als aparte modus, elk met een vinkje per regel.
3. De regels van beoordeeld werk mogen worden aangepast, maar elke wijziging komt in het AI-logboek van die opdracht.
4. De instellingen staan in een privérepo per gebruiker, als JSON, bewerkt via de GitHub-API. De hooks blijven lokaal en halen de instellingen daar vandaan.

### De architectuur ervoor

```mermaid
flowchart LR
  subgraph PF["Oefenmap"]
    H["Hooks<br/>session-start, prompt-gate,<br/>guard, reflect-gate"]
    T[".claude/leerharnas.md<br/>regels als tekst"]
    REC[".learning/<br/>skills.json: register en instellingen<br/>state/, diary/"]
  end
  CC["Claude Code"] -->|"draait"| H
  H -->|"leest en schrijft"| REC
  CC -->|"leest bij de start"| T
  L["Student"] -->|"skill.mjs, met !"| REC
```

Wat de review vond:

1. Een login op de site botst met de harnasregel "geen netwerkverkeer": hooks die instellingen ophalen, zouden het netwerk nodig hebben.
2. De instellingen en het register delen één bestand (`skills.json`), dus wie wat mag veranderen loopt door elkaar.
3. De regels zitten verspreid over de guard, de prompt-hook, de Stop-hook en de regeltekst. Eén regel per modus schakelen vraagt één catalogus.
4. De code wordt in elk project gekopieerd, dus versies kunnen uit elkaar lopen. Dat is een apart onderwerp.
5. Sommige instellingen zijn absolute paden op één machine; een centrale config kan die niet bevatten.
6. Integriteit: een wijziging mag niet stil ingaan, zeker niet bij beoordeeld werk.
7. Een GitHub-login op een statische pagina: CORS en het client secret bepalen wat kan.
8. Fijnmazige rechten zijn veiliger dan een OAuth-app met de brede scope `repo`.
9. De tweede host (opencode) moet dezelfde config lezen.

## Randvoorwaarden

| Gebied | Regel | Gevolg |
|---|---|---|
| Harnas | Geen netwerkverkeer, geen `eval`, geen shell-interpolatie; de installer overschrijft nooit zonder backup | De hooks mogen de config niet ophalen |
| CI | Actions gepind, minimale rechten, **geen secrets** | Het inwisselen van een token met een client secret vraagt hosting buiten de CI van de repo |
| Web | Vrije tekst alleen via `textContent`, een strikte CSP, geen externe scripts | De pagina is gewoon JavaScript met één toegestane host |
| Privacy | Geen persoonsgegevens in gepubliceerde inhoud | Het register blijft lokaal; events noemen de repo niet |

## Opties

### Inloggen op een statische pagina

Gecontroleerd op 23 december 2026, in de documentatie van GitHub en met CORS-preflightverzoeken vanaf een neutrale origin:

- Het inwisselen bij de web flow (`github.com/login/oauth/access_token`) vraagt het client secret, ook met PKCE. Dat endpoint en dat van de device flow (`github.com/login/device/code`) antwoorden zonder CORS-headers, dus een pagina in de browser kan ze niet aanroepen.
- De REST-API (`api.github.com`) beantwoordt een CORS-preflight met `Access-Control-Allow-Origin: *` en staat de header `Authorization` toe.
- Een fine-grained personal access token is te beperken tot gekozen repo's, met *Contents: read and write* en een vervaldatum. Het formulier is via de URL vooraf in te vullen; de keuze van de repo niet.
- De gebruikerstokens van een GitHub App verlopen na 8 uur (het refreshtoken na 6 maanden).

| Optie | Geheim | Backend | Rechten | Stappen voor de student | Past in de regels |
|---|---|---|---|---|---|
| A. OAuth-app, web flow | ja | token inwisselen | `repo`: elke repo | 1 klik | nee: geheim en hosting |
| B. GitHub App, web flow | ja | token inwisselen | per repo, kort geldig | 1 klik, na het installeren van de app | nee: geheim en hosting |
| C. Device flow | nee | een CORS-proxy | per app | een code typen | nee: hosting |
| **D. Fine-grained token** | **nee** | **geen** | **één repo, Contents, verloopt** | **eenmalig een token maken en plakken** | **ja** |

**Aanbeveling: D voor v1.** Het vraagt geen geheim en geen server, de rechten zijn zo klein mogelijk, en de CSP van de pagina kan alleen `api.github.com` toestaan. De prijs is twee extra stappen aan het begin (repo maken, token maken), die de pagina zo ver invult als GitHub toestaat. Optie B leidt later naar inloggen met één klik. Daarvoor is een kleine functie nodig die het token inwisselt (bijvoorbeeld Cloudflare Workers of Azure Functions) en het client secret bewaart, buiten GitHub Actions. Dat is een open beslissing.

### Waar de instellingen staan

| Optie | Beoordeling |
|---|---|
| **Een privérepo per gebruiker** | De gebruiker is eigenaar van de gegevens, GitHub houdt de geschiedenis bij, en `gh` kan hem lezen. De pagina weigert een openbare repo. **Gekozen.** |
| Een geheime gist | Niet privé: iedereen met de link kan hem lezen. Afgewezen. |
| Een centrale database | Vraagt een backend, accounts en privacyplichten. Afgewezen. |
| Alleen lokaal, met de hand | Geen pagina en geen overzicht per modus. Blijft als terugval: een gedownloade `config.json` werkt ook. |

### Hoe de hooks aan de instellingen komen

| Optie | Beoordeling |
|---|---|
| De hooks halen op bij de sessiestart | Breekt "geen netwerkverkeer", en voegt bij elke start een manier om te falen en vertraging toe. Afgewezen. |
| Een kloon van de instellingenrepo in de oefenmap | Vraagt git met netwerktoegang, en Claude zou in de kloon kunnen schrijven. Afgewezen. |
| **Een expliciete `sync` die een pipe of bestand leest** | De eigen `gh` van de student doet het netwerkdeel; de harnas leest alleen stdin of een bestand. Offline eerst: een lokale kopie in het register, dat de guard al beschermt. **Gekozen.** |

### De regelcatalogus

Eén catalogus (`harness/core/ruleset.mjs`) bevat elke regel: het id, de modi en standaardwaarden, een titel en tekst in het Nederlands en Engels, en wat hem afdwingt. De hooks vragen `ruleOn(id, modus)`; de regeltekst krijgt een gegenereerd blok; de pagina laadt een bytekopie van hetzelfde bestand (een test houdt die kopie en het JSON Schema bij). De standaardwaarden zijn het gedrag van vóór de instellingenpagina, en de bestaande tests slagen nog steeds.

Niet in v1, kandidaten voor later: de uitleg als tweede sleutel van bewijs (eerder een ontwerpvraag dan een schakelaar), de trede-markeringen, en de MCP-regel van de guard (Claude Code stuurt MCP-aanroepen niet naar die hook).

## Het ontwerp (v1)

```mermaid
flowchart LR
  subgraph Browser
    P["Instellingenpagina<br/>/settings/, statisch, CSP"]
  end
  subgraph GitHub
    API["api.github.com"]
    R["Privérepo<br/>config.json en geschiedenis"]
  end
  subgraph PF["Oefenmap"]
    GH["gh api<br/>de eigen login van de student"]
    S["skill.mjs sync<br/>controle, wijzigingen, --yes"]
    C[".learning/state/config.json<br/>lokale kopie, beschermd"]
    HK["Hooks<br/>ruleOn(id, modus)"]
    LM[".claude/leerharnas.md<br/>blok Je instellingen"]
    AL["AI-logboek<br/>beoordeeld werk"]
  end
  P -->|"fine-grained token"| API --> R
  R -.-> GH
  GH -->|"config.json"| S
  S --> C --> HK
  S --> LM
  S -->|"wijzigingen van beoordeeld werk"| AL
```

```mermaid
sequenceDiagram
  actor L as Student
  participant P as Instellingenpagina
  participant G as api.github.com
  participant S as skill.mjs sync
  participant H as Hooks
  L->>P: repo en token plakken
  P->>G: GET /user, GET /repos/{repo}: privé?
  P->>G: GET contents/config.json
  L->>P: regels aanvinken, opslaan
  P->>G: PUT contents/config.json, met de sha
  L->>S: gh api ... | sync --from -
  S-->>L: de wijzigingen, nog niets geschreven
  L->>S: hetzelfde, met --yes
  S->>S: state/config.json, event config-sync, regels in het AI-logboek
  H->>H: vanaf het volgende bericht: de regels van de lokale kopie
```

De modi in de hooks: de guard en de prompt-hook gebruiken het effectieve niveau van de vaardigheid (een herhaling op L4 die klaarstaat telt als L3), of *plaatsing* voor een nieuwe vaardigheid waarvan de plaatsing open is. In een sessie over beoordeeld werk telt de kolom *beoordeeld* voor elke regel. De sessieregels gebruiken *oefenen* of *beoordeeld*.

## Veiligheid

| Dreiging | Maatregel |
|---|---|
| Een script steelt het token van de pagina | Een CSP met `script-src 'self'` en `connect-src https://api.github.com`, geen inline script, geen externe scripts, geen statistieken op de pagina, en tekst alleen via `textContent`. De security-check houdt `site-src/settings/` aan dezelfde strenge regels als het dashboard. |
| Het token blijft achter | Alleen in het geheugen van de pagina, niet in `sessionStorage` of `localStorage`, omdat elke pagina van de site dezelfde origin deelt. Nooit in een URL; `no-referrer`. |
| Het token mag te veel | Fine-grained: één repo, alleen *Contents*, standaard 90 dagen. |
| De instellingen worden openbaar | De pagina weigert een openbare repo. |
| Claude verandert de instellingen | De guard weigert `skill.mjs sync` en schrijven in de lokale kopie (die hoort bij het register). Staat `configRepo` ingesteld, dan weigert hij ook schrijven, klonen of verwijderen van die repo, en `gh auth token`. |
| Een kapot of vervalst bestand | De schemacontrole, een groottegrens, onbekende regels overgeslagen, vergrendelde regels blijven aan, en de standaard als de lokale kopie onleesbaar is. |
| Beoordeeld werk verandert stil | Een wijziging gaat pas in na `sync --yes`. Elke wijziging in de kolom *beoordeeld* is een regel in het AI-logboek, het logboek staat altijd aan, en de logboekmap is altijd beschermd. |
| De toeleveringsketen | Geen afhankelijkheden en niets van een CDN. De harnas heeft nog steeds geen netwerkcode: de security-check blokkeert `fetch`, `http` en `net` in `harness/`. |

Wat overblijft: de student, of iemand met diens GitHub-login, kan de repo nog steeds buiten de harnas wijzigen, en de guard is een hook, dus een vastberaden omweg bestaat. De wijzigingen bij `sync`, de geschiedenis van de repo en het AI-logboek maken zo'n wijziging zichtbaar. Een token dat in de pagina is geplakt, leeft in het geheugen van dat tabblad tot het wordt gesloten.

### Veranderen de CI- en harnasregels?

Niet voor v1. Er is geen geheim en geen nieuwe workflow, en de harnas heeft geen netwerkcode. Alleen optie B, inloggen met één klik, zou een client secret toevoegen, in een functie die buiten de CI van de repo draait.

## Beslissingen

De open punten van deze review, besloten op 24 december 2026:

1. **Inloggen met één klik (optie B)**, een GitHub App met een kleine functie die het token inwisselt: **later**. v1 houdt het fine-grained token.
2. **Leergegevens centraal**: **nee**. Het register blijft lokaal, in de oefenmap.
3. **Eén installatie per gebruiker in plaats van een kopie per project** (bevinding 4): **uitgebreid onderzoeken**, en bouwen als het standhoudt. Dat krijgt een eigen review.
4. **Meer regels**: **akkoord** dat de twee instructies `text.quiet-check-output` en `text.debug-first` standaard uit staan; de student zet ze zelf aan. De uitleg als verplichte tweede sleutel, en instellingen per vak, vragen eerst een ontwerpbeslissing.

## Wat er is gebouwd

| Onderdeel | Waar |
|---|---|
| De regelcatalogus, de controles, het gegenereerde blok en het JSON Schema | `harness/core/ruleset.mjs`, `harness/schema/config.schema.json` |
| De lokale kopie, `ruleOn`, de sync en de regels in het AI-logboek | `harness/core/config.mjs`, `harness/core/graded.mjs` |
| De hooks per modus | `core/guard.mjs`, `core/rules.mjs`, `hooks/prompt-gate.mjs`, `hooks/reflect-gate.mjs`, `hooks/session-start.mjs` |
| De CLI | `skill.mjs sync`, `skill.mjs setting configRepo` |
| De instellingenpagina | `site-src/settings/`, met een kopie van de catalogus (`node harness/settings-copy.mjs` schrijft die) |
| De tests | `harness/test/settings-config.test.mjs`, `harness/test/settings-page.test.mjs` |
