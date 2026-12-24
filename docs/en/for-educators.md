---
title: "For educators: the learning harness in your course"
description: "What the learning harness enforces and what it cannot, how to fit it to your course with a skill map, what happens to student data, and what the licences allow."
---
# For educators

The learning harness lets students use Claude Code in a programming course without the AI doing their practice for them. Students install it themselves. It supports their learning; it is not a proctoring tool.

## What it enforces, and what it cannot

- **No AI-written practice code.** At levels L1–L3 a hook blocks Claude from writing, deleting, building or testing the student's code (at L1 it only lets through a skeleton with `TODO(human)` gaps). Help comes as a hint ladder of five rungs: a question, where to look, a sketch, a small example on another topic, and only after the student confirms, a worked solution, after which the task counts as not succeeded. In graded work (below) the ladder stops at rung 4.
- **Explanations count, not green tests.** A task only counts after the student explains in their own words why it works.
- **Exceptions are visible.** When a student allows Claude to write code for a while (an override), that is logged and shows up in the diary.
- **It cannot prove that a student worked without AI.** Students can switch the hooks off, use another AI tool, or find a way around the rules. The harness works because the student chooses it. Use it for practice, and keep your assessments under your own conditions.

## Graded work

Does your institution allow AI as an aid in graded work, but not AI-written code? At CHE, for example, the exam rules (OER art. 7.11) allow AI level 1: AI "to generate ideas or bring structure", with a statement of how it was used. The student can then name the repo of the assignment as graded work. In those paths:

