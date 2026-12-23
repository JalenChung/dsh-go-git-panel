// Native canvas data-layer diagnostic. No Canvas or invoke dependency.
var state = document.getElementById('state');
var detail = document.getElementById('detail');
var host = window.dshCanvas;
state.textContent = 'JS 已执行，等待宿主 init 与 Git 数据。';
try {
  host.onInit(function (message) {
    var data = message && message.data;
    if (!data) {
      state.textContent = '已收到 init，但没有收到数据。';
      return;
    }
    if (data.transportTest === true) {
      state.textContent = '收到小数据载荷，live 数据通道正常。';
      detail.textContent = '此载荷仅测试传输，不是 Git 历史。';
      return;
    }
    if (data.version !== 1 || !Array.isArray(data.commits)) {
      state.textContent = '收到的 Git 数据格式不正确。';
      return;
    }
    state.textContent = '收到 Git 数据：' + data.commits.length + ' 条提交。';
    detail.textContent = '仓库：' + String(data.repoName || '—') +
      '；分支：' + String(data.branch || '—') +
      (data.error ? '；错误：' + String(data.error) : '；数据读取正常。');
  });
} catch (error) {
  state.textContent = 'onInit 注册失败：' + String(error && error.message);
}
host.ready();
