// 将少量真实 Git 提交压进 init.params，不启用 live 数据订阅。
// 当前只提供数据/效果构造与测试，不自动替换画布入口。
import path from 'node:path'
import * as g from './git.js'
import { parseCommits } from './graph.js'

const MAX_SNAPSHOT_BYTES = 900
const MAX_CHUNK_BYTES = 300
const clip = (value, length) => Array.from(String(value ?? '')).slice(0, length).join('')

export function encodeParamSnapshot(snapshot) {
  const json = JSON.stringify(snapshot)
  if (Buffer.byteLength(json) > MAX_SNAPSHOT_BYTES) throw new Error('参数快照超过 900 字节')
  const params = {}
  let chunk = ''
  let index = 0
  // 按 Unicode 码点拆分，避免截断代理对；每块同时满足字节/字符限制。
  for (const char of json) {
    if (chunk && Buffer.byteLength(chunk + char) > MAX_CHUNK_BYTES) {
      params[`p${index++}`] = chunk
      chunk = ''
    }
    chunk += char
  }
  if (chunk) params[`p${index++}`] = chunk
  if (Object.keys(params).length > 8 || Buffer.byteLength(JSON.stringify(params)) > 1024) {
    throw new Error('参数超过 App 的 1 KiB / 8 字段限制')
  }
  return params
}

export function decodeParamSnapshot(params) {
  let json = ''
  for (let i = 0; Object.prototype.hasOwnProperty.call(params, `p${i}`); i++) {
    if (typeof params[`p${i}`] !== 'string') throw new Error('参数快照格式错误')
    json += params[`p${i}`]
  }
  const snapshot = JSON.parse(json)
  if (snapshot.v !== 1 || !Array.isArray(snapshot.commits)) throw new Error('参数快照版本错误')
  return snapshot
}

export function readParamGraphSnapshot(repo, { scope = 'all', offset = 0, limit = 3 } = {}) {
  if (!g.isRepo(repo)) throw new Error('这个目录不是 Git 仓库')
  if (!['all', 'branch'].includes(scope)) throw new Error('scope 必须是 all 或 branch')
  if (!Number.isInteger(offset) || offset < 0) throw new Error('offset 必须是非负整数')
  if (!Number.isInteger(limit) || limit < 1 || limit > 3) throw new Error('每批提交数量必须是 1–3')
  const total = g.commitCount(repo, scope)
  const r = g.logGraph(repo, { scope, skip: offset, limit: limit + 1 })
  if (!r.ok) throw new Error('读取 Git 历史失败')
  const parsed = parseCommits(r.stdout)
  let rows = parsed.slice(0, limit).map(c => ({
    id: c.short, subject: clip(c.subject, 24), parents: c.parents.slice(0, 2), lane: c.lane, head: c.head,
  }))
  let hasMore = parsed.length > limit
  const info = g.repoInfo(repo)
  const branch = info.detached ? `HEAD@${info.headShort}` : info.branch
  const snapshot = {
    v: 1, repo: clip(path.basename(path.resolve(repo)), 24),
    branch: clip(branch, 24), scope, offset, total, hasMore, commits: rows,
  }
  while (Buffer.byteLength(JSON.stringify(snapshot)) > MAX_SNAPSHOT_BYTES && rows.length > 1) {
    rows = rows.slice(0, -1)
    hasMore = true
    snapshot.commits = rows
  }
  if (Buffer.byteLength(JSON.stringify(snapshot)) > MAX_SNAPSHOT_BYTES) throw new Error('单个提交也超过参数预算')
  snapshot.hasMore = hasMore || offset + rows.length < total
  return snapshot
}

export function createParamGraphEffect(repo, options = {}, canvasId = 'commit-graph') {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/.test(canvasId)) throw new Error('画布 ID 不正确')
  const snapshot = readParamGraphSnapshot(repo, options)
  return { type: 'open', page: `canvas:${canvasId}`, params: encodeParamSnapshot(snapshot) }
}
