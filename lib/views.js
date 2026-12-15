// 四个面板的视图树。结构按状态切换，动态值走 data 绑定。
// 注意（与 App 解析器一致）：badge / codeBlock / 下拉选项 不能用绑定，
// 所以分支、提交的下拉选项在视图里现场生成，diff 用数据驱动的分段文本渲染。
import { store, ui } from './state.js'
import { isRepo, branches, recentCommits } from './git.js'

const ROOT = { v: 2, type: 'stack', accent: 'app', style: { card: 'surface', gap: 'M', padding: 'M' } }

const btn = (label, id, args) => ({
  label,
  action: args ? { id, args } : id,
})

function statusLines() {
  return [
    { type: 'text', text: { $: 'data.errorText' }, style: { color: 'red', weight: 'medium', maxLines: 8 } },
    { type: 'text', text: { $: 'data.noteText' }, style: { size: 'caption', maxLines: 2 } },
  ]
}

function headRow() {
  return {
    type: 'row',
    style: { gap: 'M', align: 'start' },
    children: [
      { type: 'text', text: { $: 'data.branch' }, style: { weight: 'semibold', size: 'subtitle', color: 'blue' } },
      { type: 'text', text: { $: 'data.syncText' }, tone: 'muted' },
    ],
  }
}

const NONE = '__none__'

// 顶部导航条：四个视图互跳（子面板收在插件入口下，主要从这里进出）。
function navRow() {
  return {
    type: 'actions',
    items: [
      btn('总览', 'nav.open', { to: 'repo' }),
      btn('提交图', 'nav.open', { to: 'graph' }),
      btn('分支', 'nav.open', { to: 'ops' }),
      btn('差异', 'nav.open', { to: 'diff' }),
    ],
  }
}

function branchOptions() {
  const p = store.repoPath
  if (!isRepo(p)) return [{ label: '（先在「Git 仓库」面板选择仓库）', value: NONE }]
  const b = branches(p)
  const opts = [...b.local, ...b.remote].map((n) => ({ label: n, value: n }))
  return opts.length ? opts.slice(0, 24) : [{ label: '（没有分支）', value: NONE }]
}

function commitOptions(limit = 24) {
  const p = store.repoPath
  if (!isRepo(p)) return [{ label: '（先在「Git 仓库」面板选择仓库）', value: NONE }]
  const list = recentCommits(p, limit)
  return list.length
    ? list.map((c) => ({ label: `${c.short}  ${c.subject}`, value: c.short }))
    : [{ label: '（还没有提交）', value: NONE }]
}

function section(label, children, expanded = false) {
  return { type: 'collapsible', label, expanded, children }
}

// ── 面板一：Git 仓库（状态 / 提交 / 暂存） ─────────────────────────────
export function repoView(scope, caps) {
  const configured = isRepo(store.repoPath)
  if (!configured) {
    return {
      ...ROOT,
      title: 'Git 面板',
      children: [
        navRow(),
        { type: 'text', text: '选择 Git 仓库', style: { size: 'title', weight: 'bold' } },
        { type: 'text', text: '点按识别到的仓库目录，或输入路径 / 克隆远程仓库。', tone: 'muted' },
        ...statusLines(),
        { type: 'list', items: { $: 'data.candidates' } },
        { type: 'text', text: '输入仓库路径', style: { weight: 'semibold' } },
        { type: 'textField', label: '仓库路径', bind: 'data.pathInput', placeholder: '/sdcard/projects/…' },
        { type: 'actions', items: [btn('打开仓库', 'repo.use', { path: { $: 'data.pathInput' } })] },
        { type: 'text', text: '克隆远程仓库', style: { weight: 'semibold' } },
        { type: 'textField', label: '仓库地址', bind: 'data.cloneUrl', placeholder: 'https://…' },
        { type: 'textField', label: '目标目录（可选）', bind: 'data.cloneDir', placeholder: '默认取地址末段' },
        { type: 'actions', items: [btn('克隆', 'repo.clone', { url: { $: 'data.cloneUrl' }, dir: { $: 'data.cloneDir' } })] },
      ],
    }
  }
  return {
    ...ROOT,
    title: 'Git 面板',
    children: [
      navRow(),
      { type: 'text', text: { $: 'data.repoPath' }, style: { size: 'caption' }, tone: 'muted' },
      headRow(),
      ...statusLines(),
      {
        type: 'row',
        style: { columns: 'equal', gap: 'S' },
        children: [
          { type: 'metric', label: '已暂存', value: { $: 'data.counts.staged' }, tone: 'good' },
          { type: 'metric', label: '未暂存', value: { $: 'data.counts.unstaged' }, tone: 'warn' },
          { type: 'metric', label: '未跟踪', value: { $: 'data.counts.untracked' }, tone: 'info' },
          { type: 'metric', label: '冲突', value: { $: 'data.counts.conflicts' }, tone: 'bad' },
        ],
      },
      {
        type: 'actions',
        items: [
          btn('拉取', 'git.pull'),
          btn('推送', 'git.push'),
          btn('抓取', 'git.fetch'),
          btn('刷新', 'git.refresh'),
        ],
      },
      { type: 'divider' },
      { type: 'text', text: '提交', style: { weight: 'semibold' } },
      {
        type: 'textField',
        label: '提交信息',
        bind: 'data.commitMsg',
        placeholder: '这次改动做了什么？',
        multiline: true,
        maxLines: 4,
        maxLength: 2000,
      },
      { type: 'toggle', label: '提交前暂存所有改动', bind: 'data.stageAll' },
      {
        type: 'actions',
        items: [
          btn('提交', 'commit.do', { msg: { $: 'data.commitMsg' }, stageAll: { $: 'data.stageAll' } }),
          btn('修改上次提交', 'commit.amend', { msg: { $: 'data.commitMsg' } }),
        ],
      },
      { type: 'divider' },
      { type: 'text', text: '已暂存的改动', style: { weight: 'semibold' } },
      { type: 'list', items: { $: 'data.stagedItems' } },
      { type: 'actions', items: [btn('全部取消暂存', 'git.unstage-all')] },
      { type: 'text', text: '未暂存 / 未跟踪的改动', style: { weight: 'semibold' } },
      { type: 'list', items: { $: 'data.unstagedItems' } },
      { type: 'actions', items: [btn('全部暂存', 'git.stage-all')] },
      { type: 'text', text: '点按文件可查看差异，并暂存、取消暂存或丢弃。', style: { size: 'caption' }, tone: 'muted' },
    ],
  }
}

