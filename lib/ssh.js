// SSH 密钥：先扫描手机上的 .ssh 目录，再决定复用/导入；不重复生成已有密钥。
// 只展示公钥与指纹，不读取私钥内容（导入时只复制文件，不解密、不回显）。
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { L } from './i18n.js'
import { store, setSshKeyPath } from './state.js'

export const SSH_DIR = path.join(os.homedir(), '.ssh')
export const installCommand = 'apt-get update && apt-get install -y openssh-client'

const BASE_ENV = {
  ...process.env,
  LC_ALL: 'C.UTF-8',
  LANG: 'C.UTF-8',
}
const PRIORITY = ['id_ed25519', 'id_ecdsa', 'id_rsa', 'id_ed25519_sk', 'id_ecdsa_sk']
const KEY_TYPE_RE = /^(ssh-|ecdsa-|sk-ssh-|sk-ecdsa-)/
const METADATA = new Set(['config', 'known_hosts', 'known_hosts.old', 'authorized_keys', 'authorized_keys2', 'environment', 'rc'])

let selectedKey = typeof store?.sshKeyPath === 'string' && store.sshKeyPath ? store.sshKeyPath : null

function commandExists(name) {
  try {
    const r = spawnSync(name, ['-V'], { timeout: 3000, stdio: 'ignore' })
    return !r.error
  } catch {
    return false
  }
}

export function sshTools() {
  const ssh = commandExists('ssh')
  const keygen = commandExists('ssh-keygen')
  return { ssh, keygen, ready: ssh && keygen }
}

function isFile(p) {
  try { return fs.statSync(p).isFile() } catch { return false }
}

function isDir(p) {
  try { return fs.statSync(p).isDirectory() } catch { return false }
}

function realPath(p) {
  try { return fs.realpathSync(p) } catch { return path.resolve(p) }
}

