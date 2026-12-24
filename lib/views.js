// 只保留首页提交图、必要仓库选择和提交差异。
import { ui, repoFor } from './state.js'
import { isRepo } from './git.js'
import { L } from './i18n.js'

const ROOT = { v: 2, type: 'stack', accent: 'app', style: { card: 'plain', gap: 'S' } }
const btn = (label, id, args) => ({ label, action: args ? { id, args } : id })

function statusLines(scope) {
  const s = ui(scope)
  return s.note ? [{ type: 'text', text: { $: 'data.noteText' }, style: { size: 'caption', maxLines: 2 } }] : []
}

export function homeView(scope) {
  const configured = isRepo(repoFor(scope))
  if (!configured) {
    return {
      ...ROOT,
      title: 'Git 提交图',
      children: [
        { type: 'text', text: L('选择 Git 仓库', 'Select a Git repository'), style: { size: 'title', weight: 'bold' } },
        ...statusLines(scope),
        { type: 'list', items: { $: 'data.candidates' } },
        { type: 'textField', label: L('仓库路径', 'Repository path'), bind: 'data.pathInput', placeholder: '/sdcard/projects/…' },
        { type: 'actions', items: [btn(L('打开仓库', 'Open repository'), 'repo.use', { path: { $: 'data.pathInput' } })] },
      ],
    }
  }
  return {
    ...ROOT,
    title: 'Git 提交图',
    children: [
      { type: 'text', text: { $: 'data.repoPath' }, style: { size: 'caption' }, tone: 'muted' },
      ...statusLines(scope),
      { type: 'text', text: { $: 'data.graphCount' }, style: { size: 'caption' }, tone: 'muted' },
      { type: 'stack', style: { gap: 'S' }, children: { $: 'data.blocks' } },
      ...(ui(scope).graphHasMore ? [{ type: 'actions', items: [btn(L('加载更多', 'Load more'), 'graph.more')] }] : []),
      { type: 'text', text: { $: 'data.graphCaption' }, style: { size: 'caption' }, tone: 'muted' },
    ],
  }
}

export function diffView() {
  return {
    ...ROOT,
    title: L('提交差异', 'Commit diff'),
    children: [
      { type: 'text', text: { $: 'data.diffLabel' }, style: { weight: 'semibold' } },
      { type: 'stack', children: { $: 'data.diffInfo' } },
      { type: 'divider' },
      { type: 'stack', children: { $: 'data.diffChunks' } },
    ],
  }
}
