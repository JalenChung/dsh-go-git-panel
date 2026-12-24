import * as g from './git.js'
import { parseCommits, renderInlineGraphItems } from './graph.js'
import { L } from './i18n.js'

export const INLINE_CANVAS_LIMIT = 120
export const INLINE_CANVAS_BATCH = 5

// 每个提交只包含一张完整图文 PNG；图片自带提交说明、作者和短哈希。
export function inlineGraphCanvasData(p, { shown = INLINE_CANVAS_BATCH, scope = 'all', locale = 'zh' } = {}) {
  const limit = Math.max(1, Math.min(INLINE_CANVAS_LIMIT, Number(shown) || INLINE_CANVAS_BATCH))
  const safeScope = scope === 'branch' ? 'branch' : 'all'
  const base = {
    version: 1,
    locale,
    repoReady: false,
    repoName: '',
    branch: '',
    scope: safeScope,
    shown: 0,
    total: 0,
    hasMore: false,
    commits: [],
    error: '',
  }
  if (!g.isRepo(p)) return { ...base, error: L('请先选择 Git 仓库', 'Select a Git repository first') }
  const info = g.repoInfo(p)
  const r = g.logGraph(p, { limit: limit + 1, scope: safeScope })
  if (!r.ok) return { ...base, error: L('读取提交失败，请检查仓库状态', 'Could not read commits; check the repository state') }
  const parsed = parseCommits(r.stdout)
  const hasMore = parsed.length > limit
  const commits = parsed.slice(0, limit)
  const { items } = renderInlineGraphItems(commits)
  const rows = commits.map((c, index) => ({
    hash: c.hash,
    short: c.short,
    subject: c.subject,
    author: c.author,
    src: items[index].src,
    alt: `${c.subject || c.short} · ${c.author || ''} · ${c.short}`,
  }))
  const clip = (value, length) => String(value ?? '').slice(0, length)
  const result = {
    ...base,
    repoReady: true,
    repoName: clip(String(p).split(/[\\\\/]/).pop(), 40),
    branch: clip(info.detached ? `HEAD@${info.headShort}` : info.branch, 40),
    shown: rows.length,
    total: g.commitCount(p, safeScope),
    hasMore,
    commits: rows,
  }
  // 原生 canvas 单次 emit 上限为 32 KiB；图片必须保持预算内。
  while (Buffer.byteLength(JSON.stringify(result)) > 28000 && rows.length > 1) {
    rows.pop()
    result.shown = rows.length
    result.hasMore = true
  }
  return result
}
