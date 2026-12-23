---
title: "Settings page: switch the harness rules per level and for graded work"
description: "Switch the rules of the learning harness on or off per skill level, for a new skill and for graded work. Saved in your own private GitHub repository; the harness itself never goes online."
---
# Settings page

[Open the settings page](/settings/?lang=en){ .md-button }

On the settings page you choose which rules of the harness hold, per **mode**: per skill level (L0 to L4), for a new skill whose placement is still open, for graded work, and for the practice session as a whole. You save the result in your own private GitHub repository, and bring it into your practice folder with one command. Every user has their own settings; there is no teacher role.

Nothing changes until you take the settings over in the practice folder: the harness shows what changes first, and only applies it with `--yes`.

## The modes

| Mode | When it counts |
|---|---|
| L0 to L4 | The effective level of the skill the work belongs to (the folder decides, see [How it works](how-it-works.md)). A due L4 review counts as L3. |
| Placement open | A new skill whose first task has not set its level yet. For the guard it counts as L2: the learner tries first. |
| Graded work | A session about the paths of `settings.graded`. In such a session this column counts for **every** rule, whatever the level. |
| Practice session | Every session that is not about graded work. Only the session rules (the diary, the message after an hour) have it. |

## Getting started

1. **Make a private repository** for your settings, for example `leerharnas-config`. The button on the page opens GitHub's form already filled in, or use the GitHub CLI: `gh repo create leerharnas-config --private`. The page refuses a public repository.
2. **Make a fine-grained personal access token** for that repository only. The button on the page fills in the name, 90 days of validity and the permission *Contents: read and write*. You still choose *Repository access: Only select repositories* and your settings repository. GitHub shows the token once.
3. **Connect** on the page: your repository as `owner/name`, and the token. The page checks that the repository is private, and loads `config.json` (or starts with the defaults when there is none).
4. **Change the rules** in the tabs and **save**. The page writes the whole matrix, with a short history of what changed.
5. **In your practice folder**, link the repository once and then take the settings over:

    ```text
    ! node .claude/hooks/skill.mjs setting configRepo <owner>/leerharnas-config
    ! gh api repos/<owner>/leerharnas-config/contents/config.json -H "Accept: application/vnd.github.raw+json" | node .claude/hooks/skill.mjs sync --from -
    ```

    The second command shows what would change. Add `--yes` to take it over. `node .claude/hooks/skill.mjs sync` without arguments shows the settings in use and this command with your repository filled in.

The token only stays in the memory of the page: after a reload you paste it again. It is sent to `api.github.com` only; the page has no other host in its Content Security Policy, loads nothing from elsewhere and measures nothing. When you no longer use the page, revoke the token in your GitHub settings.

### Without GitHub

Everything on the page also works without a token: change the rules, click *Download config.json*, and run

```text
! node .claude/hooks/skill.mjs sync --from <path to config.json> --yes
```

You can load a downloaded file on the page again to change it later.

## What `sync` does

- It reads the file (at most 256 KB) and checks it against the [schema](/settings/config.schema.json): `schemaVersion` 1, and only `true` or `false` per rule and mode. A file that does not pass changes nothing.
- A rule or mode this version of the harness does not know (a newer settings page) is skipped with a warning. A rule that is always on stays on.
- It shows every change, as *mode: rule: on → off*. Without `--yes` it stops there.
- With `--yes` it writes the local copy `state/config.json` in the record (in `.learning/`, or the folder of `--learning-dir`), logs the event `config-sync` with the changes, and regenerates the section *Your settings* at the end of `.claude/leerharnas.md`. The hooks use the new settings from the next message on.
- Every change in the column *graded work* also becomes a row in the AI-use log of your graded work (see below).

When the local copy cannot be read, every rule has its default and the session start says so. The harness itself never goes on the network: your own `gh` fetches the file, `sync` only reads what you give it.

Claude cannot take settings over for you: the guard refuses `skill.mjs sync` like every command that changes the record, and the local copy is part of the protected record. When `configRepo` is set, the guard also refuses commands that write, clone or delete that repository, and `gh auth token`. A determined way around stays possible (it is your own GitHub login); the diff at `sync`, the history in the repository and the AI-use log make a change visible.

## Graded work

The rules of graded work can be changed, but **every change is logged**: at the `sync` that takes it over, each change becomes a row in the AI-use log, with the session column *settings page*, and an empty last column for your own reason. The AI-use log itself is always on (`graded.ai-log`), and Claude may never write in the log folder, also when you switch `graded.no-write` off.

Code or text made by AI in graded work can count as fraud under the exam rules. Switch a rule of graded work off only when the assignment allows it, and say why in the log.

## All rules

The instructions (*instruction*) are text for Claude in `.claude/leerharnas.md` and the context of each message: Claude follows them, but a hook does not enforce them. The other rules are enforced by a hook.


### Guard

| Rule | What | Modes (on by default) | Enforced by |
|---|---|---|---|
| `guard.write-code` | **The guard blocks writing and deleting the learner's code.** Write, Edit and shell commands that change code files (settings.codeExtensions) of a skill in this mode are refused. The learner can still allow it for a while with an override. | L1, L2, L3, placement; off: L0, L4 | guard |
| `guard.build` | **The guard blocks building, running and testing the learner's code.** Commands from settings.buildCommands (dotnet build, test, run …) and check.mjs are refused for a skill in this mode. The learner runs them and shares the outcome. | L1, L2, L3, placement; off: L0, L4 | guard |
| `guard.l1-todo` | **At L1, a skeleton with TODO(human) gaps is allowed.** Claude may write a skeleton as long as every gap stays a // TODO(human) and no gap is filled or removed. Off: at L1 every write to the learner's code is refused, as at L2. | L1 | guard |

