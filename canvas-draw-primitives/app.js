// Verify the exact 2x transform, text, line and node primitives used by the graph.
var state = document.getElementById('state');
var canvas = document.getElementById('graph');
state.textContent = 'JS 已执行，准备调用 ready。';
window.dshCanvas.ready();
try {
  var ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D 上下文不可用');
  ctx.setTransform(2, 0, 0, 2, 0, 0); ctx.clearRect(0, 0, 320, 180);
  var ink = '#202631', color = '#3d6fd6', surface = '#f8fafe';
  ctx.lineWidth = 2; ctx.strokeStyle = color; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(24, 36); ctx.lineTo(24, 108); ctx.stroke();
  ctx.textBaseline = 'middle';
  ctx.beginPath(); ctx.arc(24, 36, 6, 0, Math.PI * 2); ctx.fillStyle = surface; ctx.fill(); ctx.stroke();
  ctx.fillStyle = ink; ctx.font = '600 12px sans-serif'; ctx.fillText('abc1234', 110, 26);
  ctx.font = '11px sans-serif'; ctx.fillText('Canvas 文字与连线正常', 110, 46, 200);
  state.textContent = 'Canvas 文字、直线和节点绘制正常。';
} catch (error) { state.textContent = 'Canvas 原语绘制失败：' + String(error && error.message); }
