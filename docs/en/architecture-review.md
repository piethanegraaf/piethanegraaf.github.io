---
title: "Architecture review: a settings page with GitHub login for the learning harness"
description: "Options, trade-offs and the recommendation for per-user settings of the learning harness: a static settings page, a private GitHub repository per user, an offline sync, and what it means for the security rules."
---
# Architecture review: settings page with GitHub login

*23 December 2026, with the decisions of 24 December. Status: v1 is built (see [Settings page](settings-page.md)); the decisions are at the end.*

## Summary

- **Login:** a static page cannot finish GitHub's OAuth login on its own: the token exchange needs a client secret, and GitHub's login endpoints send no CORS headers. v1 therefore uses a **fine-grained personal access token** that the learner makes for one private repository (*Contents: read and write*, with an expiry date). No backend, no secret.
- **Storage:** a **private repository per user** with one `config.json`, which the page writes through the GitHub API.
- **The harness stays offline:** the hooks never fetch anything. `skill.mjs sync` reads the file from a pipe (`gh api … |`) or a download, shows the changes, and with `--yes` writes a local copy into the record. The rule "no network traffic in the harness" stays intact.
- **One rule catalog** drives the hooks, the generated rules text and the page. Its defaults are the behaviour from before, so nothing changes until a learner syncs.
- **Graded work:** its rules can be changed, every change becomes a row in the AI-use log at the sync, and the log itself is always on.

## Starting point

The decisions of 23 December 2026:

1. Every user signs in with their own GitHub account and has their own settings. There is no teacher role.
2. The modes are the levels L0–L4 (plus *placement open*) and **graded work** as a separate mode, each with a checkbox per rule.
3. The rules of graded work may be changed, but every change goes into the AI-use log of that assignment.
4. The settings are stored in a private GitHub repository per user, as JSON, edited through the GitHub API. The hooks stay local and get the settings from there.

### The architecture before

```mermaid
flowchart LR
  subgraph PF["Practice folder"]
    H["Hooks<br/>session-start, prompt-gate,<br/>guard, reflect-gate"]
    T[".claude/leerharnas.md<br/>rules as text"]
    REC[".learning/<br/>skills.json: record and settings<br/>state/, diary/"]
  end
  CC["Claude Code"] -->|"runs"| H
  H -->|"reads and writes"| REC
  CC -->|"reads at the start"| T
  L["Learner"] -->|"skill.mjs, with !"| REC
```

What the review found:

1. A login on the site clashes with the harness rule "no network traffic": hooks that fetch settings would need the network.
2. The settings and the record share one file (`skills.json`), so who may change what is mixed up.
3. The rules are spread over the guard, the prompt hook, the Stop hook and the rules text. Switching one rule per mode needs one catalog.
4. The code is copied into every project, so versions can drift apart. That is a separate topic.
5. Some settings are absolute paths on one machine; a central config cannot hold them.
6. Integrity: a change must not take effect silently, least of all in graded work.
7. A GitHub login on a static page: CORS and the client secret decide what is possible.
8. Fine-grained rights are safer than an OAuth app with the broad `repo` scope.
9. The second host (opencode) must read the same config.

## Constraints

| Area | Rule | Consequence |
|---|---|---|
| Harness | No network traffic, no `eval`, no shell interpolation; the installer never overwrites without a backup | The hooks may not fetch the config |
| CI | Actions pinned, minimal permissions, **no secrets** | A token exchange with a client secret needs hosting outside the CI of the repository |
| Web | Free text only via `textContent`, a strict CSP, no external scripts | The page is plain JavaScript with one allowed host |
| Privacy | No personal data in published content | The record stays local; events do not name the repository |

## Options

### Login on a static page

Checked on 23 December 2026, in GitHub's documentation and with CORS preflight requests from a neutral origin:

