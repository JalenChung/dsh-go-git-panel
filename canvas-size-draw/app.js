var state = document.getElementById('state');
var canvas = document.getElementById('graph');
state.textContent = 'JS 已执行，准备调用 ready。';
window.dshCanvas.ready();
try {
  var ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D 上下文不可用');
  ctx.clearRect(0, 0, 320, 180);
  ctx.fillStyle = '#3d6fd6'; ctx.beginPath(); ctx.arc(60, 90, 40, 0, Math.PI * 2); ctx.fill();
  state.textContent = '320×180 Canvas 圆形绘制正常。';
} catch (error) { state.textContent = 'Canvas 尺寸自检失败：' + String(error && error.message); }
