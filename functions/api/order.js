// POST /api/order  (JSON, header: X-Telegram-Init-Data)
// Mijoz buyurtmasini bot orqali to'g'ridan-to'g'ri ADMIN'ga yuboradi.
// Narxlar iloji bo'lsa Supabase'dan qayta hisoblanadi (mijoz narxni o'zgartira olmasin).
import { getUser, json } from "../_lib/auth.js";
import { sb } from "../_lib/sb.js";

const PHONE = /^\+998 \d{2} \d{3} \d{2} \d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const int = (v, min, max) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};
const money = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " so'm";
const h = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const finalPrice = (price, discount) =>
  Math.round((price * (1 - (discount || 0) / 100)) / 1000) * 1000;

export async function onRequestPost({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return json({ error: "Mini App'ni Telegram ichida qayta oching" }, 401);
  if (!env.BOT_TOKEN || !env.ADMIN_ID) return json({ error: "Server sozlanmagan" }, 500);

  let b;
  try {
    b = await request.json();
  } catch (e) {
    return json({ error: "Noto'g'ri so'rov" }, 400);
  }
  if (!b || typeof b !== "object") return json({ error: "Noto'g'ri so'rov" }, 400);

  const name = str(b.name, 60);
  const phone = str(b.phone, 20);
  const delivery = b.delivery === "pickup" ? "pickup" : "delivery";
  const address = str(b.address, 200);
  const pay = b.pay === "card" ? "card" : "cash";
  const comment = str(b.comment, 300);

  if (name.length < 2) return json({ error: "Ism kiritilmagan" }, 400);
  if (!PHONE.test(phone)) return json({ error: "Telefon raqam noto'g'ri" }, 400);
  if (delivery === "delivery" && address.length < 5) return json({ error: "Manzil kiritilmagan" }, 400);

  let items = (Array.isArray(b.items) ? b.items : []).slice(0, 30).map(i => ({
    id: str(i && i.id, 40),
    name: str(i && i.name, 80),
    size: str(i && i.size, 8),
    qty: int(i && i.qty, 1, 20),
    price: int(i && i.price, 0, 1000000000)
  })).filter(i => ID.test(i.id) && i.name);

  if (!items.length) return json({ error: "Korzinka bo'sh" }, 400);

  // Narx va nomni bazadan tekshirish
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY) {
    try {
      const ids = [...new Set(items.map(i => i.id))].map(encodeURIComponent).join(",");
      const r = await sb(env, `products?select=id,name,price,discount&id=in.(${ids})`);
      if (!r.ok) throw new Error("db");
      const rows = await r.json();
      const map = new Map(rows.map(x => [x.id, x]));
      if (items.some(i => !map.has(i.id))) {
        return json({ error: "Ba'zi tovarlar sotuvdan olingan. Savatni yangilang" }, 409);
      }
      items = items.map(i => {
        const p = map.get(i.id);
        return { ...i, name: p.name, price: finalPrice(p.price, p.discount) };
      });
    } catch (e) {
      // Narxni tekshirib bo'lmasa, mijoz yuborgan narxga ishonmaymiz.
      // Mini App buyurtmani zaxira yo'l (Telegram xabari) orqali yuboradi.
      return json({ error: "Narxlarni tekshirib bo'lmadi, qayta urinib ko'ring" }, 503);
    }
  }

  const total = items.reduce((s, i) => s + i.price * i.qty, 0);
  const uname = user.username ? ` (@${h(user.username)})` : "";
  const full = [user.first_name, user.last_name].filter(Boolean).join(" ") || "Mijoz";

  const lines = items
    .map((i, k) => `${k + 1}) ${h(i.name)}, razmer ${h(i.size)} × ${i.qty} = ${money(i.price * i.qty)}`)
    .join("\n");

  const text =
    `🛍 <b>Yangi buyurtma</b>\n\n` +
    `👤 ${h(name)}${uname}\n` +
    `📞 ${h(phone)}\n` +
    `💬 <a href="tg://user?id=${Number(user.id)}">${h(full)}</a> bilan Telegram'da yozish\n\n` +
    `🚚 ${delivery === "delivery" ? "Yetkazib berish" : "Olib ketish"}\n` +
    (delivery === "delivery" ? `📍 ${h(address)}\n` : "") +
    `💳 ${pay === "card" ? "Karta" : "Naqd pul"}\n` +
    (comment ? `📝 ${h(comment)}\n` : "") +
    `\n${lines}\n\n<b>Jami: ${money(total)}</b>`;

  try {
    const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: env.ADMIN_ID,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true
      })
    });
    const j = await r.json();
    if (!j.ok) return json({ error: "Telegram: " + (j.description || "xatolik") }, 502);
    return json({ ok: true, total });
  } catch (e) {
    return json({ error: "Telegram'ga ulanib bo'lmadi" }, 502);
  }
}
