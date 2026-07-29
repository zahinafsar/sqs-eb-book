/* ============================================================
   Book shell: routing, TOC, search, progress, theme
   ============================================================ */
(function () {
  var chapters = BOOK.chapters;
  var content = document.getElementById('content');
  var tocEl = document.getElementById('toc');
  var sidebar = document.getElementById('sidebar');
  var miniToc = document.getElementById('mini-toc');
  var current = 0;

  var STORE = 'easyws-book-v1';
  var state = load();

  function load() {
    try { return JSON.parse(localStorage.getItem(STORE)) || { read: {}, theme: 'dark' }; }
    catch (e) { return { read: {}, theme: 'dark' }; }
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) {}
  }

  /* ---------- theme ---------- */
  document.documentElement.setAttribute('data-theme', state.theme || 'dark');
  document.getElementById('theme-toggle').onclick = function () {
    state.theme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    save();
  };

  /* ---------- TOC ---------- */
  function buildToc() {
    var html = '';
    var part = null;
    chapters.forEach(function (c, i) {
      if (c.part && c.part !== part) {
        part = c.part;
        html += '<div class="toc-part">' + part + '</div>';
      }
      html += '<div class="toc-item" data-i="' + i + '" data-search="' + (c.title + ' ' + (c.blurb || '')).toLowerCase().replace(/"/g, '') + '">' +
        '<span class="toc-num">' + (c.num != null ? c.num : '') + '</span>' +
        '<span class="toc-label">' + c.title + '</span>' +
        '<span class="toc-check">✓</span></div>';
    });
    tocEl.innerHTML = html;
    Array.prototype.forEach.call(tocEl.querySelectorAll('.toc-item'), function (el) {
      el.onclick = function () { go(+el.getAttribute('data-i')); };
    });
    document.getElementById('read-total').textContent = chapters.length;
    refreshToc();
  }

  function refreshToc() {
    Array.prototype.forEach.call(tocEl.querySelectorAll('.toc-item'), function (el) {
      var i = +el.getAttribute('data-i');
      el.classList.toggle('active', i === current);
      el.classList.toggle('read', !!state.read[chapters[i].id]);
    });
    var n = chapters.filter(function (c) { return state.read[c.id]; }).length;
    document.getElementById('read-count').textContent = n;
  }

  /* ---------- render ---------- */
  function go(i, noScroll) {
    if (i < 0 || i >= chapters.length) return;
    current = i;
    var c = chapters[i];
    var body = typeof c.html === 'function' ? c.html() : c.html;

    content.innerHTML =
      (c.num != null ? '<div class="ch-kicker">Chapter ' + c.num + (c.part ? ' · ' + c.part : '') + '</div>' : '') +
      '<h1>' + c.title + '</h1>' +
      (c.blurb ? '<p class="lede">' + c.blurb + '</p>' : '') +
      body;

    state.read[c.id] = true;
    save();
    refreshToc();
    buildMiniToc();
    wireContent();
    WIDGETS.mountAll(content);
    updatePager();
    location.hash = c.id;
    if (!noScroll) window.scrollTo(0, 0);
    sidebar.classList.remove('open');
    document.body.classList.remove('nav-open');
    var active = tocEl.querySelector('.toc-item.active');
    if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest' });
  }

  function updatePager() {
    var prev = document.getElementById('prev-btn');
    var next = document.getElementById('next-btn');
    prev.disabled = current === 0;
    next.disabled = current === chapters.length - 1;
    prev.querySelector('.pager-title').textContent = current > 0 ? chapters[current - 1].title : '';
    next.querySelector('.pager-title').textContent = current < chapters.length - 1 ? chapters[current + 1].title : '';
  }
  document.getElementById('prev-btn').onclick = function () { go(current - 1); };
  document.getElementById('next-btn').onclick = function () { go(current + 1); };

  /* ---------- in-chapter behaviours ---------- */
  function wireContent() {
    Array.prototype.forEach.call(content.querySelectorAll('[data-copy]'), function (b) {
      b.onclick = function () {
        var pre = b.closest('.code').querySelector('code');
        var txt = pre.innerText;
        if (navigator.clipboard) navigator.clipboard.writeText(txt);
        b.textContent = 'copied';
        setTimeout(function () { b.textContent = 'copy'; }, 1400);
      };
    });

    Array.prototype.forEach.call(content.querySelectorAll('[data-wrap]'), function (b) {
      b.onclick = function () {
        var box = b.closest('.code');
        box.classList.toggle('wrap');
        b.textContent = box.classList.contains('wrap') ? 'nowrap' : 'wrap';
      };
    });

    Array.prototype.forEach.call(content.querySelectorAll('[data-quiz] .q-opt'), function (b) {
      b.onclick = function () {
        var item = b.closest('.q-item');
        Array.prototype.forEach.call(item.querySelectorAll('.q-opt'), function (x) {
          x.classList.remove('right', 'wrong');
          if (x.getAttribute('data-correct') === 'true') x.classList.add('right');
        });
        if (b.getAttribute('data-correct') !== 'true') b.classList.add('wrong');
        item.querySelector('.q-exp').classList.add('show');
      };
    });

    Array.prototype.forEach.call(content.querySelectorAll('[data-goto]'), function (el) {
      el.onclick = function () {
        var id = el.getAttribute('data-goto');
        var idx = chapters.map(function (c) { return c.id; }).indexOf(id);
        if (idx >= 0) go(idx);
      };
    });
  }

  /* ---------- mini toc ---------- */
  var headings = [];
  function buildMiniToc() {
    headings = Array.prototype.slice.call(content.querySelectorAll('h2'));
    if (headings.length < 2) { miniToc.innerHTML = ''; return; }
    var html = '<div class="mt-head">On this page</div>';
    headings.forEach(function (hh, i) {
      if (!hh.id) hh.id = 'sec-' + i;
      html += '<a href="#' + hh.id + '" data-h="' + i + '">' + hh.textContent + '</a>';
    });
    miniToc.innerHTML = html;
    Array.prototype.forEach.call(miniToc.querySelectorAll('a'), function (a) {
      a.onclick = function (e) {
        e.preventDefault();
        var t = document.getElementById(a.getAttribute('href').slice(1));
        if (t) window.scrollTo({ top: t.offsetTop - 20, behavior: 'smooth' });
      };
    });
  }

  /* ---------- scroll: progress + active heading ---------- */
  window.addEventListener('scroll', function () {
    var max = document.body.scrollHeight - window.innerHeight;
    var pct = max > 0 ? (window.scrollY / max) * 100 : 0;
    document.getElementById('progress-fill').style.width = pct + '%';

    var y = window.scrollY + 90;
    var active = -1;
    headings.forEach(function (hh, i) { if (hh.offsetTop <= y) active = i; });
    Array.prototype.forEach.call(miniToc.querySelectorAll('a'), function (a) {
      a.classList.toggle('active', +a.getAttribute('data-h') === active);
    });
  }, { passive: true });

  /* ---------- search ---------- */
  document.getElementById('search').oninput = function () {
    var v = this.value.toLowerCase().trim();
    Array.prototype.forEach.call(tocEl.querySelectorAll('.toc-item'), function (el) {
      el.classList.toggle('hidden', v && el.getAttribute('data-search').indexOf(v) === -1);
    });
    Array.prototype.forEach.call(tocEl.querySelectorAll('.toc-part'), function (el) {
      el.style.display = v ? 'none' : '';
    });
  };

  /* ---------- nav toggle + keys ---------- */
  document.getElementById('nav-toggle').onclick = function () {
    sidebar.classList.toggle('open');
    document.body.classList.toggle('nav-open', sidebar.classList.contains('open'));
  };
  document.getElementById('reset-progress').onclick = function () {
    state.read = {};
    save();
    refreshToc();
  };
  document.addEventListener('keydown', function (e) {
    if (/input|textarea/i.test(e.target.tagName)) {
      if (e.key === 'Escape') e.target.blur();
      return;
    }
    if (e.key === 'ArrowRight' || e.key === 'j') go(current + 1);
    if (e.key === 'ArrowLeft' || e.key === 'k') go(current - 1);
    if (e.key === '/') { e.preventDefault(); document.getElementById('search').focus(); }
  });

  /* ---------- boot ---------- */
  buildToc();
  var start = 0;
  if (location.hash) {
    var idx = chapters.map(function (c) { return c.id; }).indexOf(location.hash.slice(1));
    if (idx >= 0) start = idx;
  }
  go(start);
  window.addEventListener('hashchange', function () {
    var idx = chapters.map(function (c) { return c.id; }).indexOf(location.hash.slice(1));
    if (idx >= 0 && idx !== current) go(idx);
  });
})();
