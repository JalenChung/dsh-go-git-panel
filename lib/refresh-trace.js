// 临时排障：默认关闭，只记录脱敏事件元数据，不记录参数、正文或命令输出。
import { createHash } from 'node:crypto'

export function createRefreshTrace(enabled, write = console.log) {
  const counts = new Map()
  let lines = 0
  const hash = (value) => typeof value === 'string' && value
    ? createHash('sha256').update(value).digest('hex').slice(0, 16)
    : undefined

  function scopeHash(scope) {
    return hash(scope?.sessionId ? `${scope.backend || 'dsh'}:${scope.sessionId}` : '')
  }

  function record(phase, scope, fields = {}) {
    if (!enabled || lines >= 64) return
    lines++
    const out = { phase, at: new Date().toISOString() }
    for (const key of ['event', 'toolName', 'callHash', 'result', 'hasStrip', 'count', 'seq', 'isReplacement']) {
      if (fields[key] !== undefined) out[key] = fields[key]
    }
    const hashed = scopeHash(scope)
    if (hashed) out.sessionHash = hashed
    write(`[git-panel refresh-trace] ${JSON.stringify(out)}`)
  }

  return {
    sessionEvent(session, event) {
      if (!enabled || !['tool/call', 'tool/result'].includes(event?.type)) return
      const scope = { sessionId: session?.id, backend: 'dsh' }
      const data = event.data
      record('session.event', scope, {
        event: event.type,
        toolName: typeof data?.name === 'string' ? data.name.slice(0, 64) : undefined,
        callHash: hash(data?.message?.source?.callId || data?.message?.toolCallId || data?.callId || data?.id),
        seq: event.seq,
        isReplacement: data?.isSurfaceReplacement === true,
      })
    },
    lifecycle(event, eventName) {
      record('lifecycle.event', event.scope, {
        event: eventName,
        toolName: event.toolName,
        callHash: hash(event.scope?.callId),
      })
    },
    correlation(scope, event, callId, toolName, result) {
      record('correlation', scope, { event, callHash: hash(callId), toolName, result })
    },
    refresh(scope, hasStrip) {
      const key = scopeHash(scope)
      const count = (counts.get(key) || 0) + 1
      counts.set(key, count)
      record('refresh', scope, { hasStrip, count })
    },
    error(scope, name) {
      record('error', scope, { event: String(name).slice(0, 64) })
    },
  }
}
