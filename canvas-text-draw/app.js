var state = document.getElementById('state');
var canvas = document.getElementById('graph');
state.textContent = 'JS 已执行，准备调用 ready。';
window.dshCanvas.ready();
try {
  var ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D 上下文不可用');
  ctx.clearRect(0, 0, 120, 120);
  ctx.fillStyle = '#202631'; ctx.font = '14px sans-serif'; ctx.fillText('Canvas文字正常', 5, 30);
  state.textContent = 'Canvas fillText 正常。';
} catch (error) { state.textContent = 'Canvas 文字自检失败：' + String(error && error.message); }
