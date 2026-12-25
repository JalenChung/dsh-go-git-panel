// 插件状态：仓库绑定 + 每个会话的界面状态（选中的提交、差异对象、错误等）。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const stateDir = path.join(os.homedir(), '.dsh', 'dsh-go')
const stateFile = path.join(stateDir, 'git-panel.json')

export const store = {
  repoPath: null,
  sshKeyPath: null,
  homeNoticeDismissed: false,
  scope: new Map(),
}

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    if (typeof raw.repoPath === 'string' && raw.repoPath !== '') store.repoPath = raw.repoPath
    if (typeof raw.sshKeyPath === 'string' && raw.sshKeyPath !== '') store.sshKeyPath = raw.sshKeyPath
    store.homeNoticeDismissed = raw.homeNoticeDismissed === true
  } catch { /* 第一次运行没有状态文件 */ }
}

export function save() {
  try {
    fs.mkdirSync(stateDir, { recursive: true })
    fs.writeFileSync(stateFile, JSON.stringify({
      repoPath: store.repoPath,
      sshKeyPath: store.sshKeyPath,
      homeNoticeDismissed: store.homeNoticeDismissed,
    }, null, 2))
    return true
  } catch {
    // 状态写不进去不影响仓库操作；需要持久化设置的调用方据此提示重试。
    return false
  }
}

load()

export function scopeKey(scope) {
  return String(scope?.sessionId || 'default')
}

// 每个会话一份界面状态。
export function ui(scope) {
  const key = scopeKey(scope)
  let s = store.scope.get(key)
  if (!s) {
    s = {
      selectedCommit: null, // 提交图里选中的提交（短哈希）
      pickedBranch: null,   // 下拉框选中的分支（onChange 镜像，确认类操作用）
      diff: null,           // { kind: 'file'|'commit'|'history', path?, staged?, hash? }
      conflictMore: '',     // 「更多」里冲突文件列表的截断提示
      picks: [],            // Changes 页复选框勾选的文件路径（多选暂存）
      picksStaged: [],      // Staged 页复选框勾选的文件路径（多选取消暂存）
      editIdentity: false,  // 提交身份编辑区是否展开（点「修改身份」展开，保存后收回）
      editLocalRepo: false, // 仓库模块：本地仓库地址是否在编辑
      editRemoteRepo: false,// 仓库模块：远端仓库地址是否在编辑
      unrelatedHistories: false, // 拉取报「历史不相关」时置真，「更多」里显示历史冲突操作
      graphShown: 5,        // 提交图已加载的提交数（默认最新 5 条，点「加载更多」每次加 5 条）
      graphScope: 'all',    // 'all' 全部分支 | 'branch' 当前分支
      graphLayout: 'split', // 'split' 普通图文两列 | 'compact' 满宽连续图文
      tokenTarget: null,    // Token 目标 { host, username }（不含 token）
      sshFingerprint: null, // 上次 SSH 测试记录的主机指纹 { host, value }
      error: null,          // { op, message }
      note: null,           // 上次操作结果（一行提示）
    }
    store.scope.set(key, s)
  }
  return s
}

export function setError(scope, op, message) {
  const s = ui(scope)
  s.error = { op, message }
  s.note = null
}

export function setNote(scope, message) {
  const s = ui(scope)
  s.note = message
  s.error = null
}

export function setRepo(pathname) {
  store.repoPath = pathname || null
  save()
}

export function setSshKeyPath(pathname) {
  store.sshKeyPath = pathname || null
  save()
}

// 首页作者提示按设备全局记忆：关闭后换会话、重启引擎都不再显示。
export function dismissHomeNotice() {
  if (store.homeNoticeDismissed) return true
  store.homeNoticeDismissed = true
  if (save()) return true
  store.homeNoticeDismissed = false
  return false
}

// ── 仓库绑定：当前会话工作区的 git 仓库优先，界面手选兜底/覆盖 ────────────
const wsCache = new Map()

/** 当前会话的工作区目录（会话记录里的 identity.cwd）。 */
export function sessionWorkspace(scope) {
  const id = String(scope?.sessionId || '')
  if (!id) return null
  if (wsCache.has(id)) return wsCache.get(id)
  let cwd = null
  try {
    const raw = JSON.parse(
      fs.readFileSync(path.join(os.homedir(), '.dsh', 'storages', 'session_projcache', 'sessions', `${id}.json`), 'utf8'),
    )
    const c = raw?.record?.identity?.cwd
    if (typeof c === 'string' && c !== '') cwd = c
  } catch { /* 会话记录读不到就退回手选仓库 */ }
  wsCache.set(id, cwd)
  return cwd
}

function gitDir(p) {
  try {
    return fs.existsSync(path.join(p, '.git'))
  } catch {
    return false
  }
}

/** 工作区里自动找 git 仓库：工作区本身是仓库就用它，否则找里面的 .git 目录。 */
export function autoRepo(scope) {
  const ws = sessionWorkspace(scope)
  if (!ws) return null
  if (gitDir(ws)) return ws
  try {
    for (const ent of fs.readdirSync(ws, { withFileTypes: true })) {
      if (ent.isDirectory() && !ent.name.startsWith('.') && gitDir(path.join(ws, ent.name))) {
        return path.join(ws, ent.name)
      }
    }
  } catch { /* 目录读不了就当没有 */ }
  return null
}

/** 本次生效的仓库：会话里手选的 > 工作区自动识别 > 全局手选（兜底）。 */
export function repoFor(scope) {
  const manual = ui(scope).manualRepo
  if (manual && gitDir(manual)) return manual
  return autoRepo(scope) || store.repoPath
}

/** 界面手选仓库（会话内覆盖自动识别）。 */
export function setManualRepo(scope, pathname) {
  ui(scope).manualRepo = pathname || null
  setRepo(pathname)
}
