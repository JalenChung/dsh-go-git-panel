// 真实 Git 快照只放进一个字符串参数，绕开当前多字段递送失败。
import { readParamGraphSnapshot, decodeParamSnapshot } from './param-graph.js'

export function encodeSingleParamSnapshot(snapshot) {
  const compact = {
    ...snapshot,
    commits: snapshot.commits.map(c => ({ ...c, subject: Array.from(c.subject).slice(0, 16).join('') })),
  }
  let json = JSON.stringify(compact)
  let rows = compact.commits
  let hasMore = snapshot.hasMore
  while ((Buffer.byteLength(json) > 512 || json.length > 512) && rows.length > 1) {
    rows = rows.slice(0, -1)
    hasMore = true
    json = JSON.stringify({ ...compact, commits: rows, hasMore })
  }
  if (Buffer.byteLength(json) > 512 || json.length > 512) throw new Error('单字段 Git 快照超过 512 字符/字节')
  return { p0: json }
}

export function createSingleParamGraphEffect(repo, options = {}, canvasId = 'single-param-graph') {
  const snapshot = readParamGraphSnapshot(repo, { ...options, limit: Math.min(options.limit ?? 2, 2) })
  return { type: 'open', page: `canvas:${canvasId}`, params: encodeSingleParamSnapshot(snapshot) }
}

export { decodeParamSnapshot }
