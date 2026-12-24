import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHtmlGraph, readHtmlGraphSnapshot, embedGraphData, renderHtmlGraph } from '../lib/html-graph.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-html-graph-'))
const repo = path.join(tmp, 'repo')
const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' })
const commit = (subject, file = 'main.txt') => {
  fs.appendFileSync(path.join(repo, file), `${subject}\n`)
  git('add', file)
  git('commit', '-m', subject)
}
try {
  fs.mkdirSync(repo)
  git('init', '-b', 'main')
  git('config', 'user.name', 'HTML Graph Test')
  git('config', 'user.email', 'html@example.test')
  commit('initial')
  git('switch', '-c', 'feature')
  commit('feature commit', 'feature.txt')
  git('switch', 'main')
  commit('main commit')
  commit('</script><img src=x onerror=alert(1)>')
  git('merge', '--no-ff', 'feature', '-m', 'merge feature')
  for (let i = 0; i < 25; i++) commit(`commit ${i}`)
  const snapshot = readHtmlGraphSnapshot(repo)
  assert(snapshot.scopes.all.commits.some(c => c.parents.length === 2))
  assert.equal(snapshot.scopes.all.total, 30)
  assert(snapshot.scopes.all.commits.some(c => c.subject.includes('</script>')))
  assert(!embedGraphData(snapshot).includes('</script>'))
  const html = createHtmlGraph(repo)
  assert(html.includes('<title>Git 提交图</title>'))
  assert(html.includes('<canvas id="graph"'))
  assert(html.includes('type="application/json"'))
  assert(!html.includes('data:image/png'))
  assert(!html.includes('https://'))
  assert(!html.includes('<img src=x'))
  const json = html.match(/<script id="graph-data" type="application\/json">([\s\S]*?)<\/script>/)[1]
  const decoded = JSON.parse(json)
  assert(decoded.scopes.all.commits.some(c => c.subject.includes('</script>')))
  assert.throws(() => readHtmlGraphSnapshot(path.join(tmp, 'missing')), /不是 Git 仓库/)
  assert.throws(() => createHtmlGraph(repo, { limit: 121 }), /1|120/)
  assert.doesNotThrow(() => createHtmlGraph(repo, { limit: 120 }))
  assert.throws(() => renderHtmlGraph({ ...snapshot, generatedAt: 'x'.repeat(130000) }), /128 KB/)
  console.log('PASS: real Git snapshots, merge parents, safe embedded JSON, size guard and no PNG/network')
} finally {
  assert(path.resolve(tmp).startsWith(path.resolve(os.tmpdir()) + '/git-panel-html-graph-'))
  fs.rmSync(tmp, { recursive: true, force: true })
}
