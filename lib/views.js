// 四个面板的视图树：首页 / 分支操作 / Changes / 差异。
// 首页自上而下：当前分支（点按进分支操作）→ Changes 入口 → 提交图。
// 注意（与 App 解析器一致）：badge / codeBlock / 下拉选项 不能用绑定，
// 所以分支下拉选项在视图里现场生成，diff 用数据驱动的分段文本渲染。
import { store, ui, repoFor } from './state.js'
import { isRepo, branches } from './git.js'
import { L } from './i18n.js'

// 根容器：外框（PluginFrame）本身就是卡片，这里不再叠一层卡片和内边距——
// 省下的 24dp 直接决定「图 + 文」两列能不能并排（App 要求每列 ≥ 136dp × 字号倍率）。
const ROOT = { v: 2, type: 'stack', accent: 'app', style: { card: 'plain', gap: 'S' } }

const btn = (label, id, args) => ({
  label,
  action: args ? { id, args } : id,
})

export const HOME_NOTICE_REPO_URL = 'https://github.com/JalenChung/dsh-go-git-panel'
export const HOME_NOTICE_TEXT_ZH = '我GGM本是万亿总裁却被奸人所害《重生之我在dsh-go写插件》 请上github给我点颗⭐待重回巅峰！我必重谢之！\n\n当然！若使用过程中遇到任何问题，也欢迎给我提issues😆'
const HOME_NOTICE_TEXT_EN = 'I, GGM, was once a trillion-dollar CEO, but was harmed by villains. This is the story of my rebirth: “Reborn to Write Plugins for dsh-go”. Please give our repo a ⭐ on GitHub before I return to the top! I will reward you generously!\n\nOf course! If you run into any problems while using the plugin, feel free to open an issue 😆'
export const HOME_NOTICE_DISMISS_LABEL_ZH = '明白了（不再提示）'

// 首页作者提示：首次打开就能看到，关闭设置跨会话、跨重启生效。
// 提示文字在上方，仓库地址作为独立链接放在下面。
function homeNotice() {
  if (store.homeNoticeDismissed) return []
  return [
    { type: 'callout', text: L(HOME_NOTICE_TEXT_ZH, HOME_NOTICE_TEXT_EN) },
    {
      type: 'list',
      items: [{
        title: HOME_NOTICE_REPO_URL,
        icon: 'link',
        trailing: L('给GGM颗⭐', 'Give GGM a ⭐'),
        action: 'notice.open-repo',
      }],
    },
    {
      type: 'actions',
      items: [btn(L(HOME_NOTICE_DISMISS_LABEL_ZH, 'Got it (hide)'), 'notice.dismiss')],
    },
  ]
}

// 错误 / 操作提示：没内容时不渲染，免得空行把标题顶出一截空隙。
function statusLines(scope) {
  const s = ui(scope)
  const out = []
  // 操作错误由动作返回的原生 toast 显示，不在页面顶部重复展示。
  if (s.note) out.push({ type: 'text', text: { $: 'data.noteText' }, style: { size: 'caption', maxLines: 2 } })
  return out
}

// 紧凑的左右两列：原生图标分别标注分支与提交人，不作为按钮。
function branchIdentityHeader() {
  return {
    type: 'row',
    style: { gap: 'S', align: 'center', columns: [1, 1] },
    children: [
      { type: 'list', items: [{ title: { $: 'data.branch' }, icon: 'fork', tone: 'info' }] },
      { type: 'list', items: [{ title: { $: 'data.branchAuthor' }, icon: 'user', tone: 'muted' }] },
    ],
  }
}

const NONE = '__none__'

function branchOptions(scope) {
  const p = repoFor(scope)
  if (!isRepo(p)) return [{ label: L('（先在首页选择仓库）', '(select a repo on Home first)'), value: NONE }]
  const b = branches(p)
  const opts = [...b.local, ...b.remote].map((n) => ({ label: n, value: n }))
  return opts.length ? opts.slice(0, 24) : [{ label: L('（没有分支）', '(no branches)'), value: NONE }]
}

function section(label, children, expanded = false) {
  return { type: 'collapsible', label, expanded, children }
}

