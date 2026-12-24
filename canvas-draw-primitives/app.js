// Verify circle, line and text together on the known-working 120x120 size.
var state = document.getElementById('state');
var canvas = document.getElementById('graph');
state.textContent = 'JS 已执行，准备调用 ready。';
window.dshCanvas.ready();
try {
  var ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D 上下文不可用');
  ctx.clearRect(0, 0, 120, 120);
  var ink = '#202631', color = '#3d6fd6', surface = '#f8fafe';
  ctx.lineWidth = 2; ctx.strokeStyle = color; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(10, 20); ctx.lineTo(10, 100); ctx.stroke();
  ctx.textBaseline = 'middle';
  ctx.beginPath(); ctx.arc(10, 20, 6, 0, Math.PI * 2); ctx.fillStyle = surface; ctx.fill(); ctx.stroke();
  ctx.fillStyle = ink; ctx.font = '600 12px sans-serif'; ctx.fillText('abc1234', 25, 20);
  ctx.font = '11px sans-serif'; ctx.fillText('提交图组合正常', 25, 42, 85);
  state.textContent = '120×120 Canvas 圆、直线和文字组合正常。';
} catch (error) { state.textContent = 'Canvas 原语组合失败：' + String(error && error.message); }
