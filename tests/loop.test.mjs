import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../skills/software-factory/edge-case-loop.js', import.meta.url), 'utf8').replace('export const meta', 'const meta')
const example = JSON.parse(readFileSync(new URL('../skills/software-factory/factory.example.json', import.meta.url), 'utf8'))
const AsyncFunction = (async () => {}).constructor
const bug = (n) => ({ title: `bug ${n}`, area: example.areas[0].key, file: 'a.js', line: 1 })

/** Runs the real script with pretend agents. `answers` can replace what a kind of agent says, given its turn. */
async function run(args, answers = {}) {
  const calls = [], turns = {}
  const agent = async (prompt, { label, phase }) => {
    calls.push({ label, prompt })
    const turn = turns[phase] = (turns[phase] ?? 0) + 1
    const custom = answers[phase]?.(turn)
    if (custom !== undefined) return custom
    return { Find: { bugs: [bug(turn)], passing: 3, notCovered: [] }, Queue: { fix: [bug(turn)], dropped: [] }, Fix: { done: [], notDone: [] }, Check: { allTestsPass: true, checkOutput: '', problems: [] } }[phase]
  }
  const result = await new AsyncFunction('args', 'agent', 'parallel', 'phase', 'log', source)(args, agent, (jobs) => Promise.all(jobs.map((j) => j())), () => {}, () => {})
  return { result, calls, labels: calls.map((c) => c.label) }
}
const problem = { title: 'new problem', area: example.areas[0].key, file: 'a.js', detail: 'x' }

test('finds, queues, fixes and checks, then looks again only where something was hit', async () => {
  const { labels, result } = await run(example)
  assert.deepEqual(labels, [...example.areas.map((a) => `find:${a.key}`), 'queue 1', 'fix 1', 'check 1', `find:${example.areas[0].key} again`, 'queue 2', 'fix 2', 'check 2'])
  assert.deepEqual(result.openAfterLastRound, [])
})
test('repairs the problems the last round caused, once, and reports what is still open', async () => {
  const { labels, result, calls } = await run({ ...example, rounds: 1 }, { Check: () => ({ allTestsPass: true, checkOutput: '', problems: [problem] }) })
  assert.deepEqual(labels.slice(-4), ['fix 1', 'check 1', 'fix repair', 'check repair'])
  assert.match(calls.at(-2).prompt, /new problem/)
  assert.equal(result.openAfterLastRound.length, 1)
})
test('a failing full check is never lost, even if the checker lists no problem', async () => {
  const { labels } = await run({ ...example, rounds: 1 }, { Check: (turn) => turn === 1 ? { allTestsPass: false, checkOutput: '3 failed', problems: [] } : undefined })
  assert.ok(labels.includes('fix repair'))
})
test('stops when nothing is found, or nothing found is real', async () => {
  assert.deepEqual((await run(example, { Find: () => ({ bugs: [], passing: 9, notCovered: [] }) })).labels.filter((l) => !l.startsWith('find')), [])
  assert.deepEqual((await run(example, { Queue: () => ({ fix: [], dropped: [] }) })).labels.filter((l) => !l.startsWith('find')), ['queue 1'])
})
test('an agent that dies does not stop the others', async () => {
  const { labels } = await run({ ...example, rounds: 1 }, { Find: (turn) => turn === 1 ? null : undefined })
  assert.ok(labels.includes('check 1'))
})
test('every prompt is complete, and says to see tests fail first', async () => {
  const { calls } = await run(example)
  for (const c of calls) assert.doesNotMatch(c.prompt, /undefined|\[object/, c.label)
  assert.match(calls.find((c) => c.label === 'fix 1').prompt, /see it fail for the right reason/)
})
test('asks for the project settings when they are missing', async () => {
  await assert.rejects(run(undefined), /factory\.json/)
})
