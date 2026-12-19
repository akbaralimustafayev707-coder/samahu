// POST /api/admin  (JSON: { action, ... }, header: X-Telegram-Init-Data)
// Tovar, variant va bo'limlarni Supabase'ga FAQAT admin yozadi (service key serverda qoladi).
import { requireAdmin, json } from "../_lib/auth.js";
import { sb } from "../_lib/sb.js";
import { buildStats, sinceIso } from "../_lib/stats.js";
import { cleanCode, DEFAULTS } from "../_lib/bonus.js";

const FILE_ID = /^[A-Za-z0-9_-]{20,250}$/;
const URL_OK = /^https:\/\/\S{3,500}$/;
const PID = /^[A-Za-z0-9_-]{1,40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX = /^#[0-9a-fA-F]{6}$/;
const SLOTS = ["top", "acc1", "acc2", "bottom", "shoes"];
const SIZE_KEY = /^[A-Za-z0-9._+\/-]{1,8}$/;

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const int = (v, min, max) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};

// null / bo'sh = "tovarniki" (override yo'q)
const optInt = (v, min, max) => (v === null || v === undefined || v === "" ? null : int(v, min, max));

const cleanOne = v => {
  const s = str(v, 500);
  return FILE_ID.test(s) || URL_OK.test(s) ? s : null;
};

const cleanImages = list =>
  (Array.isArray(list) ? list : [])
    .map(s => str(s, 500))
    .filter(s => FILE_ID.test(s) || URL_OK.test(s))
    .slice(0, 12);

function cleanTiers(raw) {
  const seen = new Set();
  const out = [];

  for (const t of (Array.isArray(raw) ? raw : []).slice(0, 5)) {
    const min = int(t && t.min, 2, 999);
    const percent = int(t && t.percent, 1, 90);

    if (!seen.has(min)) {
      seen.add(min);
      out.push({ min, percent });
    }
  }
  return out.sort((a, b) => a.min - b.min);
}

function cleanProduct(p) {
  if (!p || typeof p !== "object") return null;

  const id = str(p.id, 40);
  const name = str(p.name, 80);
  const category = str(p.category, 40);
  if (!PID.test(id) || !name || !category) return null;

  const sizes = (Array.isArray(p.sizes) ? p.sizes : [])
    .map(s => str(s, 8))
    .filter(Boolean)
    .slice(0, 12);

  const clean = {
    id,
    name,
    category,
    price: int(p.price, 0, 1000000000),
    discount: int(p.discount, 0, 90),
    sizes,
    images: cleanImages(p.images)
  };

  // Fonsiz rasm (set shabloni uchun). Kalit kelmasa tegilmaydi; bo'sh = olib tashlash
  if (p.cutout !== undefined) {
    clean.cutout = cleanOne(p.cutout);
  }

  // Tarjima: kalit kelmasa tegilmaydi (tarjimasiz eski klient bazada SQL bo'lmasa ham ishlaydi)
  if (p.tr !== undefined) {
    clean.tr = cleanTr(p.tr, ["name"], 80);
  }

  // Kalit kelmasa tegilmaydi (eski klient chegirma pog'onalarini o'chirib yubormasin)
  if (Array.isArray(p.bulk_tiers)) {
    const tiers = cleanTiers(p.bulk_tiers);
    clean.bulk_tiers = tiers.length ? tiers : null;
  }
  return clean;
}

