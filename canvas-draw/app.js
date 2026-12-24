// Minimal native 2D probe: no Git, live subscription, params or layout observers.
var state = document.getElementById('state');
var canvas = document.getElementById('probe');
state.textContent = 'JS 已执行，准备调用 ready。';
window.dshCanvas.ready();
try {
  var ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D 上下文不可用');
  ctx.fillStyle = '#3d6fd6';
  ctx.beginPath();
  ctx.arc(60, 60, 40, 0, Math.PI * 2);
  ctx.fill();
  state.textContent = 'Canvas 已绘制，2D 绘图 API 正常。';
} catch (error) {
  state.textContent = 'Canvas 绘制失败：' + String(error && error.message);
}