function ensureSshDir() {
  fs.mkdirSync(SSH_DIR, { recursive: true, mode: 0o700 })
  fs.chmodSync(SSH_DIR, 0o700)
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`
}

// 标准位置 + 手机共享存储的一级目录（/sdcard/xxx/.ssh）+ 其他 /home 用户。
// 不做全盘深搜，避免慢和误扫无关目录。
function sshDirCandidates() {
  const out = []
  const seen = new Set()
  const add = (dir, source) => {
    if (!dir) return
    const resolved = realPath(dir)
    if (seen.has(resolved)) return
    seen.add(resolved)
    out.push({ dir, source })
  }
  add(SSH_DIR, 'home')
  for (const base of ['/sdcard', '/storage/emulated/0']) {
    if (!isDir(base)) continue
    add(path.join(base, '.ssh'), 'phone')
    let entries = []
    try { entries = fs.readdirSync(base, { withFileTypes: true }) } catch { continue }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue
      add(path.join(base, ent.name, '.ssh'), 'phone')
    }
  }
  if (isDir('/home')) {
    let users = []
    try { users = fs.readdirSync('/home', { withFileTypes: true }) } catch { /* 忽略 */ }
    for (const ent of users) {
      if (ent.isDirectory()) add(path.join('/home', ent.name, '.ssh'), 'other')
    }
  }
  return out
}

function decodePart(value) {
  try { return decodeURIComponent(String(value ?? '')) } catch { return String(value ?? '') }
}

/** 解析 OpenSSH 公钥：返回类型、注释和 SHA256 指纹。无效文件返回 null。 */
export function parsePublicKey(pubPath) {
  let text
  try {
    const stat = fs.statSync(pubPath)
    if (!stat.isFile() || stat.size > 8192) return null
    text = fs.readFileSync(pubPath, 'utf8').trim()
  } catch {
    return null
  }
  const parts = text.split(/\s+/)
  if (parts.length < 2 || !KEY_TYPE_RE.test(parts[0])) return null
  let blob
  try {
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(parts[1])) return null
    blob = Buffer.from(parts[1], 'base64')
  } catch {
    return null
  }
  if (!blob.length) return null
  const fingerprint = `SHA256:${crypto.createHash('sha256').update(blob).digest('base64').replace(/=+$/g, '')}`
  return { type: parts[0], comment: parts.slice(2).join(' '), publicKey: text, fingerprint }
}

/** 公钥只显示类型及内容的头尾，注释和中间部分不进入面板。完整内容仅供复制。 */
export function maskPublicKey(publicKey) {
  const parts = String(publicKey ?? '').trim().split(/\s+/)
  const [type, material] = parts
  if (!KEY_TYPE_RE.test(type) || !/^[A-Za-z0-9+/]+={0,2}$/.test(material)) return 'SSH ••••…••••'
  if (material.length <= 14) return `${type} ••••…••••`
  const shortType = type.replace(/^ssh-/, '')
  const typeLabel = shortType.length <= 10 ? `${shortType} ` : ''
  return `${typeLabel}${material.slice(0, 6)}…${material.slice(-6)}`
}

function typePriority(name) {
  const i = PRIORITY.indexOf(name)
  return i === -1 ? PRIORITY.length : i
}

function scanKeysInDir(dir, source) {
  const keys = []
  const unpaired = []
  let entries = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return { keys, unpaired } }
  for (const ent of entries) {
    if (!ent.isFile()) continue
    if (ent.name.endsWith('.pub')) {
      const pubPath = path.join(dir, ent.name)
      const privatePath = pubPath.slice(0, -4)
      if (!isFile(privatePath)) continue
      const info = parsePublicKey(pubPath)
      if (!info) continue
      keys.push({
        path: privatePath,
        pubPath,
        dir,
        source,
        primary: source === 'home',
        name: path.basename(privatePath),
        ...info,
      })
    }
  }
  const pairNames = new Set(keys.map((k) => k.name))
  for (const ent of entries) {
    if (!ent.isFile()) continue
    const name = ent.name
    if (METADATA.has(name) || name.endsWith('.pub') || pairNames.has(name)) continue
    if (!/^id_[A-Za-z0-9._-]+$/.test(name)) continue
    unpaired.push({
      path: path.join(dir, name),
      dir,
      source,
      primary: source === 'home',
      name,
    })
  }
  return { keys, unpaired }
}

function sortKeys(keys) {
  return keys.sort((a, b) => {
    if (a.primary !== b.primary) return a.primary ? -1 : 1
    const pa = typePriority(a.name)
    const pb = typePriority(b.name)
    if (pa !== pb) return pa - pb
    if (a.dir !== b.dir) return a.dir < b.dir ? -1 : 1
    return a.name.localeCompare(b.name)
  })
}

export function scanSshState() {
  const tools = sshTools()
  const keys = []
  const unpaired = []
  const seen = new Set()
  const dirs = []
  for (const candidate of sshDirCandidates()) {
    let stat
    try { stat = fs.statSync(candidate.dir) } catch { continue }
    if (!stat.isDirectory()) continue
    dirs.push(candidate)
    const found = scanKeysInDir(candidate.dir, candidate.source)
    for (const key of found.keys) {
      // 同一把密钥可能同时存在本机和手机共享存储里，只保留先扫到的（本机优先）。
      if (seen.has(key.fingerprint)) continue
      seen.add(key.fingerprint)
      keys.push(key)
    }
    for (const item of found.unpaired) unpaired.push(item)
  }
  sortKeys(keys)
  return { tools, keys, unpaired, dirs }
}

function keyPairExists(p) {
  return isFile(p) && isFile(`${p}.pub`)
}

/** 当前默认密钥：用户选的 > 本机 ~/.ssh 里的标准密钥。 */
export function activeKeyPath() {
  if (selectedKey && keyPairExists(selectedKey)) return selectedKey
  for (const name of PRIORITY) {
    const p = path.join(SSH_DIR, name)
    if (keyPairExists(p)) return p
  }
  return null
}

export function activeKeyInfo() {
  const p = activeKeyPath()
  if (!p) return null
  const info = parsePublicKey(`${p}.pub`)
  return info ? { path: p, name: path.basename(p), ...info } : null
}

/** 把一把已存在的密钥设为当前密钥；在手机共享存储里则先导入到 ~/.ssh。 */
export function useSshKey(keyPath) {
  const state = scanSshState()
  const source = state.keys.find((k) => k.path === keyPath)
  if (!source) {
    return { ok: false, message: L('这把 SSH 密钥已经不存在，请重新扫描', 'This SSH key no longer exists; rescan') }
  }
  if (source.primary) {
    try {
      fs.chmodSync(source.path, 0o600)
    } catch { /* 权限设置失败交给 ssh 报错 */ }
    selectedKey = source.path
    try { setSshKeyPath(selectedKey) } catch { /* 状态写不进去不致命 */ }
    return { ok: true, imported: false, key: source, message: L('已使用这把 SSH 密钥', 'Using this SSH key') }
  }

  try {
    ensureSshDir()
  } catch (e) {
    return { ok: false, message: L('无法创建 ~/.ssh 目录', 'Could not create ~/.ssh') }
  }

  const standard = source.type === 'ssh-ed25519'
    ? 'id_ed25519'
    : source.type === 'ssh-rsa'
      ? 'id_rsa'
      : source.type.startsWith('ecdsa-')
        ? 'id_ecdsa'
        : source.name
  const candidates = []
  for (const base of [standard, source.name, `${standard}_dsh`, `${standard}_dsh2`, `${standard}_dsh3`]) {
    if (base && !candidates.includes(base)) candidates.push(base)
  }

  for (const base of candidates) {
    const target = path.join(SSH_DIR, base)
    const targetPub = `${target}.pub`
    const hasPrivate = fs.existsSync(target)
    const hasPublic = fs.existsSync(targetPub)
    if (hasPrivate || hasPublic) {
      if (hasPrivate && hasPublic) {
        const existing = parsePublicKey(targetPub)
        if (existing && existing.fingerprint === source.fingerprint) {
          selectedKey = target
          try { setSshKeyPath(selectedKey) } catch { /* 忽略 */ }
          return { ok: true, imported: false, key: source, message: L('已使用这把 SSH 密钥', 'Using this SSH key') }
        }
      }
      continue
    }
    try {
      fs.copyFileSync(source.path, target, fs.constants.COPYFILE_EXCL)
      fs.chmodSync(target, 0o600)
      try {
        fs.copyFileSync(source.pubPath, targetPub, fs.constants.COPYFILE_EXCL)
        fs.chmodSync(targetPub, 0o644)
      } catch (e) {
        try { fs.unlinkSync(target) } catch { /* 忽略 */ }
        throw e
      }
    } catch {
      continue
    }
    selectedKey = target
    try { setSshKeyPath(selectedKey) } catch { /* 状态写不进去不致命 */ }
    const importedInfo = parsePublicKey(targetPub)
    return {
      ok: true,
      imported: true,
      key: importedInfo ? { ...source, ...importedInfo, path: target, pubPath: targetPub, name: path.basename(target) } : source,
      message: L('已导入到 ~/.ssh 并设为当前密钥', 'Imported into ~/.ssh and selected'),
    }
  }
  return { ok: false, message: L('~/.ssh 里已有同名文件，未覆盖', 'Files with that name already exist in ~/.ssh; nothing was overwritten') }
}

export function generateSshKey() {
  const tools = sshTools()
  if (!tools.ready) {
    return {
      ok: false,
      message: L('缺少 OpenSSH（ssh / ssh-keygen），请先安装 openssh-client', 'OpenSSH (ssh / ssh-keygen) is missing; install openssh-client first'),
    }
  }
  const state = scanSshState()
  if (state.keys.length > 0 || state.unpaired.length > 0) {
    return {
      ok: false,
      message: L('已发现手机上有 SSH 密钥，已跳过生成，避免重复', 'SSH key material already exists on this device; generation was skipped'),
    }
  }
  const target = path.join(SSH_DIR, 'id_ed25519')
  if (fs.existsSync(target) || fs.existsSync(`${target}.pub`)) {
    return { ok: false, message: L('~/.ssh/id_ed25519 已存在，未覆盖', '~/.ssh/id_ed25519 already exists; not overwritten') }
  }
  try {
    ensureSshDir()
    const r = spawnSync('ssh-keygen', [
      '-q', '-t', 'ed25519', '-N', '', '-C', 'dsh-go-git-panel', '-f', target,
    ], { encoding: 'utf8', timeout: 30000, env: BASE_ENV })
    if (r.error) {
      return { ok: false, message: L('生成 SSH 密钥失败：无法运行 ssh-keygen', 'SSH key generation failed: could not run ssh-keygen') }
    }
    if (r.status !== 0) {
      const detail = String(r.stderr || r.stdout || '').trim().replace(/\s+/g, ' ').slice(0, 200)
      return { ok: false, message: detail ? `${L('生成 SSH 密钥失败：', 'SSH key generation failed: ')}${detail}` : L('生成 SSH 密钥失败', 'SSH key generation failed') }
    }
    try {
      fs.chmodSync(target, 0o600)
      fs.chmodSync(`${target}.pub`, 0o644)
    } catch { /* 忽略 */ }
    selectedKey = target
    try { setSshKeyPath(selectedKey) } catch { /* 忽略 */ }
    const info = parsePublicKey(`${target}.pub`)
    return {
      ok: true,
      message: L('已生成 Ed25519 密钥（无口令）', 'Generated an Ed25519 key (no passphrase)'),
      key: info ? { path: target, pubPath: `${target}.pub`, name: 'id_ed25519', ...info } : null,
    }
  } catch (e) {
    return { ok: false, message: L('生成 SSH 密钥失败', 'SSH key generation failed') }
  }
}

export function parseRemote(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return null
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(text)) {
    let u
    try { u = new URL(text) } catch { return null }
    const scheme = u.protocol.slice(0, -1).toLowerCase()
    return {
      scheme,
      user: decodePart(u.username),
      host: u.hostname.toLowerCase(),
      port: u.port,
      path: u.pathname.replace(/^\//, ''),
      raw: text,
    }
  }
  const m = text.match(/^([^@\s/:]+)@([^:\s/]+):(.+)$/)
  if (m) {
    return { scheme: 'ssh', user: m[1], host: m[2].toLowerCase(), port: '', path: m[3], raw: text, scp: true }
  }
  return null
}

/** 当前远端对应的 SSH 主机/用户名（仅作为测试默认值）。 */
export function sshTargetFromRemote(raw) {
  const p = parseRemote(raw)
  if (!p || !['https', 'ssh'].includes(p.scheme) || !p.host) return null
  return {
    host: p.host,
    port: p.scheme === 'https' ? '' : (p.port || ''),
    user: p.user || 'git',
  }
}

/** https://host/owner/repo → git@host:owner/repo 或带端口的 ssh:// 地址。 */
export function httpsToSshUrl(raw) {
  const p = parseRemote(raw)
  if (!p || p.scheme !== 'https' || !p.host || !p.path) return null
  if (p.port && p.port !== '443') return `ssh://git@${p.host}:${p.port}/${p.path}`
  return `git@${p.host}:${p.path}`
}

