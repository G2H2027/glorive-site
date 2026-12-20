#!/usr/bin/env node
// Builds the Glorivé storefront as plain static pages (fast, search-engine friendly).
// Usage: node build.mjs [--catalog data/catalog.json] [--out dist] [--api https://script.google.com/macros/s/.../exec]
// Environment: STORE_API_URL (Apps Script "Store API" link), SITE_URL (overrides settings.siteUrl).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? a.concat([[v.slice(2), arr[i + 1]]]) : a), []));
const catalogPath = path.resolve(args.catalog || (fs.existsSync(path.join(root, 'data/catalog.json')) ? path.join(root, 'data/catalog.json') : path.join(root, 'data/catalog.sample.json')));
const out = path.resolve(args.out || path.join(root, 'dist'));
const API = (args.api || process.env.STORE_API_URL || '').trim();
if (API && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(API)) throw new Error('STORE_API_URL must be an Apps Script /exec link');

let C = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
if (C.ok !== undefined) C = C.data; // raw API response
const S = C.settings || {};
const T = C.content || {};
const SITE = (process.env.SITE_URL || S.siteUrl || 'https://glorive2him.com').replace(/\/+$/, '');
const STORE = S.storeName || 'Glorivé';
const BUILD = Date.now().toString(36);

// ------------------------------------------------------------------ helpers
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + Number(n || 0).toFixed(2);
const paras = s => String(s || '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
const jsonScript = (id, data) => `<script type="application/json" id="${id}">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
const ld = data => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
const abs = p => SITE + p;
const isPhoto = u => /^https:\/\//.test(u || '');
const sized = (u, w) => (/googleusercontent\.com\/d\//.test(u) ? `${u}=w${w}` : u);
const truncate = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; };

function img(u, alt, { sizes = '100vw', widths = [400, 800, 1200, 1600], cls = '', eager = false, w = 1200, h = 1200 } = {}) {
  if (!u) return '';
  const srcset = /googleusercontent\.com\/d\//.test(u) ? ` srcset="${widths.map(x => `${esc(sized(u, x))} ${x}w`).join(', ')}" sizes="${esc(sizes)}"` : '';
  return `<img src="${esc(sized(u, widths[Math.min(1, widths.length - 1)]))}"${srcset} alt="${esc(alt)}" width="${w}" height="${h}"${cls ? ` class="${cls}"` : ''} ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
}

const FORMAT_ART = {
  'Body Oil': `<rect x="86" y="96" width="68" height="104" rx="14"/><path d="M104 96v-16h32v16"/><path d="M110 80v-22a10 10 0 0 1 20 0v22"/><path d="M98 150h44"/>`,
  'Body Mist': `<rect x="88" y="90" width="64" height="112" rx="8"/><path d="M106 90V74h28v16"/><path d="M112 74V62h16v12"/><path d="M128 66h12"/><path d="M98 146h44"/>`,
  'Sugar Scrub': `<path d="M72 132h96v52a14 14 0 0 1-14 14H86a14 14 0 0 1-14-14z"/><rect x="68" y="112" width="104" height="20" rx="6"/><path d="M84 162h72"/>`,
  'Soap': `<rect x="64" y="118" width="112" height="64" rx="22"/><circle cx="120" cy="150" r="16"/><path d="M114 150h6a6 6 0 1 1-4-10"/>`,
  'Journal': `<path d="M76 74h80a8 8 0 0 1 8 8v112a8 8 0 0 1-8 8H76z"/><path d="M86 74v128"/><path d="M104 104h44M104 120h36"/>`
};
function placeholder(p) {
  const art = FORMAT_ART[p.format] || FORMAT_ART['Body Oil'];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><rect width="240" height="240" fill="#f6f0e6"/><circle cx="120" cy="132" r="78" fill="#efe5d5"/><g fill="none" stroke="#b8975a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${art}</g><text x="120" y="226" text-anchor="middle" font-family="Georgia, serif" font-size="11" letter-spacing="3" fill="#8a6a35">${esc((p.scent || p.name).toUpperCase())}</text></svg>`;
}
const productImages = p => (p.images && p.images.length ? p.images : [`/assets/ph/${p.slug}.svg`]);

function priceHtml(p) {
  const prices = p.variants.map(v => v.price);
  const lo = Math.min(...prices), hi = Math.max(...prices);
  const cmp = p.variants.find(v => v.compareAt);
  return lo === hi ? `${money(lo)}${cmp ? ` <s>${money(cmp.compareAt)}</s>` : ''}` : `${money(lo)} – ${money(hi)}`;
}
const inStock = p => p.variants.some(v => v.available > 0);

// ------------------------------------------------------------------ layout
const P = C.products;
const collections = C.collections || [];
const scents = C.scents || [];
const navCollections = collections.filter(c => c.kind === 'scents' || P.some(p => p.collections.includes(c.slug)));

