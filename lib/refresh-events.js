// 工具完成事件仅用于刷新。当前 DSH 的结果 ID 在 message.source.callId，
// 而部分原生桥只读取 data.callId；这里直接处理真实会话事件，避免工具名变 unknown。
const SHELL_TOOL = /(?:^|[_:.])(?:bash|shell|terminal|exec)(?:$|[_:.])/i

export function createCompletionTracker(refresh) {
  const calls = new Map()
  const completed = new Set()
  const callKey = (scope, id) => `${scope.sessionId}:${scope.backend || 'dsh'}:${id}`

  function complete(scope, toolName, callId) {
    if (typeof scope?.sessionId !== 'string' || !scope.sessionId) return
    if (typeof callId !== 'string' || !callId || !SHELL_TOOL.test(toolName || '')) return 'ignored'
    const key = callKey(scope, callId)
    if (completed.has(key)) return 'duplicate'
    // 同一结果可能从 session/event 和 agent.toolDone 各到达一次。
    completed.add(key)
    if (completed.size > 512) completed.delete(completed.values().next().value)
    refresh(scope)
    return 'refresh'
  }

  function onSessionEvent(session, event) {
    const sessionId = typeof session === 'string' ? session : session?.id
    if (typeof sessionId !== 'string' || !sessionId) return
    const scope = { sessionId, backend: 'dsh' }
    const data = event?.data
    if (!data) return
    if (event.type === 'tool/call') {
      if (typeof data.callId !== 'string' || typeof data.name !== 'string') return
      const key = callKey(scope, data.callId)
      calls.delete(key)
      calls.set(key, data.name)
      // 不读取历史会话；限制未配对调用的内存占用。
      if (calls.size > 256) calls.delete(calls.keys().next().value)
      return 'call-recorded'
    }
    if (event.type !== 'tool/result') return
    // 原生结果包含 message；surface replacement 不是一次新的工具完成。
    if (data.isSurfaceReplacement === true) return 'ignored'
    const callId = data.message?.source?.callId || data.message?.toolCallId || data.callId || data.id
    if (typeof callId !== 'string' || !callId) return 'ignored'
    const key = callKey(scope, callId)
    const toolName = data.name || calls.get(key)
    calls.delete(key)
    return complete(scope, toolName, callId)
  }

  function onLifecycle(event, eventName = event.type) {
    // 部分宿主会剥离 payload.type；注册时传入的事件名才是可靠依据。
    if (eventName === 'turn.completed') {
      refresh(event.scope)
      return 'turn-refresh'
    } else if (eventName === 'agent.toolDone') {
      return complete(event.scope, event.toolName, event.scope?.callId)
    }
  }

  return { onSessionEvent, onLifecycle }
}
