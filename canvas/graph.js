/* Browser-only offline canvas. Host wire format is deliberately replaceable. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var state = null;
  var commits = [];
  var parentEdges = [];
  var laneCount = 1;
  var rowHeight = 150;
  var laneGap = 24;
  var graphWidth = 64;
  var palette = ['#2678ad', '#188575', '#9461bc', '#c26a34', '#557637', '#b64e7c', '#4473bc', '#a26e14'];
  var translations = {
    zh: { title: '提交图', home: '返回 Git 面板', refresh: '刷新', all: '全部分支', branch: '当前分支', scope: '范围', waiting: '正在等待仓库数据…', busy: '正在加载…', empty: '此范围暂无提交记录。', notReady: '仓库尚未就绪，请返回面板选择仓库。', open: '查看提交', more: '加载更多', end: '已显示全部提交', count: '显示 {shown} / {total} 条', label: '提交记录', list: '提交列表', head: '当前提交', parent: '父提交', error: '操作未能送达宿主，请返回面板重试。' },
    en: { title: 'Commit graph', home: 'Back to Git panel', refresh: 'Refresh', all: 'All branches', branch: 'Current branch', scope: 'Scope', waiting: 'Waiting for repository data…', busy: 'Loading…', empty: 'No commits in this scope.', notReady: 'Repository is not ready. Choose a repository in the panel.', open: 'View commit', more: 'Load more', end: 'All commits are shown', count: '{shown} / {total} shown', label: 'commit records', list: 'Commit list', head: 'HEAD', parent: 'Parent commits', error: 'The host could not receive this action. Please retry from the panel.' }
  };
  var locale = 'zh';
  var busyAction = null;
  var dispatcher = null;
  var frame = 0;

  function tr(key) { return translations[locale][key] || key; }
  function text(value, fallback) { return typeof value === 'string' ? value : (fallback || ''); }
  function array(value) { return Array.isArray(value) ? value : []; }
  function number(value, fallback) { return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback; }
  function make(tag, className, value) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = value;
    return node;
  }

  // Native transport lives in host.js; rendering remains independently testable.
  function sendToHost(action, args) {
    if (window.__gitGraphDispatch) return window.__gitGraphDispatch(action, args);
    if (dispatcher) return dispatcher(action, args);
    if (window.dshCanvas && typeof window.dshCanvas.invoke === 'function') {
      return window.dshCanvas.invoke(action, args).then(function () { return true }, function () { return false });
    }
    // Offline/manual tests stay local; do not pretend the action reached a host.
    console.info('GitGraphCanvas dispatch (no bridge):', action, args);
    return false;
  }

  function dispatch(action, args) {
    args = args && typeof args === 'object' && !Array.isArray(args) ? Object.assign({}, args) : {};
    var allowed = ['graph.refresh', 'graph.more', 'graph.scope', 'canvas.commit.open', 'nav.home'];
    if (allowed.indexOf(action) < 0) throw new Error('Unsupported graph action: ' + action);
    var result = false;
    try { result = sendToHost(action, args); } catch (error) {
      if (state) { state.error = tr('error'); renderStatus(); }
      console.warn('GitGraphCanvas dispatch failed:', error);
      return false;
    }
    if (action === 'nav.home') return result;
    if (!result) {
      if (state) { state.error = tr('error'); renderStatus(); }
      return false;
    }
    if (result && typeof result.then === 'function') {
      return result.then(function (ok) {
        if (ok === false) {
          clearBusy(action, args);
          if (state) { state.error = tr('error'); renderStatus(); }
          return false;
        }
        clearBusy(action, args);
        return true;
      }, function () {
        clearBusy(action, args);
        if (state) { state.error = tr('error'); renderStatus(); }
        return false;
      });
    }
    busyAction = action === 'canvas.commit.open' ? 'commit:' + args.hash : action;
    if (action === 'graph.scope' && state) state.scope = args.scope;
    updateButtons();
    renderStatus();
    return result;
  }

  function clearBusy(action, args) {
    var pending = action === 'canvas.commit.open' ? 'commit:' + args.hash : action;
    if (busyAction !== pending) return;
    busyAction = null;
    updateButtons();
    renderStatus();
  }

  function updateTheme(theme) {
    if (theme && typeof theme === 'object') scheduleDraw();
  }

  function setDispatcher(fn) {
    if (fn !== null && typeof fn !== 'function') throw new TypeError('Dispatcher must be a function or null');
    dispatcher = fn;
  }

  function update(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new TypeError('Graph data must be an object');
    if (data.version !== 1) throw new Error('Unsupported graph data version');
    state = {
      version: 1, locale: data.locale === 'en' ? 'en' : 'zh', repoReady: data.repoReady === true,
      repoName: text(data.repoName, 'Git Panel'), branch: text(data.branch),
      scope: data.scope === 'branch' ? 'branch' : 'all', total: number(data.total, array(data.commits).length),
      hasMore: data.hasMore === true, error: text(data.error)
    };
    locale = state.locale;
    commits = array(data.commits).filter(function (commit) {
      return commit && typeof commit === 'object' && typeof commit.hash === 'string' && commit.hash.length > 0;
    }).slice(0, 120).map(function (commit) {
      return {
        hash: commit.hash, short: text(commit.short, commit.hash.slice(0, 7)),
        subject: text(commit.subject, '(no subject)'), author: text(commit.author),
        date: text(commit.date), refs: array(commit.refs).filter(function (ref) { return typeof ref === 'string'; }),
        parents: array(commit.parents).filter(function (parent) { return typeof parent === 'string'; }),
        lane: Math.min(119, number(commit.lane, 0)), head: commit.head === true
      };
    });
    state.shown = number(data.shown, commits.length);
    busyAction = null;
    $('page-title').textContent = tr('title');
    document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN';
    document.title = tr('title');
    $('home').setAttribute('aria-label', tr('home'));
    $('scope-all').textContent = tr('all');
    $('scope-branch').textContent = tr('branch');
    $('more').textContent = tr('more');
    document.querySelector('.filters').setAttribute('aria-label', tr('scope'));
    $('commit-list').setAttribute('aria-label', tr('list'));
    $('graph-scroll').setAttribute('aria-label', tr('list'));
    $('repo-name').textContent = state.repoName;
    $('repo-name').title = state.repoName;
    $('branch').textContent = state.branch;
    $('branch').title = state.branch;
    $('error').textContent = state.error;
    $('error').hidden = !state.error;
    buildRows();
    updateButtons();
    renderStatus();
    scheduleDraw();
  }

  function buildRows() {
    var fragment = document.createDocumentFragment();
    var byHash = Object.create(null);
    laneCount = 1;
    commits.forEach(function (commit, index) {
      byHash[commit.hash] = index;
      laneCount = Math.max(laneCount, commit.lane + 1);
    });
    graphWidth = Math.max(64, laneCount * laneGap + 16);
    parentEdges = [];
    commits.forEach(function (commit, index) {
      commit.parents.forEach(function (hash) {
        if (Object.prototype.hasOwnProperty.call(byHash, hash) && byHash[hash] > index) {
          parentEdges.push({ from: index, to: byHash[hash], lane: commit.lane, toLane: commits[byHash[hash]].lane });
        }
      });
      var row = make('li', 'commit-row');
      row.style.gridTemplateColumns = 'var(--graph-width) minmax(280px, 1fr)';
      var info = make('div', 'commit-info');
      info.style.gridColumn = '2';
      var subject = make('p', 'subject', commit.subject);
      subject.title = commit.subject;
      info.appendChild(subject);
      var meta = [commit.short, commit.author, commit.date].filter(Boolean).join(' · ');
      var metaNode = make('p', 'meta', meta);
      metaNode.title = meta;
      info.appendChild(metaNode);
      if (commit.refs.length) {
        var refs = make('div', 'refs');
        commit.refs.forEach(function (ref) {
          var badge = make('span', 'ref', ref);
          badge.title = ref;
          refs.appendChild(badge);
        });
        info.appendChild(refs);
      }
      if (commit.parents.length) {
        var parents = make('p', 'meta', tr('parent') + ': ' + commit.parents.map(function (hash) { return hash.slice(0, 7); }).join(', '));
        parents.title = commit.parents.join(', ');
        info.appendChild(parents);
      }
      var button = make('button', 'commit-button', commit.head ? 'HEAD · ' + commit.short : tr('open') + ' · ' + commit.short);
      button.type = 'button';
      button.setAttribute('aria-label', tr('open') + ' ' + commit.short + ': ' + commit.subject + (commit.head ? ' (' + tr('head') + ')' : ''));
      button.title = commit.hash;
      button.dataset.hash = commit.hash;
      button.addEventListener('click', function () { dispatch('canvas.commit.open', { hash: commit.hash }); });
      info.appendChild(button);
      row.appendChild(info);
      fragment.appendChild(row);
    });
    $('commit-list').replaceChildren(fragment);
    $('graph-board').hidden = commits.length === 0;
    $('graph-board').style.setProperty('--graph-width', graphWidth + 'px');
  }

  function updateButtons() {
    var busy = !!busyAction;
    var ready = state && state.repoReady;
    $('refresh').disabled = busy || !ready;
    $('refresh').textContent = busyAction === 'graph.refresh' ? tr('busy') : tr('refresh');
    $('scope-all').disabled = busy || !ready;
    $('scope-branch').disabled = busy || !ready;
    $('scope-all').setAttribute('aria-pressed', String(!state || state.scope === 'all'));
    $('scope-branch').setAttribute('aria-pressed', String(!!state && state.scope === 'branch'));
    $('more').disabled = busy || !ready || !state.hasMore;
    $('more').hidden = !state || !state.hasMore || !commits.length;
    $('more').textContent = busyAction === 'graph.more' ? tr('busy') : tr('more');
    $('home').disabled = busyAction === 'nav.home';
    var buttons = $('commit-list').querySelectorAll('.commit-button');
    Array.prototype.forEach.call(buttons, function (button) {
      button.disabled = busy || !ready;
      var selected = busyAction === 'commit:' + button.dataset.hash;
      button.setAttribute('aria-busy', String(selected));
      var commit = commits[Array.prototype.indexOf.call(buttons, button)];
      button.textContent = selected ? tr('busy') : commit.head ? 'HEAD · ' + commit.short : tr('open') + ' · ' + commit.short;
    });
    $('count').textContent = state ? tr('count').replace('{shown}', state.shown).replace('{total}', state.total) : '';
  }

  function renderStatus() {
    var message = '';
    if (!state) message = tr('waiting');
    else if (!state.repoReady) message = tr('notReady');
    else if (!commits.length) message = state.error ? '' : tr('empty');
    if (busyAction && !message) message = tr('busy');
    $('status').textContent = message;
    $('status').hidden = !message;
    $('end').hidden = !state || !state.repoReady || !commits.length || state.hasMore;
    $('end').textContent = tr('end');
    $('more').setAttribute('aria-busy', String(busyAction === 'graph.more'));
    $('refresh').setAttribute('aria-busy', String(busyAction === 'graph.refresh'));
  }

  function draw() {
    frame = 0;
    var board = $('graph-board');
    if (board.hidden || !commits.length) return;
    var canvas = $('graph-canvas');
    var scroll = $('graph-scroll');
    var width = board.getBoundingClientRect().width;
    var height = rowHeight * commits.length;
    if (!width || !height) return;
    // Only the visible portion is rasterized: 120 rows at high DPI must not
    // create an enormous bitmap that exceeds mobile Canvas dimension limits.
    var viewportHeight = Math.max(1, Math.min(scroll.clientHeight || height, height));
    var dpr = Math.max(1, window.devicePixelRatio || 1);
    var pixelsWidth = Math.ceil(width * dpr);
    var pixelsHeight = Math.ceil(viewportHeight * dpr);
    if (canvas.width !== pixelsWidth || canvas.height !== pixelsHeight) {
      canvas.width = pixelsWidth;
      canvas.height = pixelsHeight;
    }
    canvas.style.width = width + 'px';
    canvas.style.height = viewportHeight + 'px';
    canvas.style.marginBottom = -viewportHeight + 'px';
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.translate(0, -scroll.scrollTop);
    var dark = document.documentElement.dataset.dshTheme === 'dark' || (document.documentElement.dataset.dshTheme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var colors = dark ? ['#80bdec', '#7cd7bf', '#c6a0ec', '#eda476', '#b1cf85', '#ed9fc4', '#94b6f0', '#dbc078'] : palette;
    var center = function (lane) { return graphWidth / 2 + (lane - (laneCount - 1) / 2) * laneGap; };
    var point = function (index) { return (index + .5) * rowHeight; };
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    // Incoming edges end exactly at their parent's node; no guessed continuation
    // is drawn for parents outside the currently loaded page.
    parentEdges.forEach(function (edge) {
      var x1 = center(edge.lane), x2 = center(edge.toLane);
      var y1 = point(edge.from), y2 = point(edge.to);
      ctx.strokeStyle = colors[edge.lane % colors.length];
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      if (x1 !== x2) {
        var mid = (y1 + y2) / 2;
        ctx.bezierCurveTo(x1, mid - rowHeight / 4, x2, mid - rowHeight / 4, x2, mid);
        ctx.bezierCurveTo(x2, mid + rowHeight / 4, x2, y2 - rowHeight / 4, x2, y2);
      }
      ctx.lineTo(x2, y2);
      ctx.stroke();
    });
    commits.forEach(function (commit, index) {
      var x = center(commit.lane), y = point(index);
      ctx.fillStyle = dark ? '#1d222a' : '#ffffff';
      ctx.beginPath(); ctx.arc(x, y, commit.head ? 8 : 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = colors[commit.lane % colors.length];
      ctx.beginPath(); ctx.arc(x, y, commit.head ? 5 : 3.5, 0, Math.PI * 2); ctx.fill();
      if (commit.head) { ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 2.5; }
    });
  }

  function scheduleDraw() {
    if (frame) return;
    frame = window.requestAnimationFrame(draw);
  }

  window.GitGraphCanvas = { update: update, dispatch: dispatch, setDispatcher: setDispatcher, updateTheme: updateTheme };
  $('home').addEventListener('click', function () { dispatch('nav.home'); });
  $('refresh').addEventListener('click', function () { dispatch('graph.refresh'); });
  $('more').addEventListener('click', function () { dispatch('graph.more'); });
  $('scope-all').addEventListener('click', function () { dispatch('graph.scope', { scope: 'all' }); });
  $('scope-branch').addEventListener('click', function () { dispatch('graph.scope', { scope: 'branch' }); });
  if (window.ResizeObserver) new ResizeObserver(scheduleDraw).observe($('graph-board'));
  if (window.ResizeObserver) new ResizeObserver(scheduleDraw).observe($('graph-scroll'));
  $('graph-scroll').addEventListener('scroll', scheduleDraw, { passive: true });
  window.addEventListener('resize', scheduleDraw);
  window.addEventListener('pageshow', scheduleDraw);
  var colorQuery = window.matchMedia('(prefers-color-scheme: dark)');
  if (colorQuery.addEventListener) colorQuery.addEventListener('change', scheduleDraw);
  else if (colorQuery.addListener) colorQuery.addListener(scheduleDraw);
  var motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  var measureRow = function () {
    var value = parseFloat(window.getComputedStyle(document.documentElement).getPropertyValue('--row-height'));
    if (value > 0) rowHeight = value;
    scheduleDraw();
  };
  if (motionQuery.addEventListener) motionQuery.addEventListener('change', measureRow);
  measureRow();
})();