function header(current) {
  const nav = [['/shop/', 'Shop All'], ...navCollections.filter(c => c.kind !== 'scents').slice(0, 5).map(c => [`/collections/${c.slug}/`, c.name.replace(' & Bundles', '')]),
    ...navCollections.filter(c => c.kind === 'scents').map(c => [`/collections/${c.slug}/`, 'Fragrances']), ['/about/', 'Our Story']];
  const li = nav.map(([h, l]) => `<li><a href="${h}"${current === h ? ' aria-current="page"' : ''}>${esc(l)}</a></li>`).join('');
  const drawer = `<ul><li><a href="/shop/">Shop All</a></li>${navCollections.map(c => `<li class="sub"><a href="/collections/${c.slug}/">${esc(c.name)}</a></li>`).join('')}<li><a href="/about/">Our Story</a></li><li><a href="/contact/">Contact</a></li><li><a href="/order-status/">Order Status</a></li></ul>`;
  return `<a class="skip" href="#main">Skip to content</a>
${T.announcement ? `<div class="announce">${esc(T.announcement)}</div>` : ''}
<header class="site-header">
  <div class="wrap header-row">
    <div class="header-left">
      <button class="icon-btn menu-btn" type="button" data-menu-open aria-controls="drawer-nav" aria-expanded="false" aria-label="Open menu"><svg viewBox="0 0 24 24"><path d="M3 7h18M3 12h18M3 17h18"/></svg></button>
      <a class="utility-link" href="/contact/">Contact</a><a class="utility-link" href="/order-status/">Order Status</a>
    </div>
    <a class="brand" href="/" aria-label="${esc(STORE)} home"><picture><source type="image/webp" srcset="/assets/img/glorive-logo-160.webp 160w, /assets/img/glorive-logo-320.webp 320w" sizes="80px"><img src="/assets/img/glorive-logo-160.png" alt="${esc(STORE)}" width="160" height="172"></picture></a>
    <div class="header-tools">
      <a class="icon-btn utility-link" href="/shop/" aria-label="Search the shop"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg></a>
      <button class="icon-btn" type="button" data-bag-open aria-controls="bag" aria-label="Open shopping bag"><svg viewBox="0 0 24 24"><path d="M5 8h14l-1 13H6z"/><path d="M9 8a3 3 0 0 1 6 0"/></svg><span class="bag-count" data-bag-count></span></button>
    </div>
  </div>
  <nav class="main-nav" aria-label="Main"><ul>${li}</ul></nav>
</header>
<nav class="drawer-nav" id="drawer-nav" aria-label="Menu">
  <div class="drawer-top"><img src="/assets/img/glorive-logo-160.png" alt="" width="160" height="172"><button class="icon-btn" type="button" data-menu-close aria-label="Close menu"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
  ${drawer}
</nav>`;
}

