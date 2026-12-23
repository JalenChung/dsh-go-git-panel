var state = document.getElementById('state');
var canvas = document.getElementById('graph');
var drawButton = document.getElementById('draw');
state.textContent = 'JS 已执行，等待 init。';
function draw() {
  try {
    var ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D 上下文不可用');
    ctx.clearRect(0, 0, 120, 120);
    ctx.strokeStyle = '#3d6fd6'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(10, 20); ctx.lineTo(10, 100); ctx.stroke();
    ctx.fillStyle = '#3d6fd6'; ctx.beginPath(); ctx.arc(10, 20, 6, 0, Math.PI * 2); ctx.fill();
    state.textContent = '点击后 Canvas 圆和直线绘制正常。';
  } catch (error) { state.textContent = '点击绘制失败：' + String(error && error.message); }
}
try {
  window.dshCanvas.onInit(function () {
    drawButton.disabled = false;
    state.textContent = 'init 已收到，请点击绘制圆和直线。';
  });
  drawButton.addEventListener('click', draw);
} catch (error) { state.textContent = 'onInit 注册失败：' + String(error && error.message); }
window.dshCanvas.ready();
