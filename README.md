# software-factory

An agent skill that runs a software project as a loop: **several agents hunt for bugs with failing tests, one sorts them, one fixes them, and a different one checks the fixes.** Then a small tool proves that your tests would notice if any of it broke again.

```
think → plan → build → [ break → queue → fix → check ] → prove → ship → watch → learn
```

## Why

We had an app with about 2,100 passing tests and thought it was ready. Then we asked agents to use it badly: close the laptop, lose the internet, sign out halfway, ask a second question before the first was answered.

- They found and fixed **89 bugs**. One kept recording after the user had finished. One could charge for time the laptop was asleep.
- The separate checker then found **9 more problems**, most of them caused by those fixes. One broke answers to very common questions.
- The undo check found that one of our new tests **passed even with its fix removed**.

Tests check what you thought of. Customers do everything else.

## Install

```bash
npx skills add udaysrinu/software-factory
```

Or copy `skills/software-factory` into `~/.claude/skills/` or your project's `.claude/skills/`.

Then copy `factory.example.json` to `.claude/factory.json`, describe your project, and say: **"run the factory"**.

The agent loop uses Claude Code's Workflow tool. It starts about 7 agents a round, two rounds by default, so it uses a lot of tokens; the skill tells your agent to say so first. Other agents can follow the same stations by hand.

## What's inside

| File | What it does |
|---|---|
| [`SKILL.md`](skills/software-factory/SKILL.md) | The stations, the rules, and what counts as proof |
| [`references/test-first.md`](skills/software-factory/references/test-first.md) | How to write tests that catch something |
| [`edge-case-loop.js`](skills/software-factory/edge-case-loop.js) | The loop: find, queue, fix, check, repeat, repair |
| [`board.mjs`](skills/software-factory/board.mjs) | A page that shows the loop at work |
| [`undo-check.mjs`](skills/software-factory/undo-check.mjs) | Finds changes that no test would miss |
| [`factory.example.json`](skills/software-factory/factory.example.json) | Settings to copy for your project |

## Watch it work

```bash
node board.mjs
```

![The board during a made-up run on a web shop](docs/board.png)

It follows the newest run on your computer: each station, what every agent is doing now, and where each bug is. It only reads, and only your computer can open it. It relies on the notes Claude Code keeps about workflows, which are not documented, so an update may break it.

## The undo check works on its own

No agents, no packages. It needs git, Node 20 or newer, and any test command:

```bash
node undo-check.mjs --base origin/main --test "npm test" --jobs 4
```

```
21 of 28 changes are noticed by a test when undone.

NOT NOTICED  src/core/classifier.ts:263
-  'array', 'linked list', 'tree', ...
+  'array', 'subarray', 'substring', 'linked list', 'tree', ...
```

It takes back each change since `--base`, one at a time, in a scratch copy, and runs your tests. Your own folder is never changed. It runs your test command once for each change, so give it a fast one. Your tests must not touch anything real, such as a shared database.

## Before you install any skill

A skill runs with your agent's permissions. Read `SKILL.md` and the scripts first; they are short. The loop tells agents not to commit, push, install, or contact production, but only your own `rules` and permissions can enforce that.

## Thanks

Ideas we learned from, written here in our own words: [superpowers](https://github.com/obra/superpowers) and [Addy Osmani's agent-skills](https://github.com/addyosmani/agent-skills) on test-first work and evidence, [Matt Pocock's skills](https://github.com/mattpocock/skills) on what feeds a factory, [old-coder](https://github.com/AmazingAng/old-coder) on matching effort to risk, [Trail of Bits' skills](https://github.com/trailofbits/skills) on properties and mutation testing, [pstack](https://github.com/backnotprop/pstack) on when not to force a test, [HumanLayer's skills](https://github.com/humanlayer/skills) on limiting open work, and [gstack](https://github.com/garrytan/gstack) on working in stations.

From people who ran one: [the factory Maxime Sahroui shut down](https://dev.to/maximeshr/two-weeks-391-pull-requests-and-the-bot-factory-i-shut-down-3fg) (rules need mechanisms, watch the bill), [StrongDM](https://factory.strongdm.ai/) (keep some checks away from the coder), [Saywerk](https://saywerk.io/blog/quality-with-coding-agents/) (let a fresh agent use the product), [LaunchDarkly](https://launchdarkly.com/blog/building-a-software-factory-on-our-scariest-code/) (people steer), [Cloudflare](https://blog.cloudflare.com/astro-issue-triage/) (it may not be a bug), and [Flavio Copes](https://flaviocopes.com/software-factory-trap/) (don't build the factory instead of the product). More in [awesome-software-factories](https://github.com/varun1505/awesome-software-factories).

## Licence

Apache 2.0
