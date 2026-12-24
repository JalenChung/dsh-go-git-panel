import assert from 'node:assert/strict'
import { createRefreshTrace } from '../lib/refresh-trace.js'

const output = []
const trace = createRefreshTrace(true, line => output.push(line))
const event = { type: 'tool/result', seq: 10, data: {
  callId: 'private-call-id', arguments: 'SECRET COMMAND',
  message: { source: { callId: 'private-call-id' }, content: [{ type: 'text', text: 'SECRET CHAT' }] },
} }
trace.sessionEvent({ id: 'private-session-id' }, event)
trace.correlation({ sessionId: 'private-session-id' }, 'tool/result', 'private-call-id', 'bash', 'refresh')
trace.refresh({ sessionId: 'private-session-id' }, true)
assert.equal(output.length, 3)
const serialized = output.join('\n')
for (const secret of ['private-call-id', 'private-session-id', 'SECRET COMMAND', 'SECRET CHAT']) {
  assert(!serialized.includes(secret), `trace must not contain ${secret}`)
}
assert(serialized.includes('"count":1'))
assert(serialized.includes('"hasStrip":true'))
let disabledCount = 0
const disabled = createRefreshTrace(false, () => disabledCount++)
disabled.sessionEvent({ id: 'a' }, event)
disabled.refresh({ sessionId: 'a' }, true)
assert.equal(disabledCount, 0)
console.log('PASS: trace excludes command/chat content and raw IDs, records refresh count, stays disabled by default')
