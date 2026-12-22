/* Standalone canvas diagnostic: no Git repository, graph renderer or timers. */
(function () {
  'use strict'
  var host = window.dshCanvas
  var state = document.getElementById('state')
  var detail = document.getElementById('detail')
  if (!host || typeof host.ready !== 'function') {
    state.textContent = 'App 没有注入 dshCanvas 接口。'
    return
  }
  host.onInit(function (message) {
    state.textContent = '画布桥已就绪，收到宿主 init。'
    detail.textContent = '画布自检成功；提交图还需单独验收。'
    if (message.theme) document.documentElement.dataset.dshTheme = message.theme.dark ? 'dark' : 'light'
  })
  // App-injected bootstrap replies to ping automatically. This page deliberately
  // owns no heartbeat interval, transport, nonce/seq generation or Git actions.
  host.ready(document.documentElement.scrollHeight || 320)
})()
