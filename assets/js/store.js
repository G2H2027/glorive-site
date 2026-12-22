/* Glorivé storefront behaviour: bag, checkout, live stock, filters, forms. No third-party code. */
(function () {
  'use strict';
  var API = (document.querySelector('meta[name="glorive-api"]') || {}).content || '';
  var SHIP = {};
  try { SHIP = JSON.parse((document.querySelector('meta[name="glorive-ship"]') || {}).content || '{}'); } catch (e) { SHIP = {}; }
  var PAGE = {};
  try { PAGE = JSON.parse((document.getElementById('page-data') || {}).textContent || '{}'); } catch (e) { PAGE = {}; }
  var SKUS = PAGE.skus || {};
  var BAG_KEY = 'glorive.bag.v1';
  var MAX_QTY = 20;
  var live = null;

  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function money(n) { return '$' + Number(n || 0).toFixed(2); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function safeUrl(u) { u = String(u || ''); return /^(https:\/\/|\/)/.test(u) && !/^\/\//.test(u) ? u : ''; }

  // ------------------------------------------------------------------ API
  function api(body) {
    if (!API) return Promise.reject(new Error('Online checkout is not open yet. Please contact us to order.'));
    return fetch(API, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow' })
      .then(function (r) { if (!r.ok) throw new Error('Network error'); return r.json(); })
      .then(function (j) { if (!j.ok) throw new Error(j.error || 'Something went wrong.'); return j.data; });
  }
  function liveStock() {
    if (!API) return Promise.resolve({});
    if (live) return live;
    try {
      var c = JSON.parse(sessionStorage.getItem('glorive.stock') || 'null');
      if (c && Date.now() - c.t < 60000) { live = Promise.resolve(c.d); return live; }
    } catch (e) { /* ignore */ }
    live = fetch(API + '?action=stock', { redirect: 'follow' }).then(function (r) { return r.json(); })
      .then(function (j) { var d = j.ok ? j.data : {}; try { sessionStorage.setItem('glorive.stock', JSON.stringify({ t: Date.now(), d: d })); } catch (e) { /* ignore */ } return d; })
      .catch(function () { return {}; });
    return live;
  }

  // ------------------------------------------------------------------ bag
  function readBag() {
    try {
      var b = JSON.parse(localStorage.getItem(BAG_KEY) || '[]');
      return Array.isArray(b) ? b.filter(function (l) { return l && typeof l.sku === 'string' && l.qty > 0; }) : [];
    } catch (e) { return []; }
  }
  function writeBag(b) { try { localStorage.setItem(BAG_KEY, JSON.stringify(b)); } catch (e) { /* private mode */ } renderBag(); }
  function bagCount() { return readBag().reduce(function (a, l) { return a + l.qty; }, 0); }

  function addToBag(sku, qty) {
    var info = SKUS[sku];
    if (!info) return;
    var bag = readBag();
    var line = bag.find(function (l) { return l.sku === sku; });
    var max = Math.min(MAX_QTY, info.a > 0 ? info.a : MAX_QTY);
    if (line) line.qty = Math.min(max, line.qty + qty);
    else bag.push({ sku: sku, qty: Math.min(max, qty), n: info.n, l: info.l, p: info.p, u: info.u, i: info.i, a: info.a });
    if (line) Object.assign(line, { n: info.n, l: info.l, p: info.p, u: info.u, i: info.i, a: info.a });
    writeBag(bag);
    toast(info.n + (info.l ? ' (' + info.l + ')' : '') + ' added to your bag');
    openBag();
  }
  function setQty(sku, qty) {
    var bag = readBag();
    var line = bag.find(function (l) { return l.sku === sku; });
    if (!line) return;
    if (qty <= 0) bag = bag.filter(function (l) { return l.sku !== sku; });
    else line.qty = Math.min(MAX_QTY, qty);
    writeBag(bag);
  }

  function renderBag() {
    var bag = readBag();
    $$('[data-bag-count]').forEach(function (el) { var n = bagCount(); el.textContent = n ? String(n) : ''; });
    var subtotal = bag.reduce(function (a, l) { return a + l.p * l.qty; }, 0);
    $$('[data-bag-lines]').forEach(function (box) {
      if (!bag.length) {
        box.innerHTML = '<div class="empty"><p class="lede">Your bag is waiting for something lovely.</p><a class="btn ghost" href="/shop/">Explore the collection</a></div>';
        return;
      }
      box.innerHTML = bag.map(function (l) {
        var warn = l.a === 0 ? 'Sold out. Please remove it.' : (l.a > 0 && l.qty > l.a ? 'Only ' + l.a + ' left.' : '');
        var url = safeUrl(l.u), im = safeUrl(l.i);
        return '<div class="line" data-line="' + esc(l.sku) + '">' +
          (im ? '<a href="' + esc(url) + '"><img src="' + esc(im) + '" alt="" width="84" height="84" loading="lazy"></a>' : '<span></span>') +
          '<div><a class="line-name" href="' + esc(url) + '">' + esc(l.n) + '</a><div class="line-meta">' + esc(l.l) + ' · ' + money(l.p) + '</div>' +
          '<div class="qty"><button type="button" data-line-step="-1" aria-label="Decrease quantity">−</button><input type="number" min="1" max="20" value="' + l.qty + '" data-line-qty aria-label="Quantity for ' + esc(l.n) + '"><button type="button" data-line-step="1" aria-label="Increase quantity">+</button></div>' +
          '<button class="line-remove" type="button" data-line-remove>Remove</button></div>' +
          '<div class="line-price">' + money(l.p * l.qty) + '</div>' + (warn ? '<div class="line-warn">' + esc(warn) + '</div>' : '') + '</div>';
      }).join('');
    });
    $$('[data-bag-foot]').forEach(function (box) {
      if (!bag.length) { box.innerHTML = ''; return; }
      var meter = '';
      if (SHIP.freeOver > 0) {
        var left = SHIP.freeOver - subtotal;
        meter = '<div class="ship-meter">' + (left > 0 ? 'You are ' + money(left) + ' away from complimentary shipping.' : 'Lovely. Your shipping is on us.') +
          '<div class="bar"><i data-w="' + Math.min(100, Math.round(subtotal / SHIP.freeOver * 100)) + '"></i></div></div>';
      }
      var ship = SHIP.freeOver > 0 && subtotal >= SHIP.freeOver ? 'Complimentary' : (SHIP.flat ? money(SHIP.flat) : 'At checkout');
      box.innerHTML = meter + '<div class="totals"><div><span>Subtotal</span><span>' + money(subtotal) + '</span></div><div class="muted"><span>Shipping</span><span>' + ship + '</span></div>' +
        '<div class="muted"><span>Tax</span><span>At checkout</span></div></div>' +
        '<button class="btn block" type="button" data-checkout>Secure checkout</button>' +
        '<p class="fine">Have a code? Add it on the next page. Your payment is handled securely by Stripe, and every order is packed with care.</p><p class="form-note error" data-checkout-note role="alert"></p>';
      var bar = $('.bar i', box);
      if (bar) requestAnimationFrame(function () { bar.style.width = bar.getAttribute('data-w') + '%'; });
    });
  }

  function refreshBagFromLive() {
    var bag = readBag();
    if (!bag.length) return;
    liveStock().then(function (d) {
      var changed = false;
      bag.forEach(function (l) {
        var v = d[l.sku];
        if (!v) return;
        if (v.price !== l.p || v.available !== l.a) { l.p = v.price; l.a = v.available; changed = true; }
      });
      if (changed) writeBag(bag);
    });
  }

  function checkout(btn) {
    var bag = readBag();
    if (!bag.length) return;
    var note = $('[data-checkout-note]', btn.parentNode);
    btn.disabled = true;
    btn.textContent = 'Opening secure checkout…';
    api({ action: 'checkout', items: bag.map(function (l) { return { sku: l.sku, qty: l.qty }; }) })
      .then(function (d) {
        if (!/^https:\/\/checkout\.stripe\.com\//.test(d.url)) throw new Error('Checkout is unavailable.');
        window.location.assign(d.url);
      })
      .catch(function (e) {
        btn.disabled = false;
        btn.textContent = 'Secure checkout';
        if (note) note.textContent = e.message;
        live = null; try { sessionStorage.removeItem('glorive.stock'); } catch (x) { /* ignore */ }
        refreshBagFromLive();
      });
  }

  // ------------------------------------------------------------ drawers
  var lastFocus = null;
  function openBag() {
    var bag = $('#bag');
    if (!bag || $('[data-cart-page]')) return;
    lastFocus = document.activeElement;
    bag.classList.add('open'); bag.setAttribute('aria-hidden', 'false');
    $('[data-scrim]').classList.add('open');
    document.body.style.overflow = 'hidden';
    var c = $('[data-bag-close]', bag); if (c) c.focus();
  }
  function closeBag() {
    var bag = $('#bag');
    if (!bag) return;
    bag.classList.remove('open'); bag.setAttribute('aria-hidden', 'true');
    $('[data-scrim]').classList.remove('open');
    document.body.style.overflow = '';
    if (lastFocus) lastFocus.focus();
  }
  function setMenu(open) {
    var nav = $('#drawer-nav');
    if (!nav) return;
    nav.classList.toggle('open', open);
    $$('[data-menu-open]').forEach(function (b) { b.setAttribute('aria-expanded', String(open)); });
    document.body.style.overflow = open ? 'hidden' : '';
    if (open) { var c = $('[data-menu-close]'); if (c) c.focus(); }
  }

  var toastTimer;
  function toast(msg) {
    var t = $('[data-toast]');
    if (!t) return;
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  // -------------------------------------------------------- product page
  function pdp() {
    var root = $('[data-pdp]');
    if (!root || !PAGE.product) return;
    var variants = PAGE.product.variants;
    var addBtn = $('[data-pdp-add]', root), qtyEl = $('[data-qty]', root), stockEl = $('[data-stock]', root), priceEl = $('[data-price]', root);
    function current() {
      var r = $('input[name="pdp-size"]:checked', root);
      var sku = r ? r.value : variants[0].sku;
      return variants.find(function (v) { return v.sku === sku; }) || variants[0];
    }
    function paint() {
      var v = current();
      addBtn.setAttribute('data-add', v.sku);
      priceEl.innerHTML = money(v.price) + (v.compareAt ? ' <s>' + money(v.compareAt) + '</s>' : '');
      stockEl.className = 'stock' + (v.available <= 0 ? ' out' : v.available <= 3 ? ' low' : '');
      stockEl.textContent = v.available <= 0 ? 'Sold out' : v.available <= 3 ? 'Only ' + v.available + ' left' : 'In stock';
      addBtn.disabled = v.available <= 0;
      addBtn.textContent = v.available <= 0 ? 'Sold out' : 'Add to bag';
      qtyEl.max = String(Math.max(1, Math.min(MAX_QTY, v.available)));
      if (+qtyEl.value > +qtyEl.max) qtyEl.value = qtyEl.max;
      $$('input[name="pdp-size"]', root).forEach(function (r) {
        var x = variants.find(function (y) { return y.sku === r.value; });
        r.disabled = !x || x.available <= 0;
      });
    }
    root.addEventListener('change', function (e) { if (e.target.name === 'pdp-size') paint(); });
    $$('[data-qty-step]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var n = (+qtyEl.value || 1) + (+b.getAttribute('data-qty-step'));
        qtyEl.value = String(Math.max(1, Math.min(+qtyEl.max || MAX_QTY, n)));
      });
    });
    addBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      addToBag(current().sku, Math.max(1, Math.min(+qtyEl.max || MAX_QTY, Math.floor(+qtyEl.value || 1))));
    });
    $$('[data-thumb]').forEach(function (b) {
      b.addEventListener('click', function () {
        var main = $('[data-main] img');
        main.src = b.getAttribute('data-thumb');
        main.srcset = b.getAttribute('data-thumb-set');
        $$('[data-thumb]').forEach(function (x) { x.setAttribute('aria-current', String(x === b)); });
      });
    });
    paint();
    liveStock().then(function (d) {
      variants.forEach(function (v) { if (d[v.sku]) { v.price = d[v.sku].price; v.available = d[v.sku].available; SKUS[v.sku] && (SKUS[v.sku].a = v.available, SKUS[v.sku].p = v.price); } });
      var cur = current();
      if (cur.available <= 0) {
        var alt = variants.find(function (v) { return v.available > 0; });
        if (alt) { var r = $('input[value="' + alt.sku + '"]', root); if (r) r.checked = true; }
      }
      paint();
    });
  }

  // ------------------------------------------------------- cards + grids
  function cards() {
    $$('.card').forEach(function (c) {
      var btn = $('[data-card-add]', c);
      if (!btn) return;
      c.addEventListener('change', function (e) { if (e.target.matches('input[data-sku]')) btn.setAttribute('data-add', e.target.value); });
    });
    liveStock().then(function (d) {
      if (!d || !Object.keys(d).length) return;
      $$('.card').forEach(function (c) {
        var radios = $$('input[data-sku]', c);
        var btn = $('[data-card-add]', c);
        if (!btn) return;
        var skus = radios.length ? radios.map(function (r) { return r.value; }) : [btn.getAttribute('data-add')];
        var anyIn = false;
        skus.forEach(function (s) {
          if (!d[s]) return;
          if (SKUS[s]) { SKUS[s].a = d[s].available; SKUS[s].p = d[s].price; }
          var r = radios.find(function (x) { return x.value === s; });
          if (r) r.disabled = d[s].available <= 0;
          if (d[s].available > 0) anyIn = true;
        });
        var checked = radios.find(function (r) { return r.checked; });
        if (checked && checked.disabled) { var alt = radios.find(function (r) { return !r.disabled; }); if (alt) { alt.checked = true; btn.setAttribute('data-add', alt.value); } }
        btn.disabled = !anyIn;
        btn.textContent = anyIn ? 'Add to bag' : 'Sold out';
      });
    });
  }

  function shop() {
    $$('[data-shop]').forEach(function (root) {
      var gridEl = $('.grid', root);
      if (!gridEl) return;
      var all = $$('.card', gridEl);
      var state = { cat: '', q: '', scent: '', price: '', avail: '', sort: 'featured' };
      var params = new URLSearchParams(location.search);
      if (params.get('sort')) state.sort = params.get('sort');
      if (params.get('category')) state.cat = params.get('category');
      if (params.get('q')) state.q = params.get('q').toLowerCase();
      var sortEl = $('[data-sort]', root); if (sortEl && $('option[value="' + state.sort + '"]', sortEl)) sortEl.value = state.sort;
      var searchEl = $('[data-search]', root); if (searchEl) searchEl.value = state.q;
      function apply() {
        var lo = 0, hi = Infinity;
        if (state.price) { var pr = state.price.split('-'); lo = +pr[0]; hi = +pr[1]; }
        var shown = all.filter(function (c) {
          var ok = (!state.cat || (' ' + c.dataset.category + ' ').indexOf(' ' + state.cat + ' ') >= 0) &&
            (!state.scent || c.dataset.scent === state.scent) &&
            (!state.q || c.dataset.name.indexOf(state.q) >= 0) &&
            (+c.dataset.price >= lo && +c.dataset.price < hi) &&
            (!state.avail || !$('[data-card-add]', c).disabled);
          c.hidden = !ok;
          return ok;
        });
        var cmp = {
          featured: function (a, b) { return a.dataset.sort - b.dataset.sort; },
          popular: function (a, b) { return b.dataset.pop - a.dataset.pop || a.dataset.sort - b.dataset.sort; },
          newest: function (a, b) { return String(b.dataset.new).localeCompare(a.dataset.new) || a.dataset.sort - b.dataset.sort; },
          'price-asc': function (a, b) { return a.dataset.price - b.dataset.price; },
          'price-desc': function (a, b) { return b.dataset.price - a.dataset.price; },
          name: function (a, b) { return a.dataset.name.localeCompare(b.dataset.name); }
        }[state.sort] || function () { return 0; };
        all.slice().sort(cmp).forEach(function (c) { gridEl.appendChild(c); });
        var count = $('[data-count]', root); if (count) count.textContent = shown.length + (shown.length === 1 ? ' product' : ' products');
        var empty = $('[data-empty]', root); if (empty) empty.hidden = shown.length > 0;
        $$('[data-cat]', root).forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-cat') === state.cat)); });
      }
      root.addEventListener('click', function (e) { var b = e.target.closest('[data-cat]'); if (b) { state.cat = b.getAttribute('data-cat'); apply(); } });
      root.addEventListener('input', function (e) { if (e.target.matches('[data-search]')) { state.q = e.target.value.trim().toLowerCase(); apply(); } });
      root.addEventListener('change', function (e) {
        if (e.target.matches('[data-scent]')) state.scent = e.target.value;
        if (e.target.matches('[data-price]')) state.price = e.target.value;
        if (e.target.matches('[data-avail]')) state.avail = e.target.value;
        if (e.target.matches('[data-sort]')) state.sort = e.target.value;
        apply();
      });
      apply();
    });
  }

  // ---------------------------------------------------------------- forms
  function forms() {
    $$('form[data-form]').forEach(function (f) {
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var kind = f.getAttribute('data-form');
        var note = $('[data-note]', f) || $('[data-note]', f.parentNode);
        var btn = $('button[type="submit"]', f);
        var data = { action: kind };
        $$('input, textarea', f).forEach(function (i) { if (i.name) data[i.name] = i.value.trim(); });
        var invalid = $$('[required]', f).find(function (i) { return !i.value.trim() || (i.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(i.value.trim())); });
        if (invalid) { note.className = 'form-note error'; note.textContent = 'Please complete the highlighted field.'; invalid.focus(); return; }
        btn.disabled = true;
        note.className = 'form-note'; note.textContent = 'Sending…';
        api(data).then(function (d) {
          btn.disabled = false;
          if (kind === 'subscribe') { f.reset(); note.textContent = 'Welcome to the Glorivé circle. We are so glad you are here.'; }
          if (kind === 'contact') { f.reset(); note.textContent = 'Thank you. Your message is on its way, and we will reply soon.'; }
          if (kind === 'status') { note.textContent = ''; showReceipt(d, false); }
        }).catch(function (err) {
          btn.disabled = false;
          note.className = 'form-note error'; note.textContent = err.message;
        });
      });
    });
  }

  function showReceipt(o, thanks) {
    var box = $('[data-receipt]');
    if (!box) return;
    var rows = o.items.map(function (i) { return '<tr><td>' + esc(i.name) + ' × ' + esc(i.qty) + '</td><td>' + money(i.total) + '</td></tr>'; }).join('');
    var line = function (l, v) { return '<tr class="muted"><td>' + l + '</td><td>' + v + '</td></tr>'; };
    box.innerHTML = '<p class="eyebrow">Order ' + esc(o.orderNo) + '</p>' +
      '<p><span class="status-pill">' + esc(o.status) + '</span></p>' +
      (o.tracking ? '<p>' + esc(o.carrier || 'Tracking') + ': <strong>' + esc(o.tracking) + '</strong></p>' : '') +
      '<table>' + rows + line('Subtotal', money(o.subtotal)) + (o.discount ? line('Discount', '−' + money(o.discount)) : '') +
      line('Shipping', money(o.shipping)) + (o.tax ? line('Tax', money(o.tax)) : '') +
      '<tr><td><strong>Total</strong></td><td><strong>' + money(o.total) + '</strong></td></tr></table>' +
      (thanks ? '<p class="fine">A confirmation has been sent to your email. Keep your order number to check its status anytime.</p><p class="center"><a class="btn ghost" href="/shop/">Continue shopping</a></p>' : '');
    box.hidden = false;
  }

  // Find Your Fragrance quiz: one question at a time, then the closest match.
  // Keep the sticky page menu just below the sticky site header.
  function headerHeight() {
    var h = $('.site-header');
    if (h) document.documentElement.style.setProperty('--hh', h.offsetHeight + 'px');
  }

  function quiz() {
    var form = $('[data-quiz]'), box = $('[data-quiz-result]'), dataEl = $('#quiz-data');
    if (!form || !box || !dataEl) return;
    var data = JSON.parse(dataEl.textContent);
    var steps = $$('.quiz-step', form), bars = $$('.quiz-progress span', form);
    var back = $('[data-quiz-back]', form), next = $('[data-quiz-next]', form), err = $('[data-quiz-error]', form);
    var at = 0;
    function picked(step) { return $$('input:checked', step).map(function (i) { return i.value; }); }
    function show(i) {
      at = i;
      steps.forEach(function (s, n) { s.hidden = n !== i; });
      bars.forEach(function (b, n) { b.classList.toggle('on', n <= i); });
      back.hidden = i === 0;
      next.textContent = i === steps.length - 1 ? 'See my match' : 'Next';
      err.textContent = '';
    }
    function answers() {
      var a = {};
      steps.forEach(function (s) { var inp = $('input', s); a[inp.name] = picked(s); });
      return a;
    }
    function score(sc, a) {
      var p = sc.profile || {}, pts = 0, why = [];
      (a.families || []).forEach(function (f) { if ((p.families || []).indexOf(f) >= 0) { pts += 3; why.push(f); } });
      [['mood', 'moods', 2], ['occasion', 'occasions', 2], ['season', 'seasons', 1]].forEach(function (k) {
        var v = (a[k[0]] || [])[0];
        if (v && (p[k[1]] || []).indexOf(v) >= 0) { pts += k[2]; why.push(v); }
      });
      var want = +((a.strength || [])[0] || 0);
      if (want) pts += Math.max(0, 2 - Math.abs(want - (+p.strength || 2)));
      return { s: sc, pts: pts, why: why };
    }
    function result() {
      var a = answers();
      var ranked = data.scents.map(function (sc, i) { var r = score(sc, a); r.i = i; return r; })
        .sort(function (x, y) { return y.pts - x.pts || x.i - y.i; });
      var top = ranked[0], more = ranked.slice(1, 3);
      var why = top.why.map(function (k) { return data.labels[k]; }).filter(Boolean);
      var pic = function (sc, cls) { var u = safeUrl(sc.image); return u ? '<img class="' + cls + '" src="' + esc(u) + '" alt="' + esc(sc.name) + '" width="800" height="800">' : ''; };
      box.innerHTML = '<div class="quiz-match">' + pic(top.s, 'quiz-match-img') +
        '<div class="quiz-match-copy"><p class="eyebrow">Your Glorivé match</p><h2 class="script">' + esc(top.s.name) + '</h2><p class="lede">' + esc(top.s.tagline) + '</p>' +
        (why.length ? '<p class="eyebrow quiz-why-label">Why it suits you</p><ul class="quiz-tags">' + why.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>' : '') +
        '<p class="quiz-tip">Begin with the body oil on damp skin, then layer the body mist over it for a fuller scent.</p>' +
        '<div class="row"><a class="btn" href="/fragrances/' + esc(top.s.slug) + '/">Shop ' + esc(top.s.name) + '</a>' +
        (top.s.oil ? '<a class="btn ghost" href="/products/' + esc(top.s.oil) + '/">View the body oil</a>' : '') + '</div></div></div>' +
        '<div class="quiz-more"><p class="eyebrow">You may also love</p><div class="quiz-more-row">' + more.map(function (r) {
          return '<a class="quiz-more-card" href="/fragrances/' + esc(r.s.slug) + '/">' + pic(r.s, '') + '<span class="script">' + esc(r.s.name) + '</span><span>' + esc(r.s.tagline) + '</span></a>';
        }).join('') + '</div></div><p class="center"><button class="btn ghost" type="button" data-quiz-restart>Retake the quiz</button></p>';
      form.hidden = true; box.hidden = false; box.focus({ preventScroll: true });
      box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    next.addEventListener('click', function () {
      if (!picked(steps[at]).length) { err.textContent = 'Please choose an answer to continue.'; return; }
      if (at < steps.length - 1) { show(at + 1); keepInView(); } else result();
    });
    back.addEventListener('click', function () { if (at > 0) { show(at - 1); keepInView(); } });
    function keepInView() {
      var hh = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--hh'), 10) || 0;
      if (form.getBoundingClientRect().top < hh + 50) form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    box.addEventListener('click', function (e) {
      if (!e.target.closest('[data-quiz-restart]')) return;
      form.reset(); box.hidden = true; form.hidden = false; show(0);
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    form.addEventListener('change', function () { err.textContent = ''; });
    show(0);
  }

  function orderPage() {
    var title = $('[data-order-title]');
    if (!title) return;
    var id = new URLSearchParams(location.search).get('session_id') || '';
    var lede = $('[data-order-lede]');
    if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(id)) { title.textContent = 'We could not find that order'; lede.textContent = 'If you were charged, please contact us and we will help right away.'; return; }
    var tries = 0;
    (function attempt() {
      api({ action: 'confirm', sessionId: id }).then(function (d) {
        if (d.pending) {
          if (++tries < 8) return setTimeout(attempt, 2500);
          title.textContent = 'Your payment is processing';
          lede.textContent = 'You will receive a confirmation email as soon as it is complete.';
          return;
        }
        writeBag([]);
        title.textContent = 'Thank you' + (d.firstName ? ', ' + d.firstName : '');
        lede.textContent = 'Your order is confirmed, and a confirmation email is on its way. We are preparing everything with care.';
        showReceipt(d, true);
      }).catch(function (e) {
        if (++tries < 4) return setTimeout(attempt, 2500);
        title.textContent = 'Your order was received';
        lede.textContent = 'We could not load the details just now, but your confirmation email is on its way. ' + e.message;
      });
    })();
  }

  // ----------------------------------------------------------------- wire
  document.addEventListener('click', function (e) {
    var t = e.target;
    var add = t.closest('[data-add]');
    if (add && !add.hasAttribute('data-pdp-add') && !add.disabled) { addToBag(add.getAttribute('data-add'), 1); return; }
    if (t.closest('[data-bag-open]')) { if ($('[data-cart-page]')) return; openBag(); return; }
    if (t.closest('[data-bag-close]') || t.closest('[data-scrim]')) { closeBag(); return; }
    if (t.closest('[data-menu-open]')) { setMenu(true); return; }
    if (t.closest('[data-menu-close]')) { setMenu(false); return; }
    var co = t.closest('[data-checkout]'); if (co) { checkout(co); return; }
    var fs = t.closest('[data-finder-step]');
    if (fs) { var tr = $('[data-finder]'); if (tr) tr.scrollBy({ left: (+fs.getAttribute('data-finder-step')) * tr.clientWidth * 0.8, behavior: 'smooth' }); return; }
    var line = t.closest('[data-line]');
    if (line) {
      var sku = line.getAttribute('data-line');
      var cur = readBag().find(function (l) { return l.sku === sku; });
      if (t.closest('[data-line-remove]')) setQty(sku, 0);
      var step = t.closest('[data-line-step]');
      if (step && cur) setQty(sku, cur.qty + (+step.getAttribute('data-line-step')));
    }
  });
  document.addEventListener('change', function (e) {
    if (e.target.matches('[data-line-qty]')) {
      var sku = e.target.closest('[data-line]').getAttribute('data-line');
      setQty(sku, Math.floor(+e.target.value || 0));
    }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeBag(); setMenu(false); } });
  window.addEventListener('storage', function (e) { if (e.key === BAG_KEY) renderBag(); });

  renderBag();
  refreshBagFromLive();
  cards();
  shop();
  pdp();
  forms();
  orderPage();
  headerHeight();
  window.addEventListener('resize', headerHeight);
  quiz();
  if (/[?&]canceled=1/.test(location.search)) toast('Checkout was canceled. Your bag is saved.');
})();
