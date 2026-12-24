---
title: "Review: one install of the learning harness per user instead of a copy per folder"
description: "Why copies of the harness drift apart, four ways to install it once per user (an update-all command, shared code with small stubs, a Claude Code plugin, user-level hooks), and the option that was built: --shared."
---
# Review: one install per user instead of a copy per folder

*24 December 2026. Status: option B is built behind the option `--shared`; a copy per folder stays the default. What still needs a test in a real session is at the end.*

## Summary

- **The problem.** `install.mjs` copies the harness into every folder: 37 files, 32 of them code. An update reaches one folder at a time, so the folders drift apart. On the author's computer, four folders with the harness ran three versions of the code on 24 December 2026.
- **Four options:** A, a copy per folder with an "update all" command; B, the code once per user with a small stub per script in each folder; C, a Claude Code plugin; D, hooks at user level in `~/.claude/settings.json`.
- **Built: B, opt-in.** `install.mjs <folder> --shared` puts the code once in `~/.claude/leerharnas/harness/`. The folder keeps a stub of about 1 KB for each of the nine scripts that start, plus its own rules, skills, settings and record. One update of the code reaches every folder that uses it.
- **The rules stay per folder.** The rules text is about 40,000 characters, and Claude Code caps the context a hook can add at 10,000. So it stays a file in the folder, and so do the skills. After an update of the shared code, the session start of another folder says when its rules are behind.
- **Unchanged:** the commands (`node .claude/hooks/skill.mjs …`, `/diary`), the record in the folder, the plan and backup of the installer, the check on running sessions (#30), and no network traffic.
- **A plugin (C) is the route for other learners, later.** It solves the same problem for people who do not clone this repository, but it renames the skills (`/leerharnas:diary`), its updates skip the plan and backup of the installer, and it cannot carry the rules text either.

## The problem

Finding 4 of the [architecture review of the settings page](architecture-review.md): the code is copied into every project, so versions can drift apart.

How it works now: `node harness/install.mjs <folder>` writes the hooks, the core, the messages, the skills, the agent, the rules and the hooks in `settings.json` into the folder. A manifest keeps a fingerprint of every file, and `--update` replaces what changed, after a plan and with a backup. That happens one folder at a time.

What that led to, on the author's computer on 24 December 2026:

- Four folders with the harness ran three versions of the code.
- The oldest was 24 commits of the harness behind `main`. It still had the layout from before 16 November, without `.claude/core/`.
- The repository of a graded assignment holds its 30 harness files in git, so every update there is a commit too.

The consequences: a fix in the guard reaches a folder only after someone runs `--update` there. A forgotten folder keeps old rules without anyone seeing it. And the record of one learner mixes sessions under different versions of the rules, which matters for the research.

```mermaid
flowchart LR
  R["The harness repository"] -->|"install / --update, per folder"| A
  R -->|"install / --update, per folder"| B
  R -->|"install / --update, per folder"| C
  subgraph A["Folder 1"]
    A1["37 files:<br/>hooks, core, messages,<br/>skills, rules"]
  end
  subgraph B["Folder 2"]
    B1["37 files, older version"]
  end
  subgraph C["Folder 3"]
    C1["37 files, older still"]
  end
```

## Constraints

| Area | Rule | Consequence |
|---|---|---|
| Harness | No network traffic, no `eval`, no shell interpolation of input; `install.mjs` never overwrites without a backup and shows first what it will do | An update stays a step the learner starts and sees |
| Rules | The rules text of a folder depends on its map, language and settings, and is about 40,000 characters | It cannot come from a hook (cap of 10,000 characters), so it stays a file in the folder, imported from `CLAUDE.md` |
| Commands | `node .claude/hooks/skill.mjs …` and `/diary` are in the rules, the skills, the docs and the learner's habits | They must keep working as they are |
| Guard | The harness's own files and the record are closed to Claude; `~/.claude/leerharnas/` is already closed (#61) | Shared code must be just as closed |
| Sessions | An update must not change the code under a running session without a warning (#30) | With shared code, that holds for every folder that uses it |
| opencode | Experimental, with its own layout | It must not break; it may keep its copy |
| Privacy | No paths of the computer in published content | A folder in git must not get a home folder path |

## Options

### A. A copy per folder, with "update all"

The installer keeps a list of folders, and one command updates them all.

- **For:** nothing changes in how the code loads. Every folder works on its own, also on another computer or as a zip.
- **Against:** still one copy per folder, so a folder that is missed or offline drifts again. The copies in git stay. It treats the symptom.

### B. The code once per user, a stub per script in the folder (built)

The code goes to `~/.claude/leerharnas/harness/`. In the folder, every script that starts (the five hooks, plus `skill.mjs`, `check.mjs`, `scaffold.mjs` and `commit-log.mjs`) becomes a stub of about 1 KB. The stub tells the shared script which folder it serves, then starts it.

- **For:** one copy, so every folder runs the same code at once. The commands stay the same, and so do the hooks in `settings.json`. The rules, skills and record stay per folder. The installer keeps its plan, its backup and its check on running sessions. A stub holds no path of the computer, so a folder in git holds nothing personal.
- **Against:** a folder depends on `~/.claude/leerharnas/harness/`. A new computer or a fresh clone needs the install there first; until then the harness is off in that folder, and the session start says so. An update of the shared code is felt in every folder at once, so the check on running sessions must look at all of them. The rules and skills still follow per folder.

### C. A Claude Code plugin

A plugin is a folder with `.claude-plugin/plugin.json`, `hooks/hooks.json`, `skills/` and `agents/`, installed from a marketplace. Installed at user scope, it is on in every project. The facts that matter here (sources at the end):

- Claude Code copies the plugin into `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/`. `${CLAUDE_PLUGIN_ROOT}` points to that version and changes with every update; `${CLAUDE_PLUGIN_DATA}` is a folder that survives updates.
- Those variables are filled in in hook commands and in skill text, but not in commands that Claude runs with the Bash tool. A plugin's `bin/` folder is on the Bash tool's `PATH`.
- Plugin skills are namespaced: `/diary` would become `/leerharnas:diary`.
- Automatic updates are off by default for marketplaces other than the official ones. A `version` in `plugin.json` keeps every user on that version.
- Plugin hooks merge with the user's and the project's hooks, and matching hooks run in parallel.
- The context that a hook adds is capped at 10,000 characters.

- **For:** the standard way to give the harness to other people, with a trust warning at install and updates through `/plugin`.
- **Against:** the rules text still has to be written into every folder, so a per-folder install stays. The skill names change, and with them the rules, the docs and the habits. Updates come from Claude Code, without the plan, backup and session check of the installer. At user scope the hooks run in every project, so they would have to find out themselves whether a folder uses the harness. opencode is not covered. And it needs a public marketplace: a decision about distribution.

### D. Hooks at user level

The five hooks go into `~/.claude/settings.json` and point to the shared code, like the gate for graded work (#61).

- **For:** no stubs and no hooks in the folder's `settings.json`.
- **Against:** the hooks run in every project, so they must decide per folder whether to act. The commands of the skills still need a path in the folder. A mistake in the user settings stops the harness everywhere at once. It is not simpler than B.

### Compared

| | A | B | C | D |
|---|---|---|---|---|
| One copy of the code | no | **yes** | yes | yes |
| Commands and skill names unchanged | yes | **yes** | no | partly |
| Plan, backup and session check at an update | yes | **yes** | no | yes |
| A folder works without the user install | yes | no, warns | no | no |
| Rules text per folder | yes | **yes** | still needed | yes |
| For people who do not clone the repository | no | no | **yes** | no |

## The design (B, as built)

### Where things live

| Where | What |
|---|---|
| `~/.claude/leerharnas/harness/` | The code: `hooks/*.mjs`, `hooks/i18n/*.json`, `core/*.mjs`, `hosts/opencode/messages.mjs` (for `replay --opencode`), and `leerharnas.json` with a fingerprint per file and a hash of the whole |
| `~/.claude/leerharnas/folders.json` | The folders that use it, for the plan and the session check |
| `<folder>/.claude/hooks/` | One stub per script that starts (nine) |
| `<folder>/.claude/` | As before: `leerharnas.md`, the skills, the agent, `settings.json`, and `leerharnas.json` with `shared: true` and the hash of the code its rules were written with (`codeHash`) |
| `<folder>/.learning/` | The record, as before |

```mermaid
flowchart LR
  subgraph U["~/.claude/leerharnas/ (once per user)"]
    CODE["harness/<br/>hooks, core, messages"]
    LIST["folders.json"]
  end
  subgraph F1["Folder 1"]
    S1["9 stubs"]
    T1["rules, skills,<br/>settings, record"]
  end
  subgraph F2["Folder 2"]
    S2["9 stubs"]
    T2["rules, skills,<br/>settings, record"]
  end
  S1 -->|"starts, for folder 1"| CODE
  S2 -->|"starts, for folder 2"| CODE
  CODE -->|"reads and writes"| T1
  CODE -->|"reads and writes"| T2
```

### The stub

```js
const target = path.join(os.homedir(), ".claude", "leerharnas", "harness", "hooks", "skill.mjs");
process.env.LEERHARNAS_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
process.env.LEERHARNAS_HOST = "claude-code";
if (!fs.existsSync(target)) { console.error(missing); process.exit(1); }
const real = fs.realpathSync(target);
process.argv[1] = real;
await import(pathToFileURL(real).href);
```

It finds the folder from its own place, so it holds no path of the computer and does not change at an update. `process.argv[1]` makes `commit-log.mjs` and `scaffold.mjs` see themselves as started directly. Without the shared code, the stub of the session start tells Claude and the learner that the harness is off and how to put it back. The other hooks then let every action through, as in a folder without the harness. The CLI stops with an error.

### Commands

```bash
node harness/install.mjs ../my-practice-folder --shared --dry-run   # a new folder: show the plan
node harness/install.mjs ../my-practice-folder --update --shared    # an existing folder: switch
node harness/install.mjs ../my-practice-folder --update             # keeps the choice
node harness/install.mjs ../my-practice-folder --update --copy      # back to a copy in the folder
```

`--shared` and `--copy` are for Claude Code; opencode keeps a copy per folder.

### An update

1. The plan shows the shared files as `~/.claude/leerharnas/harness/…`, with the other folders that use them.
2. The check on running sessions (#30) looks at every folder in `folders.json` when the shared code changes. A session that is active in another folder stops the update, unless `--force`.
3. Replaced shared files go to `~/.claude/leerharnas/backup/<time>/`, as the gate's do.
4. The folder that runs the update gets its rules and skills right away. Another folder gets them at its own `--update`; until then its session start says that its rules are behind (its `codeHash` differs from the hash of the code).

### The guard

- Writing in `~/.claude/leerharnas/` was already refused (#61); that now covers the shared code.
- New: running a script of the shared code directly is refused. It would run without its folder, so without the record. Reading it stays free.
- New: a command that names `LEERHARNAS_ROOT`, `LEERHARNAS_DATA` or `LEERHARNAS_HOST` is refused, unless the line only reads (`grep -rn LEERHARNAS_ROOT`). With those variables a script can be pointed at another folder.

## Migration

Nothing changes until a folder gets `--shared`. Per folder:

1. `node harness/install.mjs <folder> --update --shared --dry-run` shows the plan: the stubs, the shared code, and the removal of `.claude/core/` and `.claude/hooks/i18n/` (with a backup).
2. Run it again without `--dry-run`. The next folder only gets stubs; the shared code is already there.

A folder that must work on its own, for example a repository that is also cloned on another computer, can keep a copy. A repository that holds its harness files in git sees the removal of the copies and nine small stubs in its next commit.

## Risks and what remains

| Risk | Measure |
|---|---|
| The shared code is missing (new computer, deleted) | The harness is off in that folder; the session start says so and gives the command that repairs it. This is fail-open: a guard that refuses everything would also refuse its own repair when Claude runs it. |
| An update from an older copy of the repository puts older code in every folder | The plan shows every shared file and the folders that use it, and asks first. Versions are not compared yet: update from a current checkout. |
| An update reaches sessions in other folders | The session check looks at every folder in `folders.json`. |
| The rules of another folder lag behind the code | The session start there says so, until its own `--update`. |
| The guard reads the text of a command, not code that builds one | `node -e "import(…)"`, or a variable name made from pieces, is not seen. That was already so for the copy in the folder: the guard is a commitment device, not a sandbox (see [SECURITY.md](https://github.com/piethanegraaf/piethanegraaf.github.io/blob/main/SECURITY.md)). |
| A home folder behind a link or synced between computers | The stub starts the real path of the script. A home folder synced between computers is not tested. |

## Tests

`harness/test/shared-install.test.mjs` runs every case with its own fake home folder:

- a new folder with `--shared`: the stubs without paths of the computer, no copy of the code, the manifests and `folders.json`, and a second run that changes nothing;
- the stubs run the shared code on the folder's own record: the session start, the guard, the CLI, `scaffold.mjs` and `commit-log.mjs`;
- a second folder shares the code; an update replaces an older shared file with a backup, and the other folder hears that its rules are behind;
- an update waits for a running session in another folder, unless `--force`;
- without the shared code: the warning at the session start, hooks that let through, a CLI that stops, and the repair;
- from a copy to shared and back, with backups;
- `--shared` only for Claude Code, and not with `--copy` or `--user-guard`;
- the guard on the variables of the harness and on running the shared code directly.

## Still to test in a real session

The automated tests start the hooks the way Claude Code does, but not inside Claude Code itself. Still to try on Windows:

1. A real session in a folder with `--shared`: the message at the start, a refused write to the record, the Stop gate, and `/diary`, which runs `node .claude/hooks/skill.mjs`.
2. A converted practice folder: first `--dry-run`, then the update, then a session.
3. An update while a session is open in a second folder: the update must stop.

## Decisions for the learner

1. Which folders switch to `--shared`, and whether the repository of the graded assignment keeps its copy.
2. A plugin (C) for other learners: later, together with a decision about distribution.

## Sources

Read on 23 and 24 December 2026:

- Claude Code, [Plugin manifest reference](https://code.claude.com/docs/en/plugins-reference): the layout, `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_PLUGIN_DATA}`, the variables that the Bash tool does not get, `bin/`, and namespacing.
- Claude Code, [Install and manage plugins](https://code.claude.com/docs/en/discover-plugins): scopes and automatic updates.
- Claude Code, [Create a marketplace](https://code.claude.com/docs/en/plugin-marketplaces): sources and pinning.
- Claude Code, [how plugins load](https://code.claude.com/docs/en/plugins/loading): the cache on disk, versions and updates.
- Claude Code, [Hooks](https://code.claude.com/docs/en/hooks): how hooks merge and run in parallel, and the cap of 10,000 characters.
- Claude Code, [Skills](https://code.claude.com/docs/en/skills): where skills live and plugin names.
- opencode, [Plugins](https://opencode.ai/docs/plugins/) and [Config](https://opencode.ai/docs/config/): global plugins and switching one off per project.
