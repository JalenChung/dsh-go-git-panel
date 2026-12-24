(function () {
  'use strict'
  var host = window.dshCanvas
  if (!host || typeof host.ready !== 'function' || typeof host.invoke !== 'function') return
  var init = null, patch = null, theme = null, appliedTheme = false
  function apply() {
    var graph = window.GitInlineGraph
    if (!graph) return
    if (init) graph.updateTheme(init.theme)
    if (!appliedTheme && theme) { graph.updateTheme(theme); appliedTheme = true }
    var data = patch || (init && init.data)
    if (data) graph.update(Object.assign({}, data, { locale: init && init.locale && init.locale.indexOf('en') === 'en' ? 'en' : data.locale }))
  }
  host.onInit(function (message) { init = message; apply() })
  host.onPatch(function (message) { patch = message.data || null; apply() })
  host.onTheme(function (value) { theme = value; appliedTheme = false; apply() })
  document.addEventListener('DOMContentLoaded', apply)
  window.__gitInlineDispatch = function (action, args) {
    var graph = window.GitInlineGraph
    if (!graph) return Promise.resolve(false)
    return host.invoke(action, args).then(function () { return true }, function () { return false })
  }
  host.ready()
})()
