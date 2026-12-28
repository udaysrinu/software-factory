#!/usr/bin/env node
// A page that shows the loop at work: node board.mjs [run folder] [--port 4310]
// With no folder it follows the newest run on this computer. It only reads, and only this computer can open it.
//
// It reads the notes Claude Code keeps about a workflow (journal.jsonl). That format is not documented and may change.
import { createServer } from 'node:http'
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { port: { type: 'string', default: '4310' }, json: { type: 'boolean', default: false } } })
const list = (dir) => { try { return readdirSync(dir) } catch { return [] } }
const time = (file, which) => { try { return statSync(file)[which] } catch { return 0 } }

function newestRun() {
  const projects = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'projects')
  let best = null, when = 0
  for (const project of list(projects)) for (const session of list(join(projects, project))) {
    const runs = join(projects, project, session, 'subagents', 'workflows')
    for (const run of list(runs)) {
      const t = time(join(runs, run, 'journal.jsonl'), 'mtimeMs')
      if (t > when) { when = t; best = join(runs, run) }
    }
  }
  return best
}

/** What an agent did last, from the end of its own notes. */
function lastStep(file) {
  try {
    const size = statSync(file).size, length = Math.min(size, 200_000), text = Buffer.alloc(length)
    const fd = openSync(file, 'r')
    try { readSync(fd, text, 0, length, size - length) } finally { closeSync(fd) }
    for (const line of text.toString('utf8').split('\n').reverse()) {
      try {
        const step = JSON.parse(line).message?.content?.findLast?.((c) => c.type === 'tool_use')
        if (step) return String(step.input?.description ?? step.input?.file_path?.split('/').pop() ?? step.name)
      } catch { /* cut in half, or something else */ }
    }
  } catch { /* not there yet */ }
  return ''
}

const same = (a, b) => a.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === b.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export function read(folder) {
  const agents = new Map(), bugs = [], checks = []
  for (const line of readFileSync(join(folder, 'journal.jsonl'), 'utf8').split('\n')) {
    let note
    try { note = JSON.parse(line) } catch { continue }
    if (note.type === 'started') {
      const file = join(folder, `agent-${note.agentId}`)
      agents.set(note.agentId, { name: note.label ?? 'agent', phase: note.phase ?? '', state: 'working', started: time(`${file}.meta.json`, 'birthtimeMs'), last: time(`${file}.jsonl`, 'mtimeMs'), doing: '' })
      continue
    }
    if (note.type !== 'result') continue
    const agent = agents.get(note.agentId), r = note.result
    if (agent) agent.state = 'finished'
    if (!r || typeof r !== 'object') continue
    const find = (title) => bugs.find((b) => same(b.title, title))
    for (const b of r.bugs ?? []) if (!find(b.title)) bugs.push({ title: b.title, severity: b.severity ?? '', state: 'found', by: agent?.name ?? '', reported: true })
    if (agent && r.bugs) agent.summary = `${r.bugs.length} possible bugs`
    if (r.fix) {
      for (const b of r.fix) { const known = find(b.title); if (known) Object.assign(known, { state: 'queued', severity: b.severity ?? known.severity }); else bugs.push({ title: b.title, severity: b.severity ?? '', state: 'queued', by: agent?.name ?? '' }) }
      for (const b of r.dropped ?? []) { const known = find(b.title); const state = /^NEEDS OWNER/.test(b.why) ? 'needs you' : 'not real'; if (known) Object.assign(known, { state, why: b.why }); else bugs.push({ title: b.title, severity: '', state, why: b.why, by: agent?.name ?? '' }) }
      for (const b of bugs) if (b.state === 'found') b.state = 'joined' // the judge joins duplicates, or gives a bug a clearer title
      if (agent) agent.summary = `${r.fix.length} real, ${(r.dropped ?? []).length} dropped`
    }
    if (r.done) {
      for (const b of r.done) { const known = find(b.title); if (known) known.state = 'fixed' }
      for (const b of r.notDone ?? []) { const known = find(b.title); if (known) Object.assign(known, { state: 'not fixed', why: b.why }) }
      if (agent) agent.summary = `${r.done.length} fixed, ${(r.notDone ?? []).length} left`
    }
    if (r.problems) {
      checks.push({ name: agent?.name ?? 'check', pass: !!r.allTestsPass, problems: r.problems.length })
      for (const b of bugs) if (b.state === 'fixed' && r.allTestsPass) b.state = 'checked'
      for (const p of r.problems) if (!find(p.title)) bugs.push({ title: p.title, severity: 'medium', state: 'found', by: agent?.name ?? '', reported: true })
      if (agent) Object.assign(agent, { bad: !r.allTestsPass, summary: `tests ${r.allTestsPass ? 'pass' : 'FAIL'}, ${r.problems.length} problems` })
    }
  }
  for (const [id, a] of agents) if (a.state === 'working') {
    a.doing = lastStep(join(folder, `agent-${id}.jsonl`))
    if (Date.now() - Math.max(a.last, a.started) > 15 * 60_000) a.state = 'silent'
  }
  return { run: folder.split('/').pop(), now: Date.now(), agents: [...agents.values()], bugs, checks }
}

