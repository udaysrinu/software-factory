export const meta = {
  name: 'edge-case-loop',
  description: 'Agents write failing edge-case tests for each feature, queue the real bugs, fix them, and check the fixes, for up to two rounds and one repair pass',
  phases: [
    { title: 'Find', detail: 'one agent per part of the app writes edge-case tests' },
    { title: 'Queue', detail: 'one judge keeps only real bugs and ranks them' },
    { title: 'Fix', detail: 'one agent works through the queue' },
    { title: 'Check', detail: 'a fresh reviewer tries to break the fixes' },
  ],
}

// Everything about the project comes in through args, from its .claude/factory.json. SKILL.md explains each field.
const { rules: RULES, areas: AREAS, check: CHECK, undoCheck: UNDO_CHECK, rounds: ROUNDS = 2 } = args ?? {}
if (!RULES || !CHECK || !AREAS?.length) throw new Error('Pass the contents of .claude/factory.json as args: rules, areas and check are needed')

const FOUND = { type: 'object', required: ['bugs', 'passing', 'notCovered'], properties: {
  bugs: { type: 'array', items: { type: 'object', required: ['title', 'file', 'line', 'whatHappens', 'whoIsHurt', 'severity', 'testFile', 'testName', 'failure'], properties: {
    title: { type: 'string' }, file: { type: 'string' }, line: { type: 'integer' }, whatHappens: { type: 'string', description: 'exact steps or input, what the app does, what it should do' }, whoIsHurt: { type: 'string' }, severity: { enum: ['high', 'medium', 'low'] }, testFile: { type: 'string' }, testName: { type: 'string' }, failure: { type: 'string', description: 'the message the test failed with when you ran it' } } } },
  passing: { type: 'integer', description: 'edge-case tests written that pass' }, notCovered: { type: 'array', items: { type: 'string' } } } }
const QUEUE = { type: 'object', required: ['fix', 'dropped'], properties: {
  fix: { type: 'array', items: { type: 'object', required: ['title', 'area', 'file', 'cause', 'smallestFix', 'severity', 'testFile', 'testName'], properties: { title: { type: 'string' }, area: { enum: AREAS.map((a) => a.key) }, file: { type: 'string' }, cause: { type: 'string' }, smallestFix: { type: 'string' }, severity: { enum: ['high', 'medium', 'low'] }, testFile: { type: 'string' }, testName: { type: 'string' } } } },
  dropped: { type: 'array', items: { type: 'object', required: ['title', 'why'], properties: { title: { type: 'string' }, why: { type: 'string' } } } } } }
const FIXED = { type: 'object', required: ['done', 'notDone'], properties: {
  done: { type: 'array', items: { type: 'object', required: ['title', 'files', 'change', 'sawItFail'], properties: { title: { type: 'string' }, sawItFail: { type: 'boolean', description: 'you ran its test before the fix and it failed for the right reason' }, files: { type: 'array', items: { type: 'string' } }, change: { type: 'string' } } } },
  notDone: { type: 'array', items: { type: 'object', required: ['title', 'why'], properties: { title: { type: 'string' }, why: { type: 'string' } } } } } }
const CHECKED = { type: 'object', required: ['allTestsPass', 'checkOutput', 'problems'], properties: {
  allTestsPass: { type: 'boolean' }, checkOutput: { type: 'string' },
  problems: { type: 'array', items: { type: 'object', required: ['title', 'area', 'file', 'detail'], properties: { title: { type: 'string' }, area: { enum: AREAS.map((a) => a.key) }, file: { type: 'string' }, detail: { type: 'string' } } } } } }

const seen = []
const rounds = []
let areas = AREAS
let carried = []

async function fixAndCheck(round, bugs, record) {
  phase('Fix')
  record.fixed = await agent(`${RULES}
You fix bugs, one at a time, in this order:
${JSON.stringify(bugs, null, 1)}
For each: run its test and see it fail for the right reason, fix the root cause with the smallest change that every caller benefits from, see it pass, then run the existing tests for the files you changed. If a bug has no test yet, write it first and see it fail. When all are done, run ${CHECK} once: the full set, not only your tests. You may edit source files and, only where behaviour was meant to change, existing tests. Do not weaken, skip or delete a test to make it pass. If you think a test is wrong, leave it failing and say why in notDone. Do not refactor, add packages, or write SQL migrations. If a fix would need a big change or a product decision, leave it, mark its test with it.todo keeping the title, and say why. Finish with the type check clean, if the project has one.`, { label: `fix ${round}`, phase: 'Fix', schema: FIXED })
  log(record.fixed ? `Fixed ${record.fixed.done.length}, left ${record.fixed.notDone.length}` : 'The fixer did not finish')

  phase('Check')
  record.check = await agent(`${RULES}
Another agent just changed this repo to fix bugs. You have not seen its reasoning, on purpose. Read git diff and the new test files (${AREAS.flatMap((a) => [a.test, a.serverTest]).filter(Boolean).join(', ')}). For every source change, look at all callers and try to break it: a case it makes worse, a new way to lose someone's work, money or data, something slower for the user, more code than needed. For every rule that was widened or narrowed (a pattern, a list of words, a limit), try at least ten ordinary inputs on both sides of it, with the old code and the new. Also flag weakened or deleted tests, and tests that would pass even if the bug came back${UNDO_CHECK ? ` (${UNDO_CHECK} lists them, once the changes are committed in a scratch copy)` : ': undo the fix in a scratch copy and see whether anything goes red'}. Then run ${CHECK} once (about 20 to 60 seconds) and return its summary lines. Report only problems you confirmed, by running something or by an exact path through the code. Change no files.`, { label: `check ${round}`, phase: 'Check', schema: CHECKED })
  const problems = record.check ? record.check.problems : []
  if (record.check && !record.check.allTestsPass && !problems.length) problems.push({ title: 'The full check fails', area: AREAS[0].key, file: '', detail: record.check.checkOutput })
  log(record.check ? `Check ${round}: tests ${record.check.allTestsPass ? 'pass' : 'FAIL'}, ${problems.length} problems with the fixes` : 'The reviewer did not finish')
  return problems.map((p) => ({ title: p.title, area: p.area, file: p.file, line: 0, whatHappens: p.detail, whoIsHurt: 'see detail', severity: 'medium', testFile: '', testName: '(found in review: no test yet)' }))
}

