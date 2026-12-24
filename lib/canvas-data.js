// 画布只接收提交数据，不生成 PNG，也不包含 Git 凭据。
import * as g from './git.js'
import { parseCommits } from './graph.js'
import { L } from './i18n.js'

export const CANVAS_LIMIT = 120
export const CANVAS_BATCH = 10

// 不依赖全局仓库状态，便于用临时 Git 仓库验证合并、分叉与分页。
export function canvasRepositoryData(p, { shown = CANVAS_BATCH, scope = 'all', locale = 'zh' } = {}) {
  const limit = Math.max(1, Math.min(CANVAS_LIMIT, Number(shown) || CANVAS_BATCH))
  const safeScope = scope === 'branch' ? 'branch' : 'all'
  const base = {
    version: 1, locale, repoReady: false, repoName: '', branch: '', scope: safeScope,
    shown: 0, total: 0, hasMore: false, commits: [], error: '',
  }
  if (!g.isRepo(p)) return { ...base, error: L('请先选择 Git 仓库', 'Select a Git repository first') }
  const info = g.repoInfo(p)
  const r = g.logGraph(p, { limit: limit + 1, scope: safeScope })
  if (!r.ok) return { ...base, error: L('读取提交失败，请检查仓库状态', 'Could not read commits; check the repository state') }
  const commits = parseCommits(r.stdout)
  const hasMore = commits.length > limit
  const clip = (value, length) => String(value ?? '').slice(0, length)
  const rows = commits.slice(0, limit).map((c) => ({
    hash: c.hash, short: c.short, subject: clip(c.subject, 64), author: clip(c.author, 20), date: clip(c.date, 16),
    refs: clip(c.refs, 40), parents: c.parents, lane: c.lane, head: c.head,
  }))
  const result = {
    ...base, repoReady: true, repoName: clip(String(p).split(/[\\/]/).pop(), 40),
    branch: clip(info.detached ? `HEAD@${info.headShort}` : info.branch, 40),
    shown: rows.length, total: g.commitCount(p, safeScope), hasMore, commits: rows,
  }
  // 实际桥的单次 emit 上限是 32 KiB（不是原生面板的 32 KiB 视图）。
  // 极长父提交列表也不应让整条画布数据流失败；被省略的历史继续可加载。
  while (Buffer.byteLength(JSON.stringify(result)) > 32768 && rows.length > 1) {
    rows.pop()
    result.shown = rows.length
    result.hasMore = true
  }
  return result
}
