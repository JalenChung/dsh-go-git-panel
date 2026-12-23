// 使用已真机成功的 probe 字段传递真实 Git 快照与普通 JSON。
import { readParamGraphSnapshot } from './param-graph.js'
import { encodeSingleParamSnapshot } from './single-param-graph.js'

export function createProbeGraphEffect(repo, options = {}, canvasId = 'probe-graph') {
  const snapshot = readParamGraphSnapshot(repo, { ...options, limit: Math.min(options.limit ?? 2, 2) })
  return { type: 'open', page: `canvas:${canvasId}`, params: { probe: encodeSingleParamSnapshot(snapshot).p0 } }
}
export function decodeProbeParamSnapshot(params) {
  if (!params || typeof params.probe !== 'string') throw new Error('没有 probe Git 参数')
  return JSON.parse(params.probe)
}
export function createProbeJsonCheckEffect(canvasId = 'probe-json-check') {
  return { type: 'open', page: `canvas:${canvasId}`, params: { probe: '{"v":1,"commits":[]}' } }
}