function footer() {
  const social = [['instagram', 'Instagram'], ['facebook', 'Facebook'], ['tiktok', 'TikTok'], ['pinterest', 'Pinterest']]
    .filter(([k]) => /^https:\/\//.test(S[k] || '')).map(([k, l]) => `<a href="${esc(S[k])}" rel="noopener" target="_blank">${l}</a>`).join('');
  return `<footer class="site-footer">
  <div class="wrap">
    <div class="footer-grid">
      <div class="footer-brand">
        <a class="footer-logo" href="/"><img src="/assets/img/glorive-logo-160.png" alt="${esc(STORE)}" width="160" height="172" loading="lazy"></a>
        <p>${esc(T.introText ? truncate(T.introText, 160) : 'Handmade body care for softness, restoration and intentional living.')}</p>
        ${S.contactEmail ? `<p><a href="mailto:${esc(S.contactEmail)}">${esc(S.contactEmail)}</a></p>` : ''}
      </div>
      <div><h4>Shop</h4><ul><li><a href="/shop/">Shop All</a></li>${navCollections.slice(0, 6).map(c => `<li><a href="/collections/${c.slug}/">${esc(c.name)}</a></li>`).join('')}</ul></div>
      <div><h4>Care</h4><ul><li><a href="/contact/">Contact Us</a></li><li><a href="/contact/#faq">FAQ</a></li><li><a href="/order-status/">Order Status</a></li><li><a href="/shipping-returns/">Shipping &amp; Returns</a></li></ul></div>
      <div><h4>Glorivé</h4><ul><li><a href="/about/">Our Story</a></li><li><a href="/privacy/">Privacy Policy</a></li><li><a href="/terms/">Terms of Sale</a></li></ul></div>
    </div>
    <div class="footer-bottom"><span>© ${new Date().getFullYear()} ${esc(STORE)}. All rights reserved.</span><span class="socials">${social}</span><span>Secure checkout by Stripe</span></div>
  </div>
</footer>`;
}

function bagDrawer() {
  return `<div class="scrim" data-scrim></div>
<aside class="bag" id="bag" aria-label="Shopping bag" aria-hidden="true">
  <div class="bag-head"><h2>Your Bag</h2><button class="icon-btn" type="button" data-bag-close aria-label="Close bag"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
  <div class="bag-lines" data-bag-lines></div>
  <div class="bag-foot" data-bag-foot></div>
</aside>
<div class="toast" role="status" aria-live="polite" data-toast></div>`;
}

function page({ url, title, description, body, image, jsonld = [], noindex = false, current, data }) {
  const fullTitle = title ? `${title} | ${STORE}` : `${STORE} | ${T.heroTitle || 'Luxury handmade body care'}`;
  const desc = truncate(description || T.introText || T.heroText || '', 158);
  const ogImage = image && isPhoto(image) ? sized(image, 1200) : abs('/assets/img/glorive-logo-640.png');
  const csp = [
    "default-src 'self'", "script-src 'self'", "style-src 'self'", "font-src 'self'",
    "img-src 'self' data: https://lh3.googleusercontent.com https://*.googleusercontent.com",
    "connect-src 'self' https://script.google.com https://script.googleusercontent.com",
    "base-uri 'self'", "form-action 'self'", "object-src 'none'", 'upgrade-insecure-requests'
  ].join('; ');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="referrer" content="strict-origin-when-cross-origin">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(desc)}">
${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(abs(url))}">`}
<meta property="og:site_name" content="${esc(STORE)}">
<meta property="og:title" content="${esc(title || STORE)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(abs(url))}">
<meta property="og:image" content="${esc(ogImage)}">
<meta property="og:type" content="${url.startsWith('/products/') ? 'product' : 'website'}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#fcf9f4">
<meta name="glorive-api" content="${esc(API)}">
<meta name="glorive-ship" content="${esc(JSON.stringify({ flat: S.shipFlat || 0, freeOver: S.shipFreeOver || 0 }))}">
<link rel="icon" href="/assets/img/favicon.png" type="image/png">
<link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">
<link rel="preload" href="/assets/fonts/cormorant-garamond-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/jost-latin-300-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/css/store.css?v=${BUILD}">
<script src="/assets/js/store.js?v=${BUILD}" defer></script>
${jsonld.map(ld).join('\n')}
</head>
<body>
${header(current || url)}
<main id="main">
${body}
</main>
${footer()}
${bagDrawer()}
${data ? jsonScript('page-data', data) : ''}
</body>
</html>`;
}

// ------------------------------------------------------------ components
function card(p, { sizes = '(min-width:1100px) 25vw, (min-width:760px) 33vw, 50vw' } = {}) {
  const ims = productImages(p);
  const first = p.variants.find(v => v.available > 0) || p.variants[0];
  const out = !inStock(p);
  const badge = out ? '<span class="badge out">Sold out</span>' : p.newArrival ? '<span class="badge">New</span>' : p.bestSeller ? '<span class="badge">Best seller</span>' : '';
  const media = isPhoto(ims[0])
    ? img(ims[0], `${p.name}`, { sizes, cls: 'photo', widths: [400, 800, 1200] }) + (ims[1] ? img(ims[1], '', { sizes, cls: 'photo alt', widths: [400, 800, 1200] }) : '')
    : `<img src="${esc(ims[0])}" alt="${esc(p.name)}" width="240" height="240" loading="lazy">`;
  const sizesHtml = p.variants.length > 1 ? `<fieldset class="sizes"><legend class="sr-only">Size for ${esc(p.name)}</legend>${p.variants.map(v => `<label><input type="radio" name="size-${esc(p.id)}" value="${esc(v.sku)}" data-sku="${esc(v.sku)}"${v.sku === first.sku ? ' checked' : ''}${v.available > 0 ? '' : ' disabled'}><span>${esc(v.label)}</span></label>`).join('')}</fieldset>` : '';
  return `<article class="card" data-product="${esc(p.id)}" data-category="${esc(p.collections.join(' '))}" data-scent="${esc(p.scentSlug)}" data-price="${Math.min(...p.variants.map(v => v.price))}" data-pop="${p.popularity}" data-new="${esc(p.createdAt)}" data-sort="${p.sort}" data-name="${esc((p.name + ' ' + p.scent + ' ' + p.format).toLowerCase())}">
  <a class="card-media" href="/products/${p.slug}/">${badge}${media}</a>
  <div class="card-body">
    ${p.scent ? `<span class="card-scent">${esc(p.scent)}</span>` : ''}
    <h3 class="card-title"><a href="/products/${p.slug}/">${esc(p.name)}</a></h3>
    <p class="card-short">${esc(p.shortDescription)}</p>
    <div class="card-price">${priceHtml(p)}</div>
    <div class="card-actions">${sizesHtml}<button class="btn ghost block" type="button" data-add="${esc(first.sku)}" data-card-add${out ? ' disabled' : ''}>${out ? 'Sold out' : 'Add to bag'}</button></div>
  </div>
</article>`;
}

function grid(list, cls = 'four') { return `<div class="grid ${cls}">${list.map(p => card(p)).join('')}</div>`; }

// bag/cart snapshot data: everything the bag needs about each size
function skuData(list) {
  const o = {};
  list.forEach(p => p.variants.forEach(v => {
    const im = productImages(p)[0];
    o[v.sku] = { n: p.name, l: p.variants.length > 1 ? v.label : (v.size || ''), p: v.price, a: v.available, u: `/products/${p.slug}/`, i: isPhoto(im) ? sized(im, 200) : im };
  }));
  return o;
}

function section(title, list, { eyebrow = '', link = '', cls = '' } = {}) {
  if (!list.length) return '';
  return `<section class="section ${cls}"><div class="wrap">
  <div class="section-head"><div>${eyebrow ? `<p class="eyebrow">${esc(eyebrow)}</p>` : ''}<h2>${esc(title)}</h2></div>${link ? `<a class="link" href="${link}">View all</a>` : ''}</div>
  ${grid(list)}
</div></section>`;
}

function collectionTile(c) {
  const media = c.image ? img(c.image, '', { sizes: '(min-width:900px) 25vw, 50vw', widths: [400, 800, 1200] }) : `<img class="tile-mark" src="/assets/img/glorive-logo-160.png" alt="" width="160" height="172" loading="lazy">`;
  return `<a class="tile${c.image ? '' : ' plain'}" href="/collections/${c.slug}/">${media}<span class="tile-label"><strong>${esc(c.name)}</strong><span>Discover</span></span></a>`;
}

// ------------------------------------------------------------------ pages
const files = new Map();
const emit = (url, html) => files.set(url, html);
const byPop = [...P].sort((a, b) => b.popularity - a.popularity || a.sort - b.sort);
const newest = [...P].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) || a.sort - b.sort);
const orgLd = { '@context': 'https://schema.org', '@type': 'Organization', name: STORE, url: SITE, logo: abs('/assets/img/glorive-logo-640.png'),
  sameAs: ['instagram', 'facebook', 'tiktok', 'pinterest'].map(k => S[k]).filter(u => /^https:\/\//.test(u || '')),
  ...(S.contactEmail ? { email: S.contactEmail } : {}) };

// HOME
{
  const featured = P.filter(p => p.featured).slice(0, 8);
  const best = (P.some(p => p.bestSeller) ? P.filter(p => p.bestSeller) : byPop).slice(0, 4);
  const fresh = (P.some(p => p.newArrival) ? P.filter(p => p.newArrival) : newest).slice(0, 4);
  const seasonal = collections.find(c => c.slug === T.seasonalCollection);
  const seasonalProducts = seasonal ? P.filter(p => p.collections.includes(seasonal.slug)) : [];
  const heroImg = T.heroImage;
  const hero = heroImg
    ? `<section class="hero has-media"><picture class="hero-media">${T.heroImageMobile ? `<source media="(max-width: 799px)" srcset="${esc(sized(T.heroImageMobile, 800))} 800w, ${esc(sized(T.heroImageMobile, 1200))} 1200w" sizes="100vw">` : ''}${img(heroImg, T.heroTitle || STORE, { eager: true, widths: [800, 1600, 2400], w: 1600, h: 900 })}</picture>
  <div class="hero-copy">${T.heroEyebrow ? `<p class="eyebrow">${esc(T.heroEyebrow)}</p>` : ''}<h1>${esc(T.heroTitle)}</h1><p>${esc(T.heroText)}</p><a class="btn light" href="/shop/">${esc(T.heroButton || 'Shop now')}</a></div></section>`
    : `<section class="hero"><div class="wrap hero-plain">
  <div class="hero-copy">${T.heroEyebrow ? `<p class="eyebrow">${esc(T.heroEyebrow)}</p>` : ''}<h1>${esc(T.heroTitle)}</h1><p class="lede">${esc(T.heroText)}</p><a class="btn" href="/shop/">${esc(T.heroButton || 'Shop now')}</a></div>
  <div class="hero-emblem"><picture><source type="image/webp" srcset="/assets/img/glorive-logo-320.webp 320w, /assets/img/glorive-logo-640.webp 640w" sizes="(min-width:800px) 260px, 50vw"><img src="/assets/img/glorive-logo-320.png" alt="${esc(STORE)} logo" width="320" height="344" fetchpriority="high"></picture></div>
</div></section>`;
  const tiles = navCollections.filter(c => c.kind !== 'scents').slice(0, 4);
  const body = `${hero}
<section class="section tight"><div class="wrap narrow center"><p class="eyebrow">${esc(STORE)}</p><h2>${esc(T.introTitle)}</h2><p class="lede">${esc(T.introText)}</p></div></section>
${section(T.featuredTitle || 'Featured', featured, { eyebrow: 'Curated for you', link: '/shop/' })}
${tiles.length ? `<section class="section cream"><div class="wrap"><div class="section-head centered"><p class="eyebrow">Shop by ritual</p><h2>Collections</h2></div><div class="tiles">${tiles.map(collectionTile).join('')}</div></div></section>` : ''}
${section(T.bestTitle || 'Best sellers', best, { eyebrow: 'Most loved', link: '/shop/?sort=popular' })}
${seasonal && seasonalProducts.length ? `<section class="section champagne"><div class="wrap split">
  <div class="split-media wide${T.seasonalImage ? '' : ' emblem'}">${T.seasonalImage ? img(T.seasonalImage, T.seasonalTitle, { sizes: '(min-width:900px) 50vw, 100vw' }) : `<img src="/assets/img/glorive-logo-320.png" alt="" width="320" height="344" loading="lazy">`}</div>
  <div><p class="eyebrow">${esc(T.seasonalEyebrow || 'This season')}</p><h2>${esc(T.seasonalTitle || seasonal.name)}</h2><p class="lede">${esc(T.seasonalText || seasonal.description)}</p><a class="btn" href="/collections/${seasonal.slug}/">Shop the collection</a></div>
</div></section>` : ''}
${section(T.newTitle || 'New arrivals', fresh, { eyebrow: 'Just arrived', link: '/shop/?sort=newest' })}
${scents.length ? `<section class="section tight"><div class="wrap"><div class="section-head centered"><p class="eyebrow">Find your fragrance</p><h2>Nine signature scents</h2></div><div class="scents">${scents.map(s => `<a class="scent" href="/fragrances/${s.slug}/"><strong>${esc(s.name)}</strong><span>${esc(s.tagline)}</span></a>`).join('')}</div></div></section>` : ''}
<section class="section cream"><div class="wrap split reverse">
  <div class="split-media${T.philosophyImage ? '' : ' emblem'}">${T.philosophyImage ? img(T.philosophyImage, T.philosophyTitle, { sizes: '(min-width:900px) 50vw, 100vw', w: 1200, h: 1500 }) : `<img src="/assets/img/glorive-logo-320.png" alt="" width="320" height="344" loading="lazy">`}</div>
  <div><p class="eyebrow">${esc(T.philosophyEyebrow || 'Our philosophy')}</p><h2>${esc(T.philosophyTitle)}</h2><p class="lede">${esc(T.philosophyText)}</p><a class="link" href="/about/">Read our story</a></div>
</div></section>
${(C.testimonials || []).length ? `<section class="section"><div class="wrap"><div class="section-head centered"><p class="eyebrow">From our community</p><h2>${esc(T.testimonialsTitle || 'Kind words')}</h2></div><div class="quotes">${C.testimonials.slice(0, 6).map(t => `<blockquote class="quote"><p>“${esc(t.text)}”</p><footer>${esc(t.name)}${t.product ? ` · ${esc(t.product)}` : ''}</footer></blockquote>`).join('')}</div></div></section>` : ''}
<section class="section champagne newsletter"><div class="wrap narrow">
  <p class="eyebrow">Stay close</p><h2>${esc(T.newsletterTitle || 'Join us')}</h2><p class="lede">${esc(T.newsletterText)}</p>
  <form class="inline-form" data-form="subscribe" novalidate><label class="sr-only" for="nl-email">Email address</label><input id="nl-email" type="email" name="email" autocomplete="email" placeholder="Your email address" required><input class="hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"><button class="btn" type="submit">Subscribe</button></form>
  <p class="form-note" data-note role="status"></p>
</div></section>`;
  const homeProducts = [...new Set([...featured, ...best, ...fresh])];
  emit('/', page({ url: '/', title: '', description: T.introText, body, image: heroImg, data: { skus: skuData(homeProducts) },
    jsonld: [orgLd, { '@context': 'https://schema.org', '@type': 'WebSite', name: STORE, url: SITE }] }));
}

// SHOP
function shopToolbar(showCategories, showScent = true) {
  const cats = navCollections.filter(c => c.kind !== 'scents');
  return `<div class="toolbar" data-toolbar>
  ${showCategories ? `<div class="chips" role="group" aria-label="Category"><button class="chip" type="button" data-cat="" aria-pressed="true">All</button>${cats.map(c => `<button class="chip" type="button" data-cat="${c.slug}" aria-pressed="false">${esc(c.name)}</button>`).join('')}</div>` : ''}
  <div class="toolbar-row">
    <label>Search<input type="search" data-search placeholder="Search products" autocomplete="off"></label>
    ${showScent ? `<label>Fragrance<select data-scent><option value="">All fragrances</option>${scents.map(s => `<option value="${s.slug}">${esc(s.name)}</option>`).join('')}</select></label>` : ''}
    <label>Price<select data-price><option value="">Any price</option><option value="0-10">Under $10</option><option value="10-25">$10 to $25</option><option value="25-50">$25 to $50</option><option value="50-99999">Over $50</option></select></label>
    <label>Availability<select data-avail><option value="">All</option><option value="in">In stock</option></select></label>
    <label>Sort by<select data-sort><option value="featured">Featured</option><option value="popular">Best selling</option><option value="newest">Newest</option><option value="price-asc">Price: low to high</option><option value="price-desc">Price: high to low</option><option value="name">A to Z</option></select></label>
  </div>
</div>
<p class="result-count" data-count aria-live="polite"></p>`;
}
emit('/shop/', page({
  url: '/shop/', title: 'Shop All', description: `Shop the full ${STORE} collection of handmade body oils, body mists, sugar scrubs and soaps.`,
  body: `<section class="page-head wrap"><p class="crumbs"><a href="/">Home</a> / Shop</p><h1>Shop All</h1><p>Every Glorivé ritual, handmade in small batches.</p></section>
<div class="wrap" data-shop>${shopToolbar(true)}${grid(P, 'four')}<p class="empty" data-empty hidden>No products match. Try another filter.</p></div><div class="section tight"></div>`,
  data: { skus: skuData(P) },
  jsonld: [{ '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: P.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: abs(`/products/${p.slug}/`) })) }]
}));

// COLLECTIONS
for (const c of collections) {
  const url = `/collections/${c.slug}/`;
  const crumbs = `<p class="crumbs"><a href="/">Home</a> / <a href="/shop/">Shop</a> / ${esc(c.name)}</p>`;
  const banner = c.image ? `<div class="wrap"><div class="banner">${img(c.image, c.name, { eager: true, widths: [800, 1600, 2400], w: 1600, h: 900 })}</div></div>` : '';
  let body, list = [];
  if (c.kind === 'scents') {
    body = `<section class="page-head wrap">${crumbs}<h1>${esc(c.name)}</h1><p>${esc(c.description)}</p></section>${banner}
<div class="wrap"><div class="scents">${scents.map(s => `<a class="scent" href="/fragrances/${s.slug}/"><strong>${esc(s.name)}</strong><span>${esc(s.tagline)}</span></a>`).join('')}</div></div><div class="section tight"></div>`;
  } else {
    list = P.filter(p => p.collections.includes(c.slug));
    body = `<section class="page-head wrap">${crumbs}<h1>${esc(c.name)}</h1><p>${esc(c.description)}</p></section>${banner}
<div class="wrap" data-shop>${list.length ? shopToolbar(false, list.some(p => p.scentSlug)) + grid(list, 'four') + '<p class="empty" data-empty hidden>No products match. Try another filter.</p>' : `<div class="empty"><p class="lede">This collection is being prepared with care.</p><a class="btn ghost" href="/shop/">Shop all</a></div>`}</div><div class="section tight"></div>`;
  }
  emit(url, page({ url, title: c.name, description: c.description || `${c.name} by ${STORE}.`, body, image: c.image, data: { skus: skuData(list) } }));
}

// FRAGRANCES
for (const s of scents) {
  const url = `/fragrances/${s.slug}/`;
  const list = P.filter(p => p.scentSlug === s.slug);
  const notes = [['Top', s.notes.top], ['Heart', s.notes.heart], ['Base', s.notes.base]].filter(([, v]) => v);
  const body = `<section class="page-head wrap"><p class="crumbs"><a href="/">Home</a> / <a href="/collections/fragrance-collections/">Fragrances</a> / ${esc(s.name)}</p><p class="eyebrow">The fragrance</p><h1>${esc(s.name)}</h1><p class="lede">${esc(s.tagline)}</p></section>
${s.image ? `<div class="wrap"><div class="banner">${img(s.image, s.name, { eager: true, widths: [800, 1600, 2400], w: 1600, h: 900 })}</div></div>` : ''}
${s.story || notes.length ? `<section class="section tight"><div class="wrap narrow center">${s.story ? `<div class="prose">${paras(s.story)}</div>` : ''}${notes.length ? `<dl class="notes">${notes.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}</div></section>` : ''}
<div class="wrap">${list.length ? grid(list, 'four') : '<p class="empty">Coming soon.</p>'}</div><div class="section tight"></div>`;
  emit(url, page({ url, title: `${s.name} Fragrance Collection`, description: `${s.name}: ${s.tagline} Shop ${s.name} body oil, body mist, sugar scrub and soap.`, body, image: s.image, data: { skus: skuData(list) } }));
}

// PRODUCTS
for (const p of P) {
  const url = `/products/${p.slug}/`;
  const ims = productImages(p);
  const first = p.variants.find(v => v.available > 0) || p.variants[0];
  const scent = scents.find(s => s.slug === p.scentSlug);
  const related = [...P.filter(x => x.id !== p.id && x.scentSlug && x.scentSlug === p.scentSlug), ...P.filter(x => x.id !== p.id && x.format === p.format && x.scentSlug !== p.scentSlug)].slice(0, 4);
  const notes = [['Top', p.notes.top], ['Heart', p.notes.heart], ['Base', p.notes.base]].filter(([, v]) => v);
  const main = isPhoto(ims[0]) ? img(ims[0], p.name, { eager: true, cls: 'photo', sizes: '(min-width:900px) 55vw, 100vw', widths: [600, 1000, 1600] }) : `<img src="${esc(ims[0])}" alt="${esc(p.name)}" width="240" height="240">`;
  const thumbs = ims.length > 1 ? `<div class="thumbs">${ims.map((u, i) => `<button type="button" data-thumb="${esc(sized(u, 1600))}" data-thumb-set="${esc([600, 1000, 1600].map(w => `${sized(u, w)} ${w}w`).join(', '))}" aria-label="Show photo ${i + 1}" aria-current="${i === 0}">${img(u, '', { widths: [200, 400], sizes: '20vw', w: 200, h: 200 })}</button>`).join('')}</div>` : '';
  const sizeLabel = p.variants.length > 1 ? 'Size' : '';
  const details = [
    ['Description', esc(p.description)],
    notes.length ? ['Fragrance notes', `<dl class="notes">${notes.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`] : null,
    p.ingredients ? ['Ingredients', esc(p.ingredients)] : null,
    p.directions ? ['How to use', esc(p.directions)] : null,
    ['Shipping & returns', `${esc(truncate(T.shippingPolicy, 220))}\n<a class="link" href="/shipping-returns/">Full policy</a>`]
  ].filter(Boolean);
  const offers = p.variants.map(v => ({ '@type': 'Offer', sku: v.sku, price: v.price.toFixed(2), priceCurrency: 'USD', url: abs(url),
    availability: v.available > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', itemCondition: 'https://schema.org/NewCondition' }));
  const body = `<div class="wrap"><div class="pdp" data-pdp="${esc(p.id)}">
  <div class="gallery"><div class="gallery-main" data-main>${main}</div>${thumbs}</div>
  <div class="pdp-info">
    <p class="crumbs"><a href="/">Home</a> / <a href="/shop/">Shop</a>${p.collections[0] && collections.find(c => c.slug === p.collections[0]) ? ` / <a href="/collections/${p.collections[0]}/">${esc(collections.find(c => c.slug === p.collections[0]).name)}</a>` : ''}</p>
    ${scent ? `<p class="eyebrow"><a href="/fragrances/${scent.slug}/">${esc(scent.name)}</a></p>` : ''}
    <h1>${esc(p.name)}</h1>
    ${p.tagline ? `<p class="pdp-tagline">${esc(p.tagline)}</p>` : ''}
    <div class="pdp-price" data-price>${money(first.price)}${first.compareAt ? ` <s>${money(first.compareAt)}</s>` : ''}</div>
    <p>${esc(p.shortDescription)}</p>
    ${p.variants.length > 1 ? `<div class="pdp-block"><span class="label">${sizeLabel}</span><fieldset class="sizes"><legend class="sr-only">Choose a size</legend>${p.variants.map(v => `<label><input type="radio" name="pdp-size" value="${esc(v.sku)}" data-sku="${esc(v.sku)}"${v.sku === first.sku ? ' checked' : ''}${v.available > 0 ? '' : ' disabled'}><span>${esc(v.label)}</span></label>`).join('')}</fieldset></div>` : (first.size ? `<div class="pdp-block"><span class="label">Size</span>${esc(first.size)}</div>` : '')}
    <p class="stock" data-stock></p>
    <div class="buy-row">
      <div class="qty"><button type="button" data-qty-step="-1" aria-label="Decrease quantity">−</button><input type="number" min="1" max="20" value="1" inputmode="numeric" data-qty aria-label="Quantity"><button type="button" data-qty-step="1" aria-label="Increase quantity">+</button></div>
      <button class="btn" type="button" data-add="${esc(first.sku)}" data-pdp-add>Add to bag</button>
    </div>
    <div class="assurances"><span>Handmade in small batches</span><span>Secure checkout by Stripe</span>${S.shipFreeOver ? `<span>Complimentary shipping over ${money(S.shipFreeOver)}</span>` : ''}</div>
    <div class="details">${details.map(([h, c], i) => `<details${i === 0 ? ' open' : ''}><summary>${h}</summary><div class="content">${c}</div></details>`).join('')}</div>
  </div>
</div></div>
${related.length ? section('You may also love', related, { cls: 'cream' }) : ''}`;
  emit(url, page({
    url, title: p.seoTitle || `${p.name}${first.size ? ' ' + first.size.split('/')[0].trim() : ''}`, current: '/shop/',
    description: p.seoDescription || `${p.name} by ${STORE}. ${p.shortDescription}`, body, image: ims[0],
    data: { skus: skuData([p, ...related]), product: { id: p.id, variants: p.variants } },
    jsonld: [{ '@context': 'https://schema.org', '@type': 'Product', name: p.name, sku: first.sku, description: truncate(p.description || p.shortDescription, 500),
      image: ims.filter(isPhoto).map(u => sized(u, 1200)).concat(ims.some(isPhoto) ? [] : [abs('/assets/img/glorive-logo-640.png')]),
      brand: { '@type': 'Brand', name: STORE }, ...(p.format ? { category: p.format } : {}), offers: offers.length === 1 ? offers[0] : offers },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: abs('/') }, { '@type': 'ListItem', position: 2, name: 'Shop', item: abs('/shop/') },
      { '@type': 'ListItem', position: 3, name: p.name, item: abs(url) }] }]
  }));
}

// ABOUT
emit('/about/', page({
  url: '/about/', title: 'Our Story', description: T.aboutIntro,
  body: `<section class="page-head wrap"><p class="eyebrow">${esc(T.aboutEyebrow || 'Our story')}</p><h1>${esc(T.aboutTitle)}</h1><p class="lede">${esc(T.aboutIntro)}</p></section>
<section class="section tight"><div class="wrap split">
  <div class="split-media${T.aboutImage ? '' : ' emblem'}">${T.aboutImage ? img(T.aboutImage, T.aboutTitle, { eager: true, sizes: '(min-width:900px) 50vw, 100vw', w: 1200, h: 1500 }) : `<img src="/assets/img/glorive-logo-320.png" alt="${esc(STORE)} logo" width="320" height="344">`}</div>
  <div class="prose dropcap-wrap">${paras(T.aboutBody).replace('<p>', '<p class="dropcap">')}<p class="pdp-tagline">${esc(T.aboutClosing)}</p></div>
</div></section>
${T.aboutImage2 ? `<div class="wrap"><div class="banner">${img(T.aboutImage2, '', { widths: [800, 1600, 2400], w: 1600, h: 1067 })}</div></div>` : ''}
<section class="section cream center"><div class="wrap narrow"><h2>${esc(T.philosophyTitle)}</h2><p class="lede">${esc(T.philosophyText)}</p><a class="btn" href="/shop/">Shop the collection</a></div></section>`,
  image: T.aboutImage
}));

// CONTACT + FAQ
const faqLd = (C.faqs || []).length ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: C.faqs.map(f => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })) }] : [];
emit('/contact/', page({
  url: '/contact/', title: 'Contact & Customer Care', description: `Contact ${STORE}, check your order status, and read answers to common questions about shipping and returns.`,
  body: `<section class="page-head wrap"><p class="eyebrow">Customer care</p><h1>We are here for you</h1><p>${esc(T.contactIntro)}</p></section>
<div class="wrap contact-grid">
  <div class="help-cards">
    ${S.contactEmail ? `<div class="help-card"><h3>Email</h3><p><a class="link" href="mailto:${esc(S.contactEmail)}">${esc(S.contactEmail)}</a></p></div>` : ''}
    <div class="help-card"><h3>Order assistance</h3><p>${esc(T.orderHelp)}</p><a class="link" href="/order-status/">Check order status</a></div>
    <div class="help-card"><h3>Shipping &amp; returns</h3><p>${esc(truncate(T.shippingPolicy, 180))}</p><a class="link" href="/shipping-returns/">Read our policies</a></div>
  </div>
  <form data-form="contact" novalidate>
    <h2>Send a message</h2>
    <label class="field">Name<input type="text" name="name" autocomplete="name" required maxlength="120"></label>
    <label class="field">Email<input type="email" name="email" autocomplete="email" required maxlength="200"></label>
    <label class="field">Order number (optional)<input type="text" name="orderNo" maxlength="30" placeholder="GLV-1001"></label>
    <label class="field">Message<textarea name="message" required maxlength="4000"></textarea></label>
    <input class="hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    <button class="btn" type="submit">Send message</button>
    <p class="form-note" data-note role="status"></p>
  </form>
</div>
${(C.faqs || []).length ? `<section class="section cream" id="faq"><div class="wrap narrow"><div class="section-head centered"><p class="eyebrow">Questions</p><h2>Frequently asked</h2></div><div class="faq">${C.faqs.map(f => `<details><summary>${esc(f.question)}</summary><div class="content">${esc(f.answer)}</div></details>`).join('')}</div></div></section>` : ''}`,
  jsonld: faqLd
}));

