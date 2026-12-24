// 双引号、短 JSON 与长度阶梯使用同一个已成功的 probe 字段。
export const TEXT_PROBES = Object.freeze({
  quote: 'say "hello"',
  json: '{"v":1,"commits":[]}',
  length400: 'x'.repeat(400),
  length500: 'x'.repeat(500),
})
export function createTextProbeEffect(probe, canvasId = 'text-probe') {
  if (typeof probe !== 'string' || probe.length > 512) throw new Error('文本参数须为不超过512字符的字符串')
  return { type: 'open', page: `canvas:${canvasId}`, params: { probe } }
}
