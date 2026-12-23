// Real Git init.params decoding only: no live data and no Canvas.
var state = document.getElementById('state');
var detail = document.getElementById('detail');
var host = window.dshCanvas;
state.textContent = 'JS 已执行，等待真实 Git 参数。';
try {
  host.onInit(function (message) {
    var params = message && message.params;
    if (!params || typeof params !== 'object' || !Object.prototype.hasOwnProperty.call(params, 'p0')) {
      state.textContent = '已收到 init，但没有收到 Git 参数。';
      return;
    }
    try {
      var json = '';
      for (var i = 0; i < 8 && Object.prototype.hasOwnProperty.call(params, 'p' + i); i++) {
        if (typeof params['p' + i] !== 'string') throw new Error('快照参数格式错误');
        json += params['p' + i];
      }
      var data = JSON.parse(json);
      if (!data || data.v !== 1 || !Array.isArray(data.commits)) throw new Error('快照格式或版本不正确');
      state.textContent = '收到 Git 参数：' + data.commits.length + ' 条提交。';
      detail.textContent = '仓库：' + String(data.repo || '—') + '；分支：' + String(data.branch || '—') + '；参数解析正常，未绘图。';
    } catch (error) {
      state.textContent = 'Git 参数解析失败：' + String(error && error.message);
    }
  });
} catch (error) {
  state.textContent = 'onInit 注册失败：' + String(error && error.message);
}
host.ready();