// POLICIES
const policy = (url, title, text, extra = '') => emit(url, page({ url, title, description: truncate(text, 150),
  body: `<section class="page-head wrap"><p class="eyebrow">Customer care</p><h1>${esc(title)}</h1></section><div class="wrap narrow prose">${extra}${paras(text)}</div><div class="section tight"></div>` }));
policy('/shipping-returns/', 'Shipping & Returns', `${T.shippingPolicy || ''}\n\n${T.returnsPolicy || ''}`);
policy('/privacy/', 'Privacy Policy', T.privacyPolicy || '');
policy('/terms/', 'Terms of Sale', T.termsPolicy || '');

// CART, ORDER, STATUS, 404
emit('/cart/', page({ url: '/cart/', title: 'Your Bag', noindex: true, body: `<section class="page-head wrap"><h1>Your Bag</h1></section><div class="wrap cart-page" data-cart-page><div data-bag-lines></div><div class="summary" data-bag-foot></div></div>` }));
emit('/order/', page({ url: '/order/', title: 'Thank You', noindex: true, body: `<section class="page-head wrap"><p class="eyebrow">Order confirmation</p><h1 data-order-title>Confirming your order…</h1><p data-order-lede>Please keep this page open for a moment.</p></section><div class="wrap"><div class="receipt" data-receipt hidden></div></div>` }));
emit('/order-status/', page({ url: '/order-status/', title: 'Order Status', noindex: true, body: `<section class="page-head wrap"><p class="eyebrow">Customer care</p><h1>Order Status</h1><p>Enter the order number from your confirmation email and the email you used at checkout.</p></section>
<div class="wrap narrow"><form data-form="status" novalidate><label class="field">Order number<input type="text" name="orderNo" required maxlength="30" placeholder="GLV-1001" autocapitalize="characters"></label><label class="field">Email<input type="email" name="email" required autocomplete="email" maxlength="200"></label><button class="btn" type="submit">Check status</button><p class="form-note" data-note role="status"></p></form></div>
<div class="wrap"><div class="receipt" data-receipt hidden></div></div>` }));
emit('/404.html', page({ url: '/404.html', title: 'Page not found', noindex: true, body: `<section class="page-head wrap"><h1>This page has moved on</h1><p>Let us help you find your way back.</p><p><a class="btn" href="/shop/">Shop all</a></p></section><div class="section tight"></div>` }));

