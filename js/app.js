// UNECLET storefront: catalog, product page, cart and demo checkout.
// Products come from data/products.json; the future admin backend will serve the same shape.

const CART_KEY = 'uneclet.cart';
const MAX_QTY = 99;
const TONES = ['sand', 'gold', 'terra'];

// The client's two delivery services. Prices are placeholders until the real calculation is connected.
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

const arch = (p, i, tag = 'a') =>
  `<${tag} class="arch arch--${TONES[i % TONES.length]}"${tag === 'a' ? ` href="product.html?id=${p.id}"` : ''}>` +
  `<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy"></${tag}>`;

// The catalog picture: the arch plus a sun disc on its shoulder, as in the logo. Rises into view on scroll.
const sunArch = (p, i, tag) =>
  `<div class="sunarch sunarch--${TONES[i % TONES.length]}" data-reveal style="--i: ${i % 3}">${arch(p, i, tag)}<span class="sun"></span></div>`;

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
      <p class="item__price">${money(p.price)}${demoTag(p)}</p>
      ${stockNote(p)}
      <button class="btn btn--line" type="button" data-add="${p.id}"${maxQty(p) ? '' : ' disabled'}>В корзину</button>
    </article>`).join('');
  watchReveals(box);
  box.addEventListener('click', (e) => {
    const button = e.target.closest('[data-add]');
    if (button) addToCart(products.find((p) => String(p.id) === button.dataset.add), 1, button);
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
        <p class="product__price">${money(p.price)}${demoTag(p)}</p>
        ${stockNote(p)}
        <p class="product__text">${esc(p.description || '')}</p>
        <dl class="specs">${(p.specs || []).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
        <div class="buy">
          ${maxQty(p) ? stepper(1, 'Количество', maxQty(p)) : ''}
          <button class="btn" type="button" id="buy"${maxQty(p) ? '' : ' disabled'}>В корзину</button>
        </div>
      </div>
    </div>`;
  watchReveals(box);
  const input = $('.qty input', box); // absent when the product is out of stock
  box.addEventListener('click', (e) => {
    const step = e.target.closest('[data-step]');
    if (step) input.value = fitQty(p, clampQty(input.value) + Number(step.dataset.step));
    if (e.target.id === 'buy') addToCart(p, fitQty(p, input.value), e.target);
  });
}

// ---------- cart and checkout ----------

function cartPage(products) {
  const items = $('#cart-items');
  const form = $('#checkout');
  const byId = new Map(products.map((p, i) => [String(p.id), { p, i }]));
  // drop products removed from the catalog and trim quantities to what is left in stock
  Object.keys(cart).forEach((id) => setQty(id, byId.has(id) ? Math.min(cart[id], maxQty(byId.get(id).p)) : 0));

  $('#delivery-options').innerHTML = DELIVERY.map((d, n) => `
    <label class="choice"><input type="radio" name="delivery" value="${d.id}"${n ? '' : ' checked'} required>
      <span>${esc(d.name)}</span><b>${money(d.price)}</b></label>`).join('');

  function totals() {
    const goods = Object.entries(cart).reduce((sum, [id, q]) => sum + byId.get(id).p.price * q, 0);
    const delivery = DELIVERY.find((d) => d.id === new FormData(form).get('delivery'))?.price || 0;
    $('#sum-goods').textContent = money(goods);
    $('#sum-delivery').textContent = money(delivery);
    $('#sum-total').textContent = money(goods + delivery);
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
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    // Demo checkout: nothing is sent anywhere until orders and payment are connected.
    Object.keys(cart).forEach((id) => setQty(id, 0));
    $('#cart-page').innerHTML = `
      <h1 class="page-title">Заказ оформлен в демо-режиме</h1>
      <p class="notice">Данные никуда не отправлены: приём заказов, расчёт доставки и оплату подключим на следующем этапе.
        <a href="index.html#catalog">Вернуться в каталог</a></p>`;
    scrollTo(0, 0);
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
