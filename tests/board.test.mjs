import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { request } from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { read } from '../skills/software-factory/board.mjs'

const started = (agentId, label, phase) => ({ type: 'started', agentId, label, phase })
const result = (agentId, r) => ({ type: 'result', agentId, result: r })
function run(t, notes) {
  const dir = mkdtempSync(join(tmpdir(), 'board-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'journal.jsonl'), notes.map((n) => typeof n === 'string' ? n : JSON.stringify(n)).join('\n'))
  for (const n of notes) if (n.type === 'started') { writeFileSync(join(dir, `agent-${n.agentId}.meta.json`), '{}'); writeFileSync(join(dir, `agent-${n.agentId}.jsonl`), JSON.stringify({ message: { content: [{ type: 'tool_use', name: 'Bash', input: { description: 'Run the payment tests' } }] } })) }
  return dir
}
const state = (d, title) => d.bugs.find((b) => b.title === title)?.state

test('follows each bug from found to checked', (t) => {
  const d = read(run(t, [
    started('a', 'find:pay', 'Find'), result('a', { bugs: [{ title: 'Charged twice', severity: 'high' }, { title: 'Odd wording' }, { title: 'Twice charged' }, { title: 'Old table' }] }),
    started('b', 'queue 1', 'Queue'), result('b', { fix: [{ title: 'Charged twice', severity: 'high' }], dropped: [{ title: 'Odd wording', why: 'Fine as it is' }, { title: 'Old table', why: 'NEEDS OWNER: changes the database' }] }),
    started('c', 'fix 1', 'Fix'), result('c', { done: [{ title: 'Charged twice.' }], notDone: [] }),
    started('d', 'check 1', 'Check'), result('d', { allTestsPass: true, problems: [{ title: 'Refund is slow' }] }),
  ]))
  assert.equal(state(d, 'Charged twice'), 'checked')
  assert.equal(state(d, 'Odd wording'), 'not real')
  assert.equal(state(d, 'Old table'), 'needs you')
  assert.equal(state(d, 'Twice charged'), 'joined')
  assert.equal(state(d, 'Refund is slow'), 'found')
})
test('a fix is not called checked while tests fail', (t) => {
  const d = read(run(t, [started('b', 'queue 1', 'Queue'), result('b', { fix: [{ title: 'X' }], dropped: [] }), started('c', 'fix 1', 'Fix'), result('c', { done: [{ title: 'X' }], notDone: [] }), started('d', 'check 1', 'Check'), result('d', { allTestsPass: false, problems: [] })]))
  assert.equal(state(d, 'X'), 'fixed')
  assert.match(d.agents.at(-1).summary, /FAIL/)
})
test('shows what a working agent is doing, and survives half-written or missing notes', (t) => {
  const d = read(run(t, [{ type: 'launched' }, started('a', 'find:pay', 'Find'), started('b', 'find:account', 'Find'), result('b', null), '{"type":"resu']))
  assert.deepEqual(d.agents.map((a) => a.state), ['working', 'finished'])
  assert.equal(d.agents[0].doing, 'Run the payment tests')
})
test('only this computer can read it, and only by its own address', async (t) => {
  const dir = run(t, [started('a', 'find:pay', 'Find')])
  const port = 20000 + process.pid % 20000
  const board = spawn('node', [new URL('../skills/software-factory/board.mjs', import.meta.url).pathname, dir, '--port', String(port)])
  t.after(() => board.kill())
  await new Promise((ok, no) => { board.stdout.once('data', ok); board.stderr.once('data', (e) => no(new Error(String(e)))) })
  const get = (host, path) => new Promise((ok, no) => request({ host: '127.0.0.1', port, path, headers: { host } }, (r) => { r.resume(); ok(r.statusCode) }).on('error', no).end())
  assert.equal(await get(`127.0.0.1:${port}`, '/data'), 200)
  assert.equal(await get('evil.example', '/data'), 403)
  assert.equal(await get(`127.0.0.1:${port}`, '/../../etc/passwd'), 404)
})