function parseHostValue(hostIn, userIn) {
  let host = String(hostIn ?? '').trim()
  let port = ''
  if (!host || host.startsWith('-') || /[\s/@]/.test(host)) return null
  if (host.startsWith('[')) {
    const m = host.match(/^\[([0-9A-Fa-f:]+)\](?::(\d{1,5}))?$/)
    if (!m) return null
    host = m[1]
    port = m[2] || ''
  } else {
    const colons = (host.match(/:/g) || []).length
    if (colons > 1) return null
    if (colons === 1) {
      const [h, p] = host.split(':')
      if (!/^\d{1,5}$/.test(p)) return null
      host = h
      port = p
    }
  }
  if (!/^[A-Za-z0-9._-]+$/.test(host) && !/^[0-9A-Fa-f:]+$/.test(host)) return null
  if (port && (Number(port) < 1 || Number(port) > 65535)) return null
  const user = String(userIn ?? '').trim() || 'git'
  if (!/^[A-Za-z0-9._-]+$/.test(user)) return null
  return { host, port, user, display: port ? `[${host}]:${port}` : host }
}

function knownHostFingerprint(target) {
  if (!sshTools().keygen) return ''
  const known = path.join(SSH_DIR, 'known_hosts')
  if (!isFile(known)) return ''
  const pattern = target.port ? `[${target.host}]:${target.port}` : target.host
  let r
  try {
    r = spawnSync('ssh-keygen', ['-F', pattern, '-l', '-f', known], { encoding: 'utf8', timeout: 5000, env: BASE_ENV })
  } catch {
    return ''
  }
  if (!r || r.error || r.status !== 0) return ''
  const m = String(r.stdout || '').match(/SHA256:[A-Za-z0-9+/=]+/)
  return m ? m[0] : ''
}