- The token exchange of the web flow (`github.com/login/oauth/access_token`) needs the client secret, also with PKCE. That endpoint and the one of the device flow (`github.com/login/device/code`) answer without CORS headers, so a page in the browser cannot call them.
- The REST API (`api.github.com`) answers a CORS preflight with `Access-Control-Allow-Origin: *` and allows the `Authorization` header.
- A fine-grained personal access token can be limited to selected repositories, with *Contents: read and write* and an expiry date. Its form can be pre-filled through the URL; the choice of repository cannot.
- The user tokens of a GitHub App expire after 8 hours (the refresh token after 6 months).

| Option | Secret | Backend | Rights | Steps for the learner | Fits the rules |
|---|---|---|---|---|---|
| A. OAuth app, web flow | yes | token exchange | `repo`: every repository | 1 click | no: a secret and hosting |
| B. GitHub App, web flow | yes | token exchange | per repository, short-lived | 1 click, after installing the app | no: a secret and hosting |
| C. Device flow | no | a CORS proxy | per app | type a code | no: hosting |
| **D. Fine-grained token** | **no** | **none** | **one repository, Contents, expires** | **make a token once, paste it** | **yes** |

**Recommendation: D for v1.** It needs no secret and no server, its rights are as small as possible, and the CSP of the page can allow `api.github.com` alone. The cost is two extra steps at the start (make the repository, make the token), which the page pre-fills as far as GitHub allows. Option B leads to a one-click login later. It needs a small token-exchange function (for example Cloudflare Workers or Azure Functions) that holds the client secret, outside GitHub Actions. That is an open decision.

### Where the settings live

| Option | Assessment |
|---|---|
| **A private repository per user** | The user owns the data, GitHub keeps the history, and `gh` can read it. The page refuses a public repository. **Chosen.** |
| A secret gist | Not private: anyone with the link can read it. Rejected. |
| A central database | Needs a backend, accounts and privacy duties. Rejected. |
| Only local, edited by hand | No page and no overview per mode. It stays as the fallback: a downloaded `config.json` works too. |

### How the hooks get the settings

| Option | Assessment |
|---|---|
| The hooks fetch at the session start | Breaks "no network traffic", and adds a way to fail and a delay to every start. Rejected. |
| A clone of the settings repository in the practice folder | Needs git with network access, and Claude could write in the clone. Rejected. |
| **An explicit `sync` that reads a pipe or a file** | The learner's own `gh` does the network part; the harness only reads stdin or a file. Offline first: a local copy in the record, which the guard already protects. **Chosen.** |

### The rule catalog

One catalog (`harness/core/ruleset.mjs`) holds every rule: its id, modes and defaults, a title and text in Dutch and English, and what enforces it. The hooks ask `ruleOn(id, mode)`; the rules text gets a generated section; the page loads a byte copy of the same file (a test keeps that copy and the JSON Schema up to date). The defaults are the behaviour from before the settings page, and the existing tests still pass.

Not in v1, candidates for later: the explanation as the second key of evidence (a design question rather than a switch), the rung markers, and the MCP rule of the guard (Claude Code does not send MCP calls to that hook).

## The design (v1)

```mermaid
flowchart LR
  subgraph Browser
    P["Settings page<br/>/settings/, static, CSP"]
  end
  subgraph GitHub
    API["api.github.com"]
    R["Private repository<br/>config.json and history"]
  end
  subgraph PF["Practice folder"]
    GH["gh api<br/>the learner's own login"]
    S["skill.mjs sync<br/>check, changes, --yes"]
    C[".learning/state/config.json<br/>local copy, protected"]
    HK["Hooks<br/>ruleOn(id, mode)"]
    LM[".claude/leerharnas.md<br/>section Your settings"]
    AL["AI-use log<br/>graded work"]
  end
  P -->|"fine-grained token"| API --> R
  R -.-> GH
  GH -->|"config.json"| S
  S --> C --> HK
  S --> LM
  S -->|"changes of graded work"| AL
```