function cleanVariant(v) {
  if (!v || typeof v !== "object") return null;

  const productId = str(v.product_id, 40);
  const colorName = str(v.color_name, 30);
  const id = str(v.id, 40).toLowerCase();
  if (!PID.test(productId) || !colorName) return null;
  if (id && !UUID.test(id)) return null;

  const stock = {};
  const raw = v.stock && typeof v.stock === "object" && !Array.isArray(v.stock) ? v.stock : {};

  for (const key of Object.keys(raw).slice(0, 20)) {
    const k = str(key, 8);
    // null / bo'sh = cheksiz: kalit yozilmaydi
    if (SIZE_KEY.test(k) && raw[key] !== null && raw[key] !== "") {
      stock[k] = int(raw[key], 0, 99999);
    }
  }

  const sizePrices = {};
  const rawPrices = v.size_prices && typeof v.size_prices === "object" && !Array.isArray(v.size_prices)
    ? v.size_prices
    : {};

  for (const key of Object.keys(rawPrices).slice(0, 20)) {
    const k = str(key, 8);
    if (SIZE_KEY.test(k) && rawPrices[key] !== null && rawPrices[key] !== "") {
      sizePrices[k] = int(rawPrices[key], 0, 1000000000);
    }
  }

  const hex = str(v.color_hex, 7);

  const out = {
    id: id || crypto.randomUUID(),
    product_id: productId,
    version: str(v.version, 30) || null,
    color_name: colorName,
    color_hex: HEX.test(hex) ? hex : null,
    price: optInt(v.price, 0, 1000000000),
    discount: optInt(v.discount, 0, 90),
    images: cleanImages(v.images),
    stock,
    sort: int(v.sort, 0, 10000),
    is_active: v.is_active !== false
  };

  // Kalit kelmasa tegilmaydi (eski klient razmer narxlarini o'chirib yubormasin)
  if (v.size_prices !== undefined) {
    out.size_prices = sizePrices;
  }
  if (v.cutout !== undefined) {
    out.cutout = cleanOne(v.cutout);
  }
  if (v.tr !== undefined) {
    out.tr = cleanTr(v.tr, ["color", "version"], 30);
  }
  return out;
}

function cleanPromo(p) {
  if (!p || typeof p !== "object") return null;

  const code = cleanCode(p.code);
  if (!code) return null;

  let expires = null;
  if (p.expires_at) {
    const t = new Date(p.expires_at);
    if (Number.isNaN(t.getTime())) return null;
    expires = t.toISOString();
  }

  const out = {
    code,
    percent: int(p.percent, 1, 90),
    active: p.active !== false,
    max_uses: optInt(p.max_uses, 1, 1000000),
    expires_at: expires
  };
  return out;
}

// Tarjimalar: {ru: {name}, en: {name}}. Faqat ruxsat etilgan til va maydonlar, bo'shlari tashlanadi.
// Hammasi bo'sh bo'lsa null (tarjima o'chiriladi).
const TR_LANGS = ["ru", "en"];
export function cleanTr(raw, fields, max) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {};
  for (const lg of TR_LANGS) {
    const src = raw[lg];
    if (!src || typeof src !== "object") continue;
    const row = {};
    for (const f of fields) {
      const v = str(src[f], max);
      if (v) row[f] = v;
    }
    if (Object.keys(row).length) out[lg] = row;
  }
  return Object.keys(out).length ? out : null;
}

// Set shablonidagi kiyim joylashuvi (foizda). Noto'g'ri bo'lsa null: standart shablon ishlatiladi.
function cleanBox(b) {
  if (!b || typeof b !== "object") return null;
  const n = k => (typeof b[k] === "number" ? b[k] : NaN);
  const x = n("x"), y = n("y"), w = n("w"), h = n("h");
  if (![x, y, w, h].every(Number.isFinite)) return null;
  const W = Math.min(100, Math.max(5, w));
  const H = Math.min(100, Math.max(5, h));
  const r = v => Math.round(v * 10) / 10;
  return { x: r(Math.min(100 - W, Math.max(0, x))), y: r(Math.min(100 - H, Math.max(0, y))), w: r(W), h: r(H) };
}

