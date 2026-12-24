// 首页提交图与提交差异所需的最小状态。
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
  } catch { /* 首次运行没有状态文件 */ }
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

export function ui(scope) {
  const key = scopeKey(scope)
  let s = store.scope.get(key)
  if (!s) {
    s = {
      selectedCommit: null,
      diff: null,
      graphShown: 5,
      graphHasMore: false,
      contentWidth: 0,
      note: null,
    }
    store.scope.set(key, s)
  }
  return s
}

export function setNote(scope, message) {
  ui(scope).note = message
}

export function setRepo(pathname) {
  store.repoPath = pathname || null
  save()
}

const wsCache = new Map()

export function sessionWorkspace(scope) {
  const id = String(scope?.sessionId || '')
  if (!id) return null
  if (wsCache.has(id)) return wsCache.get(id)
  let cwd = null
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.dsh', 'storages', 'session_projcache', 'sessions', `${id}.json`), 'utf8'))
    const c = raw?.record?.identity?.cwd
    if (typeof c === 'string' && c !== '') cwd = c
  } catch { /* 会话记录读不到就退回手动仓库 */ }
  wsCache.set(id, cwd)
  return cwd
}

function gitDir(p) {
  let cur = path.resolve(p)
  for (let i = 0; i < 40; i++) {
    try {
      if (fs.existsSync(path.join(cur, '.git'))) return cur
    } catch { /* 无权限则继续向上 */ }
    const parent = path.dirname(cur)
    if (parent === cur) break
    cur = parent
  }
  return null
}

export function repoFor(scope) {
  const s = ui(scope)
  if (s.manualRepo && gitDir(s.manualRepo)) return gitDir(s.manualRepo)
  const workspace = sessionWorkspace(scope)
  if (workspace && gitDir(workspace)) return gitDir(workspace)
  if (store.repoPath && gitDir(store.repoPath)) return gitDir(store.repoPath)
  return null
}

export function setManualRepo(pathname) {
  setRepo(pathname)
}
