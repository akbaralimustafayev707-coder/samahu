// POST /api/order-cancel  { id, lang }  (header: X-Telegram-Init-Data)
// Mijoz o'z buyurtmasini faqat to'lanmagan bo'lsa bekor qila oladi (tekshiruv bazada, qator qulfi bilan).
// To'langan bo'lsa menejer bilan bog'lanadi.
import { getUser, json } from "../_lib/auth.js";
import { rpc } from "../_lib/bonus.js";
import { tg } from "../_lib/tg.js";
import { pickLang, err, STATUS, NOTIFY } from "../_lib/i18n.js";

export async function onRequestPost({ request, env }) {
  let lang = "uz";
  const user = await getUser(request, env);
  if (!user) return json({ error: err(lang, "authFail") }, 401);
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return json({ error: err(lang, "notConfigured") }, 500);

  let b;
  try {
    b = await request.json();
  } catch (e) {
    return json({ error: err(lang, "badRequest") }, 400);
  }
  lang = pickLang(b && b.lang);

  const id = Number(b && b.id);
  if (!Number.isSafeInteger(id) || id < 1) return json({ error: err(lang, "badRequest") }, 400);

  let order;
  try {
    const r = await rpc(env, "cancel_own_order", { p_id: id, p_user: Number(user.id) });
    const text = await r.text();
    if (!r.ok) {
      if (text.includes("PAID")) return json({ error: err(lang, "cancelPaid"), code: "paid" }, 409);
      if (text.includes("LOCKED") || text.includes("FINAL")) return json({ error: err(lang, "cancelLocked"), code: "locked" }, 409);
      if (text.includes("NO_ORDER")) return json({ error: err(lang, "noOrder") }, 404);
      return json({ error: err(lang, "saveFail") }, 503);
    }
    const d = JSON.parse(text);
    order = Array.isArray(d) ? d[0] : d;
  } catch (e) {
    return json({ error: err(lang, "saveFail") }, 503);
  }

  // Adminga xabar (admin xabaridagi tugmalar eskirib qoladi: bosilsa "yakunlangan" deydi)
  if (env.BOT_TOKEN && env.ADMIN_ID) {
    await tg(env, "sendMessage", {
      chat_id: env.ADMIN_ID,
      text: `❌ Mijoz buyurtma №${order.id} ni o'zi bekor qildi (to'lanmagan edi). Qoldiq va bonus qaytarildi.`
    });
    await tg(env, "sendMessage", {
      chat_id: Number(user.id),
      text: NOTIFY[lang](order.id, STATUS.cancelled[lang])
    });
  }
  return json({ ok: true, id: order.id, status: order.status });
}