export function testSshConnection(hostIn, userIn) {
  const tools = sshTools()
  if (!tools.ready) {
    return { ok: false, message: L('缺少 OpenSSH（ssh / ssh-keygen），请先安装 openssh-client', 'OpenSSH (ssh / ssh-keygen) is missing; install openssh-client first') }
  }
  const target = parseHostValue(hostIn, userIn)
  if (!target) return { ok: false, message: L('SSH 主机名或用户名不正确', 'Invalid SSH host or username') }
  const key = activeKeyPath()
  if (!key) return { ok: false, message: L('还没有可用的 SSH 密钥，请先生成或选择一把', 'No SSH key is available yet; generate or select one first') }
  try { ensureSshDir() } catch { /* 交给 ssh 报错 */ }

  const args = [
    '-T',
    '-o', 'BatchMode=yes',
    '-o', 'ConnectTimeout=15',
    '-o', 'StrictHostKeyChecking=accept-new',
    '-o', `UserKnownHostsFile=${path.join(SSH_DIR, 'known_hosts')}`,
    '-o', 'LogLevel=ERROR',
    '-o', 'IdentitiesOnly=yes',
    '-i', key,
  ]
  if (target.port) args.push('-p', target.port)
  args.push(`${target.user}@${target.host}`)

  let r
  try {
    r = spawnSync('ssh', args, { encoding: 'utf8', timeout: 30000, env: BASE_ENV })
  } catch (e) {
    return { ok: false, message: L('SSH 连接失败：无法运行 ssh', 'SSH failed: could not run ssh') }
  }
  if (r.error) {
    return {
      ok: false,
      message: r.error.code === 'ETIMEDOUT'
        ? L('SSH 连接超时', 'SSH connection timed out')
        : L('SSH 连接失败：无法运行 ssh', 'SSH failed: could not run ssh'),
    }
  }
  const raw = `${r.stdout || ''}\n${r.stderr || ''}`.trim()
  const clean = raw.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').replace(/\s+/g, ' ').trim()
  const successText = /successfully authenticated|welcome to gitlab|logged in as|authenticated to/i.test(clean)
  const denied = /permission denied|connection refused|could not resolve|host key verification failed|no route to host|timed out/i.test(clean)
  const ok = successText || (r.status === 0 && !denied)
  const targetText = target.port ? `${target.user}@${target.host}:${target.port}` : `${target.user}@${target.host}`
  const fingerprint = knownHostFingerprint(target)
  if (ok) {
    return {
      ok: true,
      message: L(`SSH 连接成功：${targetText}`, `SSH connected: ${targetText}`),
      fingerprint,
      detail: clean,
    }
  }

  let prefix = L('SSH 连接失败', 'SSH connection failed')
  if (/host key verification failed/i.test(clean)) prefix = L('主机密钥校验失败', 'Host key verification failed')
  else if (/permission denied/i.test(clean)) prefix = L('SSH 认证失败：确认公钥已添加到平台', 'SSH authentication failed: make sure the public key was added')
  else if (/timed out|timeout/i.test(clean)) prefix = L('SSH 连接超时', 'SSH connection timed out')

  const detail = clean.slice(0, 300)
  return {
    ok: false,
    message: detail ? `${prefix}：${detail}` : prefix,
    fingerprint,
    detail: clean,
  }
}

