import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createTinyGitParamEffect } from '../lib/tiny-git-param.js'

const root = new URL('../', import.meta.url)
const source = fs.readFileSync(new URL('canvas-git-tiny/app.js', root), 'utf8')
const html = fs.readFileSync(new URL('canvas-git-tiny/index.html', root), 'utf8')
assert(!html.includes('<canvas'))
assert(!html.includes('defer'))
assert(!source.includes('invoke('))
assert(!source.includes('getContext('))
assert(source.indexOf('host.onInit') < source.indexOf('host.ready()'))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-tiny-param-')), repo = path.join(tmp, 'repo')
const git = (...a) => execFileSync('git', a, { cwd: repo, stdio: 'pipe' })
try {
  fs.mkdirSync(repo); git('init', '-b', 'main'); git('config', 'user.name', 'Tiny Test'); git('config', 'user.email', 'tiny@example.test')
  fs.writeFileSync(path.join(repo, 'a.txt'), 'content\n'); git('add', '.'); git('commit', '-m', '🚀 </script> 中文说明')
  const effect = createTinyGitParamEffect(repo)
  const value = JSON.parse(effect.params.p0)
  assert.equal(value.repo, 'repo'); assert.equal(value.branch, 'main'); assert.match(value.id, /^[a-f0-9]{7}$/)
  assert(Buffer.byteLength(effect.params.p0) < 200)
  assert.equal(effect.type, 'open'); assert.equal(effect.page, 'canvas:git-tiny-check')
  function run(params) {
    const elements = { state: {}, detail: {} }; let readyCalls = 0
    const window = { dshCanvas: { onInit(fn) { fn({ params }) }, ready() { readyCalls++ } } }
    new Function('window', 'document', source)(window, { getElementById: id => elements[id] })
    assert.equal(readyCalls, 1); return elements
  }
  assert.match(run(effect.params).state.textContent, new RegExp(`收到最小 Git 参数：提交 ${value.id}`))
  assert.match(run({}).state.textContent, /没有收到最小 Git 参数/)
  assert.match(run({ p0: '{}' }).state.textContent, /参数解析失败/)
  console.log('PASS: tiny real Git metadata parameter and no-Canvas diagnostic')
} finally {
  assert(path.resolve(tmp).startsWith(path.resolve(os.tmpdir()) + '/git-panel-tiny-param-'))
  fs.rmSync(tmp, { recursive: true, force: true })
}
