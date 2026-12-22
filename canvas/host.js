/* dsh-go v2.2.0-run.2: app/lib/ui/plugins/canvas/canvas_server.dart.
 * The App injects dshCanvas with a private nonce/seq channel before this script.
 * Do not fabricate nonces or call DshGoCanvas directly from plugin code.
 */
(function () {
  'use strict'
  var host = window.dshCanvas
  if (!host || typeof host.ready !== 'function' || typeof host.invoke !== 'function') return
  var init = null
  var patch = null
  var theme = null
  var appliedTheme = false

  function apply() {
    var graph = window.GitGraphCanvas
    if (!graph) return
    if (init) graph.updateTheme(init.theme)
    if (!appliedTheme && theme) { graph.updateTheme(theme); appliedTheme = true }
    var data = patch || (init && init.data)
    if (data) {
      var locale = init && init.locale && init.locale.indexOf('en') === 0 ? 'en' : data.locale
      graph.update(Object.assign({}, data, { locale: locale }))
    }
  }
  host.onInit(function (message) { init = message; apply() })
  host.onPatch(function (message) { patch = message.data || null; apply() })
  host.onTheme(function (value) { theme = value; appliedTheme = false; apply() })
  document.addEventListener('DOMContentLoaded', apply)

  // Dispatch is only reachable after the deferred graph script has loaded.
  window.__gitGraphDispatch = function (action, args) {
    var graph = window.GitGraphCanvas
    if (!graph) return Promise.resolve(false)
    return host.invoke(action, args).then(function () { return true }, function () { return false })
  }

  // Ready must not depend on successful graph rendering. Deferred scripts are
  // parsed before this one; the App can send init before graph's first paint.
  host.ready(document.documentElement.scrollHeight || window.innerHeight || 320)
})()
