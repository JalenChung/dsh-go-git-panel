var state = document.getElementById('state');
var canvas = document.getElementById('graph');
state.textContent = 'JS 已执行，准备调用 ready。';
window.dshCanvas.ready();
try {
  var ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D 上下文不可用');
  ctx.clearRect(0, 0, 120, 120);
  ctx.fillStyle = '#3d6fd6'; ctx.beginPath(); ctx.arc(20, 30, 10, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#202631'; ctx.font = '14px sans-serif'; ctx.fillText('hello', 40, 35);
  state.textContent = 'Canvas 圆和文字组合正常。';
} catch (error) { state.textContent = 'Canvas 圆字组合失败：' + String(error && error.message); }
