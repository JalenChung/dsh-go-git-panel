// Tiny real Git metadata in one native parameter, without Canvas or live data.
var state = document.getElementById('state');
var detail = document.getElementById('detail');
var host = window.dshCanvas;
state.textContent = 'JS 已执行，等待最小 Git 参数。';
try {
  host.onInit(function (message) {
    var params = message && message.params;
    if (!params || typeof params.p0 !== 'string') {
      state.textContent = '已收到 init，但没有收到最小 Git 参数。';
      return;
    }
    try {
      var value = JSON.parse(params.p0);
      if (!value || value.v !== 1 || typeof value.id !== 'string') throw new Error('参数结构不正确');
      state.textContent = '收到最小 Git 参数：提交 ' + value.id + '。';
      detail.textContent = '仓库：' + String(value.repo || '—') + '；分支：' + String(value.branch || '—') + '；不含提交说明或父提交。';
    } catch (error) {
      state.textContent = '最小 Git 参数解析失败：' + String(error && error.message);
    }
  });
} catch (error) {
  state.textContent = 'onInit 注册失败：' + String(error && error.message);
}
host.ready();
