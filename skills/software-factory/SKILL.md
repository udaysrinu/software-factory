---
name: software-factory
description: Runs a software project as a loop of agents, test first - find bugs with failing tests, queue them, fix them, have a different agent check, prove the tests notice, ship, watch, and learn. Works for any repo. Use when asked to "run the factory", "find and fix edge cases", "test every feature with agents", "do this with TDD", "check whether our tests catch anything", "set up a loop of work", "set up CI/CD", or before a release.
license: Apache-2.0
compatibility: Needs git and Node 20 or newer. The agent loop needs Claude Code's Workflow tool; without it, follow the stations by hand or with subagents. No network calls of its own.
---

# Software Factory

Work moves through stations. Each one hands the next something that can be checked. A small change passes through quickly, but it still passes through.

```
think → plan → build → [ break → queue → fix → check ] → use → prove → ship → watch → learn
                          └──────── repeat ───────┘                                     │
                 ▲                                                                      │
                 └──────────────────────── lessons ─────────────────────────────────────┘
```

**Two ideas hold it together.** A bug is not real until a test fails because of it. A fix is not done until a test would notice it being undone.

This skill covers how work moves, not what to build.

**When not to use it:** before you know anyone wants the product, or for an afternoon's experiment. Improving the factory feels like progress and has no users. Start with the smallest part that fixes a problem you had twice, and add the next part when something hurts.

## Stations

| Station | Comes out | Who |
|---|---|---|
| Think | One sentence: who hurts, and what changes for them | Owner and lead |
| Plan | The smallest design, and a list of examples: what must happen, what must never happen | Lead writes, owner agrees |
| Build | A branch where each example was a failing test first | One agent for each area, never two in one file |
| Break | Possible bugs, each with a failing test | Several finders at once |
| Queue | Real bugs only, no duplicates, worst first | One judge |
| Fix | Red, then green, with the smallest fix at the cause | One fixer |
| Check | Every test run, and problems with the fixes | A reviewer who hasn't seen the fixer's reasoning |
| Use | What a newcomer trips over | A fresh agent with only a goal and the running product, told nothing about how it was built |
| Prove | A list of changes no test would miss | `undo-check.mjs`, then the lead |
| Ship | The change, seen working from outside | The project's ship script |
| Watch | Errors, uptime, business numbers | Alerts and the owner |
| Learn | One line in the lessons file, and a check that would have caught it | Whoever was surprised |

## Set up a project (once)

1. **One command that runs every test.** Aim for under a minute by running independent parts side by side. If it is slow, people stop running it. It must print the name of what failed.
2. **One command that ships:** test, push, pull request, merge, deploy, then look at the live result. Stop at the first problem.
3. **`.claude/factory.json`** describes the project, so nothing about it is written into this skill. Copy [factory.example.json](factory.example.json).

| Field | What goes in |
|---|---|
| `rules` | Where the repo is, what it does, which document explains it, hard limits, how to run one test |
| `check`, `ship` | The two commands above |
| `areas` | 3 to 5 parts, chosen by what a customer does, not by folder. Each has `key`, `test` (its own file, so finders never collide), `scope` ending in "Think about: ...", and optionally `serverTest` |
| `lessons` | The file where surprises go |
| `undoCheck` | Optional: the undo-check command for this project |
| `rounds` | Optional: 2 by default |

## Test first

Every behaviour change goes red, green, tidy. Read [references/test-first.md](references/test-first.md) before writing or judging tests. In short:

1. **Red.** Write one test for one behaviour. Run it. It must fail, and for the right reason. An error from a typo is not red.
2. **Green.** Write the least code that passes. Then run the full check, not only your test.
3. **Tidy.** Improve the code while everything stays green. Don't touch the tests in this step.

**Work in thin slices:** one test, one change, repeat. Writing all the tests first means guessing at things the first change would have taught you.

For a bug, red means reproducing it. If you can't make it fail, you haven't understood it yet.

**When a failing test isn't practical** (looks, wording, a one-line setting, hardware), say so and name what you did instead: a script, a screenshot, a real run. Never write a test that only checks a stand-in.

## Run the loop

1. Read the lessons file. Add anything relevant to the areas' "Think about" lists.
2. Start from a clean branch. Nobody else edits it, or switches branch in that folder, while the loop runs.
3. Tell the owner the cost first: about 7 agents a round, two rounds by default, then one repair pass if the last fixes caused problems. Starting this skill to run the loop counts as the owner's yes to a workflow; a passing mention does not.
4. Run the Workflow tool with `scriptPath` set to `edge-case-loop.js` in this folder, and `args` set to the contents of `.claude/factory.json` (an object, not text).
   To watch it, run `node <this folder>/board.mjs` and open the address it prints: each station, what every agent is doing now, and where each bug is. It only reads, and only this computer can open it.
5. When it ends, commit to the branch and run the undo check:
   `node <this folder>/undo-check.mjs --base origin/main --test "<fast test command>" --jobs 4`
   For each change nobody noticed: write the missing test, delete the change if it does nothing, or say why it needs no test.
