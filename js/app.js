// UNECLET storefront: catalog, product page, cart and checkout.
// Products come from data/products.json (edited in the admin panel); orders go to the order server.

// The order server (uniclet/crm, outside this public repository). On this computer it is crm/dev.mjs.
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const ORDERS_API = LOCAL ? `http://${location.hostname}:8808` : 'https://uneclet-orders.telegram-bots-demo.workers.dev';
// A request that gets no answer is given up after this long (old browsers without AbortSignal.timeout just wait)
const limit = (ms) => (AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);
// Checkout fields as the customer sees them, for the server's "this field is wrong" answer
const FIELD_NAMES = { name: 'ФИО', contact: 'Удобный способ связи', phone: 'Номер телефона', email: 'Почта', city: 'Город', address: 'Адрес или пункт выдачи', comment: 'Комментарий' };

const CART_KEY = 'uneclet.cart';
const MAX_QTY = 99;
const TONES = ['sand', 'gold', 'terra'];

// The client's two delivery services. Prices are placeholders until the real calculation is connected.
// The order server keeps the same table (crm/src/index.js) and refuses an order whose sum differs.
const DELIVERY = [
  { id: 'cdek', name: 'СДЭК', price: 300 },
  { id: 'yandex', name: 'Яндекс Доставка', price: 500 },
];

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => `${Number(n).toLocaleString('ru-RU')} ₽`;
const demoTag = (p) => (p.demo ? ' <span class="demo">демо</span>' : '');
const clampQty = (n) => Math.min(MAX_QTY, Math.max(0, Math.trunc(Number(n)) || 0));

// stock: an optional whole number from the admin panel. Without it the product is not limited and nothing is shown.
const hasStock = (p) => Number.isInteger(p.stock) && p.stock >= 0;
const maxQty = (p) => (hasStock(p) ? Math.min(p.stock, MAX_QTY) : MAX_QTY);
const fitQty = (p, n) => Math.min(maxQty(p), Math.max(1, clampQty(n))); // 1..stock; 0 when nothing is left
// Photos of a product: "images" (a list from the admin panel) or, in older catalogs, the single "image"
const pics = (p) => (Array.isArray(p.images) && p.images.length ? p.images : [p.image]).filter(Boolean);
// "soon": shown in the catalog as coming soon, without a price and not for sale
const onSale = (p) => !p.soon;
const stockNote = (p, tag = 'p') =>
  (hasStock(p) ? `<${tag} class="stock">${p.stock ? `В наличии: ${p.stock} шт.` : 'Нет в наличии'}</${tag}>` : '');

// ---------- cart: { [productId]: quantity } ----------

function readCart() {
  try {
    const saved = JSON.parse(localStorage.getItem(CART_KEY));
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    return Object.fromEntries(Object.entries(saved).map(([id, q]) => [id, clampQty(q)]).filter(([, q]) => q));
  } catch {
    return {};
  }
}

let cart = readCart(); // kept in memory too, so the page works when storage is blocked

function setQty(id, qty) {
  qty = clampQty(qty);
  if (qty) cart[id] = qty;
  else delete cart[id];
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
  } catch { /* private mode: the in-memory cart still works for this page */ }
  updateCount();
}

function updateCount() {
  const total = Object.values(cart).reduce((sum, q) => sum + clampQty(q), 0);
  document.querySelectorAll('[data-cart-count]').forEach((el) => {
    const changed = el.dataset.shown !== undefined && el.textContent !== String(total);
    el.textContent = total;
    el.dataset.shown = '1';
    if (!changed) return;
    el.classList.remove('bump'); // restart the little jump when the number changes
    void el.offsetWidth;
    el.classList.add('bump');
  });
}

// ---------- reveal on scroll: elements with data-reveal get the class "in" once they are on screen ----------

const seen = 'IntersectionObserver' in window
  ? new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add('in');
    seen.unobserve(e.target);
  }), { threshold: 0.15 })
  : null;

function watchReveals(root = document) {
  root.querySelectorAll('[data-reveal]').forEach((el) => (seen ? seen.observe(el) : el.classList.add('in')));
}