```mermaid
sequenceDiagram
  actor L as Learner
  participant P as Settings page
  participant G as api.github.com
  participant S as skill.mjs sync
  participant H as Hooks
  L->>P: paste the repository and the token
  P->>G: GET /user, GET /repos/{repo}: private?
  P->>G: GET contents/config.json
  L->>P: tick rules, save
  P->>G: PUT contents/config.json, with the sha
  L->>S: gh api ... | sync --from -
  S-->>L: the changes, nothing written yet
  L->>S: the same, with --yes
  S->>S: state/config.json, event config-sync, rows in the AI-use log
  H->>H: from the next message: the rules of the local copy
```

The modes in the hooks: the guard and the prompt hook use the effective level of the skill (a due L4 review counts as L3), or *placement* for a new skill whose placement is open. In a session about graded work the column *graded* counts for every rule. The session rules use *practice* or *graded*.

## Security

| Threat | Measure |
|---|---|
| A script steals the token from the page | A CSP with `script-src 'self'` and `connect-src https://api.github.com`, no inline script, no external scripts, no analytics on the page, and text only through `textContent`. The security check holds `site-src/settings/` to the same strict rules as the dashboard. |
| The token stays behind | Only in the memory of the page, not in `sessionStorage` or `localStorage`, because every page of the site shares the origin. Never in a URL; `no-referrer`. |
| The token can do too much | Fine-grained: one repository, *Contents* only, 90 days by default. |
| The settings become public | The page refuses a public repository. |
| Claude changes the settings | The guard refuses `skill.mjs sync` and writes to the local copy (it is part of the record). With `configRepo` set, it also refuses writing, cloning or deleting that repository, and `gh auth token`. |
| A broken or forged file | The schema check, a size limit, unknown rules skipped, locked rules stay on, and the defaults when the local copy cannot be read. |
| Graded work changes silently | A change only takes effect after `sync --yes`. Each change of the column *graded* is a row in the AI-use log, the log is always on, and its folder is always protected. |
| The supply chain | No dependencies and nothing from a CDN. The harness still has no network code: the security check blocks `fetch`, `http` and `net` in `harness/`. |

What remains: the learner, or someone with their GitHub login, can still change the repository outside the harness, and the guard is a hook, so a determined way around exists. The changes at `sync`, the history of the repository and the AI-use log make such a change visible. A token pasted into the page lives in the memory of that tab until it is closed.

### Do the CI and harness rules change?

Not for v1. There is no secret and no new workflow, and the harness has no network code. Only option B, a one-click login, would add a client secret, in a function hosted outside the CI of the repository.

## Decisions

The open points of this review, decided on 24 December 2026:

1. **One-click login (option B)**, a GitHub App with a small token-exchange function: **later**. v1 keeps the fine-grained token.
2. **Learning data in one central place**: **no**. The record stays local, in the practice folder.
3. **One install per user instead of a copy per project** (finding 4): **to be researched in depth**, and built if it holds up. That gets its own review.
4. **More rules**: **agreed** that the two instructions `text.quiet-check-output` and `text.debug-first` stay off by default; the learner switches them on. The explanation as a required second key, and settings per course, need a design decision first.

## What was built

| Part | Where |
|---|---|
| The rule catalog, the checks, the generated section and the JSON Schema | `harness/core/ruleset.mjs`, `harness/schema/config.schema.json` |
| The local copy, `ruleOn`, the sync and the rows in the AI-use log | `harness/core/config.mjs`, `harness/core/graded.mjs` |
| The hooks per mode | `core/guard.mjs`, `core/rules.mjs`, `hooks/prompt-gate.mjs`, `hooks/reflect-gate.mjs`, `hooks/session-start.mjs` |
| The CLI | `skill.mjs sync`, `skill.mjs setting configRepo` |
| The settings page | `site-src/settings/`, with a copy of the catalog (`node harness/settings-copy.mjs` writes it) |
| The tests | `harness/test/settings-config.test.mjs`, `harness/test/settings-page.test.mjs` |
