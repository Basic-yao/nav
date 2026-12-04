/**
 * 常用网站 —— 主页首分组版（无顶部入口、无手动添加）
 *
 * 行为：
 *   1. 点击任意站内卡片 → 计数 +1（只读，不拦截原有跳转）
 *   2. 主页「全部」视图下，自动在内容区最前面插入一个「常用网站」分组
 *   3. 点击该分组标题「常用网站」四个字 → 确认后清空全部统计
 *
 * 对 app.js 零修改：
 *   - 优先包装 window.renderContent（在它拼 html 前把虚拟分组 unshift 进 navData）
 *   - 包装失败则退化为 #content 观察器，渲染完成后自行前置一组
 * 不写 nav.json，不改原始 navData（用完立刻 shift 回去）
 */
(function () {
  'use strict';

  var KEY       = 'nav_click_stats_v1';
  var MIN_COUNT = 2;      // 点满 2 次算「达标」；未满也显示，角标淡化
  var IDLE_DAYS = 30;     // 超过 30 天没点，自动淘汰
  var MAX       = 24;     // 最多显示几个
  var DEBUG     = false;   // 置 true 可重新打开 [常用] 调试日志
  function log() {
    if (!DEBUG) return;
    try { console.log.apply(console, ['[常用]'].concat(Array.prototype.slice.call(arguments))); } catch (e) {}
  }
  function forEach(list, fn) { Array.prototype.forEach.call(list, fn); }

  var GROUP_NAME = '常用网站';
  var STAR = '<svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>';

  /* ============ 统计读写 ============ */
  function load() {
    try {
      var o = JSON.parse(localStorage.getItem(KEY));
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    } catch (e) { return {}; }
  }
  function save(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }
  var stats = load();

  /* ============ 采集点击（只读，不拦截） ============
     常用页内部渲染出的卡片带 data-freq-card，不重复计数 */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var main = t.closest('.card-main');
    if (!main) return;
    var card = main.closest('.card');
    if (!card) return;
    if (card.getAttribute('data-freq-card') === '1') return;   // 常用页内，跳过
    if (card.querySelector('.card-edit-input')) return;         // 编辑态，跳过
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
    log('采集 +1 →', k, '共', v.c, '次');
  }, true);

  /* ============ 排序 ============ */
  function rank() {
    var now = Date.now(), out = [];
    for (var k in stats) {
      if (!stats.hasOwnProperty(k)) continue;
      var v = stats[k];
      if (!v || !v.c) continue;
      if ((now - (v.t || 0)) / 86400000 > IDLE_DAYS) continue;
      out.push({ key: k, count: v.c });
    }
    out.sort(function (a, b) { return b.count - a.count; });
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
    log('组装常用分组：', list.length, '条 / 合计', statsCount(), '条记录');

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
      } catch (e) { log('! 注入异常', e && e.message); }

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
    log('✓ 已接管 renderContent');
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
    log('✓ #content 观察器已挂载');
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
    log('✓ 兜底模式：常用组已前置');
  }

  /* ============ 渲染 ============ */
  function sectionHTML(g) {
    var h = '<div class="section-title" data-freq-title="1" title="点击清空常用网站统计">' +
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
    /* 若该卡片自带 onclick（app.js 注入路径），交给它开，自己不再 window.open，避免开两次 */
    if (main.getAttribute('onclick')) { e.stopPropagation(); return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    window.open(url, '_blank');
  }, true);

  /* 给 app.js 渲染出来的常用组补标记（data-freq-card / 角标 / 点击跳转） */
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

    /* ★ 只有 svg 星星 和「常用网站」文字本身可点；
       整行 866px 的空白处不再响应（原来绑在 div 上导致点空白也弹窗） */
    forEach(h.querySelectorAll('svg, .freq-title-txt'), function (el) {
      el.setAttribute('data-freq-reset', '1');
      el.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        if (!statsCount()) { log('统计已空，无需重置'); return; }
        if (!window.confirm('清空「常用网站」的全部点击统计？\n（当前共 ' + statsCount() + ' 条记录）')) return;
        stats = {};
        save(stats);
        log('✓ 统计已重置');
        refreshView();
      });
    });
    log('✓ 重置锚点已绑定：星星 + 标题文字');
  }

  function refreshView() {
    // 触发 app.js 重新渲染当前视图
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
    // 用占位符 @@TXT@@ 承载兜底字符，避免内联 onerror 的引号嵌套问题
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

  /* ==================================================================
     ★★ 以下为新增部分：左侧「☆ 常用网站」菜单入口 ★★
     —— 以上所有原有逻辑（注入分组 / 排序 / 重置 / 工具函数）一行未改 ——
     新增内容只用到了上面的 stats、GROUP_NAME、STAR、escapeHTML、
     escapeAttr、iconHTML、forEach、log、refreshView，不覆盖任何旧函数。
     ================================================================== */

  var SIDE_ID = 'freqSideEntry';

  /* 排序（不过 MIN_COUNT 门槛：点过 1 次就进侧栏常用页） */
  function rankForSide() {
    var now = Date.now(), out = [];
    for (var k in stats) {
      if (!stats.hasOwnProperty(k)) continue;
      var v = stats[k];
      if (!v || !v.c) continue;
      if ((now - (v.t || 0)) / 86400000 > IDLE_DAYS) continue;
      out.push({ key: k, count: v.c });
    }
    out.sort(function (a, b) { return b.count - a.count; });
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
        /* ★ v38：nav.json 顶层就是数组 [{category,icon,links},...]，没有 .groups 字段。
           原来取 o.groups 恒为 undefined → 永远判定失败 → 每次都走 1 秒的侧栏遍历兜底。
           这里同时兼容「裸数组」和「{groups:[]} 包一层」两种形态。 */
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
    var seen = document.getElementById('content') ? document.getElementById('content').children.length : 0;
    (function next() {
      if (i >= items.length) {
        var logo = document.getElementById('logo');
        /* 不再 logo.click() 回总页：采完直接把常用页画出来，停在你点的这个分类 */
        setTimeout(function () {
          scanDOM(idx); fullCache = idx; fullReady = true; collecting = false;
          log('✓ 侧栏遍历采集完成：' + Object.keys(idx).length + ' 条');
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
    /* 数据已在手 → 同步直接画，不经任何异步，所以不会有「空白一闪」；
       数据没到 → 先画居中的读取提示，到了再替换 */
    if (fullReady) { drawFrequentPage(fullCache); return; }
    /* 顺手抹掉早期版本写进地址栏的 #常用网站（只抹这一段，别的 hash 不碰） */
    try {
      if (decodeURIComponent(location.hash || '').replace(/^#/, '') === GROUP_NAME && history.replaceState) {
        history.replaceState(null, '', location.pathname + location.search);
      }
    } catch (eH) {}
    /* #content 顶部约 212px 是搜索区，居中基准取卡片网格区域，视觉上才落在正中 */
    content.style.position = 'relative';
    content.innerHTML = '<div class="section-title" data-freq-title="1" title="点击清空常用网站统计">' +
                        STAR + '<span class="freq-title-txt">' + GROUP_NAME + '</span></div>' +
                        /* 搜索框以下整块区域 flex 双向居中，自适应窗口宽度与搜索框高度 */
                        '<div data-freq-loading="1" style="position:absolute;left:0;right:0;top:200px;bottom:0;' +
                        'display:flex;align-items:center;justify-content:center;text-align:center;' +
                        'opacity:.55;font-size:14px;line-height:1.9">正在读取站点数据…</div>';
    bindTitle(content.querySelector('.section-title[data-freq-title="1"]'));
    ensureFull(function (idx) { drawFrequentPage(idx); });
  }

  function drawFrequentPage(idx) {
    var content = document.getElementById('content');
    if (!content) return;
    /* 期间用户已切到别的分组 → 不写；仍停在常用页 → 重绘 */
    /* 注意：这里绝不因为「内容区里没有常用页标记」就 return。
       否则「切走→再点回常用」时，内容区里是上一个分类，重画会被这道闸挡死，
       而末尾的守卫又因为发现没标记想重画 → 两边互锁，永远回不来常用页。
       唯一的守门条件改成：侧栏常用入口必须处于 active（用户确实在看常用页）。 */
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
      var bar = '<div class="section-title" data-freq-title="1" title="点击清空常用网站统计">' +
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
      bindTitle(content.querySelector('.section-title[data-freq-title="1"]'));
      log('常用页渲染：命中 ' + hit + ' / 记录 ' + rows.length);
      /* ★ 仅修「切到别的分类再点回常用，内容区停在上一分类」：
         app.js 的 renderContent 是 async，它会晚几毫秒把我们刚画好的常用页盖掉。
         这里等本轮微任务跑完后复查一次，被盖掉了就重画（带上限，不会死循环）。 */
      setTimeout(function () {
        var c = document.getElementById('content');
        if (!c) return;
        /* 只看内容区里还有没有常用页标记，不再依赖侧栏高光状态 */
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
    /* 结构与 app.js renderSidebar 完全一致：span.nav-icon > svg + span.nav-title，
       这样图标 20px、stroke-width 2、文字 14px/500 全部继承 styles.css 既有规则 */
    div.innerHTML = '<div class="nav-parent"><span class="nav-icon">' + STAR +
                    '</span><span class="nav-title">' + GROUP_NAME + '</span></div>';
    var inner = div.querySelector('.nav-parent');
    /* 显式 onclick：不依赖冒泡、不受其它捕获监听影响，点击必定响应 */
    div.onclick = function (e) {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      clearSideActive();
      div.classList.add('active');
      /* ★ 修「切到别的分类再点回常用，内容停在上一分类」：
         app.js 的 renderContent 是 async，且会把 currentView 留在上一次的分类上，
         它跑完后会把我们这里画好的常用页盖掉。
         做法：先同步画常用页 → 立刻把 currentView 扳回常用网站 →
         再挂一个 setTimeout(0)，等那条 async 路径全部跑完后再扳一次。 */
      /* 不在这里置 __freqView：它会让下面 setTimeout 和 drawFrequentPage 末尾的
         守卫互相认为「对方已经负责重画」而双双退出。守卫只认内容区标记即可。 */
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
    log('✓ 侧栏入口已挂载');
    return true;
  }

  function clearSideActive() {
    forEach(document.querySelectorAll('#navList .nav-item.active'), function (n) {
      n.classList.remove('active');
    });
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
        var me = document.getElementById(SIDE_ID);
        var act = document.querySelector('#navList .nav-item.active');
        /* 只有别的分组被激活时才摘自己的高光；没有 active 时不动（避免误清） */
        if (me && act && act !== me) me.classList.remove('active');
      } catch (e) {}
      setTimeout(function () { busy = false; }, 50);
    }).observe(nav, { childList: true, subtree: true });
    log('✓ 侧栏观察器已挂载');
  }

  /* 重置后同时刷新侧栏常用页 */
  var _origRefresh = refreshView;
  refreshView = function () {
    var me = document.getElementById(SIDE_ID);
    if (me && me.classList.contains('active')) { renderFrequentPage(); return; }
    _origRefresh();
  };

  /* ============ 启动 ============ */
  var bootCount = 0;
  function init() {
    bootCount++;
    log('boot #' + bootCount);
    try { wrapRender(); } catch (e) { log('! wrapRender 异常', e && e.message); }
    try { observeContent(); } catch (e2) { log('! observeContent 异常', e2 && e2.message); }
    try { decorate(); } catch (e3) {}
    try { injectGroup(); } catch (e4) { log('! injectGroup 异常', e4 && e4.message); }
    try { mountSideEntry(); } catch (e5) { log('! mountSideEntry 异常', e5 && e5.message); }
    try { hookSidebar(); } catch (e6) { log('! hookSidebar 异常', e6 && e6.message); }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
  setTimeout(init, 800);
  setTimeout(init, 2500);

  window.__navFrequentStats = function () { return stats; };
  window.__navResetFrequent = function () { stats = {}; save(stats); };
})();
