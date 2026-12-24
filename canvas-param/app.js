// Native canvas parameter delivery: no live data subscription or rendering.
var state = document.getElementById('state');
var detail = document.getElementById('detail');
var host = window.dshCanvas;
state.textContent = 'JS 已执行，等待宿主 init 与参数。';
try {
  host.onInit(function (message) {
    var params = message && message.params;
    if (params && typeof params.probe === 'string') {
      state.textContent = '收到参数：' + params.probe;
      detail.textContent = '原生参数递送正常，未启用 live 数据订阅。';
    } else {
      state.textContent = '已收到 init，但没有收到参数。';
      detail.textContent = '请从首页的「原生参数自检」按钮进入，才能携带测试参数。';
    }
  });
} catch (error) {
  state.textContent = 'onInit 注册失败：' + String(error && error.message);
}
host.ready();
