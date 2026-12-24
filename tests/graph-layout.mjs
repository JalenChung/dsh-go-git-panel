import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { apply } from '../lib/index.js'
import { ui } from '../lib/state.js'
import { ordinaryGraphColumns, ordinaryGraphLayout } from '../lib/data.js'
import { wrapTextLines } from '../lib/text.js'
import { graphGeometry, renderGraphBlocks, renderInlineGraphItems, parseCommits, IMG_H, BLOCK_ROWS } from '../lib/graph.js'

const kit = path.join(process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh'), 'skills/dsh-go-plugin/kit/lib')
const { createTestHost } = await import(path.join(kit, 'testing.js'))
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-new-graph-'))
const repo = path.join(tmp, 'repo')
const git = (...a) => execFileSync('git', a, { cwd: repo, stdio: 'pipe' })
function commit(subject, file = 'main.txt') { fs.appendFileSync(path.join(repo, file), `${subject}\n`); git('add', file); git('commit', '-m', subject) }
const pngSize = (uri) => {
  const b = Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64')
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
}
try {
  fs.mkdirSync(repo); git('init', '-b', 'main'); git('config', 'user.name', 'Graph Layout Test'); git('config', 'user.email', 'layout@example.test')
  commit('base'); git('switch', '-c', 'feature'); commit('feature', 'feature.txt'); git('switch', 'main'); commit('main'); git('merge', '--no-ff', 'feature', '-m', 'merge feature'); commit('最新提交')
  for (let i = 1; i <= 7; i++) commit(`追加提交 ${i}：用于验证窄侧栏数据预算与长说明截断`)
  const raw = execFileSync('git', ['log', '--graph', '--pretty=format:%x1e%h%x1f%H%x1f%an%x1f%ad%x1f%D%x1f%P%x1f%s', '--date=short', '--all'], { cwd: repo, encoding: 'utf8' })
  const commits = parseCommits(raw)
  assert(commits.length >= 4)
  const singleLane = commits.map(c => ({ ...c, lane: 0 }))
  const multiLane = commits.map((c, i) => ({ ...c, lane: i % 3 }))
  assert(graphGeometry(singleLane).width < graphGeometry(multiLane).width, 'graph width follows lane count')
  assert(graphGeometry(singleLane).width >= 32)
  assert(graphGeometry(multiLane).width <= 136)

  const sameCommits = commits.map(c => ({ ...c }))
  const otherDates = commits.map(c => ({ ...c, date: '2099-12-31' }))
  const a = renderGraphBlocks(sameCommits), b = renderGraphBlocks(otherDates)
  assert.equal(a.images.length, b.images.length)
  assert.deepEqual(a.images, b.images, 'date must not affect image pixels')
  assert.equal(a.geom.width, b.geom.width)
  const size = pngSize(a.images[0])
  assert.equal(size.height, IMG_H * 3)
  assert.equal(BLOCK_ROWS * 64, IMG_H)

  const inlineA = renderInlineGraphItems(sameCommits), inlineB = renderInlineGraphItems(otherDates)
  assert.equal(inlineA.items.length, sameCommits.length)
  assert.deepEqual(inlineA.items.map(i => i.src), inlineB.items.map(i => i.src), 'inline image has no date text')
  assert(inlineA.geom.textX > inlineA.geom.graphWidth, 'text starts to the right of lane-based graph')
  assert(inlineA.items.every(i => i.action.id === 'commit.open' && i.action.args.hash === i.short))
  const inlineSize = pngSize(inlineA.items[0].src)
  assert.equal(inlineSize.width, inlineA.geom.width * 2)
  assert.equal(inlineSize.height, inlineA.geom.height * 2)
  const graphSize = pngSize(a.images[0])
  assert.equal(graphSize.width, a.geom.width * 3)
  assert.equal(graphSize.width, graphGeometry(sameCommits, { maxWidth: 151 }).width * 3)

  const scope = { sessionId: 'graph-layout-test' }
  ui(scope).manualRepo = repo
  ui(scope).graphShown = 4
  const host = createTestHost({ dir: root, caps: { app: '2.2.0', features: ['hooks', 'canvas', 'open-params'] } })
  apply(host.ctx)
  let feed = host.subscribe('home', scope)
  await feed.settled
  const split = feed.data
  feed.stop()
  const graphBlocks = split.blocks.filter(b => b.type === 'row')
  const inlineStacks = split.blocks.filter(b => b.type === 'stack' && b.children?.some(c => c.type === 'image'))
  assert(graphBlocks.length >= 1 || inlineStacks.length >= 1)
  if (graphBlocks.length) {
    const first = graphBlocks[0]
    assert(first.style.columns.every(n => Number.isInteger(n) && n >= 1 && n <= 12))
    assert.equal(first.children[0].children[0].type, 'image')
    const image = first.children[0].children[0]
    const graphWidth = image.aspect * IMG_H
    assert(graphWidth <= 151)
    const columns = ordinaryGraphColumns(graphWidth)
    assert(columns && columns.leftWidth >= graphWidth)
    assert.equal(first.children[1].type, 'list')
    const list = first.children[1]
    assert.equal(list.items.length, 4)
    assert(list.items.every(i => i.action.id === 'commit.open'))
    assert(list.items.every(i => i.trailing), 'short hash uses the trailing area')
  } else {
    const inline = inlineStacks[0]
    assert.equal(inline.children.length, 8)
    for (let i = 0; i < 4; i++) {
      const image = inline.children[i * 2]
      const list = inline.children[i * 2 + 1]
      assert.equal(image.type, 'image')
      assert.equal(image.aspect, 2)
      assert(image.src.startsWith('data:image/png;base64,'))
      assert.equal(list.type, 'list')
      assert(list.items.every(item => item.action.id === 'commit.open'))
    }
    assert(split.graphCaption.includes('满宽') || split.graphCaption.includes('Full-width'))
  }
  assert(split.graphActions.some(a => a.action === 'graph.layout' && a.label === '满宽图文'))

  const switched = await host.invoke('home', { scope, action: 'graph.layout' })
  assert(switched.effects.some(e => e.type === 'refresh' && e.id === 'home'))
  assert.equal(ui(scope).graphLayout, 'compact')
  feed = host.subscribe('home', scope)
  await feed.settled
  const compact = feed.data
  feed.stop()
  assert(compact.blocks.length >= 1)
  assert.equal(compact.blocks[0].type, 'stack')
  assert.equal(compact.blocks[0].children.length, 8)
  for (let i = 0; i < 4; i++) {
    const image = compact.blocks[0].children[i * 2]
    const list = compact.blocks[0].children[i * 2 + 1]
    assert.equal(image.type, 'image')
    assert.equal(image.aspect, 2)
    assert(image.src.startsWith('data:image/png;base64,'))
    assert.equal(list.type, 'list')
    assert(list.items.every(item => item.action.id === 'commit.open'))
  }
  assert(compact.graphActions.some(a => a.action === 'graph.layout' && a.label === '普通图文'))
  const view = await host.view('home', scope)
  assert.deepEqual((view.issues ?? []).filter(i => i.severity === 'error'), [])
  const tap = await host.invoke('home', { scope, action: 'commit.open', value: { hash: commits[0].short } })
  assert(tap.effects.some(e => e.type === 'open' && e.page === 'panel:diff'))
  ui(scope).graphShown = 12
  feed = host.subscribe('home', scope)
  await feed.settled
  const budgeted = feed.data
  feed.stop()
  assert(Buffer.byteLength(JSON.stringify(budgeted)) <= 32_768)
  assert.equal(ui(scope).graphHasMore, false)
  assert(budgeted.graphCount.includes('数据上限') || budgeted.graphCount.includes('data limit'))
  assert(budgeted.graphCaption.includes('数据上限') || budgeted.graphCaption.includes('data limit'))
  host.dispose()
  console.log('PASS: lane-width graph, no date pixels, wide text column, compact inline graph and commit diff action')
} finally {
  assert(path.resolve(tmp).startsWith(path.resolve(os.tmpdir()) + '/git-panel-new-graph-'))
  fs.rmSync(tmp, { recursive: true, force: true })
}
