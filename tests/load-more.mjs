import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { apply } from '../lib/index.js'
import { ui } from '../lib/state.js'

const kit = path.join(process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh'), 'skills/dsh-go-plugin/kit/lib')
const { createTestHost } = await import(path.join(kit, 'testing.js'))
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-load-more-'))
const repo = path.join(tmp, 'repo')
const git = (...a) => execFileSync('git', a, { cwd: repo, stdio: 'pipe' })
try {
  fs.mkdirSync(repo); git('init', '-b', 'main'); git('config', 'user.name', 'Load More Test'); git('config', 'user.email', 'more@example.test')
  for (let i = 1; i <= 16; i++) { fs.appendFileSync(path.join(repo, 'main.txt'), `${i}\n`); git('add', 'main.txt'); git('commit', '-m', `提交 ${i}`) }
  const scope = { sessionId: 'load-more-test' }
  ui(scope).manualRepo = repo
  const host = createTestHost({ dir: root, caps: { app: '2.2.0', features: ['hooks', 'open-params'] } })
  apply(host.ctx)

  // 冷启动：先创建视图，再让数据到达。
  assert(ui(scope).graphHasMore !== true)
  const firstView = await host.view('home', scope)
  assert(JSON.stringify(firstView.view).includes('data.graphMoreItems'), 'view uses a data-driven load-more binding')
  const feed = host.subscribe('home', scope)
  await feed.settled
  assert.equal(feed.data.graphMoreItems.length, 1, 'first data arrival includes the load-more action')
  assert.equal(feed.data.graphMoreItems[0].action, 'graph.more')
  assert(feed.data.graphCount.includes('已显示 5 条'))

  for (const expected of [10, 15]) {
    const result = await host.invoke('home', { scope, action: 'graph.more' })
    assert(result.effects.some(e => e.type === 'refresh' && e.id === 'home'))
    await feed.settled
    assert(feed.data.graphCount.includes(`已显示 ${expected} 条`), 'new commits appear without manual refresh')
  }
  assert(ui(scope).graphHasMore)
  const last = await host.invoke('home', { scope, action: 'graph.more' })
  assert(last.effects.some(e => e.type === 'refresh' && e.id === 'home'))
  await feed.settled
  assert(feed.data.graphCount.includes('已显示 16 条'))
  assert.equal(ui(scope).graphHasMore, false)
  assert.equal(feed.data.graphMoreItems.length, 0, 'load-more binding clears when history ends')
  feed.stop(); host.dispose()
  console.log('PASS: cold start shows load more and repeated loading pushes new data immediately')
} finally {
  assert(path.resolve(tmp).startsWith(path.resolve(os.tmpdir()) + '/git-panel-load-more-'))
  fs.rmSync(tmp, { recursive: true, force: true })
}
