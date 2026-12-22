/* dsh-go v2.2.0-run.2: app/lib/ui/plugins/canvas/canvas_server.dart.
 * The App injects dshCanvas with a private nonce/seq channel before this script.
 * Do not fabricate nonces or call DshGoCanvas directly from plugin code.
 */
(function () {
  'use strict'
  var graph = window.GitGraphCanvas
  var host = window.dshCanvas
  if (!graph || !host || typeof host.ready !== 'function' || typeof host.invoke !== 'function') return

  graph.setDispatcher(function (action, args) {
    return host.invoke(action, args).then(function () { return true }, function () { return false })
  })
  host.onInit(function (message) {
    graph.updateTheme(message.theme)
    if (message.data) graph.update(Object.assign({}, message.data, { locale: message.locale && message.locale.indexOf('en') === 0 ? 'en' : 'zh' }))
  })
  host.onPatch(function (message) {
    // App currently delivers full snapshots, not arbitrary RPC deltas.
    if (message.data) graph.update(message.data)
  })
  host.onTheme(function (theme) { graph.updateTheme(theme) })

  // Synchronous: the off-screen shim may pause timers. Ping/pong is handled by
  // the App's injected stub, not by a plugin-owned interval or guessed message.
  host.ready(document.documentElement.scrollHeight || window.innerHeight || 320)
})()
