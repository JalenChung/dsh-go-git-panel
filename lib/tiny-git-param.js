// 极小真实 Git 参数样本，仅用于无 Canvas 的递送诊断。
import path from 'node:path'
import * as g from './git.js'
import { parseCommits } from './graph.js'

export function createTinyGitParamEffect(repo, canvasId = 'git-tiny-check') {
  if (!g.isRepo(repo)) throw new Error('这个目录不是 Git 仓库')
  const r = g.logGraph(repo, { limit: 1, scope: 'branch' })
  if (!r.ok) throw new Error('读取 Git 历史失败')
  const commit = parseCommits(r.stdout)[0]
  if (!commit) throw new Error('仓库没有提交')
  const info = g.repoInfo(repo)
  const clip = (value, n) => Array.from(String(value ?? '')).slice(0, n).join('')
  const snapshot = {
    v: 1, repo: clip(path.basename(path.resolve(repo)), 24),
    branch: clip(info.detached ? `HEAD@${info.headShort}` : info.branch, 24), id: commit.short,
  }
  const params = { p0: JSON.stringify(snapshot) }
  if (params.p0.length > 512 || Buffer.byteLength(JSON.stringify(params)) > 1024) throw new Error('最小 Git 参数超限')
  return { type: 'open', page: `canvas:${canvasId}`, params }
}