export function cleanLook(l) {
  if (!l || typeof l !== "object") return null;

  const id = str(l.id, 40);
  const styleId = str(l.style_id, 40);
  const name = str(l.name, 60);
  if (!PID.test(id) || !PID.test(styleId) || !name) return null;

  const items = [];
  const slots = new Set();
  const pids = new Set();

  for (const x of (Array.isArray(l.items) ? l.items : []).slice(0, 5)) {
    const pid = str(x && x.pid, 40);
    const slot = str(x && x.slot, 10);
    const vid = str(x && x.vid, 40).toLowerCase();
    if (!PID.test(pid) || !SLOTS.includes(slot) || slots.has(slot) || pids.has(pid)) return null;
    if (vid && !UUID.test(vid)) return null;

    slots.add(slot);
    pids.add(pid);
    const box = cleanBox(x && x.box);
    items.push(box ? { pid, slot, vid: vid || null, box } : { pid, slot, vid: vid || null });
  }
  if (items.length < 2) return null;

  const out = {
    id,
    style_id: styleId,
    name,
    discount: int(l.discount, 0, 90),
    items,
    is_active: l.is_active !== false,
    sort: int(l.sort, 0, 10000)
  };
  if (l.tr !== undefined) out.tr = cleanTr(l.tr, ["name"], 60);
  return out;
}

const upsert = (env, table, conflict, row) =>
  sb(env, `${table}?on_conflict=${conflict}`, "POST", row, "resolution=merge-duplicates,return=minimal");

