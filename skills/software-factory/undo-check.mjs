#!/usr/bin/env node
// Would the tests notice if a change came undone? Takes back each change since <base>, one at a time,
// in a scratch copy, and runs your tests. A change nobody misses has no real test.
//
//   node undo-check.mjs --base origin/main --test "npm test" [--jobs 4] [--limit 100] [--timeout 120]
//                       [--only src/] [--link node_modules,.venv] [--json out.json]
//
// Your own folder is never changed. Exit code: 0 all noticed, 1 some not, 2 could not run.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const { values: o } = parseArgs({ options: {
  base: { type: 'string', default: 'origin/main' }, test: { type: 'string' }, jobs: { type: 'string', default: '1' },
  limit: { type: 'string', default: '100' }, timeout: { type: 'string', default: '120' }, only: { type: 'string', default: '' },
  link: { type: 'string', default: 'node_modules' }, json: { type: 'string' },
} })
const stop = (why) => { console.error(why); process.exit(2) }
if (!o.test) stop('Give the test command: --test "npm test"')
const git = (args, cwd = root) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] })
let root = process.cwd()
try { root = git(['rev-parse', '--show-toplevel']).trim() } catch { stop('Not a git repository') }
if (git(['status', '--porcelain', '--untracked-files=no']).trim()) stop('Commit your changes first: only committed changes are checked')

const NOT_SOURCE = /(^|\/)(tests?|__tests__|spec|e2e|docs?|fixtures?)\/|\.(test|spec)\.|_test\.|(^|\/)test_|\.(md|txt|json|lock|ya?ml|svg|png)$/i
const ONLY_COMMENT = /^[+-]\s*($|\/\/|#(?!include|define|\[)|\*|\/\*|<!--|--\s)/

/** One entry for each separate change: a small patch, and where it is. */
function changes() {
  const found = []
  for (const part of git(['diff', '-U0', '--no-renames', '--no-ext-diff', '--no-color', `${o.base}...HEAD`]).split(/^(?=diff --git )/m).filter(Boolean)) {
    const file = part.match(/^\+\+\+ b\/(.*?)\t?$/m)?.[1]
    if (!file || !file.startsWith(o.only) || NOT_SOURCE.test(file)) continue // deleted, or not code
    const [header, ...hunks] = part.split(/^(?=@@ )/m)
    for (const hunk of hunks) {
      const lines = hunk.split('\n').slice(1).filter((l) => /^[+-]/.test(l))
      if (lines.every((l) => ONLY_COMMENT.test(l))) continue
      found.push({ file, line: Number(hunk.match(/\+(\d+)/)[1]), change: lines.slice(0, 6).join('\n'), patch: header + hunk })
    }
  }
  return found
}

function passes(cwd) {
  return new Promise((resolve) => {
    const child = spawn(o.test, { cwd, shell: true, stdio: 'ignore', detached: true })
    const timer = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL') } catch { /* already gone */ } }, Number(o.timeout) * 1000)
    child.on('close', (code) => { clearTimeout(timer); resolve(code === 0) }) // hanging counts as noticed
  })
}

const all = changes()
const todo = all.slice(0, Number(o.limit))
if (!todo.length) { console.log(`No code changes since ${o.base}`); process.exit(0) }
const home = mkdtempSync(join(tmpdir(), 'undo-check-'))
const copies = []
const cleanUp = () => {
  for (const dir of copies) try { git(['worktree', 'remove', '--force', dir]) } catch { /* removed below */ }
  rmSync(home, { recursive: true, force: true })
  try { git(['worktree', 'prune']) } catch { /* nothing to prune */ }
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { cleanUp(); process.exit(2) })

const missed = []
let result = 2
try {
  const jobs = Math.max(1, Math.min(Number(o.jobs), todo.length))
  for (let i = 0; i < jobs; i++) {
    const dir = join(home, String(i))
    git(['worktree', 'add', '--detach', '--quiet', dir, 'HEAD'])
    copies.push(dir)
    for (const name of o.link.split(',').filter(Boolean)) if (existsSync(join(root, name)) && !existsSync(join(dir, name))) symlinkSync(join(root, name), join(dir, name))
  }
  if (!(await passes(copies[0]))) throw new Error('The tests fail before anything is undone. Fix that first (or --link a folder they need).')
  let next = 0, done = 0
  await Promise.all(copies.map(async (dir, n) => {
    while (next < todo.length) {
      const c = todo[next++]
      const patch = join(home, `${n}.patch`)
      writeFileSync(patch, c.patch)
      try { git(['apply', '-R', '--unidiff-zero', patch], dir) } catch { c.skipped = true; done++; continue }
      if (await passes(dir)) missed.push(c)
      git(['checkout', '--quiet', 'HEAD', '--', '.'], dir)
      git(['clean', '-fdq', ...o.link.split(',').filter(Boolean).flatMap((l) => ['-e', l])], dir)
      if (process.stderr.isTTY) process.stderr.write(`\r${++done}/${todo.length}`)
    }
  }))
  const skipped = todo.filter((c) => c.skipped).length
  missed.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
  console.log(`\n${todo.length - skipped - missed.length} of ${todo.length - skipped} changes are noticed by a test when undone.`)
  if (skipped) console.log(`${skipped} could not be undone on their own, so they were not checked.`)
  if (all.length > todo.length) console.log(`${all.length - todo.length} more were not checked (--limit ${o.limit}).`)
  for (const c of missed) console.log(`\nNOT NOTICED  ${c.file}:${c.line}\n${c.change}`)
  if (o.json) writeFileSync(o.json, JSON.stringify({ checked: todo.length - skipped, skipped, notRun: all.length - todo.length, missed: missed.map(({ file, line, change }) => ({ file, line, change })) }, null, 2))
  result = missed.length ? 1 : 0
} catch (e) { console.error(e.message) } finally { cleanUp() }
process.exit(result)
