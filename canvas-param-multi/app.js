// Isolate multi-field native params with three ordinary short strings.
var state = document.getElementById('state');
var detail = document.getElementById('detail');
var host = window.dshCanvas;
state.textContent = 'JS 已执行，等待多个参数字段。';
try {
  host.onInit(function (message) {
    var params = message && message.params;
    var values = [];
    ['p0', 'p1', 'p2'].forEach(function (key) {
      if (params && typeof params[key] === 'string') values.push(params[key]);
    });
    if (values.length === 3) {
      state.textContent = '收到 3 个字段：' + values.join(' / ') + '。';
      detail.textContent = '多字段参数递送正常，没有 Git 数据或 Canvas。';
    } else {
      state.textContent = '已收到 init，但有效参数字段只有 ' + values.length + ' 个。';
      detail.textContent = '请从首页的「多字段参数自检」按钮进入。';
    }
  });
} catch (error) {
  state.textContent = 'onInit 注册失败：' + String(error && error.message);
}
host.ready();
