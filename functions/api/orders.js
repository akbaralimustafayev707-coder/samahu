// GET /api/orders (header: X-Telegram-Init-Data)
// Mijoz FAQAT o'zining buyurtmalarini ko'radi: id imzolangan initData'dan olinadi.
import { getUser, json } from "../_lib/auth.js";
import { sb } from "../_lib/sb.js";

export async function onRequestGet({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return json({ error: "Mini App'ni Telegram ichida qayta oching" }, 401);
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return json({ error: "Server sozlanmagan" }, 500);

  const uid = Number(user.id);
  if (!Number.isSafeInteger(uid)) return json({ error: "Noto'g'ri foydalanuvchi" }, 400);

  try {
    const r = await sb(
      env,
      `orders?select=id,items,total,paid,discount,promo_code,bonus_used,cashback,delivery,address,pay,status,created_at&tg_user_id=eq.${uid}&order=created_at.desc&limit=50`
    );
    if (!r.ok) throw new Error("db");
    return json({ orders: await r.json() });
  } catch (e) {
    return json({ error: "Buyurtmalarni yuklab bo'lmadi" }, 503);
  }
}