// 提交身份内容：本仓库 / 全局分开显示，点「修改身份」展开编辑（首页底部）。
function identityBody(scope) {
  return [
    { type: 'text', text: { $: 'data.identityLocalText' }, spans: { $: 'data.identityLocalSpans' } },
    { type: 'text', text: { $: 'data.identityGlobalText' }, spans: { $: 'data.identityGlobalSpans' } },
    // 编辑区默认收起：点「修改身份」才出现输入框和开关，保存后收回。
    ...(ui(scope).editIdentity
      ? [
          { type: 'textField', label: L('姓名', 'Name'), bind: 'data.cfgName', placeholder: L('提交记录里的作者名', 'Author name in commits') },
          { type: 'textField', label: L('邮箱', 'Email'), bind: 'data.cfgEmail', placeholder: 'you@example.com' },
          { type: 'toggle', label: L('写入全局配置（所有仓库生效）', 'Write to global config (all repos)'), bind: 'data.cfgGlobal' },
          {
            type: 'actions',
            items: [btn(L('保存提交身份', 'Save identity'), 'cfg.save', { name: { $: 'data.cfgName' }, email: { $: 'data.cfgEmail' }, global: { $: 'data.cfgGlobal' } })],
          },
        ]
      : [{ type: 'actions', items: [btn(L('修改身份', 'Edit identity'), 'identity.edit')] }]),
  ]
}

// 仓库：地址直接显示在「仓库」页签里，点「修改」展开输入框保存。
function repoSection(scope) {
  const editLocal = ui(scope).editLocalRepo === true
  const editRemote = ui(scope).editRemoteRepo === true
  return {
    type: 'stack',
    children: [
    { type: 'text', text: L('本地仓库', 'Local repository'), style: { weight: 'semibold' } },
    { type: 'text', text: { $: 'data.repoPath' }, tone: 'muted' },
    ...(editLocal
      ? [
          { type: 'textField', label: L('仓库路径', 'Repository path'), bind: 'data.pathInput', placeholder: '/sdcard/projects/…' },
          { type: 'actions', items: [btn(L('保存地址', 'Save'), 'repo.use', { path: { $: 'data.pathInput' } })] },
        ]
      : [{ type: 'actions', items: [btn(L('修改', 'Edit'), 'repo.edit-local')] }]),
    { type: 'text', text: L('远端仓库', 'Remote repository'), style: { weight: 'semibold' } },
    { type: 'text', text: { $: 'data.remoteUrl' }, tone: 'muted' },
    ...(editRemote
      ? [
          { type: 'textField', label: L('远端地址', 'Remote URL'), bind: 'data.remoteInput', placeholder: L('https://… 或 ssh://… 或 git@host:…', 'https://… or ssh://… or git@host:…') },
          { type: 'actions', items: [btn(L('保存地址', 'Save'), 'repo.save-remote', { url: { $: 'data.remoteInput' } })] },
        ]
      : [{ type: 'actions', items: [btn(L('修改', 'Edit'), 'repo.edit-remote')] }]),
    ],
  }
}

// 首页底部：初始化 Git（只 init，不暂存/提交）。
function initSection() {
  return section(L('初始化 Git', 'Initialize Git'), [
    {
      type: 'text',
      text: L(
        '在已有目录里执行 git init；只创建 .git，不会自动暂存、提交或生成 .gitignore。',
        'Runs git init in an existing directory. Creates .git only; nothing is staged, committed, or added to .gitignore.',
      ),
      tone: 'muted',
    },
    { type: 'textField', label: L('目录', 'Directory'), bind: 'data.initPathInput', placeholder: '/sdcard/projects/…' },
    { type: 'textField', label: L('初始分支', 'Initial branch'), bind: 'data.initBranchInput', placeholder: 'main' },
    {
      type: 'actions',
      items: [btn(L('初始化 Git 仓库', 'Initialize Git repo'), 'init.do', {
        path: { $: 'data.initPathInput' },
        branch: { $: 'data.initBranchInput' },
      })],
    },
  ])
}

