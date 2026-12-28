import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const TOOL = new URL('../skills/software-factory/undo-check.mjs', import.meta.url).pathname
function repo(t, after, check = "import { price } from './src/price.mjs'; if (price(2) !== 20) process.exit(1); if (price(-1) !== 0) process.exit(1)") {
  const dir = mkdtempSync(join(tmpdir(), 'undo-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, encoding: 'utf8' })
  mkdirSync(join(dir, 'src'))
  writeFileSync(join(dir, 'src/price.mjs'), 'export function price(n) {\n  return n * 10\n}\n\nexport function label(n) {\n  return String(n)\n}\n')
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'before'); git('branch', 'base')
  for (const [name, text] of Object.entries(after)) writeFileSync(join(dir, name), text)
  writeFileSync(join(dir, 'check.test.mjs'), check)
  git('add', '-A'); git('commit', '-qm', 'after')
  return { dir, git, run: (...a) => spawnSync('node', [TOOL, '--base', 'base', '--test', 'node check.test.mjs', ...a], { cwd: dir, encoding: 'utf8' }) }
}
const FIXED = 'export function price(n) {\n  return Math.max(0, n) * 10\n}\n\nexport function label(n) {\n  return `${n} items`\n}\n'

test('names the change no test notices, and only that one', (t) => {
  const { run, dir, git } = repo(t, { 'src/price.mjs': FIXED })
  const r = run('--json', join(tmpdir(), 'undo-out.json'))
  assert.equal(r.status, 1, r.stderr)
  assert.match(r.stdout, /1 of 2 changes are noticed/)
  assert.match(r.stdout, /NOT NOTICED {2}src\/price\.mjs:6/)
  assert.doesNotMatch(r.stdout, /price\.mjs:2/)
  assert.equal(JSON.parse(readFileSync(join(tmpdir(), 'undo-out.json'), 'utf8')).missed.length, 1)
  assert.equal(readFileSync(join(dir, 'src/price.mjs'), 'utf8'), FIXED, 'your folder is not touched')
  assert.equal(git('worktree', 'list').trim().split('\n').length, 1, 'no scratch copies left')
})

test('is happy when every change has a test, also with several at once', (t) => {
  const { run } = repo(t, { 'src/price.mjs': FIXED }, "import { price, label } from './src/price.mjs'; if (price(-1) !== 0 || label(2) !== '2 items') process.exit(1)")
  assert.equal(run('--jobs', '2').status, 0)
})

test('undoes a whole new file', (t) => {
  const { run } = repo(t, { 'src/extra.mjs': 'export const unused = 1\n' }, 'process.exit(0)')
  assert.match(run().stdout, /NOT NOTICED {2}src\/extra\.mjs:1/)
})

test('ignores comments, documents and tests', (t) => {
  const { run } = repo(t, { 'README.md': 'hello\n', 'src/price.mjs': '// what it costs\nexport function price(n) {\n  return n * 10\n}\n\nexport function label(n) {\n  return String(n)\n}\n' })
  const r = run()
  assert.equal(r.status, 0)
  assert.match(r.stdout, /No code changes/)
})

test('a change that makes the tests hang when undone counts as noticed', (t) => {
  const { run } = repo(t, { 'src/price.mjs': FIXED.replace('`${n} items`', 'String(n)') }, "import { price } from './src/price.mjs'; if (price(-1) !== 0) setInterval(() => {}, 1000)")
  assert.equal(run('--timeout', '1').status, 0)
})

test('refuses to judge when the tests already fail, or work is not committed', (t) => {
  const broken = repo(t, { 'src/price.mjs': FIXED }, 'process.exit(1)')
  assert.equal(broken.run().status, 2)
  const dirty = repo(t, { 'src/price.mjs': FIXED })
  writeFileSync(join(dirty.dir, 'src/price.mjs'), 'export const x = 1\n')
  const r = dirty.run()
  assert.equal(r.status, 2)
  assert.match(r.stderr, /Commit your changes first/)
})
