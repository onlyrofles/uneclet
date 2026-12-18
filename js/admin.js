// UNECLET admin panel. The site is static, so the catalog lives in the site's GitHub repository:
// the panel reads and writes data/products.json and product photos through the GitHub REST API.
// On localhost the same calls go to the imitation in server.py.

const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const API = LOCAL ? '/_github' : 'https://api.github.com';
const REPO = 'onlyrofles/uneclet'; // GitHub repository that holds the published site
const BRANCH = 'main';
const DIR = ''; // folder of the site inside the repository, e.g. 'site/'; empty when the site is the repository root

const TOKEN_KEY = 'uneclet.admin.token';
const CATALOG = 'data/products.json';
const PHOTO_DIR = 'img/products/';
const PHOTO_SIDE = 1600; // px, longest side of a stored photo
const TONES = ['sand', 'gold', 'terra'];
const SAVED = LOCAL ? 'Сохранено.' : 'Сохранено. На сайте изменения появятся через 1–2 минуты.';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => `${Number(n).toLocaleString('ru-RU')} ₽`;
const toBase64 = (text) => btoa(Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join(''));
const fromBase64 = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (ch) => ch.charCodeAt(0)));

let token = '';
let products = [];
let sha = ''; // version of products.json we loaded: GitHub refuses a save if the file changed since
let busy = false;
const fresh = new Map(); // photo path -> local preview; a just-uploaded photo is not on the site yet
let draft = []; // photos in the open editor, in order: { path } already stored, or { file, url } still to upload

// Photos of a product: "images" or, in older catalogs, the single "image"
const pics = (p) => (Array.isArray(p.images) && p.images.length ? p.images : [p.image]).filter(Boolean);
const shown = (path) => fresh.get(path) || path;

// ---------- GitHub ----------

async function gh(method, path, body) {
  let res;
  try {
    res = await fetch(`${API}/repos/${REPO}${path}`, {
      method,
      cache: 'no-store', // GitHub lets browsers cache GETs for a minute: a stale sha would break the next save
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('Нет связи с хранилищем сайта. Проверьте интернет и повторите.');
  }
  if (res.ok) return res.json();
  const err = new Error({
    401: 'Ключ доступа не подошёл.',
    403: 'У ключа нет права изменять сайт.',
    404: 'Хранилище сайта не найдено или ключ не даёт к нему доступа.',
    409: 'Каталог изменили в другой вкладке или на другом устройстве. Обновите страницу и повторите правку.',
    422: 'Каталог изменили в другой вкладке или на другом устройстве. Обновите страницу и повторите правку.',
  }[res.status] || `Хранилище сайта ответило ошибкой ${res.status}. Повторите позже.`);
  err.status = res.status;
  throw err;
}

const filePath = (path) => `/contents/${DIR}${path}`;

async function loadCatalog() {
  const f = await gh('GET', `${filePath(CATALOG)}?ref=${BRANCH}`);
  sha = f.sha;
  products = JSON.parse(fromBase64(f.content));
}

async function saveCatalog(next, message) {
  const res = await gh('PUT', filePath(CATALOG), { message, content: toBase64(`${JSON.stringify(next, null, 2)}\n`), sha, branch: BRANCH });
  sha = res.content.sha;
  products = next;
}

async function toJpeg(file) {
  let bmp;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error('Этот файл не открывается как картинка. Выберите фото в формате JPG, PNG или WebP.');
  }
  const k = Math.min(1, PHOTO_SIDE / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * k);
  canvas.height = Math.round(bmp.height * k);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f7f0e4'; // transparent PNG areas would turn black in JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.86).split(',')[1];
}

async function uploadPhoto(file, id, n = 0) {
  const path = `${PHOTO_DIR}p${id}-${Date.now()}-${n}.jpg`;
  await gh('PUT', filePath(path), { message: `Photo for product ${id}`, content: await toJpeg(file), branch: BRANCH });
  fresh.set(path, URL.createObjectURL(file));
  return path;
}

// Best effort: a leftover photo costs nothing, a failed cleanup must not undo a saved catalog.
async function removePhoto(path) {
  if (!path || !path.startsWith(PHOTO_DIR)) return; // never touch the placeholders in img/
  try {
    const f = await gh('GET', `${filePath(path)}?ref=${BRANCH}`);
    await gh('DELETE', filePath(path), { message: `Remove ${path}`, sha: f.sha, branch: BRANCH });
  } catch (err) {
    console.warn('photo not removed', path, err);
  }
}

// ---------- screen ----------

function status(text, isError) {
  const el = $('#status');
  el.textContent = text;
  el.classList.toggle('status--error', Boolean(isError));
}

function render() {
  $('#list').innerHTML = products.map((p, i) => `
    <li class="row${p.hidden ? ' row--hidden' : ''}" data-id="${p.id}">
      <span class="arch arch--${TONES[i % TONES.length]}"><img src="${esc(shown(pics(p)[0] || 'img/product-1.svg'))}" alt=""></span>
      <div class="row__main">
        <b>${esc(p.name)}</b>
        <span>${p.soon ? 'скоро в продаже' : money(p.price)}${Number.isInteger(p.stock) ? `, в наличии ${p.stock} шт.` : ''}${pics(p).length > 1 ? `, фото: ${pics(p).length}` : ''}${p.hidden ? ', скрыт с сайта' : ''}</span>
      </div>
      <div class="row__actions">
        <button type="button" data-act="up" aria-label="Поднять выше"${i ? '' : ' disabled'}>↑</button>
        <button type="button" data-act="down" aria-label="Опустить ниже"${i < products.length - 1 ? '' : ' disabled'}>↓</button>
        <button type="button" data-act="edit">Изменить</button>
        <button type="button" data-act="del">Удалить</button>
      </div>
    </li>`).join('') || '<li class="row">В каталоге пока нет товаров. Нажмите «Добавить товар».</li>';
}

// One write at a time: the catalog is a single file with a single version.
async function run(job, okText = SAVED) {
  if (busy) return false;
  busy = true;
  document.body.classList.add('busy');
  status('Сохраняем…');
  try {
    await job();
    status(okText);
    return true;
  } catch (err) {
    status(err.message, true);
    return false;
  } finally {
    busy = false;
    document.body.classList.remove('busy');
    render();
  }
}

// ---------- editor ----------

const specsToText = (specs) => (specs || []).map(([k, v]) => (v ? `${k}: ${v}` : k)).join('\n');
const textToSpecs = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
  const at = line.indexOf(':');
  return at < 0 ? [line, ''] : [line.slice(0, at).trim(), line.slice(at + 1).trim()];
});