// 首页底部：SSH 密钥。先展示找到的已有密钥，再提供生成/测试入口。
function sshSection(scope) {
  const s = ui(scope)
  const children = []

  if (s.sshShowMissing) {
    children.push({ type: 'callout', tone: 'warn', text: { $: 'data.sshMissingText' } })
    children.push({ type: 'text', text: { $: 'data.sshInstallCommand' }, style: { size: 'mono', maxLines: 2 } })
    children.push({
      type: 'actions',
      items: [btn(L('复制安装命令', 'Copy install command'), 'ssh.copy-install')],
    })
  }

  children.push({ type: 'text', text: { $: 'data.sshKeysSummary' }, tone: 'muted' })
  if (s.sshHasPair) children.push({ type: 'list', items: { $: 'data.sshKeyItems' } })
  if (s.sshHasUnpaired) children.push({ type: 'callout', tone: 'warn', text: { $: 'data.sshUnpairedText' } })

  if (s.sshHasActive) {
    children.push({ type: 'text', text: { $: 'data.sshActiveName' }, style: { weight: 'semibold' } })
    children.push({ type: 'text', text: { $: 'data.sshFingerprintText' }, style: { size: 'caption' }, tone: 'muted' })
    children.push({
      type: 'list',
      items: [{
        title: { $: 'data.sshPublicKeyPreview' },
        icon: 'copy',
        trailing: L('复制', 'Copy'),
        action: 'ssh.copy-public',
      }],
    })
    if (s.sshShowAdd) {
      children.push({
        type: 'actions',
        items: [btn(L('打开平台密钥页', 'Open key page'), 'ssh.open-add', { url: { $: 'data.sshAddUrl' } })],
      })
    }
  }

  if (s.sshShowGenerate) {
    children.push({
      type: 'text',
      text: L(
        '没有发现已有密钥。会生成一把 Ed25519 密钥，不设口令。',
        'No existing key was found. A passphrase-less Ed25519 key will be generated.',
      ),
      tone: 'muted',
    })
    children.push({
      type: 'actions',
      items: [btn(L('生成 SSH 密钥', 'Generate SSH key'), 'ssh.generate')],
    })
  }

  if (s.sshCanConvert) {
    children.push({ type: 'divider' })
    children.push({ type: 'text', text: { $: 'data.sshConvertText' }, tone: 'muted' })
    children.push({
      type: 'confirm',
      id: 'ssh.convert-remote',
      confirmLabel: L('改用 SSH 地址', 'Use SSH URL'),
      cancelLabel: L('取消', 'Cancel'),
    })
  } else if (s.sshRemoteIsSsh) {
    children.push({
      type: 'text',
      text: L('当前远端已经使用 SSH 地址。', 'The current remote already uses an SSH URL.'),
      tone: 'muted',
    })
  }

  if (s.sshShowTest) {
    children.push({ type: 'divider' })
    children.push({ type: 'text', text: L('测试连接', 'Test connection'), style: { weight: 'semibold' } })
    children.push({ type: 'textField', label: L('SSH 主机', 'SSH host'), bind: 'data.sshHostInput', placeholder: 'github.com' })
    children.push({ type: 'textField', label: L('SSH 用户', 'SSH user'), bind: 'data.sshUserInput', placeholder: 'git' })
    children.push({
      type: 'actions',
      items: [btn(L('测试 SSH', 'Test SSH'), 'ssh.test', {
        host: { $: 'data.sshHostInput' },
        user: { $: 'data.sshUserInput' },
      })],
    })
    children.push({
      type: 'text',
      text: L(
        '首次连接会记录主机指纹并显示在下面，之后指纹变化会拒绝连接。',
        'The first connection records and shows the host fingerprint; later changes are refused.',
      ),
      style: { size: 'caption' },
      tone: 'muted',
    })
    if (s.sshHasFingerprint) {
      children.push({ type: 'text', text: { $: 'data.sshLastFingerprintText' }, style: { size: 'caption' } })
    }
  }

  children.push({
    type: 'actions',
    items: [btn(L('重新扫描', 'Rescan'), 'ssh.rescan')],
  })

  return section(L('SSH 密钥', 'SSH key'), children)
}