// ------------------------------------------------------------------ write
fs.rmSync(out, { recursive: true, force: true });
for (const [url, html] of files) {
  const file = url.endsWith('.html') ? path.join(out, url) : path.join(out, url, 'index.html');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
}
fs.cpSync(path.join(root, 'assets'), path.join(out, 'assets'), { recursive: true });
fs.mkdirSync(path.join(out, 'assets/ph'), { recursive: true });
for (const p of P) fs.writeFileSync(path.join(out, `assets/ph/${p.slug}.svg`), placeholder(p));
const today = new Date().toISOString().slice(0, 10);
const urls = [...files.keys()].filter(u => !['/cart/', '/order/', '/order-status/', '/404.html'].includes(u));
fs.writeFileSync(path.join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url><loc>${esc(abs(u))}</loc><lastmod>${today}</lastmod></url>`).join('\n')}\n</urlset>\n`);
fs.writeFileSync(path.join(out, 'robots.txt'), `User-agent: *\nDisallow: /cart/\nDisallow: /order/\nDisallow: /order-status/\nSitemap: ${abs('/sitemap.xml')}\n`);
fs.writeFileSync(path.join(out, '.nojekyll'), '');
const host = new URL(SITE).host;
if (!/github\.io$/.test(host) && host !== 'localhost') fs.writeFileSync(path.join(out, 'CNAME'), host + '\n');
console.log(`Built ${files.size} pages for ${SITE} into ${out}${API ? '' : ' (no STORE_API_URL: checkout disabled)'}`);