function openEditor(p) {
  const form = $('#editor-form');
  form.reset();
  form.dataset.id = p ? p.id : '';
  $('#editor-title').textContent = p ? 'Изменить товар' : 'Новый товар';
  $('#editor-error').textContent = '';
  form.name.value = p ? p.name : '';
  form.price.value = p ? p.price : '';
  form.stock.value = p && Number.isInteger(p.stock) ? p.stock : '';
  form.description.value = p ? p.description || '' : '';
  form.specs.value = p ? specsToText(p.specs) : '';
  form.visible.checked = p ? !p.hidden : true;
  form.soon.checked = Boolean(p && p.soon);
  draft = p ? pics(p).map((path) => ({ path })) : [];
  drawPhotos();
  $('#editor').showModal();
}

// The photo strip in the editor: arrows change the order, the cross takes a photo out
function drawPhotos() {
  const src = (d) => d.url || shown(d.path);
  $('#photo-preview').src = draft.length ? src(draft[0]) : 'img/product-1.svg';
  $('#photos').innerHTML = draft.map((d, n) => `
    <li data-n="${n}"><img src="${esc(src(d))}" alt="Фото ${n + 1}${n ? '' : ', главное'}">
      <span class="photos__ctrl">
        <button type="button" data-ph="left" aria-label="Фото ${n + 1}: раньше"${n ? '' : ' disabled'}>←</button>
        <button type="button" data-ph="del" aria-label="Фото ${n + 1}: убрать">×</button>
        <button type="button" data-ph="right" aria-label="Фото ${n + 1}: позже"${n < draft.length - 1 ? '' : ' disabled'}>→</button>
      </span></li>`).join('');
}

function onPhotoClick(e) {
  const button = e.target.closest('[data-ph]');
  if (!button || busy) return;
  const n = Number(button.closest('li').dataset.n);
  const act = button.dataset.ph;
  if (act === 'del') draft.splice(n, 1);
  else {
    const m = act === 'left' ? n - 1 : n + 1;
    [draft[n], draft[m]] = [draft[m], draft[n]];
  }
  drawPhotos();
}

