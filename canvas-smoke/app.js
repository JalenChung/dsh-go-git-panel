// Official body-classic/no-height ready baseline, with only onInit added.
var state = document.getElementById('state');
var host = window.dshCanvas;
state.textContent = 'JS 已执行，等待宿主 init。';
try {
  host.onInit(function () {
    state.textContent = '已收到宿主 init，初始化通道正常。';
  });
} catch (error) {
  state.textContent = 'onInit 注册失败：' + String(error && error.message);
}
host.ready();
