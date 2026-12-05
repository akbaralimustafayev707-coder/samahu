// POST /api/admin  (JSON: { action, ... }, header: X-Telegram-Init-Data)
// Tovar, variant va bo'limlarni Supabase'ga FAQAT admin yozadi (service key serverda qoladi).
import { requireAdmin, json } from "../_lib/auth.js";
import { sb } from "../_lib/sb.js";

const FILE_ID = /^[A-Za-z0-9_-]{20,250}$/;
const URL_OK = /^https:\/\/\S{3,500}$/;
const PID = /^[A-Za-z0-9_-]{1,40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX = /^#[0-9a-fA-F]{6}$/;
const SIZE_KEY = /^[A-Za-z0-9._+\/-]{1,8}$/;

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const int = (v, min, max) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};

// null / bo'sh = "tovarniki" (override yo'q)
const optInt = (v, min, max) => (v === null || v === undefined || v === "" ? null : int(v, min, max));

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
      r = await upsert(env, "categories", "name", { name, is_open: Boolean(body.open), sort: int(body.sort, 0, 1000) });
    } else if (body.action === "deleteCategory") {
      const name = str(body.name, 40);
      if (!name) return json({ error: "Nom yo'q" }, 400);
      r = await sb(env, `categories?name=eq.${encodeURIComponent(name)}`, "DELETE");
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
