// 各面板的数据构建器：data() 订阅推送与动作返回的 patch 都用同一套逻辑，保证一致。
// 注意：badge / codeBlock / 下拉选项 不收绑定，动态文本一律放 text / 列表 / 子节点里。
import * as g from './git.js'
import { buildGraphRows } from './graph.js'
import { store, ui } from './state.js'

function clip(s, n) {
  const t = String(s ?? '')
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

function fileItem(entry, staged) {
  const codeText = g.STATUS_TEXT[entry.code] ?? entry.code
  return {
    title: clip(entry.path, 80),
    subtitle: `${staged ? '已暂存' : entry.code === '?' ? '未跟踪' : '未暂存'} · ${codeText}`,
    trailing: entry.code,
    tone: entry.code === 'U' ? 'bad' : entry.code === '?' ? 'info' : staged ? 'good' : 'warn',
    action: { id: 'file.open', args: { path: entry.path, staged: !!staged } },
  }
}

function baseOut(scope) {
  const s = ui(scope)
  return {
    errorText: s.error ? s.error.message : '',
    noteText: s.note ? `上次操作：${s.note}` : '',
    branch: '—',
  }
}

export function buildRepoData(scope) {
  const out = baseOut(scope)
  const p = store.repoPath
  out.repoReady = false
  out.repoPath = ''
  out.syncText = ''
  out.counts = { staged: 0, unstaged: 0, untracked: 0, conflicts: 0 }
  out.stagedItems = []
  out.unstagedItems = []
  if (!g.isRepo(p)) {
    out.candidates = g.repoCandidates().map((c) => ({
      title: c.name,
      subtitle: clip(c.path, 60),
      icon: 'folder',
      action: { id: 'repo.use', args: { path: c.path } },
    }))
    return out
  }
  out.repoReady = true
  out.repoPath = clip(p, 60)
  const info = g.repoInfo(p)
  out.branch = info.detached ? `游离 HEAD@${info.headShort}` : info.branch
  out.syncText = info.upstream
    ? `${info.ahead ? `↑${info.ahead} ` : ''}${info.behind ? `↓${info.behind}` : ''}`.trim() || '与远程同步'
    : '没有上游分支'
  const st = g.statusLists(p)
  out.counts = {
    staged: st.staged.length,
    unstaged: st.unstaged.length,
    untracked: st.untracked.length,
    conflicts: st.conflicts.length,
  }
  out.stagedItems = [
    ...st.conflicts.map((e) => fileItem(e, false)),
    ...st.staged.map((e) => fileItem(e, true)),
  ].slice(0, 30)
  out.unstagedItems = [
    ...st.unstaged.map((e) => fileItem(e, false)),
    ...st.untracked.map((e) => fileItem(e, false)),
  ].slice(0, 30)
  out.changeTotal = st.staged.length + st.unstaged.length + st.untracked.length + st.conflicts.length
  return out
}

export function buildGraphData(scope, { initial = false } = {}) {
  const out = baseOut(scope)
  const s = ui(scope)
  const p = store.repoPath
  out.repoReady = false
  out.graphScopeLabel = ''
  out.rows = [{ type: 'text', text: '还没有选择仓库。', tone: 'muted' }]
  out.hasMore = false
  out.detailSubject = ''
  out.detailBody = ''
  out.detailRows = []
  if (!g.isRepo(p)) return out
  out.repoReady = true
  const info = g.repoInfo(p)
  out.branch = info.detached ? `游离 HEAD@${info.headShort}` : info.branch
  out.graphScopeLabel = s.graphScope === 'all' ? '范围：全部提交' : `范围：${out.branch}`
  const r = g.logGraph(p, { limit: s.graphLimit + 6, scope: s.graphScope })
  const { rows, commits, hasMore } = buildGraphRows(r.ok ? r.stdout : '', { maxRows: s.graphLimit + 4, maxSpans: 170 })
  out.rows = rows.length ? rows : [{ type: 'text', text: '（还没有提交）', tone: 'muted' }]
  out.hasMore = hasMore
  if (!s.selectedCommit && commits[0]) s.selectedCommit = commits[0].short
  if (initial) out.commitPick = s.selectedCommit ?? ''
  if (s.selectedCommit) {
    const d = g.commitDetail(p, s.selectedCommit)
    if (d) {
      out.detailSubject = clip(d.subject, 120)
      out.detailBody = clip(d.body, 600)
      out.detailRows = [
        ['提交', d.short],
        ['作者', clip(d.author, 40)],
        ['时间', d.date],
        ['标签', d.refs ? clip(d.refs, 40) : '—'],
      ]
    }
  }
  return out
}

export function buildOpsData(scope, { initial = false } = {}) {
  const out = baseOut(scope)
  const s = ui(scope)
  const p = store.repoPath
  out.repoReady = false
  out.tagItems = []
  out.stashItems = []
  out.remoteRows = []
  if (!g.isRepo(p)) return out
  out.repoReady = true
  const info = g.repoInfo(p)
  out.branch = info.detached ? `游离 HEAD@${info.headShort}` : info.branch
  const b = g.branches(p)
  if (initial) out.branchPick = info.detached ? '' : info.branch
  out.tagItems = b.tags.map((t) => ({
    title: t,
    icon: 'flag',
    action: { id: 'tag.delete', args: { name: t } },
  }))
  out.stashItems = g.stashes(p).map((it) => ({
    title: clip(it.text, 60),
    subtitle: it.ref,
    icon: 'archive',
    action: { id: 'stash.pop', args: { ref: it.ref } },
  }))
  out.remoteRows = g.remotes(p).map((r) => [r.name, clip(r.url, 48)])
  return out
}

// diff → 分段的等宽着色文本节点（+ 绿 − 红 @@ 蓝，其余灰）。
function lineClass(line) {
  if (line.startsWith('+++') || line.startsWith('---')) return 'gray'
  if (line.startsWith('+')) return 'green'
  if (line.startsWith('-')) return 'red'
  if (line.startsWith('@@')) return 'blue'
  if (/^(diff |index |new file|deleted file|rename |old mode|new mode)/.test(line)) return 'gray'
  return null
}

export function diffChunks(text) {
  const lines = String(text ?? '').split('\n')
  const chunks = []
  let buf = []
  const flush = () => {
    if (!buf.length) return
    const runs = []
    for (const line of buf) {
      const cls = lineClass(line)
      const last = runs[runs.length - 1]
      if (last && last.cls === cls) last.text += `\n${line}`
      else runs.push({ cls, text: line })
    }
    const spans = runs.slice(0, 32).map((r) => (r.cls ? { text: r.text, color: r.cls, mono: true } : { text: r.text, mono: true }))
    chunks.push({ type: 'text', text: buf.join('\n'), spans, style: { size: 'mono', maxLines: 20 } })
    buf = []
  }
  let at = 0
  while (at < lines.length && chunks.length < 6) {
    buf.push(lines[at++])
    if (buf.length >= 16 || buf.join('\n').length > 1500) flush()
  }
  flush()
  const truncated = at < lines.length
  if (!chunks.length) chunks.push({ type: 'text', text: '（没有可显示的差异）', tone: 'muted' })
  if (truncated) chunks.push({ type: 'text', text: '…（差异过长，只显示前面部分）', tone: 'muted' })
  return chunks
}

export function buildDiffData(scope) {
  const out = baseOut(scope)
  const s = ui(scope)
  const p = store.repoPath
  out.diffKind = 'none'
  out.diffLabel = '在「Git 仓库」里点按一个文件，或在「提交图」里查看某个提交的差异。'
  out.diffPath = ''
  out.diffHash = ''
  out.diffChunks = [{ type: 'text', text: '（还没有选择差异）', tone: 'muted' }]
  if (!s.diff || !g.isRepo(p)) return out
  const d = s.diff
  if (d.kind === 'history') {
    const h = g.fileHistory(p, d.path)
    out.diffKind = 'history'
    out.diffLabel = `提交历史 · ${d.path}`
    out.diffPath = d.path ?? ''
    out.diffChunks = [{ type: 'text', text: h.text || '（这个文件还没有提交历史）', style: { size: 'mono', maxLines: 20 } }]
    if (!h.ok && h.stderr) out.errorText = g.humanError('查看历史', h)
    return out
  }
  const r = g.diffFor(p, d)
  out.diffKind = d.kind
  out.diffLabel = r.label
  out.diffPath = d.path ?? ''
  out.diffHash = d.hash ?? ''
  out.diffChunks = diffChunks(r.text)
  if (!r.ok && r.stderr) out.errorText = g.humanError('查看差异', r)
  return out
}
