// Native parameter-backed commit graph: real Git snapshot in init.params,
// no live data subscription, no PNG, no Git writes and no height argument.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var snapshot = null, rows = [], frame = 0, selected = null, laneWidth = 44;
  var ROW = 96, scroll = $('scroll');

  function make(tag, cls, value) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (value !== undefined) n.textContent = value;
    return n;
  }
  function decode(params) {
    if (!params || typeof params !== 'object') throw new Error('没有收到参数快照');
    var json = '';
    for (var i = 0; i < 8 && Object.prototype.hasOwnProperty.call(params, 'p' + i); i++) {
      if (typeof params['p' + i] !== 'string') throw new Error('快照参数格式错误');
      json += params['p' + i];
    }
    var value = JSON.parse(json);
    if (!value || value.v !== 1 || !Array.isArray(value.commits)) throw new Error('快照格式或版本不正确');
    return value;
  }
  function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(function () { frame = 0; if (!document.hidden) draw(); });
  }
  function detail(commit) {
    selected = commit.id;
    var box = $('detail'); box.replaceChildren(); box.hidden = false;
    box.appendChild(make('p', 'full', commit.subject));
    box.appendChild(make('code', '', commit.id));
    if (commit.parents && commit.parents.length) {
      box.appendChild(make('p', '', '父提交：' + commit.parents.map(function (p) { return p.slice(0, 7); }).join(' · ')));
    }
    Array.prototype.forEach.call($('commits').querySelectorAll('.commit'), function (row) {
      row.classList.toggle('selected', row.dataset.id === selected);
    });
  }
  function render() {
    rows = snapshot.commits;
    $('repo').textContent = snapshot.repo || '';
    $('branch').textContent = (snapshot.branch || '') + ' · 真实 Git 参数快照';
    $('status').textContent = rows.length ? '' : '这个范围没有提交。';
    $('status').hidden = rows.length > 0;
    $('caption').textContent = '本批 ' + rows.length + ' 条 · 共 ' + String(snapshot.total === undefined ? '—' : snapshot.total) + ' 条 · 不执行 Git 操作。';
    var maxLane = rows.reduce(function (n, c) { return Math.max(n, c.lane || 0); }, 0);
    laneWidth = Math.max(38, (maxLane + 1) * 14 + 16);
    var list = document.createDocumentFragment();
    rows.forEach(function (commit) {
      var row = make('li', 'commit'); row.dataset.id = commit.id;
      row.style.gridTemplateColumns = laneWidth + 'px minmax(0,1fr)';
      var button = make('button', 'info'); button.type = 'button'; button.style.gridColumn = '2';
      button.setAttribute('aria-label', '查看提交 ' + commit.id + '：' + commit.subject);
      button.appendChild(make('span', 'subject', commit.subject));
      button.appendChild(make('span', 'meta', commit.id + (commit.head ? ' · HEAD' : '')));
      button.onclick = function () { detail(commit); };
      row.appendChild(button); list.appendChild(row);
    });
    $('commits').replaceChildren(list);
    $('board').style.height = rows.length * ROW + 'px';
    $('board').style.width = 'max(100%, ' + (laneWidth + 190) + 'px)';
    schedule();
  }
  function draw() {
    var canvas = $('graph');
    var viewport = Math.min(scroll.clientHeight || 280, Math.max(1, rows.length * ROW));
    if (!rows.length) { canvas.style.width = '0'; canvas.style.height = '0'; return; }
    var dpr = Math.min(devicePixelRatio || 1, 3.5);
    canvas.width = Math.ceil(laneWidth * dpr); canvas.height = Math.ceil(viewport * dpr);
    canvas.style.width = laneWidth + 'px'; canvas.style.height = viewport + 'px'; canvas.style.marginBottom = (-viewport) + 'px';
    var ctx = canvas.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, laneWidth, viewport);
    ctx.fillStyle = css('--dsh-surface') || 'transparent'; ctx.fillRect(0, 0, laneWidth, viewport);
    ctx.translate(0, -scroll.scrollTop);
    var colors = [css('--dsh-primary'), css('--dsh-success'), css('--dsh-ink-secondary'), css('--dsh-ink-tertiary')].map(function (c, i) {
      return c || ['#3d6fd6', '#258051', '#586372', '#9aa0aa'][i];
    });
    var maxLane = rows.reduce(function (n, c) { return Math.max(n, c.lane || 0); }, 0);
    var x = function (lane) { return 10 + lane * 14 + (laneWidth - 16 - maxLane * 14) / 2; };
    var at = Object.create(null); rows.forEach(function (c, i) { at[c.id] = i; });
    ctx.lineWidth = 2; ctx.lineCap = 'round';
    rows.forEach(function (commit, i) {
      (commit.parents || []).forEach(function (parent) {
        var target = Object.prototype.hasOwnProperty.call(at, parent) ? parent : null;
        if (!target) target = Object.keys(at).find(function (id) { return parent.indexOf(id) === 0; });
        if (!target) return;
        var j = at[target], x1 = x(commit.lane || 0), x2 = x(rows[j].lane || 0), y1 = i * ROW + ROW / 2, y2 = j * ROW + ROW / 2;
        ctx.strokeStyle = colors[(commit.lane || 0) % colors.length]; ctx.beginPath(); ctx.moveTo(x1, y1);
        if (x1 !== x2) {
          var mid = (y1 + y2) / 2;
          ctx.bezierCurveTo(x1, mid - ROW / 5, x2, mid - ROW / 5, x2, mid);
          ctx.bezierCurveTo(x2, mid + ROW / 5, x2, y2 - ROW / 5, x2, y2);
        } else ctx.lineTo(x2, y2);
        ctx.stroke();
      });
    });
    rows.forEach(function (commit, i) {
      ctx.strokeStyle = colors[(commit.lane || 0) % colors.length]; ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath(); ctx.arc(x(commit.lane || 0), i * ROW + ROW / 2, commit.head ? 6 : 4, 0, Math.PI * 2);
      if (commit.head) { ctx.fillStyle = css('--dsh-surface'); ctx.fill(); ctx.stroke(); } else ctx.fill();
    });
  }
  var host = window.dshCanvas;
  host.onInit(function (message) {
    try { snapshot = decode(message && message.params); render(); }
    catch (error) { $('status').hidden = false; $('status').textContent = '参数快照失败：' + String(error && error.message); }
  });
  host.ready();
  scroll.addEventListener('scroll', schedule, { passive: true });
  if (window.ResizeObserver) new ResizeObserver(schedule).observe(scroll);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) schedule(); });
  if (window.MutationObserver) new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-dsh-theme'] });
})();
