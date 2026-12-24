// Smallest real Git native graph: two commits, no observers, scrolling or live feed.
var state = document.getElementById('state');
var detail = document.getElementById('detail');
var canvas = document.getElementById('graph');
var host = window.dshCanvas;
state.textContent = 'JS 已执行，等待 init.params。';
try {
  host.onInit(function (message) {
    try {
      var params = message && message.params;
      if (!params || typeof params !== 'object') throw new Error('没有收到 Git 参数');
      var json = '';
      for (var i = 0; i < 8 && Object.prototype.hasOwnProperty.call(params, 'p' + i); i++) {
        if (typeof params['p' + i] !== 'string') throw new Error('参数格式错误');
        json += params['p' + i];
      }
      var data = JSON.parse(json);
      if (!data || data.v !== 1 || !Array.isArray(data.commits)) throw new Error('Git 快照格式错误');
      var rows = data.commits.slice(0, 2);
      if (!rows.length) throw new Error('没有可显示的提交');
      if (rows.some(function (c) { return c.lane > 4; })) throw new Error('最小图只支持最多5条泳道');
      var ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D 上下文不可用');
      ctx.setTransform(2, 0, 0, 2, 0, 0); ctx.clearRect(0, 0, 320, 180);
      var ink = getComputedStyle(document.documentElement).getPropertyValue('--dsh-ink').trim() || '#202631';
      var color = getComputedStyle(document.documentElement).getPropertyValue('--dsh-primary').trim() || '#3d6fd6';
      var surface = getComputedStyle(document.documentElement).getPropertyValue('--dsh-surface').trim() || '#f8fafe';
      var x = function (lane) { return 24 + (lane || 0) * 18; };
      ctx.lineWidth = 2; ctx.strokeStyle = color; ctx.lineCap = 'round';
      rows.forEach(function (commit, index) {
        (commit.parents || []).forEach(function (parent) {
          var target = -1;
          rows.forEach(function (other, j) { if (parent === other.id || parent.indexOf(other.id) === 0) target = j; });
          if (target < 0) return;
          ctx.beginPath(); ctx.moveTo(x(commit.lane), 36 + index * 72);
          if (x(commit.lane) !== x(rows[target].lane)) {
            var mid = (36 + index * 72 + 36 + target * 72) / 2;
            ctx.bezierCurveTo(x(commit.lane), mid - 18, x(rows[target].lane), mid - 18, x(rows[target].lane), 36 + target * 72);
          } else ctx.lineTo(x(rows[target].lane), 36 + target * 72);
          ctx.stroke();
        });
      });
      ctx.textBaseline = 'middle';
      rows.forEach(function (commit, index) {
        var px = x(commit.lane), py = 36 + index * 72, labelX = 110;
        ctx.strokeStyle = color; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(px, py, commit.head ? 6 : 4, 0, Math.PI * 2);
        if (commit.head) { ctx.fillStyle = surface; ctx.fill(); ctx.stroke(); } else ctx.fill();
        ctx.fillStyle = ink; ctx.font = '600 12px sans-serif'; ctx.fillText(commit.id, labelX, py - 10);
        ctx.font = '11px sans-serif'; ctx.fillText(commit.subject, labelX, py + 10, 200);
      });
      state.textContent = '真实 Git 参数：' + rows.length + ' 条提交，Canvas 已绘制。';
      detail.textContent = String(data.repo || '') + ' / ' + String(data.branch || '') + ' · 不执行 Git 操作。';
    } catch (error) {
      state.textContent = '最小提交图失败：' + String(error && error.message);
    }
  });
} catch (error) {
  state.textContent = 'onInit 注册失败：' + String(error && error.message);
}
host.ready();
