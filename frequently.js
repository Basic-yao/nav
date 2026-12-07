/**
 * 常用网站 —— 按点击频次排序的常用站点分组
 *
 * 1. 点击任意站内卡片计数 +1（只读，不拦截原有跳转），存 localStorage
 * 2. 侧栏首位「☆ 常用网站」入口，按次数降序展示全部记录过的站点
 * 3. 点标题区星星或「常用网站」文字 → 确认后清空统计
 *
 * ★ 常用页滚动容器：常用页是自己重写 #content.innerHTML 的，不继承 app.js
 *   那套「.main 内部滚动」结构。内容不够一屏时滚动链会冒泡到 body，触发整页
 *   橡皮筋回弹，搜索栏和卡片一起上移。修法是渲染完把 bar + grid 整体搬进
 *   自建的 .freq-scroller 容器（样式由 JS 注入），把滚动拦在内容区内。
 *
 * ★ 侧栏「后台管理」入口：插在 #navList 里「深色模式」正上方，指向 admin.html。
 *   去掉 a 标签下划线，窄屏只留齿轮。
 */
(function () {
  'use strict';

  var KEY       = 'nav_click_stats_v1';
  var IDLE_DAYS = 30;     // 超过 30 天没点，自动淘汰
  var MAX       = 24;     // 最多显示几个
  function forEach(list, fn) { Array.prototype.forEach.call(list, fn); }

  var GROUP_NAME = '常用网站';
  var STAR = '<svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>';

  /* ============ ★ 常用页滚动容器 ============
     不碰 styles.css，由 JS 自己注入一段样式；只作用于常用页，
     其它分类继续走 app.js 原有的 .main 滚动，行为完全不变。 */
  var SCROLL_CLS = 'freq-scroller';
  var SCROLL_STYLE_ID = 'freq-scroll-style';
  function ensureScrollStyle() {
    if (document.getElementById(SCROLL_STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = SCROLL_STYLE_ID;
    s.textContent =
      /* height:100% 锁死高度，overflow-y:auto 让内容在自己内部滚，
         overscroll-behavior-y:contain 阻止滚动链冒泡到 body 触发整页回弹 */
      '.' + SCROLL_CLS + '{height:100%;overflow-y:auto;overscroll-behavior-y:contain;' +
      '-webkit-overflow-scrolling:touch;}';
    document.head.appendChild(s);
  }
  /* 把 #content 里当前的子节点整体搬进滚动容器。
     content.innerHTML = ... 是整段覆盖，旧容器会被一起清掉，所以重画时不会嵌套叠加。 */
  function wrapContentInScroller(content) {
    ensureScrollStyle();
    var box = document.createElement('div');
    box.className = SCROLL_CLS;
    while (content.firstChild) box.appendChild(content.firstChild);
    content.appendChild(box);
    return box;
  }

  /* ============ 统计读写 ============ */
  function load() {
    try {
      var o = JSON.parse(localStorage.getItem(KEY));
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    } catch (e) { return {}; }
  }
  function save(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }
  var stats = load();

  /* ============ 采集点击（只读，不拦截跳转） ============ */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var main = t.closest('.card-main');
    if (!main) return;
    var card = main.closest('.card');
    if (!card) return;
    if (card.getAttribute('data-freq-card') === '1') return;   // 常用页内的卡片不重复计数
    if (card.querySelector('.card-edit-input')) return;         // 编辑态跳过
    var cat = card.getAttribute('data-cat') || '';
    var tEl = card.querySelector('.card-title');
    var title = tEl ? tEl.textContent.trim() : '';
    if (!cat || !title) return;

    var k = cat + '||' + title;
    var v = stats[k] || { c: 0, t: 0 };
    v.c = (v.c || 0) + 1;
    v.t = Date.now();
    stats[k] = v;
    save(stats);
  }, true);

  /* ============ 排序 ============ */
  function rank() {
    var now = Date.now(), out = [];
    for (var k in stats) {
      if (!stats.hasOwnProperty(k)) continue;
      var v = stats[k];
      if (!v || !v.c) continue;
      if ((now - (v.t || 0)) / 86400000 > IDLE_DAYS) continue;
      out.push({ key: k, count: v.c, time: v.t || 0 });
    }
    /* 次数多的在前；次数相同则最后点的那个在前 */
    out.sort(function (a, b) {
      return (b.count - a.count) || (b.time - a.time);
    });
    return out.slice(0, MAX);
  }

  /* 从当前 DOM 反查卡片原始数据（含图标、描述、真实 URL） */
  function indexFromDOM() {
    var idx = {};
    forEach(document.querySelectorAll('#content .card[data-cat]'), function (card) {
      if (card.getAttribute('data-freq-card') === '1') return;
      var tEl = card.querySelector('.card-title');
      if (!tEl) return;
      var img  = card.querySelector('.card-icon img');
      var main = card.querySelector('.card-main');
      var cat  = card.getAttribute('data-cat') || '';
      var descEl = card.querySelector('.card-desc');
      idx[cat + '||' + tEl.textContent.trim()] = {
        cat:   cat,
        title: tEl.textContent.trim(),
        icon:  img ? img.src : '',
        desc:  descEl ? descEl.textContent.trim() : '',
        url:   extractURL(main)
      };
    });
    return idx;
  }

  /* 真实 URL：优先 .card-url 文本，再退到 onclick="window.open('...')" */
  function extractURL(main) {
    if (!main) return '';
    var uEl = main.querySelector ? main.querySelector('.card-url') : null;
    if (uEl) {
      var txt = (uEl.textContent || '').trim();
      if (txt) return txt;
    }
    var oc = main.getAttribute('onclick') || '';
    var m = /window\.open\(\s*['"]([^'"]+)['"]/.exec(oc);
    return m ? m[1] : '';
  }

  /* ============ 组装虚拟分组 ============ */
  function buildGroup() {
    var idx  = indexFromDOM();
    var list = rank().filter(function (r) { return idx[r.key]; }).map(function (r) {
      var it = idx[r.key];
      it.count = r.count;
      return it;
    });
    if (!list.length) return null;

    var links = list.map(function (it) {
      return {
        title: it.title,
        icon:  it.icon,
        desc:  it.desc,
        url:   it.url,
        freqCount: it.count
      };
    });

    return { category: GROUP_NAME, icon: STAR, links: links, isFrequent: true };
  }

  function statsCount() {
    var n = 0;
    for (var k in stats) if (stats.hasOwnProperty(k)) n++;
    return n;
  }

  /* ============ 方案A：包装 window.renderContent ============ */
  var wrapped = false;
  function wrapRender() {
    if (typeof window.renderContent !== 'function') return false;
    var orig = window.renderContent;
    window.renderContent = function (data) {
      var nd = null, inserted = false;
      try {
        if (!Array.isArray(data) && Array.isArray(window.navData) && !window.__freqBusy) {
          nd = window.navData;
          var mode = viewMode();
          if (mode === 'all') {
            var g = buildGroup();
            if (g) { nd.unshift(g); inserted = true; }
          }
        }
      } catch (e) {}

      var r;
      try {
        window.__freqBusy = true;
        r = orig.apply(this, arguments);
      } finally {
        window.__freqBusy = false;
        if (inserted && nd) { try { nd.shift(); } catch (e2) {} }
      }

      try { decorate(); } catch (e3) {}
      return r;
    };
    wrapped = true;
    return true;
  }

  /* 当前视图：全部 / 单分组 / 其它 */
  function viewMode() {
    var nav = document.querySelector('#navList .nav-item.active') ||
              document.querySelector('.nav-item.active');
    if (!nav) return 'all';
    var t = nav.textContent || '';
    if (t.indexOf(GROUP_NAME) >= 0) return 'freq';
    return 'single';
  }

  /* ============ 方案B：#content 观察器兜底 ============ */
  function observeContent() {
    var content = document.getElementById('content');
    if (!content || typeof MutationObserver !== 'function') return;
    var busy = false;
    new MutationObserver(function () {
      if (busy) return;
      busy = true;
      try { injectGroup(); decorate(); } catch (e) {}
      setTimeout(function () { busy = false; }, 60);
    }).observe(content, { childList: true });
  }

  function injectGroup() {
    if (wrapped) return;                       // 方案A 生效时不需要
    if (window.__freqBusy) return;
    var content = document.getElementById('content');
    if (!content) return;
    if (content.querySelector('.section-title[data-freq-title="1"]')) return;
    if (viewMode() !== 'all') return;
    var g = buildGroup();
    if (!g) return;
    var host = document.createElement('div');
    host.setAttribute('data-freq-host', '1');
    host.innerHTML = sectionHTML(g);
    window.__freqBusy = true;
    content.insertBefore(host, content.firstChild);
    window.__freqBusy = false;
    decorateHost(host);
    bindTitle(host.querySelector('.section-title'));
  }

  /* ============ 渲染 ============ */
  function sectionHTML(g) {
    var h = '<div class="section-title" data-freq-title="1">' +
              STAR + '<span class="freq-title-txt">' + GROUP_NAME + '</span>' +
            '</div>' +
            '<div class="grid">';
    g.links.forEach(function (l) {
      h += '<div class="card" data-cat="' + escapeAttr(l.cat || '') + '" data-freq-card="1">' +
             '<div class="card-main"' + (l.url ? ' data-freq-url="' + escapeAttr(l.url) + '"' : '') + '>' +
               '<div class="card-icon">' + iconHTML(l) + '</div>' +
               '<div class="card-body">' +
                 '<div class="card-title">' + escapeHTML(l.title) + '</div>' +
                 '<div class="card-desc">' + escapeHTML(l.desc || '') + '</div>' +
               '</div>' +
             '</div>' +
           '</div>';
    });
    h += '</div>';
    return h;
  }

  /* 常用页的卡片点击：用捕获阶段自己打开，不给 app.js 重复计数的机会 */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var card = t.closest('.card[data-freq-card="1"]');
    if (!card) return;
    var main = t.closest('.card-main');
    if (!main) return;
    var url = main.getAttribute('data-freq-url');
    if (!url) return;
    if (main.getAttribute('onclick')) { e.stopPropagation(); return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    window.open(url, '_blank');
  }, true);

  /* 给 app.js 渲染出的常用组补标记与跳转 URL */
  function decorate() {
    var titles = document.querySelectorAll('.section-title[data-freq-title="1"]');
    forEach(titles, function (h) {
      var grid = h.nextElementSibling;
      if (!grid || !grid.classList || !grid.classList.contains('grid')) return;
      forEach(grid.querySelectorAll('.card'), function (card) {
        card.setAttribute('data-freq-card', '1');
        var main = card.querySelector('.card-main');
        var tEl  = card.querySelector('.card-title');
        if (!main) return;
        var url = extractURL(main);
        if (url) {
          main.setAttribute('data-freq-url', url);
          main.removeAttribute('onclick');        // 防止 app.js 的 onclick 再开一次
        }
      });
      /* app.js 渲染出的标题文字也打上标记，让重置锚点只落在文字和星星上 */
      var txt = h.querySelector('span');
      if (txt) txt.classList.add('freq-title-txt');
      bindTitle(h);
    });
  }

  function decorateHost(host) {
    forEach(host.querySelectorAll('.card'), function (card) {
      card.setAttribute('data-freq-card', '1');
    });
  }

  /* ★ 标题点击 = 重置统计（带确认） */
  function bindTitle(h) {
    if (!h || h.getAttribute('data-freq-bound') === '1') return;
    h.setAttribute('data-freq-bound', '1');

    /* 只有 svg 星星 和「常用网站」文字本身可点；整行空白处不响应 */
    forEach(h.querySelectorAll('svg, .freq-title-txt'), function (el) {
      el.setAttribute('data-freq-reset', '1');
      el.setAttribute('title', '点击清空常用网站统计');
      el.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        if (!statsCount()) return;
        if (!window.confirm('清空「常用网站」的全部点击统计？\n（当前共 ' + statsCount() + ' 条记录）')) return;
        stats = {};
        save(stats);
        refreshView();
      });
    });
  }

  function refreshView() {
    if (typeof window.renderContent === 'function' && wrapped) {
      try { window.renderContent(); return; } catch (e) {}
    }
    var all = document.querySelector('#navList .nav-item');
    if (all && all.click) { try { all.click(); return; } catch (e2) {} }
    window.location.reload();
  }

  /* ============ 小工具 ============ */
  function iconHTML(l) {
    if (!l.icon) {
      return '<span class="card-fallback">' + escapeHTML(l.title.charAt(0) || '?') + '</span>';
    }
    var tpl = '<img src="' + escapeAttr(l.icon) + '" alt="" onerror="FREQ_FB(this,&quot;@@TXT@@&quot;)">';
    return tpl.replace(/@@TXT@@/g, escapeHTML(l.title.charAt(0) || '?'));
  }
  /* 图标加载失败 → 换成文字占位（全局函数，供上面的内联 onerror 调用） */
  window.FREQ_FB = function (img, ch) {
    try {
      var s = document.createElement('span');
      s.className = 'card-fallback';
      s.textContent = ch || '?';
      if (img && img.parentNode) img.parentNode.replaceChild(s, img);
    } catch (e) {}
  };
  function escapeHTML(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function escapeAttr(s) { return escapeHTML(s); }

  var SIDE_ID = 'freqSideEntry';
  var ADMIN_ID = 'adminSideEntry';
  var ADMIN_URL = 'https://basic-yao.github.io/nav/admin.html';
  var ADMIN_GEAR = '<svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18">' +
    '<path d="M19.14 12.94c.04-.31.06-.63.06-.94 0-.31-.02-.63-.06-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84a.48.48 0 0 0-.48.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.49.49 0 0 0-.59.22L2.74 8.81a.48.48 0 0 0 .12.61l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.14.24.41.31.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.48-.41l.36-2.54c.59-.24 1.13-.57 1.62-.94l2.39.96c.18.09.45.02.59-.22l1.92-3.32a.49.49 0 0 0-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z"/>' +
    '</svg>';

  /* 排序：点过 1 次即进入侧栏常用页，按次数降序 */
  function rankForSide() {
    var now = Date.now(), out = [];
    for (var k in stats) {
      if (!stats.hasOwnProperty(k)) continue;
      var v = stats[k];
      if (!v || !v.c) continue;
      if ((now - (v.t || 0)) / 86400000 > IDLE_DAYS) continue;
      out.push({ key: k, count: v.c, time: v.t || 0 });
    }
    /* 与 rank() 同一套规则：次数降序，同次数按最后点击时间降序 */
    out.sort(function (a, b) {
      return (b.count - a.count) || (b.time - a.time);
    });
    return out;
  }

  /* 从 nav.json 建全量索引（与 app.js 同一数据源，保证和原分组数据一致） */
  var fullCache = null, fullReady = false, collecting = false;
  function buildFullIndex(list) {
    var idx = {};
    forEach(list, function (g) {
      forEach(g.links || [], function (l) {
        var k = g.category + '||' + l.title;
        if (!idx[k]) {
          idx[k] = { cat: g.category, title: l.title, icon: l.icon || '',
                     desc: l.desc || '', url: l.url || '' };
        }
      });
    });
    return idx;
  }
  function ensureFull(cb) {
    if (fullReady) { cb(fullCache); return; }
    readNavJson(function (list) {
      if (list) { fullCache = buildFullIndex(list); fullReady = true; cb(fullCache); return; }
      collectViaSidebar(function () { cb(fullCache || {}); });
    });
  }
  function readNavJson(done) {
    var settled = false;
    function finish(v) { if (settled) return; settled = true; done(v); }
    try {
      var x = new XMLHttpRequest();
      x.open('GET', 'nav.json', true);
      x.onreadystatechange = function () {
        if (x.readyState !== 4) return;
        // 兼容裸数组 [{category,...}] 与 {groups:[...]} 两种形态
        if (x.status === 200 || x.status === 0) {
          try {
            var o = JSON.parse(x.responseText);
            var g = Array.isArray(o) ? o : ((o && o.groups) || null);
            if (g && g.length) { finish(g); return; }
          } catch (e) {}
          finish(null);
        } else finish(null);
      };
      x.onerror = function () { finish(null); };
      x.send();
    } catch (e) { finish(null); }
    setTimeout(function () { finish(null); }, 4000);
  }
  /* 兜底：借 app.js 逐组渲染，从 DOM 读取（本地 file:// 协议下 fetch 不可用） */
  function collectViaSidebar(done) {
    if (collecting) { done(); return; }
    var items = document.querySelectorAll('#navList .nav-item');
    if (!items.length || document.readyState !== 'complete') { done(); return; }
    collecting = true;
    var idx = {}, i = 0;
    (function next() {
      if (i >= items.length) {
        setTimeout(function () {
          scanDOM(idx); fullCache = idx; fullReady = true; collecting = false;
          done();
        }, 120);
        return;
      }
      var it = items[i++];
      try { it.click(); } catch (e) {}
      setTimeout(function () { scanDOM(idx); next(); }, 90);
    })();
  }
  function scanDOM(idx) {
    forEach(document.querySelectorAll('#content .card[data-cat]'), function (card) {
      if (card.getAttribute('data-freq-card') === '1') return;
      var tEl = card.querySelector('.card-title');
      if (!tEl) return;
      var k = (card.getAttribute('data-cat') || '') + '||' + tEl.textContent.trim();
      if (idx[k]) return;
      var img = card.querySelector('.card-icon img');
      var dEl = card.querySelector('.card-desc');
      idx[k] = { cat: card.getAttribute('data-cat') || '', title: tEl.textContent.trim(),
                 icon: img ? img.src : '', desc: dEl ? dEl.textContent.trim() : '',
                 url: extractURL(card.querySelector('.card-main')) };
    });
  }

  /* 常用页卡片 HTML（复用原有 iconHTML / escapeHTML / escapeAttr） */
  function sideCardHTML(it) {
    return '<div class="card" data-cat="' + escapeAttr(it.cat) + '" data-freq-card="1">' +
             '<div class="card-main" data-freq-url="' + escapeAttr(it.url || '') + '">' +
               '<div class="card-icon">' + iconHTML(it) + '</div>' +
               '<div class="card-body">' +
                 '<div class="card-title">' + escapeHTML(it.title) + '</div>' +
                 '<div class="card-desc">' + escapeHTML(it.desc || '') +
                   (it.count > 1 ? ' · ' + it.count + ' 次' : '') + '</div>' +
               '</div>' +
             '</div>' +
           '</div>';
  }

  /* 渲染常用页（只在入口处于 active 时写入，绝不覆盖别的分组） */
  function renderFrequentPage() {
    var content = document.getElementById('content');
    if (!content) return;
    /* 数据在手则同步直出（无空白闪烁）；否则先画读取提示，取到后再替换 */
    if (fullReady) { drawFrequentPage(fullCache); return; }
    /* 顺手抹掉早期版本写进地址栏的 #常用网站（只抹这一段，别的 hash 不碰） */
    try {
      if (decodeURIComponent(location.hash || '').replace(/^#/, '') === GROUP_NAME && history.replaceState) {
        history.replaceState(null, '', location.pathname + location.search);
      }
    } catch (eH) {}
    /* #content 顶部约 212px 是搜索区，居中基准取卡片网格区域，视觉上才落在正中 */
    content.style.position = 'relative';
    content.innerHTML = '<div class="section-title" data-freq-title="1">' +
                        STAR + '<span class="freq-title-txt">' + GROUP_NAME + '</span></div>' +
                        '<div data-freq-loading="1" style="position:absolute;left:0;right:0;top:200px;bottom:0;' +
                        'display:flex;align-items:center;justify-content:center;text-align:center;' +
                        'opacity:.55;font-size:14px;line-height:1.9">正在读取站点数据…</div>';
    bindTitle(content.querySelector('.section-title[data-freq-title="1"]'));
    ensureFull(function (idx) { drawFrequentPage(idx); });
  }

  function drawFrequentPage(idx) {
    var content = document.getElementById('content');
    if (!content) return;
    /* 守门：侧栏常用入口处于 active（用户确实在看常用页）才画 */
    var me0 = document.getElementById(SIDE_ID);
    if (me0 && !me0.classList.contains('active')) return;
    (function () {
      var rows = rankForSide(), html = '', hit = 0;
      forEach(rows, function (r) {
        var it = idx[r.key];
        if (!it) return;
        hit++;
        it.count = r.count;
        html += sideCardHTML(it);
      });
      var bar = '<div class="section-title" data-freq-title="1">' +
                  STAR + '<span class="freq-title-txt">' + GROUP_NAME + '</span>' +
                  '<span style="margin-left:auto;font-size:12px;opacity:.55">' +
                    (hit ? '共 ' + hit + ' 个 · 点击标题可重置' : '') + '</span>' +
                '</div>';
      if (!hit) {
        content.style.position = 'relative';
        html = '<div style="position:absolute;left:0;right:0;top:200px;bottom:0;' +
                 'display:flex;align-items:center;justify-content:center;text-align:center;opacity:.6;' +
                 'font-size:14px;line-height:1.9">' +
                 '点开几个网站后，这里会按使用频次<br>自动排序' +
                 (fullReady ? '（已记录 ' + rows.length + ' 条，暂无匹配）' : '') +
               '</div>';
      }
      content.innerHTML = bar + '<div class="grid" data-freq-page="1">' + html + '</div>';
      /* 把 bar + grid 整体搬进自建滚动容器，避免短列表时冒泡到 body 带着搜索栏一起上移 */
      wrapContentInScroller(content);
      bindTitle(content.querySelector('.section-title[data-freq-title="1"]'));
      // app.js 的 renderContent 是 async，可能晚几毫秒盖掉常用页 → 本轮结束后复查并重画
      setTimeout(function () {
        var c = document.getElementById('content');
        if (!c) return;
        if (c.querySelector('[data-freq-page="1"]')) return;
        if (!c.children.length) return;
        if (window.__freqView) return;   /* 入口的 setTimeout 已负责重画，避免重复 */
        drawFrequentPage(fullCache);
      }, 0);
    })();
  }

  /* 侧栏入口：插到 #navList 第一位 */
  function mountSideEntry() {
    var nav = document.getElementById('navList');
    if (!nav || document.getElementById(SIDE_ID)) return true;
    var div = document.createElement('div');
    div.className = 'nav-item';
    div.id = SIDE_ID;
    div.dataset.cat = GROUP_NAME;
    /* 结构与 app.js renderSidebar 一致，样式继承 styles.css 既有规则 */
    div.innerHTML = '<div class="nav-parent"><span class="nav-icon">' + STAR +
                    '</span><span class="nav-title">' + GROUP_NAME + '</span></div>';
    /* 显式 onclick：不依赖冒泡，点击必定响应 */
    div.onclick = function (e) {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      clearSideActive();
      div.classList.add('active');
      renderFrequentPage();
      try { if ('currentView' in window) window.currentView = GROUP_NAME; } catch (e1) {}
      setTimeout(function () {
        try { if ('currentView' in window) window.currentView = GROUP_NAME; } catch (e3) {}
        var me = document.getElementById(SIDE_ID);
        if (me && !me.classList.contains('active')) return;
        var c = document.getElementById('content');
        /* 内容区若已被别的分类盖掉 → 重画一次常用页 */
        if (c && !c.querySelector('[data-freq-page="1"]')) renderFrequentPage();
      }, 0);
      try { window.scrollTo(0, 0); } catch (e2) {}
    };
    nav.insertBefore(div, nav.firstChild);
    return true;
  }

  function clearSideActive() {
    forEach(document.querySelectorAll('#navList .nav-item.active'), function (n) {
      n.classList.remove('active');
    });
  }

  /* ============ ★ 侧栏「后台管理」入口（插在「深色模式」正上方） ============
     「深色模式」和导航列表同属 #navList，所以直接插进 #navList、排在它前面。
     结构复用 .nav-item，样式只作用于本 ID：去掉 a 标签下划线，
     窄屏（手机折叠侧栏）隐藏文字只留齿轮，与其余分类的图标态一致。 */
  function findThemeBtn() {
    var byId = document.getElementById('btnTheme');
    if (byId) return byId;
    var nav = document.getElementById('navList') || document;
    var all = nav.querySelectorAll('.nav-item, button, a, div');
    for (var i = 0; i < all.length; i++) {
      if ((all[i].textContent || '').trim().indexOf('深色模式') >= 0) return all[i];
    }
    return null;
  }

  var ADMIN_STYLE_ID = 'admin-entry-style';
  function ensureAdminStyle() {
    if (document.getElementById(ADMIN_STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = ADMIN_STYLE_ID;
    s.textContent =
      /* 1. 去掉 a 标签默认下划线，字色与普通导航条目一致 */
      '#' + ADMIN_ID + '{text-decoration:none;color:inherit;cursor:pointer;}' +
      '#' + ADMIN_ID + ':hover{text-decoration:none;color:inherit;}' +
      '#' + ADMIN_ID + ' .nav-title{text-decoration:none;}' +
      /* 2. 窄屏（手机折叠侧栏）只留齿轮，文字收起并居中 */
      '@media (max-width:768px){' +
        '#' + ADMIN_ID + ' .nav-title{display:none!important;}' +
        '#' + ADMIN_ID + ' .nav-parent{justify-content:center;}' +
      '}';
    document.head.appendChild(s);
  }

  function mountAdminEntry() {
    if (document.getElementById(ADMIN_ID)) return true;
    var nav = document.getElementById('navList');
    if (!nav) return false;
    ensureAdminStyle();

    var a = document.createElement('a');
    a.id = ADMIN_ID;
    a.className = 'nav-item';        // 沿用导航条目样式，PC 端与其它分类一致
    a.href = ADMIN_URL;
    a.title = '打开后台管理页（新标签）';
    a.target = '_blank';
    a.rel = 'noopener';
    a.innerHTML = '<div class="nav-parent"><span class="nav-icon">' + ADMIN_GEAR +
                  '</span><span class="nav-title">后台管理</span></div>';

    var theme = findThemeBtn();      // 找「深色模式」那个条目
    if (theme && theme.parentNode === nav) {
      nav.insertBefore(a, theme);    // ← 插到深色模式正上方
    } else {
      nav.appendChild(a);            // 找不到就退到底部
    }
    return true;
  }

  /* 地址栏不再写 #常用网站（app.js 从不消费它），并把遗留的抹回 '/' */
  function clearSelfHash() {
    try {
      var h = decodeURIComponent(location.hash || '').replace(/^#/, '');
      if (h === GROUP_NAME && history.replaceState) {
        history.replaceState(null, '', location.pathname + location.search);
      }
    } catch (e) {}
  }

  /* 观察器：app.js 重建侧栏后补回入口；高光被抢走时同步清掉自己的 */
  function hookSidebar() {
    var nav = document.getElementById('navList');
    if (!nav || typeof MutationObserver !== 'function') return;
    var busy = false;
    new MutationObserver(function () {
      if (busy) return;
      busy = true;
      try {
        if (!document.getElementById(SIDE_ID)) mountSideEntry();
        if (!document.getElementById(ADMIN_ID)) mountAdminEntry();
        var me = document.getElementById(SIDE_ID);
        var act = document.querySelector('#navList .nav-item.active');
        /* 只有别的分组被激活时才摘自己的高光；没有 active 时不动（避免误清） */
        if (me && act && act !== me) me.classList.remove('active');
      } catch (e) {}
      setTimeout(function () { busy = false; }, 50);
    }).observe(nav, { childList: true, subtree: true });
  }

  /* 重置后同时刷新侧栏常用页 */
  var _origRefresh = refreshView;
  refreshView = function () {
    var me = document.getElementById(SIDE_ID);
    if (me && me.classList.contains('active')) { renderFrequentPage(); return; }
    _origRefresh();
  };

  /* ============ 启动 ============ */
  function init() {
    try { wrapRender(); } catch (e) {}
    try { observeContent(); } catch (e) {}
    try { decorate(); } catch (e3) {}
    try { injectGroup(); } catch (e) {}
    try { mountSideEntry(); } catch (e) {}
    try { mountAdminEntry(); } catch (e) {}
    try { hookSidebar(); } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
  setTimeout(init, 800);
  setTimeout(init, 2500);
})();