/** 给 git 的 SSH 登录选项：首次连接记录主机指纹，指纹变化仍会拒绝。 */
export function applySshEnv(env) {
  if (!env || typeof env !== 'object') return env
  if (typeof env.GIT_SSH_COMMAND === 'string' && env.GIT_SSH_COMMAND.trim() !== '') return env
  const parts = [
    'ssh',
    '-o', 'BatchMode=yes',
    '-o', 'StrictHostKeyChecking=accept-new',
    '-o', shellQuote(`UserKnownHostsFile=${path.join(SSH_DIR, 'known_hosts')}`),
  ]
  const key = activeKeyPath()
  if (key) parts.push('-i', shellQuote(key), '-o', 'IdentitiesOnly=yes')
  env.GIT_SSH_COMMAND = parts.join(' ')
  return env
}

export function platformAddUrl(hostIn) {
  const target = parseHostValue(hostIn, 'git')
  if (!target) return ''
  switch (target.host.toLowerCase()) {
    case 'github.com': return 'https://github.com/settings/ssh/new'
    case 'gitlab.com': return 'https://gitlab.com/-/user_settings/ssh_keys'
    case 'gitee.com': return 'https://gitee.com/profile/sshkeys'
    case 'bitbucket.org': return 'https://bitbucket.org/account/settings/ssh-keys/'
    default: return ''
  }
}
