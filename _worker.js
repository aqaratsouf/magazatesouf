// Cloudflare Pages "advanced mode" worker: serves the store API and the static site.
// Bindings needed: D1 database as DB. Secrets: ADMIN_PASSWORD, YALIDINE_ID, YALIDINE_TOKEN.
// Optional vars: FROM_WILAYA (origin wilaya name as Yalidine spells it), SESSION_SECRET,
// YALIDINE_BASE, PARCEL_WEIGHT, PARCEL_LENGTH, PARCEL_WIDTH, PARCEL_HEIGHT.

const WIL = ['أدرار','الشلف','الأغواط','أم البواقي','باتنة','بجاية','بسكرة','بشار','البليدة','البويرة','تمنراست','تبسة','تلمسان','تيارت','تيزي وزو','الجزائر','الجلفة','جيجل','سطيف','سعيدة','سكيكدة','سيدي بلعباس','عنابة','قالمة','قسنطينة','المدية','مستغانم','المسيلة','معسكر','ورقلة','وهران','البيض','إليزي','برج بوعريريج','بومرداس','الطارف','تندوف','تيسمسيلت','الوادي','خنشلة','سوق أهراس','تيبازة','ميلة','عين الدفلى','النعامة','عين تموشنت','غرداية','غليزان','تيميمون','برج باجي مختار','أولاد جلال','بني عباس','عين صالح','عين قزام','تقرت','جانت','المغير','المنيعة'];
const CODES = WIL.map((_, i) => ('0' + (i + 1)).slice(-2));
const STATUSES = ['new', 'confirmed', 'shipped', 'transit', 'out', 'office', 'delivered', 'failed', 'returned', 'cancelled'];
const DEAD = "('cancelled','returned')";
const enc = new TextEncoder();
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS docs (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, v TEXT NOT NULL, ord INTEGER DEFAULT 0)',
  "CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, t INTEGER NOT NULL, pid TEXT NOT NULL, k TEXT NOT NULL, qty INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'new', v TEXT NOT NULL, co TEXT, tn TEXT)",
  'CREATE INDEX IF NOT EXISTS orders_k ON orders (k, status)',
  'CREATE TABLE IF NOT EXISTS notified (k TEXT PRIMARY KEY, t INTEGER)'
];
let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady) return;
  await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
  schemaReady = true;
}

const J = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...h } });
const fail = (msg, s = 400) => J({ error: msg }, s);
const str = (x, n) => String(x == null ? '' : x).trim().slice(0, n);

/* ---------- auth ---------- */
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function hmac(secret, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}
const secretOf = (env) => env.SESSION_SECRET || env.ADMIN_PASSWORD || '';
async function sameStr(a, b) {
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let d = 0; for (let i = 0; i < u.length; i++) d |= u[i] ^ v[i];
  return d === 0;
}
async function authed(req, env) {
  const h = req.headers.get('authorization') || '';
  const tok = h.startsWith('Bearer ') ? h.slice(7) : '';
  const [exp, sig] = tok.split('.');
  if (!exp || !sig || !secretOf(env) || !(+exp > Date.now())) return false;
  return sameStr(sig, await hmac(secretOf(env), exp));
}

