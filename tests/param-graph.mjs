import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createParamGraphEffect, readParamGraphSnapshot, encodeParamSnapshot, decodeParamSnapshot } from '../lib/param-graph.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-panel-param-graph-'))
const repo = path.join(tmp, 'repo')
const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' })
const commit = (subject, file = 'main.txt') => { fs.appendFileSync(path.join(repo, file), subject + '\n'); git('add', file); git('commit', '-m', subject) }
try {
  fs.mkdirSync(repo); git('init', '-b', 'main'); git('config', 'user.name', 'Param Test'); git('config', 'user.email', 'param@example.test')
  commit('初始'); git('switch', '-c', 'feature'); commit('feature', 'feature.txt'); git('switch', 'main'); commit('main'); git('merge', '--no-ff', 'feature', '-m', 'merge feature')
  commit('🚀 </script><img src=x onerror=alert(1)> 中文历史')
  commit('第三个提交')
  const effect = createParamGraphEffect(repo, { limit: 3 }, 'param-graph')
  assert.equal(effect.type, 'open')
  assert.equal(effect.page, 'canvas:param-graph')
  assert(Buffer.byteLength(JSON.stringify(effect.params)) <= 1024)
  assert(Object.keys(effect.params).length <= 8)
  for (const value of Object.values(effect.params)) { assert.equal(typeof value, 'string'); assert(value.length <= 512); assert(Buffer.byteLength(value) <= 512) }
  const decoded = decodeParamSnapshot(effect.params)
  assert.equal(decoded.repo, 'repo')
  assert.equal(decoded.branch, 'main')
  assert.equal(decoded.offset, 0)
  assert(decoded.commits.length >= 2)
  assert.equal(decoded.hasMore, true)
  assert(decoded.commits.some(c => c.subject.includes('🚀')))
  assert(decoded.commits.some(c => c.subject.includes('</script>')))
  const branch = readParamGraphSnapshot(repo, { scope: 'branch', limit: 2 })
  assert.equal(branch.scope, 'branch')
  const next = readParamGraphSnapshot(repo, { offset: 2, limit: 2 })
  assert.equal(next.offset, 2)
  assert.notEqual(next.commits[0].id, decoded.commits[0].id)
  assert(readParamGraphSnapshot(repo, { offset: 1, limit: 2 }).commits.some(c => c.parents.length === 2))
  const unicode = { v: 1, commits: [{ subject: '中文🚀'.repeat(50) }] }
  const encoded = encodeParamSnapshot(unicode)
  assert.deepEqual(decodeParamSnapshot(encoded), unicode)
  assert.throws(() => encodeParamSnapshot({ v: 1, text: 'x'.repeat(1000) }), /900/)
  assert.throws(() => readParamGraphSnapshot(repo, { limit: 4 }), /1–3/)
  assert.throws(() => readParamGraphSnapshot(repo, { offset: -1 }), /非负整数/)
  console.log('PASS: real Git param snapshots, Unicode chunking, branch/offset, merge parents and 1 KiB limits')
} finally {
  assert(path.resolve(tmp).startsWith(path.resolve(os.tmpdir()) + '/git-panel-param-graph-'))
  fs.rmSync(tmp, { recursive: true, force: true })
}
