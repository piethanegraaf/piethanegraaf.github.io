---
title: "Install the learning harness in Claude Code"
description: "Clone the repo and run the Node.js installer in your project folder: it adds the hooks, the skills and the C# OOP skill map. Updates keep your data."
jsonld: software
---
# Install

## What you need

- [Claude Code](https://docs.claude.com/en/docs/claude-code/overview).
- [Node.js](https://nodejs.org/) 18 or newer (22 or 24 recommended). The hooks are Node scripts without dependencies.
- For the test runner `check.mjs`: the [.NET SDK](https://dotnet.microsoft.com/) with your test project (NUnit, xUnit or MSTest).
- A copy of this repository: `git clone https://github.com/piethanegraaf/piethanegraaf.github.io.git`

## Install in your project folder

```bash
node harness/install.mjs ../my-practice-folder --lang en --course "OOD" --exam 2027-01-20
```

- Without `--yes` the script only shows what it would do. Run it again with `--yes`.
- `--lang nl|en` picks the language of the messages, the rules and the skills.
- `--map` is the skill map: `ood` (Object-Oriented Design in C#, the default), `junior-dotnet` (an example map for a junior developer at work in C#/.NET), or `security-dotnet` (a practice map for secure coding, with eight exercises in `oefeningen/`). See [Your own course](configuration.md#your-own-course).
- `--course` and `--exam` are optional. You can set them later with `skill.mjs setting`.

What the installer creates:

| Path | What | Owned by |
|---|---|---|
| `.claude/hooks/` | the hooks, the CLI and the messages (`i18n/`) | harness |
| `.claude/core/` | the shared core of the harness (the rules the hooks apply) | harness |
| `.claude/skills/diary/SKILL.md` | the diary skill for the end of a session | harness |
| `.claude/skills/mastery-check/SKILL.md` | the transfer task for the step to L4 (`/mastery-check`) | harness |
| `.claude/skills/update-dashboard/SKILL.md` | updating the dashboard after `/diary` (`/update-dashboard`) | harness |
| `.claude/agents/demotie-analist.md` | the read-only agent that decides what goes down (`autoDemote`) | harness |
| `.claude/leerharnas.md` | the rules for Claude, plus the map's notes | harness |
| `.claude/settings.json` | the five hooks, with `$CLAUDE_PROJECT_DIR` (no absolute paths) | merged with your settings |
| `.claude/leerharnas.json` | the manifest: map, language, version and a fingerprint of every harness file, for `--update` | harness |
| `.claude/leerharnas.local.json` | only with `--learning-dir`: the path of the record in another folder; not in git | harness |
| `.learning/skills.json`, `keywords.json` | your skill record and keywords, from the map | **you** (data) |
| `CLAUDE.md` | points to `.claude/leerharnas.md`; your own agreements go here | **you** |
| `.gitignore` | keeps `.learning/`, the backups and `.claude/leerharnas.local.json` out of git | extended |
| `oefeningen/` | only with `--map security-dotnet`: eight exercises, each with a `README.md` | **you** (never replaced) |

When a file already exists and changes, the installer first makes a backup in `.claude/leerharnas-backup/<time>/`.

!!! note "opencode (experimental)"
    `--host opencode` installs the same harness for opencode, and `--host both` for both tools on one record. See [The learning harness in opencode](opencode.md) for what works the same and what is still experimental about it.

## Update

First fetch the new version of the harness in your copy of this repository, then update:

```bash
git pull
node harness/install.mjs ../my-practice-folder --update --yes
```

`--update` only replaces the harness files. Exercises in `oefeningen/` are yours: an exercise that is already there stays as it is, and a new exercise does arrive. Your data in `.learning/` and your own `CLAUDE.md` stay as they are. If you changed a hook yourself, the installer says so ("lokaal aangepast") and keeps your version in the backup folder.

**Not during a practice session.** An update replaces the rules and hooks under a running session. So if a session in the practice folder was active in the last `idleMinutes` (default 20), `--update` warns you. In a terminal it asks "Continue anyway?". With `--yes`, or without a terminal (for example when another Claude session runs it), it stops and changes nothing. Add `--force` only when you are sure, for example when that session is already over. The rules tell Claude never to add `--force` without your yes. `--dry-run` only shows the warning.

An older install without a manifest (with absolute paths in `settings.json`) is recognised and converted too.

## One install for all your folders

Do you practise in more than one folder? Then each folder has its own copy of the harness, and an update reaches one folder at a time. With `--shared` the code lives once, in `~/.claude/leerharnas/harness/`, and every folder that uses it runs the same version:

```bash
node harness/install.mjs ../my-practice-folder --update --shared --dry-run
node harness/install.mjs ../my-practice-folder --update --shared
```

- The folder keeps a small stub per script in `.claude/hooks/`, and its own rules, skills, settings and record. The commands stay the same.
- An update from one folder updates the shared code for all of them. The plan names the other folders, and the update waits when a session is active in one of them. Their rules and skills follow at their own `--update`; until then their session start says so.
- `--update` keeps the choice; `--copy` goes back to a copy in the folder. A folder that must also work on another computer can keep its copy.
- Without `~/.claude/leerharnas/harness/` the harness is off in that folder, and the session start says how to put it back.
- For Claude Code only; opencode keeps a copy per folder.

Why, and what else was considered: see the [review](shared-install-review.md).

## In a team repository

At work you install the harness in a repository that your team shares. The harness is your own commitment device, so keep it out of the team's commits:

- **New files:** add them to `.git/info/exclude`, which only applies to your own copy:

    ```text
    .claude/hooks/
    .claude/skills/diary/
    .claude/skills/mastery-check/
    .claude/skills/update-dashboard/
    .claude/agents/demotie-analist.md
    .claude/leerharnas.md
    .claude/leerharnas.json
    .claude/leerharnas.local.json
    .claude/leerharnas-backup/
    .learning/
    voorbeelden/
    ```

- **Files the team already has:** the installer extends `.gitignore`, adds a line to `CLAUDE.md` and merges the hooks into `.claude/settings.json`. Do not commit those changes without agreeing it with your team.
- **No company data online:** check the diff of the export before you publish a dashboard (see [Configuration and privacy](configuration.md#privacy)), and add your employer and colleagues to `.learning/private.json`.

An install that only writes to local files does not exist yet.

## In the repo of a graded assignment

For graded work, such as the final assignment of a course, you can install the harness in the repo of that assignment and let it use the record of your practice folder. Then a task in the assignment counts for the same skill:

```bash
node harness/install.mjs ../<assignment> --map ood --lang en --learning-dir "C:/Users/<you>/<practice folder>/.learning"
```

- No `.learning/` is made in the repo. The path of the record goes into `.claude/leerharnas.local.json`, which the installer adds to `.gitignore`. `--update` keeps it.
- Then name the repo as graded work, in a session or with `!`: `node .claude/hooks/skill.mjs setting graded add "C:/Users/<you>/source/repos/<assignment>"`. Use an absolute path: the setting is in the shared record, so it also protects the repo from a session in your practice folder. See [Graded work](how-it-works.md#graded-work).
- **What goes into git:** `.claude/` (your teacher sees the rules the AI followed) and `ai-verantwoording/` (the AI-use log). `.learning/` and `.claude/leerharnas.local.json` stay out. Run the security check before you push the log: it is in a repo your teacher reads.
- **Close the assignment from other folders** (optional, but advised). A question about the assignment asked in a session in another folder gets no limit on rungs and no row in the log. The user-level gate closes that:

    ```bash
    node harness/install.mjs ../<assignment> --user-guard
    ```

    It reads the graded paths from the record, shows its plan, and asks before it writes in `~/.claude/` (the gate and its config, two hooks in `settings.json`, a block in `CLAUDE.md`; a backup of what changes). From then on, in every other folder, a prompt that names the assignment (its path, its folder name, or the folder of its solution) is blocked, and every tool on its paths is refused, reading too. Only the setup there (`.claude/` and `CLAUDE.md`) stays open, so `--update` keeps working. Run it again after `setting graded add`; take it away with `--user-guard --remove`.

## Before you practise

Turn off AI help outside Claude Code. Otherwise your IDE completes the code you are supposed to write yourself, and the harness sees none of it.

- **Rider:** turn off *Full Line Code Completion* (Settings → Plugins), and *JetBrains AI Assistant* if you have it.
- **Visual Studio:** turn off *IntelliCode* (whole-line completions) and *GitHub Copilot*.
- **VS Code:** turn off *GitHub Copilot* and other inline-suggestion extensions for this folder.
- **Claude Code:** the installer turns prompt suggestions off (`promptSuggestionEnabled: false`), because a suggested prompt can give a hint away.

## After installing

1. Start Claude Code in your project folder. The session-start hook shows your skills.
2. No `--exam` yet, and do you have an exam? Set the date: `! node .claude/hooks/skill.mjs setting examDate 2027-01-20`. With `--learning-dir` this setting lives in the record of the other folder, so set it there.
3. Your first attempt at a skill sets its level (placement). Can you already do something? Set it higher yourself: `! node .claude/hooks/skill.mjs set ood.overerving L3 "baseline: did it myself"`
4. With `--map security-dotnet`: start at `oefeningen/README.md`, and run the tests of an exercise before you change anything: `! node .claude/hooks/check.mjs oefeningen/01-sql-search`

!!! tip "The `!` sign"
    With `!` before a command you run it yourself in Claude Code. That is the only way to change the record: the guard does not let Claude do it.

## Uninstall

Remove `.claude/hooks/`, `.claude/core/`, `.claude/skills/diary/`, `.claude/skills/mastery-check/`, `.claude/skills/update-dashboard/`, `.claude/agents/demotie-analist.md`, `.claude/leerharnas.md`, `.claude/leerharnas.json`, `.claude/leerharnas.local.json` (if there is one) and the five hooks of the harness from `.claude/settings.json` (`session-start`, `prompt-gate`, `guard`, `reflect-gate` and `session-end`; leave your own hooks). Did you install the gate for graded work? Remove it with `node harness/install.mjs <folder> --user-guard --remove`. Did you use `--shared`? Then the folder has no `.claude/core/`, and the shared code is in `~/.claude/leerharnas/harness/`: remove it, with `~/.claude/leerharnas/folders.json`, when no folder uses it any more. Your data in `.learning/` and your exercises in `oefeningen/` stay yours.