function addToCart(p, qty, button) {
  const before = clampQty(cart[p.id]);
  setQty(p.id, Math.min(maxQty(p), before + qty));
  if (!button) return;
  button.dataset.label ??= button.textContent; // a second quick click must not remember "Добавлено" as the label
  button.textContent = clampQty(cart[p.id]) > before ? 'Добавлено' : 'Больше нет';
  clearTimeout(button.timer);
  button.timer = setTimeout(() => { button.textContent = button.dataset.label; }, 1200);
}

// ---------- shared pieces ----------

// The arch with the product's photos; only the first one shows until the arrows are used. The cart shows one.
const arch = (p, i, tag = 'a', all = false) => {
  const list = all ? pics(p) : pics(p).slice(0, 1);
  return `<${tag} class="arch arch--${TONES[i % TONES.length]}"${tag === 'a' ? ` href="product.html?id=${p.id}"` : ''}>` +
    list.map((src, n) => `<img src="${esc(src)}" alt="${n ? '' : esc(p.name)}" loading="lazy"${n ? '' : ' class="on"'}>`).join('') +
    `</${tag}>`;
};

// Arrows and dots over an arch with more than one photo
const gallery = (p) => {
  const n = pics(p).length;
  if (n < 2) return '';
  return '<button class="gal gal--prev" type="button" data-gal="-1" aria-label="Предыдущее фото"></button>' +
    '<button class="gal gal--next" type="button" data-gal="1" aria-label="Следующее фото"></button>' +
    `<span class="gal__dots" aria-hidden="true">${'<i></i>'.repeat(n)}</span>`;
};

// The catalog picture: the arch plus a sun disc on its shoulder, as in the logo. Rises into view on scroll.
const sunArch = (p, i, tag) =>
  `<div class="sunarch sunarch--${TONES[i % TONES.length]}" data-reveal style="--i: ${i % 3}">` +
  `${arch(p, i, tag, true)}<span class="sun"></span>${gallery(p)}</div>`;

// Shows photo number "to" of the arch's gallery (wraps around at both ends)
function showPhoto(box, to) {
  const imgs = box.querySelectorAll('.arch img');
  if (imgs.length < 2) return;
  const n = (to + imgs.length) % imgs.length;
  box.dataset.photo = n;
  imgs.forEach((img, k) => img.classList.toggle('on', k === n));
  box.querySelectorAll('.gal__dots i').forEach((dot, k) => dot.classList.toggle('on', k === n));
}

const photoIndex = (box) => Number(box.dataset.photo) || 0;

document.addEventListener('click', (e) => {
  const button = e.target.closest('[data-gal]');
  if (!button) return;
  const box = button.closest('.sunarch');
  showPhoto(box, photoIndex(box) + Number(button.dataset.gal));
});

// A swipe across the arch on a phone turns the photos too; a tap still opens the product
let swipe = null;
document.addEventListener('touchstart', (e) => {
  const box = e.target.closest('.sunarch');
  swipe = box && box.querySelector('.gal') ? { box, x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
}, { passive: true });
document.addEventListener('touchend', (e) => {
  if (!swipe) return;
  const dx = e.changedTouches[0].clientX - swipe.x;
  const dy = e.changedTouches[0].clientY - swipe.y;
  if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    showPhoto(swipe.box, photoIndex(swipe.box) + (dx < 0 ? 1 : -1));
    swipe.box.dataset.swiped = Date.now(); // the click that follows the swipe must not open the product
  }
  swipe = null;
});
document.addEventListener('click', (e) => {
  const box = e.target.closest('.sunarch');
  if (box && Date.now() - Number(box.dataset.swiped || 0) < 500) e.preventDefault();
}, true);

const stepper = (qty, label, max) =>
  `<span class="qty"><button type="button" data-step="-1" aria-label="Меньше">−</button>` +
  `<input type="number" inputmode="numeric" min="1" max="${max}" value="${qty}" aria-label="${esc(label)}">` +
  `<button type="button" data-step="1" aria-label="Больше">+</button></span>`;

// ---------- home: catalog ----------