### Hint ladder

| Rule | What | Modes (on by default) | Enforced by |
|---|---|---|---|
| `ladder.gated` | **A new hint rung only unlocks after a visible attempt.** One rung at a time: after changed code, a shared error or test outcome, a hypothesis, or the stuck timer. Off: on a request for help every rung up to 4 is available at once; Claude still marks the rung it gives. | L2, placement, graded | prompt hook |
| `ladder.timer` | **The stuck timer unlocks the next rung.** After settings.stuckTimerMinutes of active time without progress (default 12), the next rung unlocks without a new attempt. Off: only a visible attempt unlocks a rung. For a new skill (placement open) time never counts. | L2, graded | prompt hook |
| `ladder.no-solution` | **No worked solution (rung 5), not even on request.** Normally a worked solution is possible after rung 4, when the learner asks for it and confirms; the task then counts as not succeeded. On: the ladder stops at rung 4. In graded work rung 5 never exists. | none; off: L2, placement | prompt hook |

### Graded work (exam rules art. 7.11)

| Rule | What | Modes (on by default) | Enforced by |
|---|---|---|---|
| `graded.no-write` | **Claude writes nothing in graded work.** No code, text, diagram, pipeline, commit or push in the paths of settings.graded, also outside this folder. Off: Claude may write there. Code or text made by AI in graded work can count as fraud; every change of this rule goes into the AI-use log. | graded | guard |
| `graded.no-build` | **Claude does not build or test graded work.** Building and testing graded work is the student's own step, as at L2. | graded | guard |
| `graded.tooling` | **Fixed tooling is allowed in graded work.** Generators and fixed commands make the content, not the AI: dotnet new with a fixed template, dotnet sln add, dotnet add reference\|package, git init, git remote add, git branch -m, mkdir and the arc42 scaffold. Each becomes a row "tooling (no AI content)" in the AI-use log. Off: these are refused too. | graded | guard |
| `graded.ladder` | **The hint ladder of L2 holds at every level.** In graded work every skill gets the L2 ladder, up to settings.graded.maxRung (at most 4). Off: the level of the skill decides how Claude helps; the highest rung stays maxRung. | graded | prompt hook |
| `graded.ai-log` | **Every answer goes into the AI-use log.** A row per answer with the rung and the kind of help, plus an export of the session. Always on: every change to the rules of graded work is logged here as well. | graded (always on) | Stop hook |

### Session

| Rule | What | Modes (on by default) | Enforced by |
|---|---|---|---|
| `session.diary` | **Closing waits for the diary.** When the learner wants to stop, the Stop hook blocks closing (at most twice) until /diary has written the reflection of this session. Off: the session can close without a diary entry. | practice, graded | Stop hook |
| `session.hour-nudge` | **After an hour, suggest wrapping up.** After an hour of active time (breaks do not count) Claude suggests wrapping up with /diary, once per session. | practice, graded | prompt hook |

### Instructions to Claude

| Rule | What | Modes (on by default) | Enforced by |
|---|---|---|---|
| `text.no-compiler` | **Do not be the compiler.** When the learner asks to check the code again without build or test output, Claude first asks them to build or test themselves and paste the result. Pointing at each error is help of rung 2 or higher. | L1, L2, L3, placement, graded | instruction |
| `text.one-problem` | **One problem per answer.** Claude names only the most fundamental problem, and gives nothing up front about parts the learner has not started yet. | L2, L3, placement, graded | instruction |
| `text.secure-examples` | **Examples never teach an insecure pattern.** No SQL built from strings, unencoded user input in HTML or a log, secrets in code, System.Random for a token, or switched-off certificate checks, also not in short examples. A shortcut is named in a comment. | L0, L1, L2, L3, L4, placement, graded | instruction |
| `text.review-offer` | **Offer a short review after a task.** After an approved explanation Claude may offer an optional review about the learner's own code, with a topic and a time estimate. Off: no review is offered. | L2, L3, L4, placement | instruction |
| `text.l4-approach-first` | **At L4, ask for the expected approach first.** Before Claude writes code at L4, it asks in one sentence which approach the learner expects, and then shows a diff to review. | L4 | instruction |
| `text.quiet-check-output` | **No hint on bare test output.** When the learner only runs check.mjs or a build, without a question of their own, Claude confirms in one line at most (red or green) and waits for a question. A test that turned green is still handled as a task. | none; off: L1, L2, L3, L4, placement, graded | instruction |
| `text.debug-first` | **Debug first, then a hint.** When a test is red or code behaves unexpectedly, Claude first points to the debugger: the learner picks a breakpoint, steps through and compares the values with what they expected. A hint only follows when the learner tells what the debugger showed and is still stuck. How the debugger works is tooling and may be explained directly. | none; off: L2, L3, placement, graded | instruction |

## The file

`config.json` in your repository (plain ASCII, so the pipe works in every shell):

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

The page writes every rule with every mode. A mode the file leaves out has its default, so you can also write a short file by hand. The [JSON Schema](/settings/config.schema.json) describes the format; the catalog of rules is `harness/core/ruleset.mjs` (the page loads a copy of it).

## Limits

- One set of settings per user, not per course or project. A practice folder that shares its record with another folder (`--learning-dir`) shares the settings too.
- The page saves the rules it knows. A rule from a newer version of the page that this page does not know is left out when you save here.
- Instructions steer Claude; only the rules of the guard, the prompt hook and the Stop hook are enforced.

The design and the options that were weighed are in the [architecture review](architecture-review.md).