// 首页底部：HTTPS Token。没有 token 输入框，只显示星号；保存靠剪贴板斜杠命令。
function tokenSection(scope) {
  const s = ui(scope)
  const children = [
    {
      type: 'text',
      text: L(
        '只用于 HTTPS 远端。Token 不会出现在面板输入框里，界面只显示 ********。',
        'For HTTPS remotes only. There is no token input here; the UI only shows ********.',
      ),
      tone: 'muted',
    },
    { type: 'text', text: { $: 'data.tokenTargetText' }, style: { weight: 'semibold' } },
    { type: 'textField', label: L('Token 主机', 'Token host'), bind: 'data.tokenHostInput', placeholder: 'github.com' },
    { type: 'textField', label: L('Token 用户名', 'Token user'), bind: 'data.tokenUserInput', placeholder: L('GitHub / GitLab 用户名', 'GitHub / GitLab username') },
    {
      type: 'actions',
      items: [btn(L('设为 Token 目标', 'Set token target'), 'token.set-target', {
        host: { $: 'data.tokenHostInput' },
        user: { $: 'data.tokenUserInput' },
      })],
    },
    {
      type: 'callout',
      tone: 'info',
      text: L(
        '把 Token 复制到剪贴板后，在对话输入框发送 /git-token。插件只从剪贴板读取，不会把 Token 发成消息。',
        'Copy the token, then send /git-token in the chat composer. The plugin reads the clipboard and never sends the token as a message.',
      ),
    },
    {
      type: 'text',
      text: L(
        '星号只是显示；Token 以本机 600 权限保存，供本插件的 Git 命令自动认证，不改 ~/.gitconfig。',
        'The asterisks are display only; the token is stored with 0600 permissions for this plugin\'s Git commands, without changing ~/.gitconfig.',
      ),
      style: { size: 'caption' },
      tone: 'muted',
    },
  ]

  if (s.tokenShowSaved) {
    children.push({ type: 'text', text: L('已保存的 Token', 'Saved tokens'), style: { weight: 'semibold' } })
    children.push({ type: 'list', items: { $: 'data.tokenSavedItems' } })
    if (s.tokenShowMore) children.push({ type: 'text', text: { $: 'data.tokenMoreText' }, style: { size: 'caption' }, tone: 'muted' })
  }
  if (s.tokenCanTest) {
    children.push({
      type: 'actions',
      items: [btn(L('测试当前远端', 'Test current remote'), 'token.test')],
    })
  }
  if (s.tokenShowDelete) {
    children.push({
      type: 'confirm',
      id: 'token.delete',
      confirmLabel: L('删除这个 Token', 'Delete token'),
      cancelLabel: L('取消', 'Cancel'),
    })
  }

  return section(L('HTTPS Token', 'HTTPS token'), children)
}

// 标签：创建标签与查看现有标签（Changes 页底部）。
function tagsSection() {
  return section(L('标签', 'Tags'), [
    { type: 'textField', label: L('标签名', 'Tag name'), bind: 'data.tagName', placeholder: 'v1.0.0' },
    { type: 'actions', items: [btn(L('在当前提交打标签', 'Tag current commit'), 'tag.create', { name: { $: 'data.tagName' } })] },
    { type: 'list', items: { $: 'data.tagItems' } },
  ])
}

// 储藏：暂存改动、恢复、清空（Changes 页底部）。
function stashSection() {
  return section(L('储藏', 'Stash'), [
    {
      type: 'actions',
      items: [
        btn(L('储藏当前改动', 'Stash changes'), 'stash.push'),
        btn(L('恢复最新储藏', 'Pop latest stash'), 'stash.pop'),
      ],
    },
    { type: 'text', text: L('清空所有储藏（不可恢复）：', 'Clear all stashes (cannot be undone):'), style: { size: 'caption' }, tone: 'muted' },
    { type: 'confirm', id: 'danger.stash-clear', confirmLabel: L('清空储藏', 'Clear stash'), cancelLabel: L('取消', 'Cancel') },
    { type: 'list', items: { $: 'data.stashItems' } },
    { type: 'text', text: L('点按储藏条目即可恢复它。', 'Tap a stash entry to restore it.'), style: { size: 'caption' }, tone: 'muted' },
  ])
}

