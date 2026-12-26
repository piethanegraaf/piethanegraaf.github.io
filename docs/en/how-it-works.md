---
title: "How it works: skill levels L0–L4 and step-by-step hints"
description: "Five skill levels from L0 (demonstrate) to L4 (automated). At L1–L3 a hook blocks AI-written code; help comes in five rungs, from a question to a worked solution."
---
# How it works

The harness consists of five Claude Code hooks (at the session start, at every prompt, before every tool, when Claude stops and at the session end; see the [reference](reference.md#hooks)), a skill record, and a few commands that only you run.

```mermaid
flowchart LR
  P[Your prompt] --> G1[prompt-gate<br/>skill, rung, open explanations]
  G1 --> C[Claude]
  C -->|wants to write, delete, build or test code| G2{guard}
  G2 -->|L1-L3: blocked| C
  G2 -->|L0, L4 or not code| T[tool]
  C --> S[reflect-gate<br/>markers, diary]
  S --> R[(.learning/)]
  G1 --> R
  C -.->|demotion of a main skill| A[demotion analyst<br/>read only]
  A -.->|report with the verdict| S
  S -.->|checks it again on the evidence of now| R
  S -.->|explanation approved:<br/>placement of a new skill| R
  S -.->|explanation meets a criterion:<br/>proposal to promote| Y[You]
  Y -.->|yes, promote| G1
```

In the harness, every prompt passes the prompt-gate, and the guard blocks Claude from writing, deleting, building or testing code at levels L1–L3 (at L1 it only lets through a skeleton with `TODO(human)` gaps). A level never goes up by itself: you confirm the reflect-gate's proposal with "yes, promote", or set it yourself.

<a id="levels-per-skill"></a>

## Learning phases per skill

Every skill is in one of five **learning phases**, L0 to L4 (its level). The phase sets what Claude may do for that skill, and it changes over days and weeks. How much help you get within one task is something else: the [hint ladder](#the-hint-ladder-l2). See [how the two work together](#learning-phases-and-the-hint-ladder).

| Level | Claude | You |
|---|---|---|
| **L0 Demonstrate** | makes a worked example on a different topic; for a new skill only after your attempt | explain it and predict the output |
| **L1 Complete** | writes a skeleton, the core stays `TODO(human)`; for a new skill only after your attempt | fill the gaps, build and test |
| **L2 Guided** | gives no solution code, only hints from the ladder; rung 5, a worked solution, only if you confirm | write everything yourself |
| **L3 Independent** | nothing up front; feedback only after your attempt | make it and defend it |
| **L4 Automated** | may do it directly | supervise; when the review is due, you do it yourself |

**How the table and the guard fit together.** At L1 the guard does not block the skeleton: it lets a write through when it keeps or adds `TODO(human)` gaps, and refuses one that fills or removes them. At L2 the worked solution of rung 5 is an exception you ask for yourself. Claude shows it in the chat, the guard still keeps Claude out of your files, so you type it in yourself, and the task is finished, but counts as not succeeded.

A skill can have **microskills**: sub-patterns with their own level. Filtering lists can already be at L3 while chaining void methods is still at L2.

**A new skill** (without tasks and without history) has no fixed place yet. You try it yourself first, with the L2 hint ladder. The highest rung of your first task sets the level: rung 0 → L3, 1–2 → L2, 3–4 → L1, 5 → L0. That happens when your explanation of that task is approved; if the explanation lapses, the placement stays open. Help about another concept does not count here. A placement up to L3 gets its own message with the evidence. If the harness places you too low, you set it higher yourself.

## The hint ladder (L2)

1. A Socratic question.
2. Where to find it, or which concept it is.
3. Pseudocode or a sketch of the structure.
4. A small example of at most 5 lines, on a different topic.
5. A worked solution, only after confirmation. The task is then finished, but counts as **not succeeded**.

The highest rung of a task decides how it counts. Every logged task is **finished**, at any rung. Rung 0 is **independent**. Rung 1–2 is **succeeded** with help up to rung N. Rung 3–4 is finished with help up to rung N, but counts as **not succeeded**. Rung 5 is finished with a worked solution: not succeeded.

In [graded work](#graded-work) the ladder stops at rung 4: a worked solution is not available there.

The first hint may come right away. The next rung only comes after a **visible attempt**: changed code, an error or test outcome, or a hypothesis. Or after 12 minutes of being stuck. These are minutes of **active time**: a break of more than 20 minutes (`idleMinutes`) does not count. So after dinner you do not get a higher rung by itself.

For a **new skill** time does not count. A rung only goes up when you say you are stuck, share the same error or test outcome twice, or do not know the concept. If you ask for more explanation after an attempt of your own, Claude may go straight to a higher rung, and that rung is logged honestly.

## Learning phases and the hint ladder

They are two different scales, and they measure different things:

| | Learning phase (L0–L4) | Hint ladder (rung 0–5) |
|---|---|---|
| **What it says** | What Claude may do for a skill | How much help you needed in one task |
| **How long it lasts** | Days to weeks, per skill | One task: the next task starts at rung 0 again |
| **Who changes it** | Up: only you, after a proposal of the harness. Down: the harness, when `autoDemote` is on | It goes up within the task, after a visible attempt or after 12 minutes of active time stuck |
| **Where you see it** | The session start, `status`, the learning phases on the dashboard | The line `[harness] … help given: rung N`, and the colour of the dots on the dashboard |

They work together in a loop: **the phase decides how help comes, and the rungs you needed decide the next phase.**

1. **The phase sets the role of the ladder.**
    - At **L2** the ladder *is* the help: Claude starts with a question and unlocks the next rung only after an attempt.
    - At **L0** and **L1** help comes up front, as a worked example or a skeleton. At **L3** there is nothing up front, only feedback after your attempt. At **L4** Claude may do it. In those phases no rung unlocks step by step, but all real help is still logged as a rung. At L3, for example, a question that helps you on while you are still stuck counts as rung 1, and an explanation of a concept as rung 2 or higher. Feedback on work that already passes counts as rung 0.
    - A **new skill** has no phase yet: you try it first with the L2 ladder.
    - In **[graded work](#graded-work)** the ladder holds for every skill, whatever its phase, up to rung 4.
2. **The rungs decide the phase.** Each task is logged with the highest rung you needed. That is the evidence:
    - The first task of a new skill sets the starting phase: rung 0 → L3, 1–2 → L2, 3–4 → L1, 5 → L0.
    - **Finished** means every logged task, at any rung. **Succeeded** means at most rung 2. **Independent** means rung 0.
    - Up: L1 → L2 after three tasks at rung 0–1. L2 → L3 after about 85% succeeded over at least 5 tasks, half of them at rung 0–1. L3 → L4 after rung 0 three times, on at least 2 days and in 2 situations: two parts of an assignment, or two kinds of work. Only L0 → L1 does not use rungs: it needs two worked examples that you explained and predicted correctly.
    - Down (with `autoDemote`): under 70% succeeded over at least 4 explained tasks, or the last 2 not succeeded. This also holds at L4.
    - At L4 the rung of the next task in your own work decides the review: rung 0 is a pass, 1–2 is shaky, 3–5 is a fail.

**An example.** Inheritance is at L2. In your first task you need a question and a pointer: rung 2, succeeded with help. The next four tasks take rung 1, 0, 1 and 0. That is 5 of 5 succeeded, 4 of them at rung 0–1, so the harness proposes L3 and you confirm. At L3 you get no hints up front. Do you still need a concept explained? Then that task counts as rung 2: succeeded, but not independent, so it does not count towards L4.

### Promoted or demoted? A decision tree

Start at **START** and answer the questions; the circle where you end up is the outcome. Every question is about the highest rung you needed per task.

```mermaid
flowchart LR
  START(["START"]) --> Q0["Is the skill new?<br/>(no tasks yet)"]
  Q0 -->|" yes "| QP["How much help did<br/>your first task need?"]
  QP -->|" rung 0 "| P3((" L3 "))
  QP -->|" rung 1-2 "| P2((" L2 "))
  QP -->|" rung 3-4 "| P1((" L1 "))
  QP -->|" rung 5 "| P0((" L0 "))
  Q0 -->|" no "| QF["Which phase is<br/>it in now?"]
  QF -->|" L0 "| A0["Did you explain 2 worked<br/>examples and predict<br/>the output?"]
  A0 -->|" yes "| U1((" ↑ L1 "))
  A0 -->|" no "| S0((" stay "))
  QF -->|" L1 "| A1["3 tasks at<br/>rung 0-1?"]
  A1 -->|" yes "| U2((" ↑ L2 "))
  A1 -->|" no "| D1["Struggling? Under 70%<br/>succeeded over 4+ tasks,<br/>or last 2 not succeeded?"]
  D1 -->|" yes "| DN0((" ↓ L0 "))
  D1 -->|" no "| S1((" stay "))
  QF -->|" L2 "| A2["5+ tasks, about 85%<br/>succeeded, half of them<br/>at rung 0-1?"]
  A2 -->|" yes "| U3((" ↑ L3 "))
  A2 -->|" no "| D2["Struggling? Under 70%<br/>succeeded over 4+ tasks,<br/>or last 2 not succeeded?"]
  D2 -->|" yes "| DN1((" ↓ L1 "))
  D2 -->|" no "| S2((" stay "))
  QF -->|" L3 "| A3["Rung 0 three times, on<br/>2+ days and in<br/>2 situations?"]
  A3 -->|" yes "| U4((" ↑ L4 "))
  A3 -->|" no "| D3["Struggling? Under 70%<br/>succeeded over 4+ tasks,<br/>or last 2 not succeeded?"]
  D3 -->|" yes "| DN2((" ↓ L2 "))
  D3 -->|" no "| S3((" stay "))
  QF -->|" L4 "| D4["Struggling? Under 70%<br/>succeeded over 4+ tasks,<br/>or last 2 not succeeded?"]
  D4 -->|" yes "| DN3((" ↓ L3 "))
  D4 -->|" no "| A4["Review due: how much<br/>help did your next<br/>task need?"]
  A4 -->|" rung 0 "| PASS((" pass "))
  A4 -->|" rung 1-2 "| SHAKY((" shaky "))
  A4 -->|" rung 3-5 "| F["Second failed<br/>review in a row?"]
  F -->|" yes "| DN3
  F -->|" no "| S4([" stay, review sooner "])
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

The hint ladder: how much help you needed in one task. Your highest rung is what the questions above ask about.

```mermaid
flowchart LR
  subgraph G0["independent"]
    R0["rung 0<br/>no hint"]
  end
  subgraph G1["succeeded with help"]
    R1["rung 1<br/>a Socratic question"] --> R2["rung 2<br/>where to look,<br/>which concept"]
  end
  subgraph G2["not succeeded"]
    R3["rung 3<br/>pseudocode<br/>or a sketch"] --> R4["rung 4<br/>small example,<br/>other topic"] --> R5["rung 5<br/>worked solution"]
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

- **Purple:** the starting phase of a new skill. **Green ↑:** promotion. **Red ↓:** demotion. **Grey:** you stay where you are.
- **Every ↑ is a proposal:** it only happens when you type "yes, promote". **Every ↓** only happens when `autoDemote` is on.
- **A jump:** from L2 up the evidence may carry a jump, for example L2 → L4, when the next criterion also holds on the same tasks (for L4 that means in two situations). From L0 and L1 it goes one step at a time.
- **In [graded work](#graded-work)** the hint ladder holds at every level and stops at rung 4 (`graded.maxRung`). So "rung 5 → L0" cannot happen there.

## The guard

At L1–L3, `guard.mjs` blocks Claude from writing, deleting, building or testing code. At L1 it lets a skeleton through: a write that keeps or adds `TODO(human)` gaps, not one that fills them. Which files are code and which commands build is set in the [settings](configuration.md). The guard also protects:

- the record and the state in `.learning/`, also when the record is in another folder (`--learning-dir`);
- the paths of [graded work](#graded-work) and its AI-use log, at every level, without override, also outside the project;
- the harness itself: the hooks, `.claude/settings.json`, the diary and update-dashboard skills, and the rules, also as a whole folder (`rm -rf .claude/hooks`);
- the user-level files the harness installs: `~/.claude/settings.json` and `~/.claude/leerharnas/`.

The guard reads a command as the shell does: quotes and escapes removed, `~` and variables such as `${HOME}` filled in, and the real path behind a link or a Windows short name. When it cannot resolve a path while graded work is set, it refuses. This came out of the [security review of 13 November](https://github.com/piethanegraaf/piethanegraaf.github.io/blob/main/research/security-review-2026-11-13.md).

The guard first splits a shell command into simple commands. It looks at the program that runs, not at words in the arguments: `grep "msbuild"` is not a build, but `bash -c "dotnet test"` is.

One program is allowed on purpose, even though it writes in `.learning/state/`: the dashboard export `node <repo>/harness/export.mjs <practice folder>`, to update the dashboard after `/diary`. In your practice folder it only writes `last-export.json` (a moment and three totals), and never with `--out` into your practice folder.

If you still want Claude to do something, you set an override yourself: `! node .claude/hooks/skill.mjs override ood.overerving 30 "reason"`. It is logged and shows up in the diary.

## Work and parts

The harness looks at what you are working on, and says so at the start of a session. It recognises an **exercise** by the folder, **graded work** by the path you gave once, and a **backlog item** (PBI) by the number in your branch. If it does not know, it asks once. You can also say it yourself, with a backlog item, the path to a functional design or a title:

```text
work: 4127 Cancel a reservation
```

A larger piece of work is divided into parts. Claude proposes them, the harness works out who builds what, and you say whether it is right:

```text
[harness] PBI 4127 Cancel a reservation
  Claude builds: User screen (Web/**)
  you build: Refuse overlap (Date and time, Unit tests)
  try it yourself first: Costs per type (Polymorphism, new)
  Is this right? yes: type "yes, correct" · if not: say what is different
```

- **Claude builds** a part only when you have every skill in it at L4. In graded work your teacher must have approved every skill too ([Delegate](#graded-work)). Claude first asks which approach you expect, writes only in the files shown with the part and shows you the change. If it still contains something that is not at L4, the guard refuses those lines and a `TODO(human)` stays there for you. Claude does not take out your own lines with such a skill either. It writes there only with Edit or Write, not through the shell: that is how the harness knows whose lines are whose.
- **You build** the rest, with the help that belongs to the level. If it contains a skill without a level, you try it yourself first.
- The division only holds after your own "yes, correct": a message with nothing added, right after the division. When you say more, such as "yes, except the costs", or when your yes comes later, nothing holds yet and the harness asks again. If something no longer fits later, say so; Claude adjusts the part and the harness asks again.
- With `done: <part>` you finish a part, with `work: done` the whole work. When you only name what you made, such as `done: refuse a late return`, the harness takes the part whose files you changed, with the skill that is in your new code. The code of a requirement works too: `done: R2: fine after 21 days`. When the harness is not sure, it asks you. `! node .claude/hooks/skill.mjs work` shows how things stand.
- **The parts also show the harness that something works in a new situation.** When a skill works without a hint in a second part, that counts for L4 (see [Promotion](#promotion-and-reviews)). So rather divide by function (ordering, paying) than by kind of product (class diagram, tests).

An exercise has no parts: there the folder decides the skill. In graded work you name the parts yourself, or Claude copies the requirements of the assignment literally. The title, the parts, the task names and your explanations of a backlog item, a design or own work stay on your computer; only the figures go to the dashboard.

## Graded work

Some work is graded, for example the final assignment of a course. Your institution decides how much AI may help there. At CHE, for example, the exam rules (OER art. 7.11) allow AI level 1: AI as an aid, "for example to generate ideas or bring structure", with a statement of how you used it. Code or text made by AI in graded work counts as fraud. The harness does not recognise graded work by itself: you name its paths yourself, once, for example the folder of its repo:

```text
! node .claude/hooks/skill.mjs setting graded add "C:/Users/<you>/source/repos/<assignment>"
```

In those paths:

- **The hint ladder of L2 holds for every skill**, also for one at L3 or L4, with the stuck timer. It goes up to rung 4 (`setting graded maxRung` can lower it). A worked solution (rung 5) is never available there. Ask for one and Claude refuses, with a reference to the exam rules.
- **Rung 4 is an example of at most 5 lines on another topic.** It implements nothing the assignment asks for. You type your own code, and you never paste the example.
- **Claude writes no content there**, at no level: no code, text, diagram, Dockerfile or pipeline, and no commit or push (version control is graded too). The only exception is the AI-use log: after `/diary` Claude asks "Commit and push the AI-use log now?", and on your yes it runs `commit-log.mjs`, which commits only the log folder, with a fixed message, and refuses when anything else is staged. Your own work you commit yourself. It does not build or test there. The guard blocks it, also from a session in another folder, and there is no override. You type everything and run the tests yourself. The exceptions are fixed tooling and the gray zone, below. Reading is allowed.
- **Fixed tooling is allowed.** There a generator or an official template makes the content, not the AI: `dotnet new` (sln, console, classlib, nunit, xunit, gitignore), `dotnet sln add`, `dotnet add reference` or `package`, `git init`, `git remote add`, `git branch -m`, `mkdir`, and `node .claude/hooks/scaffold.mjs arc42 <folder> --from <zip>`, which puts the official [arc42](https://arc42.org) template into a new or empty folder, unchanged and checked against a pinned sha256. The harness does not download the zip itself; without `--from` the script shows the link and the `curl` command, to a temporary folder outside the assignment. Every such command gets a row "tooling (no AI content)" in the log. Anything else stays blocked.
- **The gray zone, as you choose it.** Some work is only form, not content: a better name, a file in another folder, the layout of your text, the IDs of your test plan on your tests. On the [settings page](settings-page.md#the-gray-zone-decisions-of-24-december-2026) you choose what Claude may do there, under *Organise* and *Manual work* (both on by default). Only at AI level 1, only when you ask, and every act becomes a row in the AI-use log. The guard checks every change: only the form may change, never the content. Under *Delegate* (off by default) Claude may build for a skill you have shown on your own in this project, once your teacher approved it with a pull request in the repo of the assignment (see below).
- **Tasks and explanations in your own words still count.** Who can explain their code can also defend it.
- **Every answer goes into an AI-use log**, in `ai-verantwoording/` in the repo (`ai-use/` in English). The hooks write it, never Claude:
    - `logboek.md`: one row per answer, with the time, the session, the skill, the rung and the kind of help (question, concept, sketch, code example, review, tooling). The last column is yours: what you did with it and how you checked it. `/diary` asks for it; your answer goes into that column word for word. The hook checks that the words are yours before it writes them, and Claude never writes there.
    - `sessies/<date>-<session>.md`: your prompts and Claude's text of that session, without the output of tools. Claude Code has no share link to a session, so this export takes its place. A privacy filter removes e-mail addresses, your home folder (it becomes `~`) and the messages of the hooks.
    - `README.md`: the AI level, the ladder, an APA reference and how the export is made. It is written once; after that it is yours.

**Closed from other folders.** A question about the assignment asked in another folder, for example in the repo of this site, gets no limit on rungs and no row in the log. You can close that gap with a gate at user level:

```text
node harness/install.mjs <folder with the harness> --user-guard
```

It writes in `~/.claude/` only, after showing the plan: from then on, in every other folder, a prompt that names the assignment is blocked, and every tool on its paths is refused, also reading. The setup itself (`.claude/` and `CLAUDE.md` there) stays open. `--remove` takes it away again. A general question without the name, such as "how does a Mermaid class diagram work?", is not visible to a hook, so a rule in `~/.claude/CLAUDE.md` asks Claude to check first whether it is about the assignment.

**Work between sessions.** Did you work on the assignment in your IDE while no session ran? Then the next session start lists the files that changed, with the skill they belong to: through the paths of a skill, or through the content (a Mermaid `classDiagram` belongs to `uml.klassendiagram`). Claude then proposes a task per finished part.

**Delegate: Claude builds what you can already do, when your teacher approves it.** This is off. When you switch it on, on the [settings page](settings-page.md#delegate-the-approval-of-the-teacher), Claude may build in the assignment for a skill of which all three hold:

1. You have it at L4 (or at L3, when you choose that there).
2. You did a task of it yourself in this assignment, without a hint about that skill, and your explanation was approved.
3. Your teacher approved it, with a pull request in the repo of the assignment.

You ask for it in one of two ways. You start a message with "delegate", the skill and the files: "delegate ood.klassen-properties: Domain/Bank.cs". With "don't delegate" you take it back. Or you work with [parts](#work-and-parts): when every skill of a part is approved, it stands under *Claude builds*, and that holds after your "yes, correct".

There Claude only writes lines that belong to what is delegated. When they have another skill, the guard refuses those lines. In a text Claude only changes the diagram, never your sentences. Claude may also build, test and run its own work; `check.mjs` stays yours, and git is only allowed through the skill Git. Every file is in the AI-use log with the number of lines and the link to the pull request, also when a session stops halfway. If the `README.md` of that log still says that Claude wrote nothing, change that yourself: the harness tells you once.

Every assignment has its own parts, log and approvals, so a next assignment starts closed again. Does the path you gave cover several projects, such as a folder with all your assignments? Then first add the folder of the assignment itself.

At AI level 0 (`setting graded aiLevel 0`) Claude gives no help at all on that work. Ask your teacher which parts of an assessment are level 0 and which are level 1. The research explains the choices in [§10.8](research/build-log.md#108-revision-of-13-november-2026-graded-work-under-the-exam-rules).

## Tasks and explanations in your own words

**A task begins** when you start new work. The harness only goes by fixed signals, never by a keyword: code changed in another exercise folder, `check.mjs` in another folder, or the full name of another exercise folder (such as `10-artsen-en-patienten`) or a `#id` of another skill family in your message. Then the hint ladder and the task time start again. Ordinary help since the previous task was for work you did not finish: it does not count for the new task, but it is logged as `help-dropped`, so you can still see it.

**Run `check.mjs` first.** When you pick an exercise, Claude gives you `! node .claude/hooks/check.mjs <folder>`. Run it before you write code: that first run is the start. Did you write the code first, and is the first run all green at once? Then it still counts as a task, as long as you changed the code in this session.

A task is logged when a test goes from red to green (`check.mjs`), when you log it yourself (`done`, or a message that starts with `done: <part>`, without a command), or when you say in the chat that the tests pass. Work without a test, such as a class diagram, is split into **parts with a name**: "the Product class", "the inheritance to the product types". Each finished part is a task of its own, with its own explanation. Small, named steps help learning and an honest view of what you can do; splitting only to get more tasks does not ([research §10.10](research/build-log.md#1010-revision-of-13-november-2026-night-the-first-sessions-on-the-final-assignment)). Without `#id` in that message the harness chooses the skill itself when you name a part, or when you changed files of a part you confirmed. Otherwise it guesses (from your words, then from the newest changed file) and asks you to confirm it first: "yes", another skill with `#id`, or "no". In graded work `done:` only counts when a file of the assignment changed since the last task of that skill. It only counts after an explanation **in your own words**, with two keys:

1. Claude judges the content and writes `[explain-ok <tid>]` or `[explain-no <tid>]`. With `explain-no` Claude first names what is already right, and then asks one follow-up question that points to the gap: a follow-up question, not a rejection. The requirement stays just as strict. The question depends on what happened. After help (rung 1 or higher): about the concept of the highest hint, because that is where you were stuck. After a failed attempt without a hint (red or a compile error): why does it work now, and why did the first attempt not? Green at once: one question about the principle of the exercise. Claude keeps asking until the principle is right.
2. The Stop hook checks your own words: **all your messages since the task was logged, together**. An answer in three short messages counts as one. Together they need at least 12 words outside code, a *why* (because, so that, otherwise …, or a reasoning "if …, then/would …" in one sentence), and they must not be copied from Claude's text. A message from before the task was logged does not count.

**A task counts for every skill in it.** A test that passes because you used a loop, a date and your own exception well shows more than "unit tests". The harness sees that in your code, in a hint that was about a concept and in the part, and names at most two of them. When your explanation covers those choices too, the task also counts there; about one sentence per skill is enough. If you needed a lot of help with it (rung 3 or higher), the task always counts there, as not succeeded.

The explanation belongs **right after** the green. A next task in the same folder may come first, and one message may explain several tasks. If you start another exercise, or the session ends, the task **lapses**: it does not count and shows up on the dashboard as skipped. If an approved explanation got lost through a harness bug, you recover it with `replay`.

A test that was green once, turned red and is green again is a **repaired regression** and does not count as a new task.

**Praise first, in honest words.** After a green, `check.mjs` first says what worked and which skill, and then invites the explanation. "Independently" only means rung 0. At rung 1–2 the harness says "succeeded with help up to rung N"; at rung 3–4 "finished with help up to rung N", which counts as not succeeded. In both cases it says where the learning was: the concept of the highest hint. Effort is the goal here, not failure; the harness says so once, at your first session start. A worked example (rung 5) is finished, but counts as not succeeded: then you explain the worked example back.

**Help about another concept** is logged for that concept too. Suppose Claude helps you with the syntax of a loop during an exercise on inheritance. Then Claude writes `[rung N #id]`, with the id of the loop skill. The task keeps that rung, because you made it with that help. But for your level that help counts for the loop, not for inheritance: up and down only look at help about the skill itself. The concept gets its own event, `concept-help`: `status` shows it, and it counts as evidence for a proposal for a microskill. The status line Claude sees with every prompt shows the help given for this task, also at L3 (`help given: rung N`); at L2 also the unlocked rung.

**A review after a task** is optional, and only about your own code. Claude offers it with a topic and a time estimate, and you choose. A question about an alternative becomes an experiment: you rebuild it, run `check.mjs` and revert it, so the outcome is real feedback. There is no review after the notice of an hour of active time, or when the task already took rung 2 or higher. After one wrong answer, or when you say you do not get it, Claude gives the concept right away instead of another question. Help in a review is marked `[review-rung N #id]`, with the id of the concept. It does not count for your next task about something else, but it does for the next task about the same concept: the same id, its parent skill or one of its microskills. Without a valid id, or after you started new work, it counts as an ordinary rung.

**A proposal for a microskill** comes from the harness itself, like a proposal to promote. It needs evidence from this session that you needed real help with that part: help at rung 2 or higher in a review or about another concept, or a task that took rung 2 or higher. Claude names the part and its keywords; the harness checks them and shows you:

```
[harness] Add a microskill? ood.associaties.<part> (title) under ood.associaties, at L2 Guided
  why: task <tid> of ood.associaties took rung 2
  keywords: …
  what changes: this part gets its own level and its own hint ladder; ood.associaties stays at L3
  yes: type "yes, add" · no: type "no"
```

Only your own "yes, add" (or "ja, toevoegen") adds it, at the main skill's level minus 1. Nothing goes down automatically: one hard moment is weak evidence, so you decide.

## Promotion and reviews

- **Up** is your decision, on evidence. The evidence is the last 10 explained tasks **since the previous level change**, plus the task that placed the skill, so the same tasks never carry two promotions. Tasks of another skill in which you used this one count when your explanation covered that part. Only help about the skill itself counts.
  - **L0 → L1:** two examples explained and predicted correctly.
  - **L1 → L2:** three tasks at rung 1 at most (gaps filled).
  - **L2 → L3:** about 85% succeeded (at most rung 2) over at least 5 tasks, and at least half with hint 0–1.
  - **L3 → L4:** rung 0 three times, on at least 2 days and in **2 situations**. Another situation is another part of the same work, such as first Ordering and later Paying, or another kind of work: the exercises, your final assignment, a backlog item, a design or work of your own. All exercises together are one situation.
  - **The harness checks off a new situation by itself.** When the skill works there without a hint and Claude approves your explanation, that is enough. You make no separate exercise for it. A task without a part is no new situation next to a part of the same work, so divide an assignment first.
  - **The design goal:** whoever practises daily and masters the skill reaches L4 in about 3 sessions on 2 days. A test guards that.
  - **When the exercise folders of a skill at L3 run out and you have no other work,** Claude points to an existing next exercise: another exercise of the course, or a question from a practice test. A practice-test question counts when you do it without help, check it with the answer key, explain it and log it with `done`. If you first name the practice test as your work (`work: practice test 1`), it is a new situation too. Claude never makes up an exercise.
  - **Jump:** from L2 up the evidence may carry a jump when the next criterion holds too, for example L2 → L4 when the skill worked without a hint in two situations. When you are close, the harness says so with the proposal for L3: after "yes, promote" the count for L4 starts again, so waiting can be faster. From L0 and L1 it goes one step at a time, because a worked example or a skeleton was help up front.
- **The proposal** comes right after the explanation that meets the criterion. The harness shows it itself, with the evidence and what changes:

  ```
  [learning harness] Promote? ood.klassen-properties L2 → L3
    evidence: 5 of 5 succeeded (rung 1, 1, 2, 1, 1), on 1 day(s), in 05-de-auto, 06-studenten
    what changes: no hint ladder any more: Claude gives nothing up front and only gives feedback after your attempt
    yes: type "yes, promote" · no: type "no" · you can always undo it with set
  ```

  If you type "yes, promote" (or "ja, doorzetten"), the harness sets the level and says so with ↑ and the evidence. That only works on your own prompt, never on Claude's text. If you say "no" or "later", the proposal only comes back after a new task that meets the criterion again. `set` still works too.
- **How far is the next level?** After each task, at `status` and at the session start the harness shows it in steps, never as a percentage:

  ```
  ↗ ood.encapsulatie L3 → L4: without a hint 2/3 · days 2/2 ✓ · new situation ○
  ```

  When only the new situation is missing, the harness says where you find it ("once more without a hint, in another part or in other work"). When it works there, you see it right away:

  ```
  [learning harness] ✓ New situation: Encapsulation worked without a hint in Ordering (Web shop) and Paying (Web shop). That step to L4 is checked off.
  ```

- **Down** follows the evidence, when `autoDemote` is on: with at least 4 explained tasks and under 70% succeeded, or the last 2 not succeeded. "Succeeded" counts the help within the skill's own family: help about another concept (`[rung N #id]`) is no failure of this skill. Down waits until no explanation of that family is open, and it is checked again on the evidence of that moment. A microskill goes down one level right away. For a main skill the **demotion analyst** decides first: an agent that only reads, looks at the test output, your code and the transcript, and decides whether the problem is one sub-pattern (then only that microskill goes down or is created) or broad (then the main skill goes down). When the help was really about an existing microskill of another family, the analyst may choose that one. The harness reads the verdict from the analyst's report itself: no JSON in the chat. If two microskills of the same parent go down within 14 days, the parent goes down too. You get one quiet line, "extra support for …", and can revert it with `set`.
- **Reviews** only exist at L4, at Fibonacci intervals: 1, 2, 3, 5, 8, 13 … days. There are no separate review exercises. When such a skill comes by in your work while its review is due, you do that part yourself, without AI. Your next task decides the outcome: rung 0 is a pass (one step on), rung 1–2 shaky (the same), more help a fail (two steps back). If it does not come by, nothing happens; the practice exams are the safety net.

## The diary

**The start needs no command.** The hooks start the session themselves when you open Claude Code. Your first message is logged as the plan, and the number you give when Claude asks for your confidence (1–5) as your confidence beforehand. The diary compares that number with what happened.

When you stop, `/diary` writes down the facts of the session, and you write the reflection: what you learned, what was confusing, and how confident you are. You do not have to ask for anything: "done", "I want to stop" or "let's wrap up" is enough. Claude then asks everything in **one message**: open explanations, 2 to 3 **check questions** about the concepts of this session, the three reflection questions, and for graded work the log question. Check questions are answered from memory and ask for a reason or an application in your own work. You get feedback per answer; an open answer is not a failure, it is what comes back next time. Without a diary entry the Stop hook does not let the session close (at most twice per stop request).

Closed a session without a diary entry, for example by closing the window? Then the next start offers a short catch-up diary for that session: the harness shows the offer itself ("yes, catch up" or "no"). It only counts as offered in a session where you wrote something; after your answer it does not come back.

With a dashboard (`dashboardRepo` set to the path of your clone), there is a warning above the three reflection questions: *"Note: your answers appear word for word, with a translation, on the public dashboard."* There is no private option then. Whatever must not go online goes into `.learning/private.json`. Without a dashboard (`dashboardRepo` not set, or `off`) the line says instead that your answers stay in your folder: nothing goes online until you set up a dashboard and publish it yourself.

Then Claude asks: **Update the dashboard now?** On yes, Claude updates the dashboard in the same session, up to a pull request, which you merge yourself. On later nothing happens. See [After the diary](progress-dashboard.md#after-the-diary), also when you do not use the dashboard.

Why it works this way is in the [research](research/index.md), especially §2 and §5.
