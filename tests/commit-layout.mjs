import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { apply } from '../lib/index.js'
import { ui } from '../lib/state.js'
import { graphLabel, graphContinuation, parseCommits } from '../lib/graph.js'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const kit = path.join(process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh'), 'skills/dsh-go-plugin/kit/lib')
const { createTestHost } = await import(path.join(kit, 'testing.js'))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-layout-'))
const repo = path.join(tmp, 'repo')
const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' })

try {
  fs.mkdirSync(repo)
  git('init', '-b', 'main')
  git('config', 'user.name', 'Layout Test')
  git('config', 'user.email', 'layout@example.test')
  fs.writeFileSync(path.join(repo, 'main.txt'), 'initial\n')
  git('add', 'main.txt')
  git('commit', '-m', 'initial commit')
  git('switch', '-c', 'feature')
  fs.writeFileSync(path.join(repo, 'feature.txt'), 'feature\n')
  git('add', 'feature.txt')
  git('commit', '-m', 'feature commit')
  git('switch', 'main')
  fs.appendFileSync(path.join(repo, 'main.txt'), 'main\n')
  git('commit', '-am', 'main commit')
  git('merge', '--no-ff', 'feature', '-m', 'merge feature')

  const parsed = parseCommits(git('log', '--graph', '--date-order', '--all', '--pretty=format:%x1e%h%x1f%H%x1f%an%x1f%ad%x1f%D%x1f%P%x1f%s').toString())
  assert(parsed.length >= 4)
  assert(parsed.some(c => c.parents.length === 2), 'real merge commit is present')
  assert(parsed.every(c => typeof c.graph === 'string' && c.graph.includes('*')))
  const head = parsed.find(c => c.head)
  assert(head)
  assert(graphLabel(head).includes('◎'))
  assert(graphLabel(parsed.find(c => !c.head)).includes('●'))
  assert(!graphContinuation(parsed.find(c => !c.head)).includes('*'))

  const scope = { sessionId: 'narrow-layout' }
  ui(scope).manualRepo = repo
  ui(scope).graphScope = 'all'
  const host = createTestHost({ dir: root, caps: { app: '2.2.0', locale: 'zh-CN' } })
  apply(host.ctx)
  const { view } = await host.view('home', { scope })
  const blocks = view.children.find(n => n.type === 'stack' && n.children?.$ === 'data.blocks')
  assert(blocks, 'commit graph block container exists')

  // The bound data is where the native view receives its actual commit rows.
  const feed = host.subscribe('home', scope)
  await feed.settled
  assert.deepEqual(feed.errors, [])
  const data = feed.data
  feed.stop()
  assert.equal(data.blocks.length, 1)
  assert.equal(data.blocks[0].type, 'list', 'graph and text are in one list, not a wrapping row')
  assert(!data.blocks.some(n => n.type === 'row' || n.type === 'image'))
  assert.equal(data.blocks[0].items.length, parsed.length)
  assert(data.blocks[0].items.every((row, i) => {
    const c = parsed[i]
    return row.title.includes(c.subject)
      && row.title.startsWith(graphLabel(c))
      && row.subtitle.includes(c.short)
      && row.subtitle.includes(c.author)
      && row.action.id === 'commit.open'
      && row.action.args.hash === c.short
  }))
  assert(!data.graphCaption.includes('断口'))
  host.dispose()
  console.log('PASS: commit graph nodes and text stay in one narrow-safe list entry')
} finally {
  const target = path.resolve(tmp)
  assert(target.startsWith(path.resolve(os.tmpdir()) + '/git-panel-layout-'))
  fs.rmSync(target, { recursive: true, force: true })
}
