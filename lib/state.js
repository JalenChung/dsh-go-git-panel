// 插件状态：仓库绑定 + 每个会话的界面状态（选中的提交、差异对象、错误等）。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const stateDir = path.join(os.homedir(), '.dsh', 'dsh-go')
const stateFile = path.join(stateDir, 'git-panel.json')

export const store = {
  repoPath: null,
  scope: new Map(),
}

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    if (typeof raw.repoPath === 'string' && raw.repoPath !== '') store.repoPath = raw.repoPath
  } catch { /* 第一次运行没有状态文件 */ }
}

export function save() {
  try {
    fs.mkdirSync(stateDir, { recursive: true })
    fs.writeFileSync(stateFile, JSON.stringify({ repoPath: store.repoPath }, null, 2))
  } catch { /* 状态写不进去不影响使用 */ }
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
      graphShown: 12,       // 提交图已加载的提交数（分页：点「加载更多」再加一批）
      graphScope: 'all',    // 'all' 全部分支 | 'branch' 当前分支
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
