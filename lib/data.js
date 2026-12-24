// 首页提交图与提交差异的数据构建。
import * as g from './git.js'
import { parseCommits, renderGraphBlocks, renderInlineGraphItems, IMG_H, BLOCK_ROWS } from './graph.js'
import { ui, repoFor } from './state.js'
import { fitText, measure } from './text.js'
import { L } from './i18n.js'

function clip(s, n) {
  const t = String(s ?? '')
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

function baseOut(scope) {
  const s = ui(scope)
  return {
    noteText: s.note ? L(`上次操作：${s.note}`, `Last action: ${s.note}`) : '',
    repoPath: '',
    graphCount: '',
    graphCaption: '',
    blocks: [],
  }
}

export function buildHomeData(scope, { caps = null } = {}) {
  const out = baseOut(scope)
  const s = ui(scope)
  const width = Number(caps?.contentWidth ?? caps?.availableWidth ?? caps?.width ?? s.contentWidth ?? 0)
  if (width > 0) s.contentWidth = width
  const p = repoFor(scope)
  out.repoReady = false
  if (!p) {
    out.candidates = g.repoCandidates().map(c => ({
      title: c.name,
      subtitle: clip(c.path, 60),
      icon: 'folder',
      action: { id: 'repo.use', args: { path: c.path } },
    }))
    return out
  }
  out.repoReady = true
  out.repoPath = clip(p, 60)
  const r = g.logGraph(p, { limit: s.graphShown + 1, scope: 'all' })
  const commits = r.ok ? parseCommits(r.stdout) : []
  const hasMore = commits.length > s.graphShown
  let shown = hasMore ? commits.slice(0, s.graphShown) : commits
  const total = g.commitCount(p, 'all')
  out.graphCount = L(
    `已显示 ${shown.length} 条${total ? ` · 共 ${total} 条` : ''}${hasMore ? ' · 更早的提交按「加载更多」' : ''}`,
    `Showing ${shown.length}${total ? ` of ${total}` : ''}${hasMore ? ' · tap "Load more" for older commits' : ''}`,
  )
  if (!shown.length) {
    s.graphHasMore = false
    out.blocks = [{
      type: 'emptyState',
      title: L('还没有提交', 'No commits yet'),
      message: L('提交一次改动后，这里会画出提交图。', 'The graph appears after your first commit.'),
      icon: 'chart',
    }]
    return out
  }
  let compactBudgetLimited = false
  if (width > 0 && width < 280) {
    const { items, geom } = renderInlineGraphItems(shown)
    let keep = items.length
    const buildCompact = () => {
      out.blocks = [{
        type: 'gallery',
        columns: 2,
        aspect: geom.width / geom.height,
        items: items.slice(0, keep).map(item => ({ src: item.src, alt: item.subject || item.short, action: item.action })),
      }]
    }
    buildCompact()
    while (keep > 1 && Buffer.byteLength(JSON.stringify(out)) > 28000) {
      keep--
      compactBudgetLimited = true
      buildCompact()
    }
    shown = shown.slice(0, keep)
    out.graphCaption = L('窄侧栏保留真实连续图形，点按图片查看完整差异。', 'The narrow panel keeps the real continuous graph. Tap a picture to view its full diff.')
  } else {
    const { images, geom } = renderGraphBlocks(shown, { maxWidth: 160 })
    for (let from = 0; from < shown.length; from += BLOCK_ROWS) {
      out.blocks.push({
        type: 'row',
        style: { columns: [1, 1], gap: 'S', align: 'start', padding: 'none' },
        children: [
          { type: 'image', src: images[from / BLOCK_ROWS], alt: L('提交图', 'Commit graph'), aspect: geom.width / IMG_H },
          { type: 'list', items: shown.slice(from, from + BLOCK_ROWS).map(commitTextItem) },
        ],
      })
    }
    out.graphCaption = L('点按提交信息右侧箭头加载完整差异。', 'Tap the arrow beside commit information to load the full diff.')
  }
  s.graphHasMore = hasMore && !compactBudgetLimited
  return out
}

export function commitTextItem(c) {
  const subject = String(c.subject || c.short || '')
  const maxWidth = 96
  const words = subject.split(/\s+/)
  let first = ''
  for (const word of words) {
    const next = first ? `${first} ${word}` : word
    if (measure(next, 14) > maxWidth && first) break
    first = next
  }
  if (!first) {
    let fitted = ''
    for (const ch of subject) {
      const next = fitted + ch
      if (measure(next, 14) > maxWidth) break
      fitted = next
    }
    first = fitted || subject.slice(0, 1)
  }
  let rest = subject.slice(first.length).trim()
  if (!rest && subject.length > 1) {
    const cut = subject.lastIndexOf(' ', Math.floor(subject.length / 2))
    if (cut > 0) {
      first = subject.slice(0, cut)
      rest = subject.slice(cut + 1)
    } else {
      const at = Math.ceil(subject.length / 2)
      first = subject.slice(0, at)
      rest = subject.slice(at)
    }
  }
  const second = rest ? fitText(rest, 12, maxWidth)[0] : '…'
  return {
    title: first || c.short,
    subtitle: second,
    action: { id: 'commit.open', args: { hash: c.short } },
  }
}

export function buildDiffData(scope) {
  const out = baseOut(scope)
  const s = ui(scope)
  out.diffLabel = L('在提交图中点按一个提交。', 'Tap a commit in the graph.')
  out.diffHash = ''
  out.diffInfo = []
  out.diffChunks = [{ type: 'text', text: L('（还没有选择差异）', '(no diff selected)'), tone: 'muted' }]
  const p = repoFor(scope)
  if (!s.diff || !p) return out
  const d = s.diff
  const r = g.diffFor(p, d)
  out.diffLabel = r.label
  out.diffHash = d.hash ?? ''
  out.diffChunks = r.ok
    ? [{ type: 'text', text: r.text, style: { size: 'mono' } }]
    : [{ type: 'callout', tone: 'bad', text: L('无法读取差异，请返回提交图重试。', 'Unable to read the diff. Return to the graph and try again.') }]
  const det = g.commitDetail(p, d.hash)
  if (det) {
    out.diffLabel = L(`提交 ${det.short} · ${det.subject}`, `Commit ${det.short} · ${det.subject}`)
    out.diffInfo = [{
      type: 'keyValue',
      items: [
        [L('提交', 'Commit'), det.short],
        [L('作者', 'Author'), clip(det.author, 40)],
        [L('时间', 'Date'), det.date],
      ],
    }]
  }
  return out
}