async function submitEditor(e) {
  e.preventDefault();
  const form = e.target;
  const old = products.find((p) => String(p.id) === form.dataset.id);
  const id = old ? old.id : products.reduce((max, p) => Math.max(max, Number(p.id) || 0), 0) + 1;
  const price = Math.round(Number(form.price.value));
  if (!Number.isFinite(price) || price < 0) {
    $('#editor-error').textContent = 'Цена должна быть числом от нуля.';
    return;
  }
  const stockText = form.stock.value.trim(); // empty = the product is not limited
  const stock = Number(stockText);
  if (stockText && (!Number.isInteger(stock) || stock < 0)) {
    $('#editor-error').textContent = 'Количество в наличии должно быть целым числом от нуля.';
    return;
  }
  const uploaded = [];
  const ok = await run(async () => {
    const images = [];
    try {
      for (const [n, d] of draft.entries()) {
        if (d.path) { images.push(d.path); continue; }
        status(`Загружаем фото ${n + 1} из ${draft.length}…`);
        const path = await uploadPhoto(d.file, id, n);
        uploaded.push(path);
        images.push(path);
      }
      if (!images.length) images.push('img/product-1.svg');
      const item = {
        id,
        name: form.name.value.trim(),
        price,
        image: images[0], // the first photo, for anything that reads only one
        images,
        description: form.description.value.trim(),
        specs: textToSpecs(form.specs.value),
      };
      if (stockText) item.stock = stock;
      if (!form.visible.checked) item.hidden = true;
      if (form.soon.checked) item.soon = true;
      const next = old ? products.map((p) => (p === old ? item : p)) : [...products, item];
      status('Сохраняем…');
      await saveCatalog(next, `${old ? 'Update' : 'Add'} product ${id}`);
    } catch (err) {
      // the catalog was not saved: do not leave the new photos behind
      for (const path of uploaded) await removePhoto(path);
      throw err;
    }
    if (old) for (const path of pics(old)) if (!images.includes(path)) await removePhoto(path);
  });
  if (ok) $('#editor').close();
  else $('#editor-error').textContent = $('#status').textContent;
}

// ---------- list actions ----------

function onListClick(e) {
  const button = e.target.closest('[data-act]');
  if (!button || busy) return;
  const i = products.findIndex((p) => String(p.id) === button.closest('.row').dataset.id);
  const p = products[i];
  const act = button.dataset.act;
  if (act === 'edit') return openEditor(p);
  if (act === 'up' || act === 'down') {
    const j = act === 'up' ? i - 1 : i + 1;
    const next = [...products];
    [next[i], next[j]] = [next[j], next[i]];
    return run(() => saveCatalog(next, `Move product ${p.id}`));
  }
  if (!button.dataset.armed) { // deleting takes two clicks instead of a browser dialog
    button.dataset.armed = '1';
    button.textContent = 'Точно удалить?';
    setTimeout(() => { if (button.isConnected) { delete button.dataset.armed; button.textContent = 'Удалить'; } }, 4000);
    return;
  }
  return run(async () => {
    await saveCatalog(products.filter((x) => x !== p), `Delete product ${p.id}`);
    for (const path of pics(p)) await removePhoto(path);
  }, LOCAL ? 'Товар удалён.' : 'Товар удалён. С сайта он пропадёт через 1–2 минуты.');
}

// ---------- sign in ----------

async function enter(key) {
  token = key;
  const repo = await gh('GET', '');
  if (!repo.permissions || !repo.permissions.push) {
    const err = new Error('У ключа нет права изменять сайт.');
    err.status = 403;
    throw err;
  }
  await loadCatalog();
  try { localStorage.setItem(TOKEN_KEY, key); } catch { /* the key simply will not be remembered */ }
  $('#login').hidden = true;
  $('#panel').hidden = false;
  render();
}

function leave() {
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* nothing stored */ }
  location.reload();
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const note = $('#login-error');
  note.textContent = 'Проверяем ключ…';
  try {
    await enter(e.target.key.value.trim());
    note.textContent = '';
  } catch (err) {
    note.textContent = err.message;
  }
});
$('#logout').addEventListener('click', leave);
$('#add').addEventListener('click', () => { if (!busy) openEditor(null); });
$('#list').addEventListener('click', onListClick);
$('#editor-form').addEventListener('submit', submitEditor);
$('#editor-cancel').addEventListener('click', () => $('#editor').close());
$('#editor-form').photo.addEventListener('change', (e) => {
  for (const file of e.target.files) draft.push({ file, url: URL.createObjectURL(file) });
  e.target.value = ''; // the same file can be chosen again after it was taken out
  drawPhotos();
});
$('#photos').addEventListener('click', onPhotoClick);

let saved = '';
try { saved = localStorage.getItem(TOKEN_KEY) || ''; } catch { /* storage blocked: ask for the key every time */ }
if (saved) {
  enter(saved).catch((err) => {
    // a rejected key is forgotten; a network hiccup is not a reason to make the owner paste it again
    if (err.status === 401 || err.status === 403 || err.status === 404) { try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } }
    $('#login-error').textContent = err.message;
  });
}