// 历史冲突处理：本地和远端历史不相关时给用户选择，不再只报错。
function histSection(scope) {
  return section(L('历史冲突处理', 'History conflict'), [
    {
      type: 'text',
      text: L(
        '只有拉取报 refusing to merge unrelated histories（本地和远端是两套历史，常见于远端仓库后来新建）才用这里，改文件解决不了；普通的合并冲突请直接改文件。按需要选一种：',
        'Use this only when pull reports "refusing to merge unrelated histories" (local and remote have separate histories, e.g. the remote was created later). Editing files cannot fix that; ordinary merge conflicts are resolved by editing files. Pick one:',
      ),
      tone: 'muted',
    },
    { type: 'actions', items: [btn(L('合并两边历史', 'Merge both histories'), 'hist.merge')] },
    { type: 'text', text: L('两边的提交都保留、合到一起；同一处改动会有冲突，解决后提交。', 'Keeps commits from both sides and merges them; overlapping edits become conflicts to resolve.'), style: { size: 'caption' }, tone: 'muted' },
    { type: 'text', text: L('用远端覆盖本地：当前提交先自动备份到 backup/local-日期 分支再重置。注意：未提交的改动会丢，先用储藏保存。', 'Use remote to overwrite local: current commit is backed up to a backup/local-date branch first. Uncommitted changes will be lost — stash them first.'), tone: 'muted' },
    { type: 'confirm', id: 'hist.use-remote', confirmLabel: L('用远端覆盖本地', 'Use remote'), cancelLabel: L('取消', 'Cancel') },
    { type: 'text', text: L('用本地覆盖远端：强制推送，远端的提交会被顶掉；仓库是团队共用时慎用。', 'Use local to overwrite remote: force push, remote commits are replaced. Avoid on shared repositories.'), tone: 'muted' },
    { type: 'confirm', id: 'hist.use-local', confirmLabel: L('覆盖远端', 'Overwrite remote'), cancelLabel: L('取消', 'Cancel') },
  ], ui(scope).unrelatedHistories === true)
}