for (let round = 1; round <= ROUNDS && areas.length; round++) {
  phase('Find')
  const found = await parallel(areas.map((a) => () => agent(`${RULES}
You test one part of the app: ${a.scope}.
${round === 1 ? '' : `This is round ${round}. Look for what round 1 missed, and at the code the fixes changed (git diff). Already reported, do not repeat: ${JSON.stringify(seen)}\n`}
1. Read the code and its existing tests, so you add nothing they already cover.
2. List the edge cases that could really happen to a user, then write tests for them. Before each one, name the mistake in the code that would make it fail; if you can't, choose another. Write the expected value out by hand, never by calling the code under test. Where a rule must hold for every input (saving then loading gives the same thing back, a total never goes below zero, doing it twice changes nothing), test the rule over many inputs instead of one example. Put app tests only in ${a.test}${a.serverTest ? ` and server tests only in ${a.serverTest} (copy the pattern of the files beside it)` : ''}${round === 1 ? '' : ' (add to what is there)'}. Do not edit any other file.
3. Test behaviour a user or the business would notice, through real code, faking only the outside (network, clock, audio). No tests of private details, no tests that just restate the code.
4. When a test fails, find out whether the test or the app is wrong. Trace the real path from the screen or the request to that line: a bug nothing can reach is not a bug. Report only app bugs, each with its failing test left in place and the message it failed with. A test that errors because of a typo or a missing import has not failed yet. Do not fix the app.
Around 12 to 20 good tests is plenty. Report what you could not cover.`, { label: `find:${a.key}${round > 1 ? ' again' : ''}`, phase: 'Find', schema: FOUND })))
  found.forEach((r, i) => { if (!r) log(`${areas[i].key}: the finder did not finish, so this part is not covered in round ${round}`) })
  const bugs = found.filter(Boolean).flatMap((r) => r.bugs).concat(carried)
  bugs.forEach((b) => seen.push(b.title))
  log(`Round ${round}: ${found.filter(Boolean).reduce((n, r) => n + r.passing, 0)} edge cases already handled, ${bugs.length} possible bugs`)
  const record = { round, notCovered: found.filter(Boolean).flatMap((r) => r.notCovered), bugs: bugs.length }
  rounds.push(record)
  if (!bugs.length) break

  phase('Queue')
  const queue = await agent(`${RULES}
You decide what gets fixed. Other agents reported these possible bugs, each with a failing test:
${JSON.stringify(bugs, null, 1)}
For each one, run its test and read the real code path yourself. Try to prove it wrong: can a user or a request really reach it, is the expectation right, does something else already handle it? Keep it only if it holds and a real person or the business would notice: wrong results, lost data, wrong charges, a stuck screen, a security hole. Merge duplicates that share a cause. Order the queue by harm. For each kept bug give the root cause and the smallest fix in the place every caller passes through; no new classes, settings or packages.
For each dropped bug, correct or remove its test in the edge test files, so every test left in them is either passing or belongs to the queue. Edit nothing else.
Anything that needs a change to the production database goes in "dropped" with why starting "NEEDS OWNER:".`, { label: `queue ${round}`, phase: 'Queue', schema: QUEUE })
  record.queue = queue
  if (!queue) { log('The judge did not finish: nothing was fixed this round'); break }
  log(`Queue ${round}: ${queue.fix.length} real, ${queue.dropped.length} dropped`)
  if (!queue.fix.length) { carried = []; break } // judged, and none was real

  carried = await fixAndCheck(round, queue.fix, record)
  const hit = new Set(queue.fix.map((b) => b.area).concat(carried.map((p) => p.area)))
  areas = AREAS.filter((a) => hit.has(a.key))
}
// Fixes cause problems of their own. Without this pass, the last round's stay open.
if (carried.length) {
  log(`Repair: ${carried.length} problems with the last fixes`)
  const record = { round: 'repair' }
  rounds.push(record)
  carried = await fixAndCheck('repair', carried, record)
}
return { rounds, openAfterLastRound: carried }