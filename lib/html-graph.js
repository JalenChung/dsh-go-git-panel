// dsh-app 单文件 HTML 提交图：真实 Git 快照 + 原生 Canvas，不生成 PNG。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as g from './git.js'
import { parseCommits } from './graph.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const DEFAULT_GRAPH_LIMIT = 30
export const MAX_GRAPH_LIMIT = 120

export function readHtmlGraphSnapshot(repo, { limit = DEFAULT_GRAPH_LIMIT } = {}) {
  if (!Number.isInteger(Number(limit)) || Number(limit) < 1 || Number(limit) > MAX_GRAPH_LIMIT) {
    throw new Error('提交数量必须是 1–120 的整数')
  }
  const count = Number(limit)
  if (!g.isRepo(repo)) throw new Error('这个目录不是 Git 仓库')
  const info = g.repoInfo(repo)
  const readScope = (scope) => {
    const r = g.logGraph(repo, { limit: count + 1, scope })
    if (!r.ok) throw new Error('读取 Git 历史失败')
    const commits = parseCommits(r.stdout)
    return {
      total: g.commitCount(repo, scope),
      hasMore: commits.length > count,
      commits: commits.slice(0, count).map(c => ({
        hash: c.hash, short: c.short, subject: c.subject.slice(0, 200),
        author: c.author.slice(0, 80), date: c.date, refs: c.refs.slice(0, 200),
        parents: c.parents, lane: c.lane, head: c.head,
      })),
    }
  }
  return {
    version: 1, repoName: path.basename(path.resolve(repo)),
    branch: info.detached ? `HEAD@${info.headShort}` : info.branch,
    generatedAt: new Date().toISOString(), limit: count,
    scopes: { all: readScope('all'), branch: readScope('branch') },
  }
}

// JSON 放在非执行的 data 脚本中，并转义 '<'，提交说明不能提前关闭标签。
export function embedGraphData(snapshot) {
  return JSON.stringify(snapshot).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
}

export function renderHtmlGraph(snapshot) {
  if (snapshot?.version !== 1 || !snapshot.scopes?.all || !snapshot.scopes?.branch) {
    throw new Error('提交图快照格式不正确')
  }
  const template = fs.readFileSync(path.join(HERE, 'templates', 'html-graph.html'), 'utf8')
  const html = template.replace('/*__GRAPH_DATA__*/', embedGraphData(snapshot))
  if (Buffer.byteLength(html, 'utf8') > 128 * 1024) {
    throw new Error('HTML 超过 128 KB，请用 --limit 20 减少快照范围')
  }
  return html
}

export function createHtmlGraph(repo, options = {}) {
  return renderHtmlGraph(readHtmlGraphSnapshot(repo, options))
}