// ── 面板一：首页（当前分支 → Changes 入口 → 提交图） ───────────────────
export function homeView(scope, caps) {
  const configured = isRepo(repoFor(scope))
  if (!configured) {
    // 还没绑仓库：保留选择 / 克隆入口；其他设置到分支操作里管理。
    return {
      ...ROOT,
      title: 'Git Panel',
      children: [
        ...homeNotice(),
        { type: 'text', text: L('选择 Git 仓库', 'Select a Git repository'), style: { size: 'title', weight: 'bold' } },
        { type: 'text', text: L('点按识别到的仓库目录，或输入路径 / 克隆远程仓库。', 'Tap a detected repository, enter a path, or clone a remote.'), tone: 'muted' },
        ...statusLines(scope),
        { type: 'list', items: { $: 'data.candidates' } },
        { type: 'text', text: L('输入仓库路径', 'Enter repository path'), style: { weight: 'semibold' } },
        { type: 'textField', label: L('仓库路径', 'Repository path'), bind: 'data.pathInput', placeholder: '/sdcard/projects/…' },
        { type: 'actions', items: [btn(L('打开仓库', 'Open repository'), 'repo.use', { path: { $: 'data.pathInput' } })] },
        { type: 'text', text: L('克隆远程仓库', 'Clone remote repository'), style: { weight: 'semibold' } },
        { type: 'textField', label: L('仓库地址', 'Repository URL'), bind: 'data.cloneUrl', placeholder: 'https://…' },
        { type: 'textField', label: L('目标目录（可选）', 'Target directory (optional)'), bind: 'data.cloneDir', placeholder: L('默认取地址末段', 'Defaults to the last URL segment') },
        { type: 'actions', items: [btn(L('克隆', 'Clone'), 'repo.clone', { url: { $: 'data.cloneUrl' }, dir: { $: 'data.cloneDir' } })] },
        {
          type: 'actions',
          items: [btn(L('打开仓库设置', 'Open repo settings'), 'nav.open', { to: 'branches' })],
        },
        {
          type: 'text',
          text: L('初始化 Git、提交身份和 SSH / Token 设置，都在仓库设置里。', 'Initialize Git and manage identity, SSH and tokens in repo settings.'),
          style: { size: 'caption' },
          tone: 'muted',
        },
      ],
    }
  }
  return {
    ...ROOT,
    title: 'Git Panel',
    children: [
      ...homeNotice(),
      { type: 'text', text: { $: 'data.repoPath' }, style: { size: 'caption' }, tone: 'muted' },
      ...statusLines(scope),
      // 1.1 当前分支（点按进入分支操作页）+ 1.2 Changes 入口
      {
        type: 'list',
        items: [
          {
            title: { $: 'data.branch' },
            subtitle: { $: 'data.branchAuthor' },
            trailing: L('仓库设置', 'Repo settings'),
            icon: 'fork',
            action: { id: 'nav.open', args: { to: 'branches' } },
          },
          {
            title: 'Changes',
            subtitle: { $: 'data.changeSummary' },
            trailing: L('打开', 'Open'),
            icon: 'diff',
            tone: { $: 'data.changeTone' },
            action: { id: 'nav.open', args: { to: 'changes' } },
          },
        ],
      },
      { type: 'divider' },
      { type: 'text', text: { $: 'data.syncText' }, style: { size: 'caption' }, tone: 'muted' },
      // 1.3 提交图：只保留底部“加载更多”按钮。
      { type: 'text', text: L('提交图', 'Commit graph'), style: { weight: 'semibold' } },
      { type: 'text', text: { $: 'data.graphCount' }, style: { size: 'caption' }, tone: 'muted' },
      { type: 'stack', style: { gap: 'S' }, children: { $: 'data.blocks' } },
      // 数据驱动绑定：冷启动首次数据到达后也会出现按钮。
      { type: 'actions', items: { $: 'data.graphMoreItems' } },
      { type: 'text', text: { $: 'data.graphCaption' }, style: { size: 'caption' }, tone: 'muted' },
    ],
  }
}

// ── 面板二：仓库设置 ──────────────────────────────────────────────────
// 顶部原生 tabs 切换分支、仓库、身份/链接，手机小屏最多三个页签。
export function branchesView(scope, caps) {
  return {
    ...ROOT,
    title: L('仓库设置', 'Repo settings'),
    children: [
      branchIdentityHeader(),
      ...statusLines(scope),
      {
        type: 'tabs',
        expanded: true,
        items: [
          {
            label: L('分支', 'Branches'),
            children: [
              { type: 'select', label: L('选择分支', 'Select branch'), bind: 'data.branchPick', options: branchOptions(scope), placeholder: L('选择分支', 'Select branch'), onChange: 'sel.branch' },
              {
                type: 'actions',
                items: [
                  btn(L('切换分支', 'Switch'), 'branch.switch', { name: { $: 'data.branchPick' } }),
                  btn(L('合并所选', 'Merge selected'), 'branch.merge', { name: { $: 'data.branchPick' } }),
                  btn(L('变基到所选', 'Rebase onto'), 'branch.rebase', { name: { $: 'data.branchPick' } }),
                ],
              },
              { type: 'textField', label: L('新建分支名', 'New branch name'), bind: 'data.newBranch', placeholder: 'feature/…' },
              { type: 'actions', items: [btn(L('新建并切换', 'Create & switch'), 'branch.create', { name: { $: 'data.newBranch' } })] },
              { type: 'text', text: L('删除上拉框所选的分支（未合并时会拒绝，保护你的工作）：', 'Delete the selected branch (refused if unmerged, to protect your work):'), style: { size: 'caption' }, tone: 'muted' },
              { type: 'confirm', id: 'danger.delete-branch', confirmLabel: L('删除分支', 'Delete branch'), cancelLabel: L('取消', 'Cancel') },
            ],
          },
          {
            label: L('仓库', 'Repository'),
            children: [repoSection(scope), initSection()],
          },
          {
            label: L('身份/链接', 'Identity/Links'),
            children: [
              { type: 'text', text: L('提交身份', 'Commit identity'), style: { weight: 'semibold' } },
              ...identityBody(scope),
              { type: 'divider' },
              sshSection(scope),
              tokenSection(scope),
            ],
          },
        ],
      },
    ],
  }
}

