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

### The gray zone (decisions of 24 December 2026)

At AI level 1 the exam rules allow GenAI as an aid, "for example to generate ideas or bring structure". Some work in graded work is only form, not content: a better name, a file in another folder, the layout of a text. That is the gray zone. It has three headings on the settings page:

- **Organise** (on by default): Claude puts your own work in order. A rename, a move or a split, formatting, removing whole lines, migrations, fixed tools, project and IDE settings, the layout of a text, your planning file. Reading logs and an outline of your own points stay in the chat.
- **Manual work** (on by default): work you can do yourself, but which takes a lot of time. Linking test IDs and fixing typos in files; APA references, sources, translating, feedback on text, your own diagram in Mermaid or PlantUML, and overviews in the chat.
- **Delegate** (off by default): for a skill you have shown on your own in this project, at L4 (or L3 with `graded.delegate-l3`), Claude may build in the files you name, or in a [part](how-it-works.md#work-and-parts) you confirmed. Only after your teacher approved it (see below).

For every choice: only at AI level 1, only when you ask, and every act becomes a row in the AI-use log. The guard checks each change of Organise and Manual work: only the form may change. A rename may only change names that your code makes itself, consistently, into names that were not yet in the file; a split may only copy code that is already in the assignment and that Claude did not write; a text keeps its words, numbers, code blocks and diagrams. Anything else is refused, as without the gray zone. Help in the chat gets a row through the mark `[gray <id>]` in Claude's answer.

Never in the gray zone: new code or text, the AI-use log itself, a commit or push (except through Delegate for the skill Git), and `dotnet user-secrets set`.

### Delegate: the approval of the teacher

1. You switch `graded.delegate` on, and you name your teacher's GitHub account: `node .claude/hooks/skill.mjs setting graded teacher <account>`.
2. You ask for approval per skill with a pull request in the repo of the assignment, from a branch that adds an entry to `goedkeuringen.json` (or `approvals.json`) next to the AI-use log: `{ "approvals": [ { "skill": "<skill id>", "teacher": "<account>", "pr": "https://github.com/<owner>/<repo>/pull/<n>", "until": "2027-01-31" } ] }`. Ask your teacher as reviewer, for example with `gh pr create --reviewer <account>`; GitHub mails the request. Then put the link of the pull request in `pr` and push once more. `until` is optional; `"revoked": true` switches an entry off. You make this pull request yourself: Claude may not write in the folder of the log.
3. Your teacher reviews and merges it. From then on the harness accepts the skill, when the task conditions also hold: an explained task of that skill in this project, without a hint.
4. In a session you start with "delegate", and then the skill and the files, for example "delegate ood.props: Domain/Bank.cs". Claude may then build in those files and build and test there. A question about it opens nothing, and with "don't delegate" you take it back. Or you divide the assignment into [parts](how-it-works.md#work-and-parts): when every skill of a part is approved, Claude builds it after your "yes, correct". When the lines have a skill that is not delegated, the guard refuses them. Report text never, and of the diagrams only the kind that was approved. Git only for the skill Git, and even then not: overwriting the history (`push --force`), skipping checks or a patch from outside. An action in the cloud, merging a pull request and a change of the repo itself ask you for a yes every time.

Every assignment has its own approvals: the file next to its own AI-use log, and a task of your own in that assignment. When assignments share one file through `logDir` or `approvals`, Delegate is off there. `! node .claude/hooks/skill.mjs status` shows per skill what is still missing.

The harness reads the approvals file offline: it cannot see on GitHub whether your teacher really approved it. That is why every row of Delegate in the AI-use log carries the link to the pull request, so your teacher can check it, and why only the merged file in the repo counts.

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
| `graded.no-write` | **Claude writes nothing in graded work.** No code, text, diagram, pipeline, commit or push in the paths of settings.graded, also outside this folder. The choices under Organise, Manual work and Delegate are the exceptions. Off: Claude may write there. Code or text made by AI in graded work can count as fraud; every change of this rule goes into the AI-use log. | graded | guard |
| `graded.no-build` | **Claude does not build or test graded work.** Building and testing graded work is the student's own step, as at L2. Exceptions: dotnet format and the migrations under Organise, and a delegated skill. | graded | guard |
| `graded.tooling` | **Fixed tooling is allowed in graded work.** Generators and fixed commands make the content, not the AI: dotnet new with a fixed template, dotnet sln add, dotnet add reference\|package, git init, git remote add, git branch -m, mkdir and the arc42 scaffold. Each becomes a row "tooling (no AI content)" in the AI-use log. Off: these are refused too. | graded | guard |
| `graded.ladder` | **The hint ladder of L2 holds at every level.** In graded work every skill gets the L2 ladder, up to settings.graded.maxRung (at most 4). Off: the level of the skill decides how Claude helps; the highest rung stays maxRung. | graded | prompt hook |
| `graded.ai-log` | **Every answer goes into the AI-use log.** A row per answer with the rung and the kind of help, plus an export of the session. Always on: every change to the rules of graded work is logged here as well. | graded (always on) | Stop hook |

### Graded work: Organise

| Rule | What | Modes (on by default) | Enforced by |
|---|---|---|---|
| `graded.order.rename` | **Renaming.** Claude renames a test, method, class, property or variable wherever it occurs, to the name you give, and may suggest names. The guard only allows a change of names that your own code makes. A name you take from Claude is in the AI-use log as a suggestion. | graded | guard |
| `graded.order.move` | **Organising files.** Claude moves or renames files to the folder or project you point out, with the namespaces, splits a file with several classes into one class per file and changes the order of members. The code itself does not change: the guard only allows what moves code literally. Moving a class to another layer is a design choice, so only when you say so. | graded | guard |
| `graded.order.format` | **dotnet format.** Claude runs dotnet format (indentation, spaces, the order of usings), also when graded.no-build is on. The content of the code does not change. | graded | guard |
| `graded.order.remove` | **Removing code you point out.** Dead code, commented-out code or NotImplemented stubs you point out. The guard only allows a change that removes lines. | graded | guard |
| `graded.order.migrations` | **EF Core migrations.** dotnet ef migrations add (with the name you give), migrations remove, migrations script and database update. A generator writes the migration from your model. | graded | guard |
| `graded.order.tools` | **Helper tools.** dotnet tool install (for example dotnet-ef or reportgenerator), dotnet remove package and dotnet user-secrets init. You set the values of secrets yourself, so they stay out of the conversation. | graded | guard |
| `graded.order.project-settings` | **Project and IDE settings.** Properties in a .csproj (TargetFramework, Nullable, ImplicitUsings, LangVersion and the like), settings in .vscode or .idea (json or xml), and launchSettings.json. No logic. | graded | guard |
| `graded.order.read-logs` | **Reading pipeline and cloud logs.** Claude reads the status and the logs of pipeline runs and of the cloud app (such as gh run view --log) and shows what they say. Explaining what went wrong goes through the hint ladder. | graded | instruction (log row: Stop hook) |
| `graded.order.text-layout` | **Layout of your text.** Markdown tables, heading levels, lists and a table of contents, and converting with pandoc from a file that is already in the assignment. The guard only allows a change in which the words, the code blocks and the diagrams stay the same. | graded | guard |
| `graded.order.outline` | **Suggesting a chapter outline.** Claude suggests an outline of the report in the chat: headings only, no text under them (exam rules art. 7.11: bringing structure). | graded | instruction (log row: Stop hook) |
| `graded.order.planning` | **Planning.** Claude makes or updates a task list or a planning per day, in the chat or in the planning file you point out (settings.graded.planFiles). Other files stay closed. | graded | guard |

### Graded work: Manual work

| Rule | What | Modes (on by default) | Enforced by |
|---|---|---|---|
| `graded.hand.test-ids` | **Linking test case IDs.** Claude puts the IDs from your test plan in the name of the test, or as [Category], [Property] or [Trait]. The guard only allows a name or such an attribute; you give the mapping. | graded | guard |
| `graded.hand.spelling` | **Spelling and grammar.** Claude points out errors in your text and corrects them: spelling and grammar only, no other words. The guard only allows small changes to words; numbers and words such as "not" stay. | graded | guard |
| `graded.hand.apa` | **APA style.** In the chat Claude puts your sources in APA style: the reference list, the citations in the text, and the reference to Claude the exam rules ask for. Claude adds no sources. | graded | instruction (log row: Stop hook) |
| `graded.hand.sources` | **Finding sources.** Claude suggests sources as links with a short reason. You read and choose: whether a source is reliable and recent stays your judgement. | graded | instruction (log row: Stop hook) |
| `graded.hand.translate` | **Translating.** In the chat Claude translates your text or comments into English or Dutch. A translation is text made by AI and is logged as such in the AI-use log. | graded | instruction (log row: Stop hook) |
| `graded.hand.feedback` | **Feedback.** Claude gives feedback on your text or code along the grading form: what could be better and under which criterion, without writing an improved version. | graded | instruction (log row: Stop hook) |
| `graded.hand.diagram` | **Your diagram in code.** In the chat Claude turns your diagram into Mermaid or PlantUML, with exactly the classes, relations and multiplicities you give, and fixes the syntax. Rendering (mmdc, plantuml) is allowed. | graded | instruction (log row: Stop hook) |
| `graded.hand.overviews` | **Raw overviews for yourself.** In the chat Claude lays out your own data differently: test output as a table, commits and issues as a list, coverage figures, rules without a test. Without conclusions; your test report only gets what you take over yourself. | graded | instruction (log row: Stop hook) |

### Graded work: Delegate (with the teacher)

| Rule | What | Modes (on by default) | Enforced by |
|---|---|---|---|
| `graded.delegate` | **Delegating a proven skill.** Claude builds and you check, per skill of the record. For that the skill is at L4 (or at L3, with the choice below), you finished a task of it yourself in the project, and the teacher approved your request: a pull request in the repo of the assignment adds the skill to the approvals file next to the AI-use log. Then Claude makes code, diagrams and test products of that skill, only in the files you name or in a part you confirmed; report text always stays yours. An action in the cloud asks for your yes first, every time. Every act goes into the AI-use log, with the link to the approval. | none; off: graded | guard |
| `graded.delegate-l3` | **Delegating from L3 already.** Normally a skill can only be delegated at L4. On: also at L3 (Independent). The teacher's approval and your own finished task are still needed. | none; off: graded | guard |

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