/* ---------- db helpers ---------- */
const q = (env, sql, ...a) => env.DB.prepare(sql).bind(...a);
async function getDoc(env, k, def) {
  const r = await q(env, 'SELECT v FROM docs WHERE k=?', k).first();
  return r ? JSON.parse(r.v) : def;
}
const setDoc = (env, k, v) => q(env, 'INSERT INTO docs(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, JSON.stringify(v)).run();
async function soldMap(env) {
  const rows = (await q(env, `SELECT k, SUM(qty) s FROM orders WHERE status NOT IN ${DEAD} GROUP BY k`).all()).results || [];
  const m = {}; rows.forEach((r) => { m[r.k] = +r.s; });
  return m;
}
async function allProducts(env) {
  const rows = (await q(env, 'SELECT id, v FROM products ORDER BY ord, id').all()).results || [];
  return rows.map((r) => ({ ...JSON.parse(r.v), id: r.id }));
}
const yalOn = (env) => !!(env.YALIDINE_ID && env.YALIDINE_TOKEN);

/* ---------- public ---------- */
async function shop(env) {
  const sold = await soldMap(env);
  const products = (await allProducts(env)).filter((p) => p.active !== false).map((p) => {
    const rem = {};
    Object.keys(p.stock || {}).forEach((k) => { rem[k] = Math.max(0, (+p.stock[k] || 0) - (sold[p.id + '|' + k] || 0)); });
    return { id: p.id, name: p.name, desc: p.desc, price: p.price, image: p.image ? `/api/img/${p.id}?v=${p.image.length}` : '', colors: p.colors, sizes: p.sizes, rem };
  });
  const carriers = (await getDoc(env, 'carriers', [])).filter((c) => c.active !== false)
    .map((c) => ({ id: c.id, name: c.name, provider: c.provider || 'manual', tariffs: c.tariffs || {} }));
  return { products, carriers };
}

async function createOrder(env, b) {
  const name = str(b.name, 80), phone = str(b.phone, 20).replace(/[\s.-]/g, '');
  if (name.length < 3) return fail('اكتب اسمك الكامل.');
  if (!/^0[567]\d{8}$/.test(phone)) return fail('رقم الهاتف غير صحيح.');
  const wi = CODES.indexOf(str(b.wil, 2));
  if (wi < 0) return fail('اختر الولاية.');
  const qty = Math.floor(+b.qty);
  if (!(qty >= 1 && qty <= 20)) return fail('الكمية غير صحيحة.');
  const prow = await q(env, 'SELECT v FROM products WHERE id=?', str(b.pid, 60)).first();
  if (!prow) return fail('المنتج غير موجود.', 404);
  const p = { ...JSON.parse(prow.v), id: str(b.pid, 60) };
  if (p.active === false) return fail('المنتج غير متاح.', 404);
  const color = (p.colors || []).find((c) => c.id === b.color);
  const size = (p.sizes || []).find((s) => s === b.size);
  if (!color || !size) return fail('اختر اللون والمقاس.');
  const [cid, ctype] = String(b.opt || '').split(':');
  const car = (await getDoc(env, 'carriers', [])).find((c) => c.id === cid && c.active !== false);
  const tar = car && (car.tariffs || {})[CODES[wi]];
  const fee = tar && (ctype === 'home' ? tar.home : ctype === 'office' ? tar.office : null);
  if (fee === null || fee === undefined || fee === '' || isNaN(+fee)) return fail('طريقة التوصيل غير متاحة لهذه الولاية.');
  const commune = str(b.commune, 80), address = str(b.address, 200), centerId = str(b.centerId, 20), centerName = str(b.centerName, 120);
  if (ctype === 'home' && (!commune || address.length < 5)) return fail('اكتب البلدية والعنوان الكامل.');
  if (ctype === 'office' && !centerId && centerName.length < 2) return fail('اختر مكتب الاستلام.');

  const key = p.id + '|' + color.id + ':' + size;
  const init = Math.max(0, +((p.stock || {})[color.id + ':' + size]) || 0);
  const t = Date.now();
  const rnd = crypto.getRandomValues(new Uint8Array(3));
  const id = 'o' + t.toString(36).slice(-5) + Array.from(rnd, (x) => x.toString(36)).join('').slice(0, 3);
  const order = {
    name, phone, wil: CODES[wi], wilaya: CODES[wi] + ' - ' + WIL[wi], pid: p.id, productName: p.name, colorId: color.id, colorName: color.name, size, qty,
    price: +p.price, cost: +p.cost || 0, delivery: +fee, deliveryLabel: car.name + (ctype === 'home' ? ' · منزل' : ' · مكتب'),
    carrierId: car.id, ctype, commune, address, centerId, centerName
  };
  // Atomic stock check: the row is inserted only if enough stock remains.
  const r = await q(env,
    `INSERT INTO orders(id,t,pid,k,qty,status,v) SELECT ?,?,?,?,?,'new',? WHERE COALESCE((SELECT SUM(qty) FROM orders WHERE k=? AND status NOT IN ${DEAD}),0)+? <= ?`,
    id, t, p.id, key, qty, JSON.stringify(order), key, qty, init).run();
  if (!r.meta || !r.meta.changes) return fail('الكمية المطلوبة لم تعد متوفرة. حدّث الصفحة.', 409);
  return J({ ok: true, id, total: order.price * qty + order.delivery, item: `${p.name} — ${color.name} / ${size} × ${qty}` });
}

async function track(env, id) {
  const r = await q(env, 'SELECT status, co, tn FROM orders WHERE id=?', str(id, 40)).first();
  if (!r) return fail('not found', 404);
  return J({ status: r.status, co: r.co || '', tn: r.tn || '' });
}

function img(env, row) {
  const p = JSON.parse(row.v), m = /^data:(image\/[a-z+.-]+);base64,(.+)$/i.exec(p.image || '');
  if (!m) return new Response('', { status: 404 });
  const bin = atob(m[2]), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Response(u, { headers: { 'content-type': m[1], 'cache-control': 'public, max-age=86400' } });
}

/* ---------- Yalidine ---------- */
async function yal(env, path, opt = {}) {
  if (!yalOn(env)) throw new Error('مفاتيح Yalidine غير مضافة (YALIDINE_ID و YALIDINE_TOKEN).');
  const base = (env.YALIDINE_BASE || 'https://api.yalidine.app/v1').replace(/\/$/, '');
  const r = await fetch(base + path, {
    method: opt.method || 'GET',
    headers: { 'X-API-ID': env.YALIDINE_ID, 'X-API-TOKEN': env.YALIDINE_TOKEN, 'content-type': 'application/json' },
    body: opt.body ? JSON.stringify(opt.body) : undefined
  });
  const txt = await r.text();
  let j; try { j = JSON.parse(txt); } catch (e) { j = { raw: txt }; }
  if (!r.ok) throw new Error('Yalidine ' + r.status + ': ' + txt.slice(0, 300));
  return j;
}
async function yalAll(env, path) {
  let out = [];
  for (let page = 1; page <= 10; page++) {
    const j = await yal(env, path + (path.includes('?') ? '&' : '?') + 'page=' + page + '&page_size=1000');
    out = out.concat(j.data || []);
    if (!j.has_more) break;
  }
  return out;
}
function mode(vals) {
  if (!vals.length) return null;
  const c = {}; vals.forEach((v) => { c[v] = (c[v] || 0) + 1; });
  return +Object.keys(c).sort((a, b) => c[b] - c[a] || a - b)[0];
}
const firstNum = (o, keys) => { for (const k of keys) { if (o && o[k] != null && o[k] !== '' && !isNaN(+o[k])) return +o[k]; } return null; };
const HOME_KEYS = ['express_home', 'home_fee', 'economic_home'];
const DESK_KEYS = ['express_desk', 'desk_fee', 'economic_desk'];

async function syncFees(env, carrierId) {
  const carriers = await getDoc(env, 'carriers', []);
  const car = carriers.find((c) => c.id === carrierId);
  if (!car) throw new Error('الشركة غير موجودة. احفظ الشركات أولاً.');
  const list = await yalAll(env, '/deliveryfees/');
  const tariffs = {};
  list.forEach((w) => {
    const code = ('0' + w.wilaya_id).slice(-2);
    const per = w.per_commune ? Object.values(w.per_commune) : [w];
    tariffs[code] = {
      home: mode(per.map((c) => firstNum(c, HOME_KEYS)).filter((v) => v !== null)),
      office: mode(per.map((c) => firstNum(c, DESK_KEYS)).filter((v) => v !== null))
    };
  });
  if (!Object.keys(tariffs).length) throw new Error('لم يرجع Yalidine أي أسعار.');
  car.tariffs = tariffs;
  await setDoc(env, 'carriers', carriers);
  return { count: Object.keys(tariffs).length };
}

async function geo(env, wil) {
  const code = str(wil, 2);
  if (!CODES.includes(code) || !yalOn(env)) return { communes: [], centers: [] };
  const key = 'geo:' + code, cached = await getDoc(env, key, null);
  if (cached && Date.now() - cached.t < 7 * 864e5) return cached.d;
  const id = +code;
  const [com, cen] = await Promise.all([yalAll(env, '/communes/?wilaya_id=' + id), yalAll(env, '/centers/?wilaya_id=' + id)]);
  const d = {
    communes: com.map((c) => c.name || c.commune_name).filter(Boolean).sort(),
    centers: cen.map((c) => ({ id: String(c.center_id), name: c.name, commune: c.commune_name })).filter((c) => c.id && c.name)
  };
  await setDoc(env, key, { t: Date.now(), d });
  return d;
}

async function wilayaNameFr(env, code) {
  let w = await getDoc(env, 'yal_wilayas', null);
  if (!w) {
    const list = await yalAll(env, '/wilayas/');
    w = {}; list.forEach((x) => { w[('0' + x.id).slice(-2)] = x.name; });
    await setDoc(env, 'yal_wilayas', w);
  }
  return w[code];
}

async function sendYalidine(env, id) {
  const row = await q(env, 'SELECT * FROM orders WHERE id=?', id).first();
  if (!row) throw new Error('الطلبية غير موجودة.');
  if (row.tn) throw new Error('أُرسلت هذه الطلبية من قبل. رقم التتبع: ' + row.tn);
  const o = JSON.parse(row.v);
  if (!env.FROM_WILAYA) throw new Error('أضف المتغير FROM_WILAYA (اسم ولاية مخزنك كما تكتبه Yalidine، مثل Alger).');
  const wname = await wilayaNameFr(env, o.wil);
  if (!wname) throw new Error('تعذر معرفة اسم الولاية عند Yalidine.');
  let commune = o.commune;
  if (o.ctype === 'office' && o.centerId && !commune) {
    const g = await geo(env, o.wil);
    const c = g.centers.find((x) => x.id === o.centerId);
    commune = c ? c.commune : '';
  }
  const parts = o.name.split(/\s+/);
  const parcel = {
    order_id: id, from_wilaya_name: env.FROM_WILAYA,
    firstname: parts[0], familyname: parts.slice(1).join(' ') || parts[0], contact_phone: o.phone,
    address: o.address || o.centerName || o.commune || '-',
    to_commune_name: commune, to_wilaya_name: wname,
    product_list: `${o.productName} ${o.colorName}/${o.size} x${o.qty}`,
    price: o.price * o.qty + o.delivery, do_insurance: false, declared_value: o.price * o.qty,
    length: +env.PARCEL_LENGTH || 30, width: +env.PARCEL_WIDTH || 20, height: +env.PARCEL_HEIGHT || 10, weight: +env.PARCEL_WEIGHT || 1,
    freeshipping: false, is_stopdesk: o.ctype === 'office', stopdesk_id: o.ctype === 'office' && o.centerId ? +o.centerId : null,
    has_exchange: false, product_to_collect: null
  };
  const res = await yal(env, '/parcels/', { method: 'POST', body: [parcel] });
  const r = res[id] || (res.data && res.data[0]) || res;
  if (!r || r.success === false || !(r.tracking || r.tracking_number)) throw new Error('رفض Yalidine الطلبية: ' + JSON.stringify(r).slice(0, 300));
  const tn = String(r.tracking || r.tracking_number);
  await q(env, "UPDATE orders SET tn=?, co='Yalidine', status=CASE WHEN status IN ('new','confirmed') THEN 'shipped' ELSE status END WHERE id=?", tn, id).run();
  return { tn };
}

function mapYal(s, ctype) {
  s = String(s || '').toLowerCase();
  if (!s) return null;
  if (/annul/.test(s)) return 'cancelled';
  if (/(retourn[ée] au vendeur|retour re[cç]u|retour archiv)/.test(s)) return 'returned';
  if (/(echec|échec|tentative|alerte|retour)/.test(s)) return 'failed';
  if (/livr[ée]/.test(s) && !/sorti/.test(s)) return 'delivered';
  if (/sorti en livraison/.test(s)) return 'out';
  if (/attente du client|pr[êe]t [àa] retirer/.test(s)) return ctype === 'office' ? 'office' : 'out';
  if (/(vers wilaya|transfert|exp[ée]di[ée]|re[cç]u [àa] wilaya|centre|localisation)/.test(s)) return 'transit';
  if (/(ramass|pr[êe]t [àa] exp)/.test(s)) return 'shipped';
  return null;
}
async function syncYalidine(env) {
  const rows = (await q(env, "SELECT id, v, tn, status FROM orders WHERE co='Yalidine' AND tn IS NOT NULL AND tn<>'' AND status NOT IN ('delivered','returned','cancelled') ORDER BY t DESC LIMIT 30").all()).results || [];
  let changed = 0; const errors = [];
  for (const r of rows) {
    try {
      const j = await yal(env, '/parcels/' + encodeURIComponent(r.tn));
      const p = (j.data && j.data[0]) || j;
      const st = mapYal(p.last_status || p.status, JSON.parse(r.v).ctype);
      if (st && st !== r.status) { await q(env, 'UPDATE orders SET status=? WHERE id=?', st, r.id).run(); changed++; }
    } catch (e) { errors.push(r.id + ': ' + e.message.slice(0, 120)); }
  }
  return { checked: rows.length, changed, errors };
}

/* ---------- admin ---------- */
function cleanProduct(b) {
  const name = str(b.name, 120);
  if (!name) throw new Error('اكتب اسم المنتج.');
  const colors = (Array.isArray(b.colors) ? b.colors : []).slice(0, 30).map((c) => ({ id: str(c.id, 30).replace(/[^\w-]/g, ''), name: str(c.name, 40), hex: /^#[0-9a-f]{6}$/i.test(c.hex) ? c.hex : '#888888' })).filter((c) => c.id);
  const sizes = (Array.isArray(b.sizes) ? b.sizes : []).slice(0, 30).map((s) => str(s, 12)).filter(Boolean);
  if (!colors.length || !sizes.length) throw new Error('أضف لوناً ومقاساً واحداً على الأقل.');
  const stock = {};
  colors.forEach((c) => sizes.forEach((s) => { stock[c.id + ':' + s] = Math.max(0, Math.floor(+(b.stock || {})[c.id + ':' + s] || 0)); }));
  const image = typeof b.image === 'string' && b.image.length < 900000 && (b.image === '' || b.image.startsWith('data:image/')) ? b.image : '';
  return { name, desc: str(b.desc, 400), price: Math.max(0, +b.price || 0), cost: Math.max(0, +b.cost || 0), image, colors, sizes, stock, active: b.active !== false, order: +b.order || Date.now() };
}
function cleanCarriers(list) {
  return (Array.isArray(list) ? list : []).slice(0, 20).map((c) => {
    const tariffs = {};
    CODES.forEach((k) => {
      const t = (c.tariffs || {})[k]; if (!t) return;
      const n = (x) => (x === null || x === undefined || x === '' || isNaN(+x) ? null : Math.max(0, +x));
      tariffs[k] = { home: n(t.home), office: n(t.office) };
    });
    return { id: str(c.id, 30).replace(/[^\w-]/g, ''), name: str(c.name, 60), active: c.active !== false, provider: c.provider === 'yalidine' ? 'yalidine' : 'manual', tariffs };
  }).filter((c) => c.id && c.name);
}

async function admin(req, env, url) {
  const p = url.pathname.replace('/api/admin/', ''), m = req.method;
  const body = m === 'GET' || m === 'DELETE' ? {} : await req.json().catch(() => ({}));
  if (p === 'all') {
    const orders = ((await q(env, 'SELECT id,t,status,co,tn,v FROM orders ORDER BY t DESC LIMIT 500').all()).results || [])
      .map((r) => ({ ...JSON.parse(r.v), id: r.id, t: r.t, status: r.status, co: r.co || '', tn: r.tn || '' }));
    const notified = {}; ((await q(env, 'SELECT k,t FROM notified').all()).results || []).forEach((r) => { notified[r.k] = r.t; });
    return J({ products: await allProducts(env), carriers: await getDoc(env, 'carriers', []), orders, notified, notify: await getDoc(env, 'notify', null), yalidine: yalOn(env), fromWilaya: env.FROM_WILAYA || '' });
  }
  if (p === 'product' && m === 'PUT') {
    const id = str(body.id, 40).replace(/[^\w-]/g, '');
    if (!id) return fail('معرّف غير صالح.');
    const v = cleanProduct(body);
    await q(env, 'INSERT INTO products(id,v,ord) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET v=excluded.v, ord=excluded.ord', id, JSON.stringify(v), v.order).run();
    return J({ ok: true, id });
  }
  if (p === 'product' && m === 'DELETE') {
    await q(env, 'DELETE FROM products WHERE id=?', str(url.searchParams.get('id'), 40)).run();
    return J({ ok: true });
  }
  if (p === 'carriers' && m === 'PUT') { await setDoc(env, 'carriers', cleanCarriers(body.list)); return J({ ok: true }); }
  if (p === 'notify' && m === 'PUT') {
    const tpl = {};
    STATUSES.forEach((s) => { const t = (body.tpl || {})[s]; if (t) tpl[s] = { on: !!t.on, text: str(t.text, 500) }; });
    await setDoc(env, 'notify', { tpl });
    return J({ ok: true });
  }
  if (p === 'status' && m === 'POST') {
    if (!STATUSES.includes(body.status)) return fail('حالة غير صالحة.');
    await q(env, 'UPDATE orders SET status=? WHERE id=?', body.status, str(body.id, 40)).run();
    return J({ ok: true });
  }
  if (p === 'ship' && m === 'POST') {
    await q(env, 'UPDATE orders SET co=?, tn=? WHERE id=?', str(body.co, 60), str(body.tn, 60), str(body.id, 40)).run();
    return J({ ok: true });
  }
  if (p === 'notified' && m === 'POST') {
    await q(env, 'INSERT INTO notified(k,t) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET t=excluded.t', str(body.key, 80), Date.now()).run();
    return J({ ok: true });
  }
  try {
    if (p === 'yalidine/fees' && m === 'POST') return J({ ok: true, ...(await syncFees(env, str(body.carrierId, 30))) });
    if (p === 'yalidine/send' && m === 'POST') return J({ ok: true, ...(await sendYalidine(env, str(body.id, 40))) });
    if (p === 'yalidine/sync' && m === 'POST') return J({ ok: true, ...(await syncYalidine(env)) });
  } catch (e) { return fail(e.message || String(e), 502); }
  return fail('not found', 404);
}

/* ---------- router ---------- */
export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname;
    if (!p.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      if (!env.DB) return fail('قاعدة البيانات غير مربوطة (D1 binding باسم DB).', 500);
      await ensureSchema(env);
      const m = req.method;
      if (p === '/api/shop' && m === 'GET') return J(await shop(env));
      if (p === '/api/orders' && m === 'POST') return await createOrder(env, await req.json().catch(() => ({})));
      if (p === '/api/track' && m === 'GET') return await track(env, url.searchParams.get('id'));
      if (p === '/api/geo' && m === 'GET') return J(await geo(env, url.searchParams.get('wil')).catch(() => ({ communes: [], centers: [] })));
      if (p.startsWith('/api/img/') && m === 'GET') {
        const row = await q(env, 'SELECT v FROM products WHERE id=?', p.slice(9)).first();
        return row ? img(env, row) : new Response('', { status: 404 });
      }
      if (p === '/api/login' && m === 'POST') {
        const b = await req.json().catch(() => ({}));
        if (!env.ADMIN_PASSWORD) return fail('لم تُضف كلمة السر ADMIN_PASSWORD بعد.', 500);
        if (!(await sameStr(String(b.password || ''), env.ADMIN_PASSWORD))) return fail('كلمة السر غير صحيحة.', 401);
        const exp = String(Date.now() + 7 * 864e5);
        return J({ token: exp + '.' + (await hmac(secretOf(env), exp)) });
      }
      if (p.startsWith('/api/admin/')) {
        if (!(await authed(req, env))) return fail('auth', 401);
        return await admin(req, env, url);
      }
      return fail('not found', 404);
    } catch (e) {
      return fail(e.message || String(e), 500);
    }
  }
};
