// Base64 JSON transport without Git, Canvas or live subscription.
var state = document.getElementById('state');
var detail = document.getElementById('detail');
var host = window.dshCanvas;
state.textContent = 'JS 已执行，等待 Base64 JSON 参数。';
try {
  host.onInit(function (message) {
    var params = message && message.params;
    if (!params || typeof params.json !== 'string') { state.textContent = '没有收到 Base64 JSON 参数。'; return; }
    try {
      var bytes = Uint8Array.from(atob(params.json), function (c) { return c.charCodeAt(0); });
      var value = JSON.parse(new TextDecoder('utf-8').decode(bytes));
      if (!value || value.v !== 1 || !Array.isArray(value.commits)) throw new Error('JSON 结构不正确');
      state.textContent = 'Base64 JSON 送达并解析成功。';
      detail.textContent = '版本：' + value.v + '；测试数组：' + value.commits.length + ' 项；没有 Git 或 Canvas。';
    } catch (error) { state.textContent = 'Base64 JSON 解析失败：' + String(error && error.message); }
  });
} catch (error) { state.textContent = 'onInit 注册失败：' + String(error && error.message); }
host.ready();
