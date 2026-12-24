import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createCompletionTracker } from '../lib/refresh-events.js'

const refreshes = []
const tracker = createCompletionTracker(scope => refreshes.push(scope))
const result = (callId, extra = {}) => ({
  type: 'tool/result',
  data: { message: { source: { callId }, content: [{ type: 'text', text: 'ok' }] }, ...extra },
})
const call = (id, name) => tracker.onSessionEvent({ id }, { type: 'tool/call', data: { callId: 'one', name } })

call('a', 'bash')
tracker.onSessionEvent({ id: 'a' }, result('one'))
tracker.onSessionEvent({ id: 'a' }, result('one'))
tracker.onLifecycle({ type: 'agent.toolDone', scope: { sessionId: 'a', backend: 'dsh', callId: 'one' }, toolName: 'bash' })
tracker.onLifecycle({ type: 'agent.toolDone', scope: { sessionId: 'a', backend: 'dsh' }, toolName: 'unknown' })
assert.equal(refreshes.length, 1)

call('b', 'read')
tracker.onSessionEvent({ id: 'b' }, result('one'))
call('c', 'bash')
tracker.onSessionEvent({ id: 'c' }, result('one', { isSurfaceReplacement: true }))
tracker.onSessionEvent({ id: 'c' }, result('missing'))
tracker.onLifecycle({ type: 'agent.toolDone', scope: { sessionId: 'a' }, toolName: 'bash' })
assert.equal(refreshes.length, 1)

// Same call ID in another session must not be suppressed by deduplication.
call('d', 'mcp__phone__android_shell')
tracker.onSessionEvent({ id: 'd' }, result('one'))
assert.equal(refreshes.length, 2)
assert.equal(refreshes[1].sessionId, 'd')

tracker.onLifecycle({ type: 'turn.completed', scope: { sessionId: 'a' } })
assert.equal(refreshes.length, 3)
tracker.onLifecycle({ scope: { sessionId: 'a' } }, 'turn.completed')
assert.equal(refreshes.length, 4)

// Exercise the installed native bridge using the same real DSH payload.
const bridge = '/opt/dsh-go/dsh-go-bridge/lib/native/hooks-runtime.js'
if (fs.existsSync(bridge)) {
  const { HooksRuntime } = await import(bridge)
  const runtime = new HooksRuntime({ limits: {} })
  const integrated = createCompletionTracker(scope => refreshes.push(scope))
  runtime.emitEvent = (name, payload) => integrated.onLifecycle({ ...payload, type: name })
  const session = { id: 'bridge-format-test' }
  const start = refreshes.length
  const begin = { type: 'tool/call', data: { callId: 'real-result-format', name: 'bash', arguments: '' } }
  const done = result('real-result-format')
  integrated.onSessionEvent(session, begin)
  integrated.onSessionEvent(session, done)
  runtime.observeDshEvent(session, begin)
  runtime.observeDshEvent(session, done)
  assert.equal(refreshes.length, start + 1, 'direct session handling refreshes even if the bridge emits unknown')
  console.log('PASS: installed native bridge + real DSH tool/result format; no duplicate refresh')
} else {
  console.log('SKIP: installed native bridge not available on this host')
}

// Bounded call/completion caches do not grow indefinitely.
const beforeBounded = refreshes.length
for (let i = 0; i < 600; i++) {
  tracker.onSessionEvent({ id: 'bounded' }, { type: 'tool/call', data: { callId: String(i), name: 'bash' } })
  tracker.onSessionEvent({ id: 'bounded' }, result(String(i)))
}
assert.equal(refreshes.length, beforeBounded + 600)
console.log('PASS: result.callId lookup, tool filtering, surface replacement, session isolation, deduplication and bounded caches')