// ── 面板三：Changes（顶部 tabs：改动 / 暂存 / 更多，最多三个） ──────────
export function changesView(scope, caps) {
  return {
    ...ROOT,
    title: 'Changes',
    children: [
      ...statusLines(scope),
      // 历史不相关：明确告诉用户这不靠改文件解决，去「更多」选方案
      ...(ui(scope).unrelatedHistories
        ? [{
            type: 'callout',
            tone: 'warn',
            text: L(
              '本地和远端的历史不相关（不是文件冲突）：改文件解决不了，请切换到「更多」选择合并或覆盖。',
              'Local and remote histories are unrelated (not a file conflict): editing files cannot fix this. Switch to "More" and choose merge or overwrite.',
            ),
          }]
        : []),
      // 有冲突时的红色警示条（数据驱动文字，冲突解决后自动消失）
      ...(ui(scope).conflictHint ? [{ type: 'callout', tone: 'bad', text: { $: 'data.conflictText' } }] : []),
      // 公共工具条：切换页签后仍可刷新、拉取和推送。
      { type: 'text', text: { $: 'data.quickText' }, spans: { $: 'data.quickSpans' }, style: { weight: 'semibold' } },
      { type: 'text', text: { $: 'data.syncText' }, style: { size: 'caption' }, tone: 'muted' },
      { type: 'actions', items: [btn(L('刷新', 'Refresh'), 'git.refresh'), btn(L('推送', 'Push'), 'git.push')] },
      { type: 'actions', items: [btn(L('拉取', 'Pull'), 'git.pull'), btn(L('同步', 'Sync'), 'git.sync')] },
      // 使用 App 原生 tabs，不模拟额外页面，不增加插件面板数量。
      {
        type: 'tabs',
        expanded: true,
        items: [
          {
            label: 'Changes',
            children: [
              { type: 'text', text: { $: 'data.changeTitle' }, style: { weight: 'semibold' } },
              { type: 'options', id: 'file.pick', multi: true, options: { $: 'data.changeRows' }, selected: { $: 'data.changePicks' } },
              ...(ui(scope).moreText?.changes ? [{ type: 'text', text: { $: 'data.changeMore' }, style: { size: 'caption' }, tone: 'muted' }] : []),
              {
                type: 'actions',
                items: [
                  btn(L('暂存所选', 'Stage selected'), 'file.stage-picked', { files: { $: 'data.changePicks' } }),
                  btn(L('看差异', 'View diff'), 'file.open-picked', { files: { $: 'data.changePicks' } }),
                ],
              },
            ],
          },
          {
            label: 'Staged',
            children: [
              { type: 'text', text: { $: 'data.stagedTitle' }, style: { weight: 'semibold' } },
              { type: 'options', id: 'file.pick-staged', multi: true, options: { $: 'data.stagedRows' }, selected: { $: 'data.stagedPicks' } },
              ...(ui(scope).moreText?.staged ? [{ type: 'text', text: { $: 'data.stagedMore' }, style: { size: 'caption' }, tone: 'muted' }] : []),
              {
                type: 'actions',
                items: [
                  btn(L('取消暂存所选', 'Unstage selected'), 'file.unstage-picked', { files: { $: 'data.stagedPicks' } }),
                  btn(L('看差异', 'View diff'), 'file.open-picked', { files: { $: 'data.stagedPicks' }, staged: true }),
                ],
              },
              {
                type: 'textField',
                label: L('提交信息', 'Commit message'),
                bind: 'data.commitMsg',
                placeholder: L('这次改动做了什么？', 'What changed?'),
                multiline: true,
                maxLines: 4,
                maxLength: 2000,
              },
              {
                type: 'actions',
                items: [btn(L('提交', 'Commit'), 'commit.do', { msg: { $: 'data.commitMsg' } })],
              },
            ],
          },
          {
            label: L('更多', 'More'),
            children: [
              section(L('冲突处理', 'Conflict handling'), [
                { type: 'text', text: L('文件冲突', 'File conflicts'), style: { weight: 'semibold' } },
                ...(ui(scope).conflictHint ? [] : [{ type: 'callout', tone: 'info', text: L('当前没有文件冲突。', 'No file conflicts.') }]),
                { type: 'list', items: { $: 'data.conflictItems' } },
                ...(ui(scope).conflictMore ? [{ type: 'text', text: { $: 'data.conflictMore' }, style: { size: 'caption' }, tone: 'muted' }] : []),
                {
                  type: 'text',
                  text: L('点按文件查看差异，修改内容后在 Changes 中暂存，再提交。', 'Tap a file to view its diff. After editing it, stage it in Changes and commit.'),
                  style: { size: 'caption' },
                  tone: 'muted',
                },
                // 历史冲突仍只在不相关历史错误后出现，避免占用正常界面。
                ...(ui(scope).unrelatedHistories
                  ? [histSection(scope)]
                  : [{ type: 'callout', tone: 'info', text: L('当前没有历史冲突。', 'No history conflicts.') }]),
              ], ui(scope).conflictHint || ui(scope).unrelatedHistories),
              stashSection(),
              tagsSection(),
            ],
          },
        ],
      },
    ],
  }
}