export async function onRequestPost({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;

  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) {
    return json({ error: "Supabase kalitlari kiritilmagan" }, 500);
  }

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return json({ error: "Noto'g'ri so'rov" }, 400);
  }
  if (!body || typeof body !== "object") return json({ error: "Noto'g'ri so'rov" }, 400);

  try {
    let r;
    let extra = {};

    if (body.action === "saveProduct") {
      const p = cleanProduct(body.product);
      if (!p) return json({ error: "Tovar ma'lumoti noto'g'ri" }, 400);
      r = await upsert(env, "products", "id", p);
    } else if (body.action === "deleteProduct") {
      const id = str(body.id, 40);
      if (!PID.test(id)) return json({ error: "id yo'q" }, 400);
      r = await sb(env, `products?id=eq.${encodeURIComponent(id)}`, "DELETE");
    } else if (body.action === "saveVariant") {
      const v = cleanVariant(body.variant);
      if (!v) return json({ error: "Variant ma'lumoti noto'g'ri" }, 400);
      r = await upsert(env, "product_variants", "id", v);
      extra = { id: v.id };
    } else if (body.action === "deleteVariant") {
      const id = str(body.id, 40).toLowerCase();
      if (!UUID.test(id)) return json({ error: "id noto'g'ri" }, 400);
      r = await sb(env, `product_variants?id=eq.${id}`, "DELETE");
    } else if (body.action === "reorderVariants") {
      const productId = str(body.product_id, 40);
      // Cloudflare bepul rejasida bir so'rovda 50 ta subrequest cheklovi bor
      const ids = (Array.isArray(body.ids) ? body.ids : []).map(x => str(x, 40).toLowerCase()).slice(0, 40);
      if (!PID.test(productId) || !ids.length || !ids.every(x => UUID.test(x))) {
        return json({ error: "Tartib noto'g'ri" }, 400);
      }

      const rs = await Promise.all(ids.map((id, i) =>
        sb(env, `product_variants?id=eq.${id}&product_id=eq.${encodeURIComponent(productId)}`, "PATCH", { sort: i }, "return=minimal")
      ));
      r = rs.find(x => !x.ok) || rs[0];
    } else if (body.action === "saveCategory") {
      const name = str(body.name, 40);
      if (!name) return json({ error: "Nom yo'q" }, 400);
      const row = { name, is_open: Boolean(body.open), sort: int(body.sort, 0, 1000) };
      // Rasm kaliti kelmasa tegilmaydi; bo'sh qator = rasmni olib tashlash
      if (body.image !== undefined) {
        const img = str(body.image, 500);
        row.image = FILE_ID.test(img) || URL_OK.test(img) ? img : null;
      }
      if (body.tr !== undefined) row.tr = cleanTr(body.tr, ["name"], 40);
      r = await upsert(env, "categories", "name", row);
    } else if (body.action === "deleteCategory") {
      const name = str(body.name, 40);
      if (!name) return json({ error: "Nom yo'q" }, 400);
      r = await sb(env, `categories?name=eq.${encodeURIComponent(name)}`, "DELETE");
    } else if (body.action === "saveStyle") {
      const id = str(body.id, 40);
      const name = str(body.name, 40);
      if (!PID.test(id) || !name) return json({ error: "Stil ma'lumoti noto'g'ri" }, 400);
      const row = { id, name, is_open: body.open !== false, sort: int(body.sort, 0, 1000) };
      if (body.image !== undefined) row.image = cleanOne(body.image);
      if (body.tr !== undefined) row.tr = cleanTr(body.tr, ["name"], 40);
      r = await upsert(env, "styles", "id", row);
    } else if (body.action === "deleteStyle") {
      const id = str(body.id, 40);
      if (!PID.test(id)) return json({ error: "id yo'q" }, 400);
      r = await sb(env, `styles?id=eq.${encodeURIComponent(id)}`, "DELETE");
    } else if (body.action === "saveLook") {
      const l = cleanLook(body.look);
      if (!l) return json({ error: "Set ma'lumoti noto'g'ri (kamida 2 ta kiyim, har joyda bittadan)" }, 400);
      r = await upsert(env, "looks", "id", l);
    } else if (body.action === "deleteLook") {
      const id = str(body.id, 40);
      if (!PID.test(id)) return json({ error: "id yo'q" }, 400);
      r = await sb(env, `looks?id=eq.${encodeURIComponent(id)}`, "DELETE");
    } else if (body.action === "listPromos") {
      r = await sb(env, "promo_codes?select=*&order=created_at.desc&limit=200");
      if (r.ok) extra = { promos: await r.json() };
    } else if (body.action === "savePromo") {
      const p = cleanPromo(body.promo);
      if (!p) return json({ error: "Promokod ma'lumoti noto'g'ri" }, 400);
      r = await upsert(env, "promo_codes", "code", p);
    } else if (body.action === "deletePromo") {
      const code = cleanCode(body.code);
      if (!code) return json({ error: "Kod noto'g'ri" }, 400);
      r = await sb(env, `promo_codes?code=eq.${encodeURIComponent(code)}`, "DELETE");
    } else if (body.action === "saveSettings") {
      const rows = [
        { key: "cashback_percent", value: String(int(body.cashback_percent, 0, 50)) },
        { key: "referral_bonus", value: String(int(body.referral_bonus, 0, 10000000)) },
        { key: "bonus_max_percent", value: String(int(body.bonus_max_percent, 0, 100)) }
      ];
      r = await upsert(env, "app_settings", "key", rows);
    } else if (body.action === "getSettings") {
      r = await sb(env, "app_settings?select=key,value");
      if (r.ok) {
        const out = { ...DEFAULTS };
        for (const row of await r.json()) {
          if (row.key in out && /^\d{1,9}$/.test(String(row.value))) out[row.key] = Number(row.value);
        }
        extra = { settings: out };
      }
    } else if (body.action === "stats") {
      const now = Date.now();
      r = await sb(
        env,
        "orders?select=id,tg_user_id,total,status,items,created_at,discount,bonus_used,cashback,ref_reward" +
          `&created_at=gte.${encodeURIComponent(sinceIso(now))}&order=created_at.desc&limit=5000`
      );
      if (r.ok) extra = { stats: buildStats(await r.json(), now) };
    } else {
      return json({ error: "Noma'lum amal" }, 400);
    }

    if (!r.ok) {
      const t = await r.text().catch(() => "");
      return json({ error: "Supabase: " + t.slice(0, 200) }, 502);
    }
    return json({ ok: true, ...extra });
  } catch (e) {
    return json({ error: "Supabase'ga ulanib bo'lmadi" }, 502);
  }
}