// ── 面板二：提交图 ────────────────────────────────────────────────────
export function graphView(scope, caps) {
  const s = ui(scope)
  const detail = s.selectedCommit
    ? [
        { type: 'divider' },
        { type: 'text', text: '提交详情', style: { weight: 'semibold' } },
        { type: 'text', text: { $: 'data.detailSubject' }, style: { weight: 'semibold' } },
        { type: 'keyValue', items: { $: 'data.detailRows' } },
        { type: 'text', text: { $: 'data.detailBody' }, tone: 'muted', style: { size: 'caption', maxLines: 6 } },
        {
          type: 'actions',
          items: [
            btn('挑取', 'commit.cherry', { hash: { $: 'data.commitPick' } }),
            btn('还原', 'commit.revert', { hash: { $: 'data.commitPick' } }),
            btn('差异', 'commit.diff', { hash: { $: 'data.commitPick' } }),
            btn('复制哈希', 'commit.copy', { hash: { $: 'data.commitPick' } }),
          ],
        },
        { type: 'text', text: '把当前分支重置到此提交（改动保留为未暂存）：', style: { size: 'caption' }, tone: 'muted' },
        { type: 'confirm', id: 'danger.reset-commit', confirmLabel: '重置到此提交', cancelLabel: '取消' },
      ]
    : [
        { type: 'divider' },
        {
          type: 'emptyState',
          title: '选择一个提交查看详情',
          message: '在上方下拉框里选中提交，即可挑取、还原或查看差异。',
          icon: 'chart',
        },
      ]
  return {
    ...ROOT,
    title: '提交图',
    children: [
      navRow(),
      headRow(),
      { type: 'text', text: { $: 'data.graphScopeLabel' }, tone: 'muted' },
      ...statusLines(),
      {
        type: 'actions',
        items: [
          btn('刷新', 'git.refresh'),
          btn('加载更多', 'graph.more'),
          btn('切换范围', 'graph.scope'),
        ],
      },
      { type: 'stack', children: { $: 'data.rows' } },
      { type: 'divider' },
      { type: 'text', text: '查看提交详情', style: { weight: 'semibold' } },
      {
        type: 'select',
        label: '选择提交',
        bind: 'data.commitPick',
        options: commitOptions(),
        placeholder: '选择一个提交',
        onChange: 'sel.commit',
      },
      {
        type: 'actions',
        items: [
          btn('查看详情', 'commit.open', { hash: { $: 'data.commitPick' } }),
          btn('复制哈希', 'commit.copy', { hash: { $: 'data.commitPick' } }),
        ],
      },
      ...detail,
    ],
  }
}

