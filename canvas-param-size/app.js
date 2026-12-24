// Isolate a 300-character ordinary parameter, without Git or Canvas.
var state = document.getElementById('state');
var detail = document.getElementById('detail');
var host = window.dshCanvas;
state.textContent = 'JS 已执行，等待长参数。';
try {
  host.onInit(function (message) {
    var params = message && message.params;
    if (!params || typeof params.probe !== 'string') {
      state.textContent = '已收到 init，但没有收到长参数。';
      return;
    }
    state.textContent = '收到长参数：' + params.probe.length + ' 字符。';
    detail.textContent = '长参数递送正常，没有 Git 数据或 Canvas。';
  });
} catch (error) {
  state.textContent = 'onInit 注册失败：' + String(error && error.message);
}
host.ready();
