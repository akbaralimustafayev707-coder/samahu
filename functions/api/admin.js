// POST /api/admin  (JSON: { action, ... }, header: X-Telegram-Init-Data)
// Tovar va bo'limlarni Supabase'ga FAQAT admin yozadi (service key serverda qoladi).
import { requireAdmin, json } from "../_lib/auth.js";

const FILE_ID = /^[A-Za-z0-9_-]{20,250}$/;
const URL_OK = /^https:\/\/\S{3,500}$/;

function sb(env, path, method, body, prefer) {
  const base = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const key = String(env.SUPABASE_SERVICE_KEY || "");
  const headers = { apikey: key, "Content-Type": "application/json" };
  if (key.startsWith("eyJ")) headers.Authorization = "Bearer " + key;
  if (prefer) headers.Prefer = prefer;
  return fetch(`${base}/rest/v1/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const int = (v, min, max) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};

function cleanProduct(p) {
  if (!p || typeof p !== "object") return null;
  const id = str(p.id, 40);
  const name = str(p.name, 80);
  const category = str(p.category, 40);
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || !name || !category) return null;

  const sizes = (Array.isArray(p.sizes) ? p.sizes : [])
    .map(s => str(s, 8)).filter(Boolean).slice(0, 12);
  const images = (Array.isArray(p.images) ? p.images : [])
    .map(s => str(s, 500)).filter(s => FILE_ID.test(s) || URL_OK.test(s)).slice(0, 12);

  return {
    id,
    name,
    category,
    price: int(p.price, 0, 1000000000),
    discount: int(p.discount, 0, 90),
    sizes,
    images
  };
}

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

    if (body.action === "saveProduct") {
      const p = cleanProduct(body.product);
      if (!p) return json({ error: "Tovar ma'lumoti noto'g'ri" }, 400);
      r = await sb(env, "products?on_conflict=id", "POST", p, "resolution=merge-duplicates,return=minimal");
    } else if (body.action === "deleteProduct") {
      const id = str(body.id, 40);
      if (!id) return json({ error: "id yo'q" }, 400);
      r = await sb(env, `products?id=eq.${encodeURIComponent(id)}`, "DELETE");
    } else if (body.action === "saveCategory") {
      const name = str(body.name, 40);
      if (!name) return json({ error: "Nom yo'q" }, 400);
      r = await sb(
        env,
        "categories?on_conflict=name",
        "POST",
        { name, is_open: Boolean(body.open), sort: int(body.sort, 0, 1000) },
        "resolution=merge-duplicates,return=minimal"
      );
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
    return json({ ok: true });
  } catch (e) {
    return json({ error: "Supabase'ga ulanib bo'lmadi" }, 502);
  }
}
