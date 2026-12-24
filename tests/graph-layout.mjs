import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { apply } from '../lib/index.js'
import { ui } from '../lib/state.js'
import { parseCommits, renderGraphBlocks, renderInlineGraphItems, IMG_H, BLOCK_ROWS, ROW_H } from '../lib/graph.js'
import { commitTextItem } from '../lib/data.js'

const kit = path.join(process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh'), 'skills/dsh-go-plugin/kit/lib')
const { createTestHost } = await import(path.join(kit, 'testing.js'))
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-main-layout-'))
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
  for (let i = 1; i <= 7; i++) commit(`追加提交 ${i}：验证小字号右侧文字显示更多内容`)

  const raw = execFileSync('git', ['log', '--graph', '--pretty=format:%x1e%h%x1f%H%x1f%an%x1f%ad%x1f%D%x1f%P%x1f%s', '--date=short', '--all'], { cwd: repo, encoding: 'utf8' })
  const commits = parseCommits(raw)
  assert(commits.length >= 4)
  assert.equal(IMG_H, BLOCK_ROWS * ROW_H)
  assert.equal(BLOCK_ROWS, 5)
  assert.equal(ROW_H, 64)

  const sameCommits = commits.map(c => ({ ...c }))
  const otherDates = commits.map(c => ({ ...c, date: '2099-12-31' }))
  const a = renderGraphBlocks(sameCommits), b = renderGraphBlocks(otherDates)
  assert.notDeepEqual(a.images, b.images, 'main branch image includes the date text again')
  const otherAuthors = commits.map(c => ({ ...c, author: 'Different Author' }))
  const withOtherAuthors = renderGraphBlocks(otherAuthors)
  assert.notDeepEqual(a.images, withOtherAuthors.images, 'author and short hash are drawn below the date')
  const otherShorts = commits.map(c => ({ ...c, short: 'fffffff' }))
  assert.deepEqual(a.images, renderGraphBlocks(otherShorts).images, 'short hash is not shown in the image')
  assert.equal(a.images.length, b.images.length)
  const size = pngSize(a.images[0])
  assert.equal(size.height, IMG_H * 3)
  assert.equal(size.width, a.geom.width * 3)
  assert(a.geom.textX > a.geom.x(a.geom.maxLane), 'date is drawn to the right of the real graph')

  const inlineA = renderInlineGraphItems(sameCommits), inlineB = renderInlineGraphItems(otherDates)
  assert.equal(inlineA.items.length, sameCommits.length)
  assert.deepEqual(inlineA.items.map(i => i.src), inlineB.items.map(i => i.src), 'compact fallback remains a real graph')
  assert(inlineA.items.every(i => i.action.id === 'commit.open'))

  const scope = { sessionId: 'graph-layout-test' }
  ui(scope).manualRepo = repo
  ui(scope).graphShown = 3
  const host = createTestHost({ dir: root, caps: { app: '2.2.0', features: ['hooks', 'canvas', 'open-params'] } })
  apply(host.ctx)
  let feed = host.subscribe('home', scope)
  await feed.settled
  const split = feed.data
  feed.stop()
  const row = split.blocks.find(b => b.type === 'row')
  assert(row, 'main branch uses left graph and right text')
  assert.deepEqual(row.style.columns, [1, 1])
  assert.equal(row.children[0].type, 'image')
  assert.equal(row.children[1].type, 'list')
  const list = row.children[1]
  assert.equal(list.items.length, 3)
  for (const item of list.items) {
    assert(item.title)
    assert(!item.title.endsWith('…'), 'first line has no overflow ellipsis')
    assert(item.title.length <= 14, 'first line fits the native list title area')
    assert(item.subtitle)
    assert.equal(item.action.id, 'commit.open')
    assert(item.subtitle.length > 0)
    if (item.subtitle.length > 8) assert(item.subtitle.endsWith('…'))
  }
  const longWord = commitTextItem({ subject: 'supercalifragilisticexpialidociouswithoutspacesandverylongremainingwords', short: 'abcdef0' })
  assert(longWord.title)
  assert(!longWord.title.endsWith('…'), 'long first line has no ellipsis')
  assert(longWord.subtitle.endsWith('…'), 'remaining text overflows on the second line')
  assert(split.graphCaption.includes('两行') || split.graphCaption.includes('two-line'))
  assert(!split.graphActions.some(a => a.action === 'inline-graph.open'), 'main branch entry no longer opens the full-width canvas')

  const view = await host.view('home', scope)
  assert.deepEqual((view.issues ?? []).filter(i => i.severity === 'error'), [])
  const tap = await host.invoke('home', { scope, action: 'commit.open', value: { hash: commits[0].short } })
  assert(tap.effects.some(e => e.type === 'open' && e.page === 'panel:diff'))
  const compactEffect = await host.invoke('home', { scope, action: 'graph.layout' })
  assert(compactEffect.effects.some(e => e.type === 'refresh' && e.id === 'home'))
  assert.equal(ui(scope).graphLayout, 'compact')
  feed = host.subscribe('home', scope)
  await feed.settled
  const compact = feed.data
  feed.stop()
  assert(compact.blocks.length >= 1)
  assert.equal(compact.blocks[0].type, 'gallery')
  assert(compact.blocks[0].items.every(i => i.action.id === 'commit.open'))
  assert(compact.graphActions.some(a => a.label === '主分支图文'))
  await host.invoke('home', { scope, action: 'graph.layout' })
  assert.equal(ui(scope).graphLayout, 'split')
  ui(scope).graphShown = 12
  feed = host.subscribe('home', scope)
  await feed.settled
  const budgeted = feed.data
  feed.stop()
  assert(Buffer.byteLength(JSON.stringify(budgeted)) <= 32_768)
  host.dispose()
  console.log('PASS: image date and identity, two-line subjects, arrow diff action and aligned rows')
} finally {
  assert(path.resolve(tmp).startsWith(path.resolve(os.tmpdir()) + '/git-panel-main-layout-'))
  fs.rmSync(tmp, { recursive: true, force: true })
}
