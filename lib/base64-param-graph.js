// ASCII Base64 单参数：避免明文 JSON 引号/花括号的原生递送问题。
import { readParamGraphSnapshot } from './param-graph.js'

const clip = (value, n) => Array.from(String(value ?? '')).slice(0, n).join('')
export function encodeBase64Snapshot(snapshot) {
  const compact = {
    ...snapshot,
    repo: clip(snapshot.repo, 16), branch: clip(snapshot.branch, 16),
    commits: snapshot.commits.map(c => ({ ...c, subject: clip(c.subject, 12), parents: c.parents.slice(0, 2).map(p => p.slice(0, 7)) })),
  }
  let json = JSON.stringify(compact), rows = compact.commits, hasMore = snapshot.hasMore
  while (Buffer.byteLength(json) > 384 && rows.length > 1) {
    rows = rows.slice(0, -1); hasMore = true
    json = JSON.stringify({ ...compact, commits: rows, hasMore })
  }
  if (Buffer.byteLength(json) > 384) throw new Error('Git Base64 快照超过参数预算')
  return { p0: Buffer.from(json, 'utf8').toString('base64') }
}
export function createBase64GraphEffect(repo, options = {}, canvasId = 'base64-graph') {
  const snapshot = readParamGraphSnapshot(repo, { ...options, limit: Math.min(options.limit ?? 2, 2) })
  return { type: 'open', page: `canvas:${canvasId}`, params: encodeBase64Snapshot(snapshot) }
}
export function decodeBase64ParamSnapshot(params) {
  if (!params || typeof params.p0 !== 'string') throw new Error('没有 Base64 Git 参数')
  return JSON.parse(Buffer.from(params.p0, 'base64').toString('utf8'))
}
export function createBase64JsonCheckEffect(canvasId = 'base64-json-check') {
  return { type: 'open', page: `canvas:${canvasId}`, params: { json: Buffer.from(JSON.stringify({ v: 1, commits: [] })).toString('base64') } }
}