// ── 面板四：差异 ──────────────────────────────────────────────────────
// 提交差异 = 这个提交所有文件的差异；文件差异可暂存、取消暂存、丢弃、看历史。
export function diffView(scope, caps) {
  const s = ui(scope)
  const kind = s.diff?.kind ?? 'none'
  const fileOps = kind === 'file'
    ? [
        {
          type: 'actions',
          items: [
            btn(L('暂存此文件', 'Stage file'), 'file.stage', { path: { $: 'data.diffPath' } }),
            btn(L('取消暂存', 'Unstage'), 'file.unstage', { path: { $: 'data.diffPath' } }),
            btn(L('文件历史', 'File history'), 'file.history', { path: { $: 'data.diffPath' } }),
          ],
        },
        { type: 'text', text: L('丢弃这个文件的改动（不可恢复）：', 'Discard changes to this file (cannot be undone):'), style: { size: 'caption' }, tone: 'muted' },
        { type: 'confirm', id: 'danger.discard-file', confirmLabel: L('丢弃文件改动', 'Discard changes'), cancelLabel: L('取消', 'Cancel') },
      ]
    : kind === 'history'
      ? [
          {
            type: 'actions',
            items: [btn(L('回到差异', 'Back to diff'), 'file.open', { path: { $: 'data.diffPath' }, staged: false })],
          },
        ]
      : kind === 'commit'
      ? [
          {
            type: 'actions',
            items: [
              btn(L('挑取此提交', 'Cherry-pick'), 'commit.cherry', { hash: { $: 'data.diffHash' } }),
              btn(L('还原此提交', 'Revert'), 'commit.revert', { hash: { $: 'data.diffHash' } }),
              btn(L('复制哈希', 'Copy hash'), 'commit.copy', { hash: { $: 'data.diffHash' } }),
            ],
          },
          { type: 'text', text: L('把当前分支重置到此提交（改动保留为未暂存）：', 'Reset current branch to this commit (changes kept unstaged):'), style: { size: 'caption' }, tone: 'muted' },
          { type: 'confirm', id: 'danger.reset-commit', confirmLabel: L('重置到此提交', 'Reset to commit'), cancelLabel: L('取消', 'Cancel') },
        ]
      : []
  return {
    ...ROOT,
    title: L('差异', 'Diff'),
    children: [
      { type: 'text', text: { $: 'data.diffLabel' }, style: { weight: 'semibold' } },
      ...statusLines(scope),
      ...fileOps,
      { type: 'stack', children: { $: 'data.diffInfo' } },
      { type: 'divider' },
      { type: 'stack', children: { $: 'data.diffChunks' } },
    ],
  }
}
