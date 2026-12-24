var state = document.getElementById('state');
var canvas = document.getElementById('graph');
state.textContent = 'JS 已执行，准备调用 ready。';
window.dshCanvas.ready();
try {
  var ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D 上下文不可用');
  ctx.clearRect(0, 0, 120, 120);
  ctx.strokeStyle = '#3d6fd6'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(10, 20); ctx.lineTo(10, 100); ctx.stroke();
  ctx.fillStyle = '#3d6fd6'; ctx.beginPath(); ctx.arc(10, 20, 6, 0, Math.PI * 2); ctx.fill();
  state.textContent = 'Canvas 圆和直线组合正常。';
} catch (error) { state.textContent = 'Canvas 圆线组合失败：' + String(error && error.message); }
