---
name: diary
description: Close a learning session with a diary entry in .learning/diary/. Use this when the learner stops, says "done" or types /diary. Claude logs the facts, the learner writes the reflection.
---

# Writing a diary entry

Goal: self-regulation (plan → execution → reflection). The learner writes the reflection, so the learning effect stays with the learner. So never write the reflection yourself.

## Steps

1. **Collect the facts** of this session:
   - Which skills and microskills (ids from `.learning/skills.json`) and at which level.
   - What the learner wrote themselves and what you wrote: files, roughly how much.
   - What the learner reported about builds and tests, and the output of `check.mjs` if there is any.
   - Run `node .claude/hooks/skill.mjs status` (allowed): reviews, open explanations, independent successes and promotion signals.
   - Events of this session in `.learning/state/events.jsonl`. Read the file with Read, not through the shell.
     - `hint-unlock`: rung and reason. `hint-hold`: rung refused because there was no attempt. `rung-mark`: help you marked with `[rung N]`.
     - `review-help`: help in a review after a task, with `[review-rung N #id]`, and `reviewOf` (the task the review belonged to). It only counts for the next task about the same concept; a task with `reviewRung` got its rung from it. Name it apart from the ordinary help.
     - `task-start`: new work began (the reason: `code-elsewhere`, `check-elsewhere`, `prompt-exercise` or `prompt-id`). `help-dropped`: ordinary help from before that start, which does not count for the new task. Name it separately, with the rung.
     - `paths`: the learner linked an exercise folder to a skill, or removed one.
     - `task` (with `tid`, `source`: chat, check or done): a finished task, with success and the highest rung. `test-green`: which tests turned green.
     - `task-explained`: explanation approved (counts); with `source: replay` recovered afterwards. `explain-rejected`: explanation rejected, by you (`claude`) or by the check (`hook`).
     - `task-lapsed`: the explanation did not come right away, so the task lapsed (`other-exercise` or `session-end`). List those tasks as **skipped**, apart from failed.
     - `task-void`: voided by the learner. Mention this explicitly. `task-correct`: rung raised afterwards by the learner, with a reason. Mention this too.
     - `regression`: tests that were green and turned red. `regression-fixed`: green again after a relapse (no new task). Many of both in a short time can point to guessing.
     - `deny`, `override`, `override-used`: what the guard did.
     - `review`, `level`, `micro-add`, `setting`: reviews, level changes, new microskills, settings.
     - Promotion: `promotion-offered` (the harness made a proposal, with `from` and `to`), `promotion-confirmed` and a `level` with `by: learner` and `via: voorstel` (the learner said "yes, promote"), `promotion-declined` (the learner said no). Name a promoted skill concretely, with the evidence.
     - The transfer task (`/mastery-check`): `transfer-start`, `transfer-passed`, or `transfer-failed` (with `why`: `help` when there was a hint, `claude` when Claude judged it not passed).
     - Done automatically by the harness, mention it separately: `placement` (level of a new skill after its first task), `level` with `auto: true` (automatic demotion; `by` says by whom: harness, demotion analyst or backstop), `micro-add` with `auto: true` and `task-retag` (the analyst linked tasks to a microskill), `demotion-verdict` (the analyst's verdict, with reason). If it says `doubt: true`, note "the analyst was in doubt".
     - `review` with `auto: true`: the outcome of an L4 review, from normal work. `review-due`: the review came by.
     - The work (#86): `work-set` and `work-closed` (what the learner worked on), `parts-confirmed` (the division), `part-done` (a part finished). A `task` can have `part` (the part) and `uses` (other skills in the same task, with their rung); `use-explained` says that the explanation covered them too.
     - `delegated`: Claude built a part with skills the learner has at L4, and there is no task. Name it separately, with the part and what the learner said they checked. `claude-write`: the files and the number of lines.
   - The plan and confidence from the start: the events `plan` (the first message of the session) and `confidence` (the number after your question "(1–5)"). Without a `confidence` event the confidence before is "unknown". With more than one, the last one counts (#66). The answer to question 3 of the diary is logged as `confidence-after`: never use it as the confidence before (#73).
   - `graded-tooling`: fixed tooling you ran in graded work (#55). Name the commands.
   - `check-question`: the outcome of the check questions (`right`, `half`, `open`).

2. **Everything in one message** (review of 13 November, #58): open explanations, check questions, reflection and, for graded work, the log question. Send this right away when the learner wants to stop; do not wait for another prompt. Then wait for the answers.

   **Check questions (2 to 3)** about the concepts of this session: what was explained, hinted or made. Start with a concept the learner slipped on and fixed after a hint (`concept-help` events of this session, #80): recalling it later helps more than an extra explanation right after the fix. The learner answers from memory, without scrolling back. Ask for a reason or an application in their own work ("why does the class diagram go in chapter 5?", "when would you use composition instead of aggregation in your own case?"), not for a definition. If the help was a rung-4 example, ask about the learner's own code, not about the example. After the answers, give feedback per question: first what was right, then the principle behind what stayed open. Add `[check-question <id> right|half|open]` per question, with the skill id. An open answer is not a failure: it is what you ask again next time.

   Put this line above it only when `settings.dashboardRepo` in `.learning/skills.json` is a path (a dashboard is set up). Is it not set, or `off`? Then use the other line below:
   > Note: your answers appear word for word, with a translation, on the public dashboard.
   >
   > 1. What did you learn? Explain it as if you were telling a classmate.
   > 2. What was confusing, or what would you do differently next time?
   > 3. How confident are you now (1–5), and what is your next step?

   Was the work a backlog item, a design or own work? Then add: "Do not name a customer, product or colleague." The export leaves the names of that work out, but takes the diary along in full.

   Without a dashboard (`dashboardRepo` not set, or `off`), the line above the questions is:
   > Note: your answers stay in this folder. They only go online if you set up a dashboard and publish it yourself.

   Are there still tasks waiting for an explanation? Then ask for that explanation in this message too: it is the last chance. Per task: why does it work now?
   - Judge that explanation as in CLAUDE.md: write `[explain-ok <tid>]` or `[explain-no <tid>]`.
   - What is still open after the diary **lapses**: it does not count and the dashboard shows it as skipped. No open explanation goes on to the next session.

   Copy the answers **literally**: do not correct or add anything. If the learner does not want to reflect, write "skipped".

   **Graded work** (the context of the learning harness says GRADED WORK, or there are `graded-session` events of this session): in the same message, also ask about the AI-use log. For example:
   > 4. In the AI-use log (`log.md` in the folder from the context), fill in the last column for the rows of this session (session `<first 8 characters of the id>`): what did you do with the help, and how did you check that it was right?

   Never write that column yourself: the guard blocks it, and the statement is the learner's. The hook can take over the learner's words (#59): after the answer, add `[log "<literal part of the answer to question 4>"]`. The Stop hook checks that the learner typed those words and puts them in the empty last column of the rows of this session. If it is not a literal part, the hook refuses it. In the facts, say how many rows this session has in the log and what the highest rung was.

   **Catch-up diary** (the session start names an earlier session that closed without a diary entry, #56): the same questions, short, about THAT session. Take the facts from the events of that session. The entry gets the marker of THAT session (`<!-- session: <id of that session> -->`), under today's date, with "catch-up diary" in the heading. For the log question use `[log <first 8 characters of that id> "<text>"]`.

   **Record in another folder** (the context names `learningDir`): read and write the record, the events and the diary in that folder, not in `.learning/` of this project.

3. **Append to** `.learning/diary/YYYY-MM-DD.md` (today's date). If the file already exists, put the entry below it as a new session. Use this format:

   Put the marker `<!-- session: <session-id> -->` right below the heading. The session id is in the context of the learning harness. Without that marker the Stop hook does not let you close.

```markdown
## Session <n> · <start time>–<end time> · <skill-id> (<level>), ...
<!-- session: <session-id> -->

**Plan (learner):** <goal> · confidence before: <1-5 or unknown>

**Facts (logged):**
- Hint rungs: <e.g. 1, 2> · marked help: <[rung N] ...> · refused without an attempt: <n> · worked solution given: <yes/no>
- Review help: <[review-rung N #id] at task [tid], or "none"> · dropped help (help-dropped): <rung, or "none">
- Tasks: <id [tid]: succeeded/not, highest rung, source (check/done/chat), explanation approved/rejected/skipped>
- Work: <assignment, backlog item, design or own work> · parts finished: <name, built by you or by Claude, or "none">
- Written by the learner: <...> · written by the AI: <..., for a part left to Claude with the number of lines>
- Tests (by the learner, check.mjs): <green/red, new green>
- Guard denials: <n> · overrides: <n, with reason> · voided tasks: <n>
- Reviews (L4, from normal work): <id: pass/shaky/fail → next date, or "none">
- Automatic: <placements, automatic demotions, microskills from the analyst, doubt of the analyst, or "nothing">

**What went well:** <what worked, concretely, with the (micro)skill and the rung. Write "on your own" or "independently" only at rung 0; otherwise "with help up to rung N" (e.g. "with Socratic questions"). Also on L3 and L4 that is "solved with help", not independent>
**Promotion signals:** <from `status`, with command, or "none">
**Suggested microskills:** <add-micro suggestions from this session, or "none">

**Check questions (from memory):** <per question: the question in short, the skill, right / half / open, and in one sentence what was right or what stayed open>

**Reflection (own words):**
1. *Learned:* <literally>
2. *Confusing / different:* <literally>
3. *Confidence now:* <1-5> · *Next step:* <literally>

**Calibration:** before <x> → <what really happened, e.g. "succeeded with rung ≤1"> → <underestimated / right / overestimated>
```

4. **Up: suggest, do not run.** If a promotion criterion from CLAUDE.md seems to be met, name the command the learner can run themselves. The harness goes down by itself when `autoDemote` is on: then say what happened and how to revert it. When it is off, name the command for a relapse too. For example:
   `! node .claude/hooks/skill.mjs set ood.encapsulatie L3 "5/5 succeeded, mostly rung 0-1"`.
   The decision is the learner's. Raising a level is only possible when no tasks of that skill wait for an explanation anymore.

5. **The dashboard.** Last, after writing the entry, run `node .claude/hooks/skill.mjs since-export` (allowed).
   - **No output:** the dashboard is off (`dashboardRepo` is `off`). Then say nothing about it.
   - **The line about the export** (what is new, or that no export is known yet): give it to the learner as it is.
   - **Followed by "Update the dashboard now? (yes / later)":** ask that question with AskUserQuestion, with the answers **yes** and **later**. It comes when something is new since the last export, and also when no export is known yet. When nothing is new, there is no question.
     - **Yes:** follow the skill update-dashboard (`.claude/skills/update-dashboard/SKILL.md`) in this session, with this folder as the practice folder, up to the pull request. The approval before the commit and the push (step 8 of that skill) stays. Never merge yourself.
     - **Later:** do nothing. The reminder at the next session start stays.

6. **The AI-use log** (graded work only, #64). End your last message with the question, as plain text: "Commit and push the AI-use log now? (yes / later)". Plain text on purpose: the Stop hook fills the last column (`[log "…"]`) only after this answer, and the commit has to include it.
   - **Yes** (the learner's next message): run `node .claude/hooks/commit-log.mjs --push` and pass its lines on. The script commits only the log folder, with a fixed message, refuses when anything else is staged, and pushes only when that commit is the only one not on the remote yet. The guard allows this script, and it becomes a tooling row in the log. Never commit the log folder any other way: no `git add`, `git commit` or `git push` of your own in graded work.
   - **Later:** do nothing; the next commit takes the changes along.