function home(products) {
  const box = $('#catalog-list');
  if (!products.length) {
    box.outerHTML = '<p class="notice">Каталог скоро пополнится.</p>';
    return;
  }
  box.innerHTML = products.map((p, i) => `
    <article class="item">
      ${sunArch(p, i)}
      <h3><a href="product.html?id=${p.id}">${esc(p.name)}</a></h3>
      ${onSale(p) ? `<p class="item__price">${money(p.price)}${demoTag(p)}</p>
      ${stockNote(p)}
      <button class="btn btn--line" type="button" data-add="${p.id}"${maxQty(p) ? '' : ' disabled'}>В корзину</button>`
    : '<p class="item__price soon">Скоро</p>'}
    </article>`).join('');
  watchReveals(box);
  box.addEventListener('click', (e) => {
    const button = e.target.closest('[data-add]');
    const p = button && products.find((x) => String(x.id) === button.dataset.add);
    if (p && onSale(p)) addToCart(p, 1, button);
  });
}

// ---------- product page ----------

function product(products) {
  const box = $('#product');
  const id = new URLSearchParams(location.search).get('id');
  const i = products.findIndex((p) => String(p.id) === id);
  if (i < 0) {
    box.innerHTML = '<p class="notice">Такого изделия нет в каталоге. <a href="index.html#catalog">Посмотреть все плечики</a></p>';
    return;
  }
  const p = products[i];
  document.title = `${p.name} — UNECLET`;
  box.innerHTML = `
    <div class="product">
      ${sunArch(p, i, 'div')}
      <div>
        <h1>${esc(p.name)}</h1>
        ${onSale(p) ? `<p class="product__price">${money(p.price)}${demoTag(p)}</p>
        ${stockNote(p)}` : '<p class="product__price soon">Скоро в продаже</p>'}
        <p class="product__text">${esc(p.description || '')}</p>
        <dl class="specs">${(p.specs || []).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
        ${onSale(p) ? `<div class="buy">
          ${maxQty(p) ? stepper(1, 'Количество', maxQty(p)) : ''}
          <button class="btn" type="button" id="buy"${maxQty(p) ? '' : ' disabled'}>В корзину</button>
        </div>` : ''}
      </div>
    </div>`;
  watchReveals(box);
  const input = $('.qty input', box); // absent when the product is out of stock
  box.addEventListener('click', (e) => {
    const step = e.target.closest('[data-step]');
    if (step) input.value = fitQty(p, clampQty(input.value) + Number(step.dataset.step));
    if (e.target.id === 'buy' && onSale(p)) addToCart(p, fitQty(p, input.value), e.target);
  });
}

// ---------- cart and checkout ----------