- **Claude writes no content**, at any level and without an override: no code, text or diagrams, no builds or tests, and no commits. Reading is allowed. Fixed tooling is allowed and logged: a generator such as `dotnet new`, the git set-up (`git init`, `git remote add`), new folders, and the official arc42 template unchanged. There the generator or the template makes the content, not the AI.
- **The gray zone, as the student chooses it** (since 24 December 2026). Changes of form only: renaming, moving or splitting files, formatting, removing whole lines, the layout of a text, typos, the IDs of the test plan on the tests, and help in the chat such as APA references or feedback along the grading form. They are on by default; the student switches them off on the [settings page](settings-page.md#the-gray-zone-decisions-of-24-december-2026). The guard checks that only the form changes, and every act is a row in the AI-use log. Under *Delegate* (off by default) Claude may build for a skill the student showed on their own in the project, but only after you approve it: the student asks with a pull request in the repo of the assignment, with you as reviewer, and every row of Delegate in the log links to it. Report text never.
- **Closed from other folders**, when the student installs the user-level gate: a question about the assignment asked in another folder is blocked, and Claude cannot read the assignment from there. That keeps help on the assignment inside the session where the log is written.
- **Help stops at rung 4**: a question, where to look, a sketch, or an example of at most 5 lines on another topic. A worked solution (rung 5) is never available there. At AI level 0 Claude gives no help at all. The student names these paths once (`setting graded add`); the harness does not recognise graded work by itself.
- **Every answer goes into an AI-use log** in the repo, in `ai-verantwoording/` (`ai-use/` in English), written by the hooks and not by Claude: one row per answer with the rung and the kind of help, and an export of each session. The last column is for the student: what they did with the help and how they checked it.

**Do you approve of a student building with AI?** You arrange that per skill, with *Delegate*. The student switches it on and asks for your approval with a pull request in the repo of the assignment; you review and merge it. Claude may then only build what belongs to that skill, and only once the student has it at L4 and did at least one task of it themselves in this assignment, without a hint and with an explanation. The harness only proposes L4 after at least three tasks without a hint, with an approved explanation, on two days and in two kinds of work (or with a transfer task). A student can also set a level by hand: that is why that own task and your approval are needed as well. When the code has a skill you did not approve, the guard refuses those lines. The log names every file Claude wrote, with the number of lines and the link to your approval. It holds for this assignment only; you can give it an end date or have it revoked. That way you, or a colleague, can see what the student built and what not. Whether building with AI is allowed in your assignment, and which AI level that is, is for your institution to decide: at CHE, AI built into the task is level 2.

This gives you material for the statement of AI use, but it is not proof either: the same limits as above apply. Whether an example at rung 4 still counts as "generating ideas or bringing structure" is for your institution to decide; the log names every one. See [Graded work](how-it-works.md#graded-work) and the reasons in [§10.8 of the research](research/build-log.md#108-revision-of-13-november-2026-graded-work-under-the-exam-rules).

## Fitting it to your course

The harness reads a skill map: the skills of your course, the keywords that link a student's prompt to a skill, and notes with course-specific agreements for Claude. The included map in [`harness/maps/ood/`](https://github.com/piethanegraaf/piethanegraaf.github.io/tree/main/harness/maps/ood) is a worked example for Object-Oriented Design in C#:

- `skills.json`: the skills, the files each skill covers, and the default settings;
- `keywords.json`: the words that link a prompt to a skill;
- `notes.nl.md` and `notes.en.md`: the course's own agreements for Claude.

For a language other than C#, you set which files are code and which commands build. The test runner `check.mjs` only supports `dotnet test` for now. See [Configuration](configuration.md#your-own-course).

## Following a student

When a student publishes a dashboard, it has a view **For teachers**. For each part of the assignment it says when it was built, how much help each task took, which skills are in it, and one sentence of explanation in the student's own words. This is what it looks like [with made-up data](/dashboard/?lang=en&view=teacher&data=demo).

![The view For teachers with made-up demo data: the parts of an assignment with the help per task, the skills and one sentence of explanation in the student's own words](../assets/images/dashboard-demo-teacher-en.png)

The student decides whether that dashboard exists and what is on it. It shows how the learning went; it does not prove that no other AI was used.

## What happens to student data

Everything stays on the student's computer, in `.learning/` in their project folder. The hooks make no network connections, so you see nothing unless a student chooses to publish a dashboard. That export contains only a whitelist of fields, and filters names, paths and e-mail addresses out of every text. See [Configuration and privacy](configuration.md#privacy).

One exception is meant for you: the AI-use log of graded work is in the repo of the assignment, so you see it when the student hands in that repo. The same filters remove e-mail addresses, the home folder and the student's own terms from it.

## May I use it?

- **The code** is licensed under AGPL-3.0-only. You may use it, change it and share it. If you offer a changed version as a network service, you share its source code too.
- **The texts, docs, research and cheat sheet** are licensed under CC BY-NC 4.0: you may use them for non-commercial purposes, with attribution.
- **Commercial training providers** need a commercial licence. See [Licence](https://github.com/piethanegraaf/piethanegraaf.github.io#license) in the README.

## The AI Assessment Scale and the harness

Many institutions describe how much AI an assessment allows with the [AI Assessment Scale](https://aiassessmentscale.com/) (AIAS) by Perkins, Roe, Furze and MacVaugh. Its five levels fit the settings of the harness as below. The harness only limits what Claude does; it does not make the environment controlled, and whether a rung fits a level is for your institution to decide.

| AIAS level | What the harness can do | Setting |
|---|---|---|
| 1 · No AI | Claude gives no help on the graded work | `setting graded aiLevel 0` |
| 2 · AI Planning | Help with direction only: a question, or where to look and which concept; no content | Graded work with `setting graded maxRung 2` (or 3, if a sketch of the structure counts as planning in your course) |
| 3 · AI Collaboration | The graded mode is stricter than this level: Claude writes no content there. For practice, the skill levels fit: hints at L1–L3, and Claude may write at L4. With your approval that is possible in the assignment too, per skill and only once the student has shown it there themselves | The skill levels, without graded paths; or [Delegate](settings-page.md#delegate-the-approval-of-the-teacher) |
| 4 · Full AI | Claude does the work and the student supervises | Every skill at L4 (`set <id> L4`) |
| 5 · AI Exploration | Outside what the harness is for | — |

## A sample AI-use log

In graded work the hooks write one row per answer of Claude to `ai-use/log.md` in the repo of the assignment. The student fills in the last column. With it come a `README.md` with the AI level and an APA reference, and an export of each session in `ai-use/sessions/`. An example with made-up rows:

| Date and time | Session | Skill | Rung | Kind of help | What I did with it / how I checked it |
|---|---|---|---|---|---|
| 2026-11-12 14:05 | 3f9a2c1b | ood.overerving | 1 | question | I saw that Car and Truck share three fields, so I made a base class Vehicle. The tests of the assignment are green. |
| 2026-11-12 14:21 | 3f9a2c1b | uml.klassendiagram | 3 | sketch | I drew my own diagram from the sketch of the arrows, and compared the arrow types with the cheat sheet. |
| 2026-11-12 14:40 | 3f9a2c1b | — | — | tooling (no AI content): dotnet new xunit | Test project made by the generator; no changes by AI. |

You can hand students this table as a template for any AI tool. With the harness, the first five columns are written for them, and Claude cannot write in the log.

## A paragraph for your course guide

Adapt it to your course:

> You may use Claude Code in this course if the learning harness is installed. The harness stops the AI from writing your practice code and gives you hints instead. It cannot check whether you worked without AI, so [the assessments in this course are done without AI].

Or, if AI is allowed as an aid in the final assignment:

> In the final assignment you may use Claude Code at AI level 1, with the learning harness installed in the repo of the assignment and that repo named as graded work. Hand in the AI-use log (`ai-verantwoording/`) with your repo, with the last column filled in.

Or, if a student may also build with AI once they can do it themselves:

> In the final assignment Claude Code may build for a skill you have first shown in the assignment yourself, if you switch on the choice Delegate in the learning harness. Ask for my approval per skill with a pull request in the repo of the assignment. The AI-use log names every file Claude wrote, with a link to the approval. In the assessment [you write code yourself and defend your choices].

## Next steps

- **Write a skill map** for your course, starting from the [OOD map](https://github.com/piethanegraaf/piethanegraaf.github.io/tree/main/harness/maps/ood), and [install](install.md) the harness with it.
- **Questions, or want to try it in a course?** E-mail [hanegraafpiet@gmail.com](mailto:hanegraafpiet@gmail.com).
- **Why it is built this way:** the [literature review](research/index.md) explains the evidence behind each choice.
