// Ordinary JSON text through native init.params, without Git or Canvas.
var state = document.getElementById('state');
var detail = document.getElementById('detail');
var host = window.dshCanvas;
state.textContent = 'JS 已执行，等待 JSON 参数。';
try {
  host.onInit(function (message) {
    var params = message && message.params;
    if (!params || typeof params.probe !== 'string') {
      state.textContent = '已收到 init，但没有收到 probe 字段的 JSON 参数。';
      return;
    }
    try {
      var value = JSON.parse(params.probe);
      if (!value || value.v !== 1 || !Array.isArray(value.commits)) throw new Error('JSON 结构不正确');
      state.textContent = 'JSON 参数送达并解析成功。';
      detail.textContent = '版本：' + value.v + '；测试数组：' + value.commits.length + ' 项；没有 Git 或 Canvas。';
    } catch (error) {
      state.textContent = 'JSON 参数解析失败：' + String(error && error.message);
    }
  });
} catch (error) {
  state.textContent = 'onInit 注册失败：' + String(error && error.message);
}
host.ready();