6. **Use it.** Give a fresh agent the running product and a goal ("sign up, add two things, find them again tomorrow"), nothing else. Go all the way to the end: many bugs only show in the last screen. Keep these goals away from the agents that write the code, so nobody builds to pass them.
7. The lead reads the whole diff, line by line for money, sign-in, data and permissions. Then runs `check` again. Agents saying "done" is not proof.
8. Give the owner the items marked `NEEDS OWNER`.
9. Ship. Look at the result from outside. Write the lessons.

**Another round?** Yes, when the last one still found serious bugs. Stop when it finds only small ones, not when it finds none: agents asked for bugs always report something.

## Match the effort to the risk

| Change | What it goes through |
|---|---|
| Wording, a comment | The full check |
| Ordinary code | Test first, the full check, a second reader |
| Money, sign-in, stored data, permissions, two things at once | All of that, plus rules tested over many inputs, the undo check, and the lead reading every line |

## Edge cases every finder should try

- **Time:** the computer sleeps, the clock changes, a key or sign-in expires halfway.
- **Network:** offline, slow, silent without failing, accepted then dropped, back again.
- **Order:** two things at once, stop while starting, start twice, an answer after cancel.
- **People:** signs out halfway, another person signs in, two devices, two windows.
- **Data:** empty, huge, another language, the wrong file type, saved by an older version, storage full.
- **Money:** charged twice, not charged, the same webhook twice, a quantity above one, refunds, cheating.
- **Return:** crash, reopen, continue, save again.

## Rules

- **The owner decides, agents recommend.** Each of these needs its own yes: spending money, deleting data, changing the production database, making something public, changing how the product looks, and sending anything in the owner's name.
- **A rule in a document is not a mechanism.** If something must always happen, make a script or a git hook refuse the alternative. Agents forget files; they can't get past a hook.
- **Brakes before speed.** Add a check or a reviewer before you add another agent or an automatic start.
- **"Nothing to do" is a good result.** So is "this isn't a bug". An agent that must produce something will invent it.
- **Many finders, one fixer.** Then fixes can't undo each other.
- **The one who writes the fix doesn't write the verdict.** The checker gets the change, not the explanation.
- **Never weaken, skip or delete a test to make it pass.** But suspect the test too: it can protect the bug. If it is wrong, say why and let someone else agree.
- **A widened rule breaks something ordinary.** After changing a pattern, a list or a limit, try ten everyday inputs on each side of it, old code against new.
- **Fix the cause, in the place every caller passes through.** No new layers or packages.
- **An intermittent failure is a bug.** Never re-run until green. Record who changed the shared state, then explain it, then fix it.
- **Limits go in every agent's brief:** which files, what not to touch, when to stop.
- **"Later" goes on the list, or it is lost.** Every follow-up becomes a written item with an owner.
- **Watch the bill.** Agree a limit first. Long conversations cost the most, because everything is read again at each step: give each job a fresh agent and a short brief.
- **A busy computer fails good tests.** Fewer agents at once, or fewer tests at once, before you blame the code.
- **Limit retries.** After three failed attempts at the same thing, stop and hand it to a person with what was learned. A failed repair never starts another repair.
- **Don't build faster than someone can review.** One open batch at a time.
- **Somebody reads the code.** Fully unattended factories let a codebase rot. People choose the work, agree the examples, and read the risky parts.
- **Show a new look before shipping it.** Old and new side by side, part by part.
- **Only real claims.** Check what the website says against the code, just as you check the code.

## Evidence

Report what was run just now, with numbers. "Should work" and "it passed earlier" are not evidence.

| Claim | Proof |
|---|---|
| The tests pass | The full command, run now, with counts |
| The bug is fixed | Its test failed before and passes after |
| The tests protect it | The undo check, or red when you took the fix out |
| An agent finished | The diff, read by you |
| It works for real | A run on the real device, database or service. Stand-ins hide things |
| It is live | Something only the new version has, fetched from outside |
| The alert works | You caused one, and it arrived |

Always say what was **not** checked. A gap that is written down is useful; a gap that is found later is a broken promise.

## Pipeline

1. Branch and commit.
2. `check`: every kind of test.
3. Push and pull request. A CI server runs the same script. If it isn't available, `ship` does the same from this computer.
4. Merge and deploy. Then fetch the live result and look for something only the new version has.
5. Database changes: tried on a throwaway database, then applied by hand after the owner's yes.
6. Watch: errors by email, an uptime check, the business numbers. Break something on purpose once to see that the alert arrives.

Know how to go back before you need to. Some hosts allow only one step back on a free plan.

**Feed the queue from real life.** An error in production, a support message and a slow page are all bug reports: write the failing test, then put it in the queue. **Tighten one notch at a time:** when you add a stricter check, let old files off, then take one file off that list at a time.

## Learn

Add one line to the lessons file after a bug a customer could have met, a reversed decision, a wrong claim, or a correction from the owner: what happened, the rule, the check. If a rule holds for every project, improve this file too, without project names. Correct an old line instead of adding a second one.