function cartPage(products) {
  const items = $('#cart-items');
  const form = $('#checkout');
  const note = $('#checkout-error');
  const button = $('button[type="submit"]', form);
  let byId;
  // Takes a catalog into the page: drops products removed from it and trims quantities to what is left in stock
  function useCatalog(list) {
    byId = new Map(list.map((p, i) => [String(p.id), { p, i }]).filter(([, v]) => onSale(v.p)));
    Object.keys(cart).forEach((id) => setQty(id, byId.has(id) ? Math.min(cart[id], maxQty(byId.get(id).p)) : 0));
  }
  useCatalog(products);

  $('#delivery-options').innerHTML = DELIVERY.map((d, n) => `
    <label class="choice"><input type="radio" name="delivery" value="${d.id}"${n ? '' : ' checked'} required>
      <span>${esc(d.name)}</span><b>${money(d.price)}</b></label>`).join('');

  function totals() {
    const goods = Object.entries(cart).reduce((sum, [id, q]) => sum + byId.get(id).p.price * q, 0);
    const delivery = DELIVERY.find((d) => d.id === new FormData(form).get('delivery'))?.price || 0;
    $('#sum-goods').textContent = money(goods);
    $('#sum-delivery').textContent = money(delivery);
    $('#sum-total').textContent = money(goods + delivery);
    return goods + delivery;
  }

  function render() {
    const ids = Object.keys(cart);
    $('#cart-empty').hidden = ids.length > 0;
    $('#cart-full').hidden = ids.length === 0;
    items.innerHTML = ids.map((id) => {
      const { p, i } = byId.get(id);
      return `
        <div class="line" data-id="${id}">
          ${arch(p, i)}
          <a class="line__name" href="product.html?id=${p.id}">${esc(p.name)}</a>
          <span class="line__sum">${money(p.price * cart[id])}</span>
          <span class="line__ctrl">${stepper(cart[id], `Количество: ${p.name}`, maxQty(p))}
            <button class="line__remove" type="button" data-remove>Убрать</button>${stockNote(p, 'span')}</span>
        </div>`;
    }).join('');
    totals();
  }

  items.addEventListener('click', (e) => {
    const id = e.target.closest('.line')?.dataset.id;
    if (!id) return;
    const step = e.target.closest('[data-step]');
    if (step) setQty(id, fitQty(byId.get(id).p, cart[id] + Number(step.dataset.step)));
    else if (e.target.closest('[data-remove]')) setQty(id, 0);
    else return;
    render();
  });
  items.addEventListener('change', (e) => {
    const id = e.target.closest('.line')?.dataset.id;
    if (id && e.target.matches('.qty input')) { setQty(id, fitQty(byId.get(id).p, e.target.value)); render(); }
  });
  form.addEventListener('change', totals);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (button.disabled) return; // a second click while the order is on its way
    const caption = button.textContent;
    button.disabled = true;
    button.textContent = 'Отправляем…';
    note.textContent = '';
    $('#cart-changed').textContent = '';
    const data = new FormData(form);
    const text = (name) => String(data.get(name) || '');
    // The server takes names and prices from the catalog itself; "total" is only what the customer saw
    const order = {
      items: Object.entries(cart).map(([id, qty]) => ({ id: Number(id), qty })),
      name: text('name'), contact: text('contact'), phone: text('phone'), email: text('email'),
      delivery: text('delivery'), city: text('city'), address: text('address'), comment: text('comment'),
      agree: data.get('agree') !== null, total: totals(),
    };
    let res = null;
    try {
      res = await fetch(`${ORDERS_API}/api/orders`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(order), signal: limit(15000),
      });
    } catch { /* no connection or no answer in time: the generic message below */ }
    if (res && res.status === 201) {
      const { number } = await res.json();
      Object.keys(cart).forEach((id) => setQty(id, 0));
      // Test stage: the order is stored, payment is not connected yet
      $('#cart-page').innerHTML = `
        <h1 class="page-title" tabindex="-1">Заказ № ${Number(number)} принят</h1>
        <p class="notice">Оплата пока не подключена: мы свяжемся с вами, чтобы подтвердить заказ.
          <a href="index.html#catalog">Вернуться в каталог</a></p>`;
      scrollTo(0, 0);
      $('#cart-page h1').focus(); // screen readers announce the result
      return;
    }
    button.disabled = false;
    button.textContent = caption;
    if (res && res.status === 409) {
      // What the customer sees is out of date: read the catalog again, past the browser's and the CDN's copies
      try {
        const fresh = await fetch(`data/products.json?t=${Date.now()}`, { cache: 'no-store', signal: limit(15000) }).then((r) => r.json());
        useCatalog(fresh.filter((p) => !p.hidden));
        render();
      } catch { /* the old view stays, the message still asks to check the cart */ }
      if (!Object.keys(cart).length) { // the form is hidden with the empty cart: say why right where the customer looks
        $('#cart-changed').textContent = 'Товара из вашей корзины больше нет в продаже.';
        return;
      }
    }
    let field = '';
    if (res && res.status === 400) field = (await res.json().catch(() => ({}))).field;
    if (FIELD_NAMES[field]) form.elements[field].focus();
    note.textContent = {
      400: FIELD_NAMES[field] ? `Проверьте поле «${FIELD_NAMES[field]}».` : 'Проверьте, правильно ли заполнены поля.',
      409: 'Цены или наличие изменились. Проверьте корзину и отправьте заказ ещё раз.',
      429: 'Слишком много заказов за час. Попробуйте позже.',
    }[res && res.status] || 'Не получилось отправить заказ. Проверьте интернет и попробуйте ещё раз.';
  });
  render();
}

// ---------- start ----------

updateCount();
watchReveals();
const pages = { home, product, cart: cartPage };
const start = pages[document.body.dataset.page];
if (start) {
  fetch('data/products.json')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
    .then((list) => start(list.filter((p) => !p.hidden))) // hidden: switched off in the admin panel
    .catch((err) => {
      console.error(err);
      const box = $('[data-products]');
      if (box) box.innerHTML = '<p class="notice">Каталог не загрузился. Обновите страницу.</p>';
    })
    .finally(() => { document.body.dataset.ready = '1'; }); // the click-through tests wait for this mark
}
