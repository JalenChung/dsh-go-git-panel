(function () {
  'use strict'
  var $ = function (id) { return document.getElementById(id) }
  var state = null, commits = [], busyAction = null, dispatcher = null
  var translations = {
    zh: { title: '满宽提交图', home: '返回 Git 面板', refresh: '刷新', all: '全部分支', branch: '当前分支', waiting: '正在等待仓库数据…', busy: '正在加载…', empty: '此范围暂无提交记录。', notReady: '仓库尚未就绪，请返回面板选择仓库。', more: '加载更多', end: '已显示全部提交', count: '显示 {shown} / {total} 条', error: '操作未能送达宿主，请返回面板重试。', label: '提交图片' },
    en: { title: 'Full-width commit graph', home: 'Back to Git panel', refresh: 'Refresh', all: 'All branches', branch: 'Current branch', waiting: 'Waiting for repository data…', busy: 'Loading…', empty: 'No commits in this scope.', notReady: 'Repository is not ready. Choose a repository in the panel.', more: 'Load more', end: 'All commits are shown', count: '{shown} / {total} shown', error: 'The host could not receive this action. Please retry from the panel.', label: 'commit pictures' }
  }
  var locale = 'zh'
  function tr(key) { return translations[locale][key] || key }
  function text(value, fallback) { return typeof value === 'string' ? value : (fallback || '') }
  function array(value) { return Array.isArray(value) ? value : [] }
  function number(value, fallback) { return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback }
  function make(tag, className, value) { var node = document.createElement(tag); if (className) node.className = className; if (value !== undefined) node.textContent = value; return node }
  function sendToHost(action, args) {
    if (window.__gitInlineDispatch) return window.__gitInlineDispatch(action, args)
    if (dispatcher) return dispatcher(action, args)
    return false
  }
  function dispatch(action, args) {
    args = args && typeof args === 'object' && !Array.isArray(args) ? Object.assign({}, args) : {}
    if (['inline-graph.refresh', 'inline-graph.more', 'inline-graph.scope', 'canvas.commit.open', 'nav.home'].indexOf(action) < 0) throw new Error('Unsupported inline graph action: ' + action)
    var result = false
    try { result = sendToHost(action, args) } catch (error) { if (state) { state.error = tr('error'); renderStatus() }; return false }
    if (!result) { if (state) { state.error = tr('error'); renderStatus() }; return false }
    if (action === 'nav.home') return result
    if (result && typeof result.then === 'function') return result.then(function (ok) { clearBusy(action, args); return ok !== false }, function () { clearBusy(action, args); return false })
    busyAction = action === 'canvas.commit.open' ? 'commit:' + args.hash : action
    if (action === 'inline-graph.scope' && state) state.scope = args.scope
    updateButtons(); renderStatus(); return result
  }
  function clearBusy(action, args) { var pending = action === 'canvas.commit.open' ? 'commit:' + args.hash : action; if (busyAction === pending) { busyAction = null; updateButtons(); renderStatus() } }
  function updateTheme() {}
  function setDispatcher(fn) { if (fn !== null && typeof fn !== 'function') throw new TypeError('Dispatcher must be a function or null'); dispatcher = fn }
  function update(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new TypeError('Inline graph data must be an object')
    if (data.version !== 1) throw new Error('Unsupported inline graph data version')
    state = { version: 1, locale: data.locale === 'en' ? 'en' : 'zh', repoReady: data.repoReady === true, repoName: text(data.repoName, 'Git Panel'), branch: text(data.branch), scope: data.scope === 'branch' ? 'branch' : 'all', total: number(data.total, array(data.commits).length), hasMore: data.hasMore === true, error: text(data.error) }
    locale = state.locale
    commits = array(data.commits).filter(function (commit) { return commit && typeof commit === 'object' && typeof commit.hash === 'string' && commit.hash.length > 0 && typeof commit.src === 'string' && commit.src.indexOf('data:image/png;base64,') === 0 }).slice(0, 120)
    state.shown = number(data.shown, commits.length); busyAction = null
    $('page-title').textContent = tr('title'); document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN'; document.title = tr('title')
    $('home').setAttribute('aria-label', tr('home')); $('scope-all').textContent = tr('all'); $('scope-branch').textContent = tr('branch'); $('more').textContent = tr('more')
    $('images').setAttribute('aria-label', tr('label')); $('repo-name').textContent = state.repoName; $('branch').textContent = state.branch; $('branch').hidden = !state.branch
    $('error').textContent = state.error; $('error').hidden = !state.error
    buildImages(); updateButtons(); renderStatus()
  }
  function buildImages() {
    var fragment = document.createDocumentFragment()
    commits.forEach(function (commit) {
      var button = make('button', 'commit-image'); button.type = 'button'; button.dataset.hash = commit.hash
      button.setAttribute('aria-label', commit.alt || commit.subject || commit.short)
      var image = document.createElement('img'); image.src = commit.src; image.alt = commit.alt || commit.subject || commit.short; image.loading = 'lazy'; image.decoding = 'async'
      button.appendChild(image); button.addEventListener('click', function () { dispatch('canvas.commit.open', { hash: commit.hash }) }); fragment.appendChild(button)
    })
    $('images').replaceChildren(fragment)
  }
  function updateButtons() {
    var busy = !!busyAction, ready = state && state.repoReady
    $('refresh').disabled = busy || !ready; $('refresh').textContent = busyAction === 'inline-graph.refresh' ? tr('busy') : tr('refresh')
    $('scope-all').disabled = busy || !ready; $('scope-branch').disabled = busy || !ready
    $('scope-all').setAttribute('aria-pressed', String(!state || state.scope === 'all')); $('scope-branch').setAttribute('aria-pressed', String(!!state && state.scope === 'branch'))
    $('more').disabled = busy || !ready || !state.hasMore; $('more').hidden = !state || !state.hasMore || !commits.length; $('more').textContent = busyAction === 'inline-graph.more' ? tr('busy') : tr('more'); $('home').disabled = busyAction === 'nav.home'
    var buttons = $('images').querySelectorAll('.commit-image'); Array.prototype.forEach.call(buttons, function (button) { button.disabled = busy || !ready; button.setAttribute('aria-busy', String(busyAction === 'commit:' + button.dataset.hash)) })
    $('count').textContent = state ? tr('count').replace('{shown}', state.shown).replace('{total}', state.total) : ''
  }
  function renderStatus() {
    var message = ''
    if (!state) message = tr('waiting'); else if (!state.repoReady) message = tr('notReady'); else if (!commits.length) message = state.error ? '' : tr('empty')
    if (busyAction && !message) message = tr('busy')
    $('status').textContent = message; $('status').hidden = !message; $('end').hidden = !state || !state.repoReady || !commits.length || state.hasMore; $('end').textContent = tr('end')
  }
  function switchScope(next) { dispatch('inline-graph.scope', { scope: next }) }
  $('home').onclick = function () { dispatch('nav.home', {}) }; $('refresh').onclick = function () { dispatch('inline-graph.refresh', {}) }
  $('scope-all').onclick = function () { switchScope('all') }; $('scope-branch').onclick = function () { switchScope('branch') }
  $('more').onclick = function () { dispatch('inline-graph.more', {}) }
  window.GitInlineGraph = { update: update, updateTheme: updateTheme, setDispatcher: setDispatcher, dispatch: dispatch }
})()