// ── 面板三：分支与操作 ────────────────────────────────────────────────
export function opsView(scope, caps) {
  return {
    ...ROOT,
    title: '分支与操作',
    children: [
      navRow(),
      headRow(),
      ...statusLines(),
      section('分支', [
        { type: 'select', label: '选择分支', bind: 'data.branchPick', options: branchOptions(), placeholder: '选择分支', onChange: 'sel.branch' },
        {
          type: 'actions',
          items: [
            btn('切换分支', 'branch.switch', { name: { $: 'data.branchPick' } }),
            btn('合并所选', 'branch.merge', { name: { $: 'data.branchPick' } }),
            btn('变基到所选', 'branch.rebase', { name: { $: 'data.branchPick' } }),
          ],
        },
        { type: 'textField', label: '新建分支名', bind: 'data.newBranch', placeholder: 'feature/…' },
        { type: 'actions', items: [btn('新建并切换', 'branch.create', { name: { $: 'data.newBranch' } })] },
        { type: 'text', text: '删除上拉框所选的分支（未合并时会拒绝，保护你的工作）：', style: { size: 'caption' }, tone: 'muted' },
        { type: 'confirm', id: 'danger.delete-branch', confirmLabel: '删除分支', cancelLabel: '取消' },
      ], true),
      section('提交操作', [
        { type: 'textField', label: '提交哈希（留空用提交图所选）', bind: 'data.hashInput', placeholder: 'abc1234' },
        {
          type: 'actions',
          items: [
            btn('挑取', 'commit.cherry', { hash: { $: 'data.hashInput' } }),
            btn('还原', 'commit.revert', { hash: { $: 'data.hashInput' } }),
            btn('查看差异', 'commit.diff', { hash: { $: 'data.hashInput' } }),
          ],
        },
      ]),
      section('储藏', [
        {
          type: 'actions',
          items: [
            btn('储藏当前改动', 'stash.push'),
            btn('恢复最新储藏', 'stash.pop'),
          ],
        },
        { type: 'text', text: '清空所有储藏（不可恢复）：', style: { size: 'caption' }, tone: 'muted' },
        { type: 'confirm', id: 'danger.stash-clear', confirmLabel: '清空储藏', cancelLabel: '取消' },
        { type: 'list', items: { $: 'data.stashItems' } },
        { type: 'text', text: '点按储藏条目即可恢复它。', style: { size: 'caption' }, tone: 'muted' },
      ]),
      section('标签', [
        { type: 'textField', label: '标签名', bind: 'data.tagName', placeholder: 'v1.0.0' },
        { type: 'actions', items: [btn('在当前提交打标签', 'tag.create', { name: { $: 'data.tagName' } })] },
        { type: 'list', items: { $: 'data.tagItems' } },
        { type: 'text', text: '点按标签可删除它。', style: { size: 'caption' }, tone: 'muted' },
      ]),
      section('远程', [
        { type: 'keyValue', items: { $: 'data.remoteRows' } },
        { type: 'actions', items: [btn('抓取所有远程', 'remote.fetch')] },
      ]),
      section('危险操作', [
        { type: 'text', text: '丢弃所有未暂存的改动（不含未跟踪文件），不可恢复。', tone: 'muted' },
        { type: 'confirm', id: 'danger.discard-all', confirmLabel: '丢弃改动', cancelLabel: '取消' },
        { type: 'text', text: '硬重置到最新提交，丢弃全部改动（含暂存区），不可恢复。', tone: 'muted' },
        { type: 'confirm', id: 'danger.reset-hard', confirmLabel: '硬重置', cancelLabel: '取消' },
      ]),
    ],
  }
}

// ── 面板四：差异 ──────────────────────────────────────────────────────
export function diffView(scope, caps) {
  const s = ui(scope)
  const kind = s.diff?.kind ?? 'none'
  const fileOps = kind === 'file'
    ? [
        {
          type: 'actions',
          items: [
            btn('暂存此文件', 'file.stage', { path: { $: 'data.diffPath' } }),
            btn('取消暂存', 'file.unstage', { path: { $: 'data.diffPath' } }),
            btn('文件历史', 'file.history', { path: { $: 'data.diffPath' } }),
          ],
        },
        { type: 'text', text: '丢弃这个文件的改动（不可恢复）：', style: { size: 'caption' }, tone: 'muted' },
        { type: 'confirm', id: 'danger.discard-file', confirmLabel: '丢弃文件改动', cancelLabel: '取消' },
      ]
    : kind === 'history'
      ? [
          {
            type: 'actions',
            items: [btn('回到差异', 'file.open', { path: { $: 'data.diffPath' }, staged: false })],
          },
        ]
      : kind === 'commit'
      ? [
          {
            type: 'actions',
            items: [
              btn('挑取此提交', 'commit.cherry', { hash: { $: 'data.diffHash' } }),
              btn('还原此提交', 'commit.revert', { hash: { $: 'data.diffHash' } }),
              btn('复制哈希', 'commit.copy', { hash: { $: 'data.diffHash' } }),
            ],
          },
        ]
      : []
  return {
    ...ROOT,
    title: '差异',
    children: [
      navRow(),
      { type: 'text', text: { $: 'data.diffLabel' }, style: { weight: 'semibold' } },
      ...statusLines(),
      ...fileOps,
      { type: 'divider' },
      { type: 'stack', children: { $: 'data.diffChunks' } },
    ],
  }
}
