// UNECLET orders page: the owner's list of orders kept by the order server (uniclet/crm).
// Orders hold customers' personal data, so nothing of them is stored in this public repository:
// the page only shows what the server gives to someone who has the key.

// On this computer the server is crm/dev.mjs.
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const ORDERS_API = LOCAL ? `http://${location.hostname}:8808` : 'https://uneclet-orders.telegram-bots-demo.workers.dev';

// A request that gets no answer is given up after this long (old browsers without AbortSignal.timeout just wait)
const limit = (ms) => (AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);

const KEY_NAME = 'uneclet.orders.key';
const STATUSES = { new: 'Новый', work: 'В работе', sent: 'Отправлен', done: 'Выполнен', cancelled: 'Отменён' };
const FILTERS = { new: 'Новые', work: 'В работе', sent: 'Отправлены', done: 'Выполнены', cancelled: 'Отменённые', all: 'Все' };

const $ = (sel, root = document) => root.querySelector(sel);
// Every piece of an order is typed by a stranger: it reaches the page only through esc()
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => `${Number(n).toLocaleString('ru-RU')} ₽`;
const when = (seconds) => new Date(Number(seconds) * 1000).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

let key = '';
let orders = [];
let counts = {};
let filter = 'new';

async function api(method, path, body) {
  let res;
  try {
    res = await fetch(ORDERS_API + path, {
      method,
      cache: 'no-store',
      headers: { Authorization: `Bearer ${key}`, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
      signal: limit(15000),
    });
  } catch {
    throw new Error('Нет связи с сервером заказов. В тестовом режиме он может не открываться из России без VPN.');
  }
  if (res.ok) return res.json();
  const err = new Error(res.status === 401 ? 'Ключ не подошёл.' : `Сервер заказов ответил ошибкой ${res.status}. Повторите позже.`);
  err.status = res.status;
  throw err;
}

function card(o) {
  const lines = o.items.map((i) => `<li><span>${esc(i.name)} × ${Number(i.qty)}</span><span>${money(i.price * i.qty)}</span></li>`).join('');
  const options = Object.entries(STATUSES).map(([id, name]) => `<option value="${id}"${id === o.status ? ' selected' : ''}>${name}</option>`).join('');
  return `
    <li class="order" data-id="${Number(o.id)}">
      <div class="order__head">
        <b class="order__num">№ ${Number(o.id)}</b><span>${esc(when(o.created_at))}</span>
        <label class="order__status"><span>Статус</span><select data-status aria-label="Статус заказа № ${Number(o.id)}">${options}</select></label>
      </div>
      <ul class="order__items">${lines}
        <li><span>Доставка: ${esc(o.delivery_name)}</span><span>${money(o.delivery_price)}</span></li>
        <li class="order__total"><span>Итого</span><span>${money(o.total)}</span></li>
      </ul>
      <p><span class="order__name">${esc(o.name)}</span> · <a href="tel:${esc(String(o.phone).replace(/[^\d+]/g, ''))}">${esc(o.phone)}</a> · <a href="mailto:${esc(o.email)}">${esc(o.email)}</a></p>
      ${o.contact ? `<p>Удобный способ связи: ${esc(o.contact)}</p>` : ''}
      <p>${esc(o.city)}${o.address ? `, ${esc(o.address)}` : ''}</p>
      ${o.comment ? `<p>Комментарий: ${esc(o.comment)}</p>` : ''}
    </li>`;
}

function render() {
  const all = Object.values(counts).reduce((sum, n) => sum + n, 0);
  $('#filters').innerHTML = Object.entries(FILTERS).map(([id, name]) => {
    const n = id === 'all' ? all : counts[id] || 0;
    return `<button type="button" data-filter="${id}" aria-pressed="${id === filter}">${name}${n ? ` <b>${Number(n)}</b>` : ''}</button>`;
  }).join('');
  const shown = orders.filter((o) => filter === 'all' || o.status === filter);
  $('#list').innerHTML = shown.map(card).join('') || '<li class="orders__empty">Здесь пока пусто.</li>';
}

async function load() {
  const data = await api('GET', '/api/admin/orders');
  orders = data.orders;
  counts = data.counts;
  render();
}

function say(text, isError) {
  const el = $('#status');
  el.textContent = text;
  el.classList.toggle('status--error', Boolean(isError));
}

// The line under the login form: a neutral note while the key is being checked, an error otherwise
function loginNote(text, isError = true) {
  const el = $('#login-error');
  el.textContent = text;
  el.classList.toggle('status--error', isError);
}

// Shows the login form again and takes the orders off the page.
// The remembered key is forgotten only when asked: a dead connection is not a refused key.
function leave(message = '', forget = true) {
  key = '';
  orders = [];
  counts = {};
  if (forget) { try { localStorage.removeItem(KEY_NAME); } catch { /* nothing stored */ } }
  $('#list').innerHTML = '';
  $('#filters').innerHTML = '';
  $('#panel').hidden = true;
  $('#login').hidden = false;
  loginNote(message);
}

function fail(err) {
  if (err.status === 401) leave(err.message);
  else say(err.message, true);
}

let attempts = 0;

async function enter(candidate, remember) {
  const attempt = ++attempts; // a slow answer to an earlier attempt must not undo a later one
  key = candidate;
  loginNote('Проверяю ключ…', false);
  try {
    await load();
  } catch (err) {
    if (attempt === attempts) leave(err.message, err.status === 401);
    return;
  }
  if (attempt !== attempts) return;
  if (remember) { try { localStorage.setItem(KEY_NAME, key); } catch { /* the key simply will not be remembered */ } }
  $('#login-form').reset();
  loginNote('');
  $('#login').hidden = true;
  $('#panel').hidden = false;
  say('');
}

$('#login-form').addEventListener('submit', (e) => {
  e.preventDefault();
  enter(e.target.key.value.trim(), true);
});

$('#logout').addEventListener('click', () => leave());

$('#refresh').addEventListener('click', async () => {
  say('Обновляю…');
  try {
    await load();
    say('Обновлено.');
  } catch (err) {
    fail(err);
  }
});

$('#filters').addEventListener('click', (e) => {
  const button = e.target.closest('[data-filter]');
  if (!button) return;
  filter = button.dataset.filter;
  render();
});

$('#list').addEventListener('change', async (e) => {
  const select = e.target.closest('[data-status]');
  if (!select) return;
  const id = Number(select.closest('.order').dataset.id);
  const order = orders.find((o) => o.id === id);
  const next = select.value;
  select.disabled = true;
  try {
    await api('POST', `/api/admin/orders/${id}/status`, { status: next });
    counts[order.status] -= 1;
    counts[next] = (counts[next] || 0) + 1;
    order.status = next;
    say(`Заказ № ${id}: ${STATUSES[next].toLowerCase()}.`);
  } catch (err) {
    fail(err);
  }
  if (!key) return; // the key was refused: the login form is shown
  render(); // also puts the old status back when the change did not go through
  // render() rebuilt the list: give the keyboard focus back to this order, or to the filter if the order left the view
  ($(`.order[data-id="${id}"] [data-status]`) || $('#filters [aria-pressed="true"]')).focus();
});

let saved = '';
try { saved = localStorage.getItem(KEY_NAME) || ''; } catch { /* storage blocked: ask for the key every time */ }
if (saved) enter(saved, false);
