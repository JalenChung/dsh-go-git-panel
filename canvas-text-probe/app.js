// Show actual native probe text, including length and quote handling.
var state = document.getElementById('state');
var detail = document.getElementById('detail');
var host = window.dshCanvas;
state.textContent = 'JS 已执行，等待 probe 文本参数。';
try {
  host.onInit(function (message) {
    var params = message && message.params;
    if (!params || typeof params.probe !== 'string') { state.textContent = '没有收到 probe 文本参数。'; return; }
    var value = params.probe;
    state.textContent = '收到文本参数：' + value.length + ' 字符。';
    detail.textContent = '内容：' + (value.length > 50 ? value.slice(0, 30) + '…' : value);
    try { JSON.parse(value); detail.textContent += '；JSON可解析。'; }
    catch (_) { detail.textContent += '；普通文本（非JSON）。'; }
  });
} catch (error) { state.textContent = 'onInit 注册失败：' + String(error && error.message); }
host.ready();