const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Factory board</title>
<style>
:root{color-scheme:light dark;--bg:light-dark(#f6f6f4,#121315);--card:light-dark(#fff,#1c1e21);--ink:light-dark(#1b1c1e,#ececee);--soft:light-dark(#63666c,#9a9da5);--line:light-dark(#e2e2de,#2c2f34);--go:light-dark(#0b7a53,#4cc38a);--wait:light-dark(#9a5b00,#e9a23b);--bad:light-dark(#b42318,#ff8a80)}
*{box-sizing:border-box}body{margin:0;padding:28px clamp(16px,4vw,48px);background:var(--bg);color:var(--ink);font:15px/1.45 -apple-system,system-ui,sans-serif}
header{display:flex;flex-wrap:wrap;gap:6px 20px;align-items:baseline;margin-bottom:22px}h1{font-size:24px;margin:0}h2{font-size:15px;margin:0 0 12px}#now{color:var(--soft)}
#line{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:26px}.stop{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px;min-width:0}.stop.on{border-color:var(--wait);box-shadow:0 0 0 1px var(--wait)}
.stop b{display:block;font-size:30px;line-height:1.1;font-variant-numeric:tabular-nums}.stop span{color:var(--soft)}
main{display:grid;grid-template-columns:minmax(260px,1fr) 2fr;gap:26px}section{min-width:0}.agent{padding:10px 0;border-top:1px solid var(--line)}.agent div{display:flex;justify-content:space-between;gap:12px}.agent small:not(.bad){color:var(--soft);}.agent small{display:block;overflow-wrap:anywhere}
.working{color:var(--wait)}.finished,.checked,.fixed{color:var(--go)}.silent,.bad{color:var(--bad)}
nav{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}button{font:inherit;font-size:14px;color:inherit;background:none;border:1px solid var(--line);border-radius:99px;padding:4px 12px;cursor:pointer}button[aria-pressed=true]{background:var(--ink);color:var(--bg)}button:focus-visible{outline:2px solid var(--wait);outline-offset:2px}
table{width:100%;border-collapse:collapse}td{padding:9px 12px 9px 0;border-top:1px solid var(--line);vertical-align:top}td:nth-child(n+2){white-space:nowrap;font-size:14px}.high{font-weight:600}td small{display:block;color:var(--soft);white-space:normal}
@media(max-width:800px){main{grid-template-columns:1fr}#line{grid-template-columns:1fr 1fr}}
</style>
<header><h1>Factory board</h1><span id="now" role="status">Loading</span></header><div id="line"></div>
<main><section><h2>Agents</h2><div id="agents"></div></section><section><h2>Bugs</h2><nav id="filter"></nav><table><tbody id="bugs"></tbody></table></section></main>
<script>
const $=(id)=>document.getElementById(id),el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e}
let show='all',last='';const mins=(ms)=>ms<60000?'under a minute':Math.round(ms/60000)+' min'
function draw(d){
  const n=(...s)=>d.bugs.filter(b=>s.includes(b.state)).length,busy=d.agents.filter(a=>a.state==='working'),open=n('found','queued','not fixed')
  $('now').textContent=busy.length?busy.length+(busy.length>1?' agents':' agent')+' working':d.agents.some(a=>a.state==='silent')?'Stopped, or stuck':open?'Finished, with '+open+' still open':'Finished, nothing open'
  const stops=[['Find',d.bugs.filter(b=>b.reported).length,'reported'],['Queue',d.bugs.filter(b=>!['found','joined','not real'].includes(b.state)).length,'real'],['Fix',n('fixed','checked'),'fixed'],['Check',n('checked'),'checked, '+open+' open']]
  $('line').replaceChildren(...stops.map(([name,count,what])=>{const s=el('div',null,'stop'+(busy.some(a=>a.phase===name)?' on':''));s.append(el('span',name),el('b',count),el('span',what));return s}))
  $('agents').replaceChildren(...d.agents.slice().reverse().map(a=>{const e=el('div',null,'agent'),top=el('div');top.append(el('strong',a.name),el('span',a.state,a.state));e.append(top,el('small',a.state==='working'?a.doing||'Starting':a.summary||'',a.bad?'bad':''));if(a.started)e.append(el('small',mins((a.state==='working'?d.now:Math.max(a.last,a.started))-a.started)));return e}))
  const states=['all',...new Set(d.bugs.map(b=>b.state))];if(!states.includes(show))show='all'
  $('filter').replaceChildren(...states.map(s=>{const b=el('button',s+' '+(s==='all'?d.bugs.length:n(s)));b.setAttribute('aria-pressed',s===show);b.onclick=()=>{show=s;draw(d)};return b}))
  const rank={high:0,medium:1,low:2}
  $('bugs').replaceChildren(...d.bugs.filter(b=>show==='all'||b.state===show).sort((a,b)=>(rank[a.severity]??3)-(rank[b.severity]??3)).map(b=>{const r=el('tr'),t=el('td',b.title,b.severity);if(b.why)t.append(el('small',b.why));r.append(t,el('td',b.severity),el('td',b.state,/not fixed|needs you/.test(b.state)?'bad':b.state));return r}))
}
async function tick(){try{const r=await fetch('/data'),t=await r.text();if(!r.ok)throw 0;const d=JSON.parse(t),key=JSON.stringify({...d,now:Math.floor(d.now/60000)});if(key!==last){last=key;draw(d)}}catch{$('now').textContent='No run to show yet'}setTimeout(tick,2000)}
tick()
</script></html>`

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const folder = () => positionals[0] ?? newestRun()
  if (values.json) { console.log(JSON.stringify(read(folder()), null, 2)); process.exit(0) }
  const port = Number(values.port)
  const server = createServer((req, res) => {
    // Another website must not be able to read this through a made-up address.
    if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) { res.writeHead(403).end(); return }
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'" }
    if (req.url === '/') { res.writeHead(200, { ...headers, 'Content-Type': 'text/html; charset=utf-8' }).end(PAGE); return }
    if (req.url !== '/data') { res.writeHead(404).end(); return }
    try {
      const run = folder()
      if (!run || !existsSync(join(run, 'journal.jsonl'))) throw new Error('no run')
      res.writeHead(200, { ...headers, 'Content-Type': 'application/json' }).end(JSON.stringify(read(run)))
    } catch { res.writeHead(404, headers).end() }
  })
  server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Try --port ${port + 1}` : e.message); process.exit(1) })
  server.listen(port, '127.0.0.1', () => console.log(`Factory board: http://127.0.0.1:${port}  (Ctrl+C to stop)`))
}
