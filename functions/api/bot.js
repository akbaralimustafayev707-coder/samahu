// POST /api/bot: Telegram webhook (faqat tugma bosishlari).
// Admin xabaridagi tugma bosilsa buyurtma holati o'zgaradi va MIJOZGA xabar boradi.
import { json } from "../_lib/auth.js";
import { sb } from "../_lib/sb.js";
import { tg, adminKeyboard } from "../_lib/tg.js";
import { STATUS, NOTIFY, pickLang } from "../_lib/i18n.js";

const DATA = /^os:(\d{1,12}):(new|preparing|shipping|delivered|cancelled)$/;

export async function onRequestPost({ request, env }) {
  // Webhook sirini tekshirish: boshqa hech kim bu manzilga so'rov yubora olmaydi
  const secret = request.headers.get("x-telegram-bot-api-secret-token");
  if (!env.WEBHOOK_SECRET || secret !== env.WEBHOOK_SECRET) {
    return json({ error: "forbidden" }, 401);
  }

  let update;
  try {
    update = await request.json();
  } catch (e) {
    return json({ ok: true });
  }

  const q = update && update.callback_query;
  if (!q || typeof q.data !== "string") return json({ ok: true });

  const answer = (text, alert) =>
    tg(env, "answerCallbackQuery", { callback_query_id: q.id, text: text, show_alert: Boolean(alert) });

  if (String(q.from && q.from.id) !== String(env.ADMIN_ID)) {
    await answer("Ruxsat yo'q", true);
    return json({ ok: true });
  }

  const m = DATA.exec(q.data);
  if (!m) {
    await answer("");
    return json({ ok: true });
  }

  let order;
  try {
    const r = await sb(env, "rpc/set_order_status", "POST", { p_id: Number(m[1]), p_status: m[2] });
    const text = await r.text();
    if (!r.ok) {
      await answer(text.includes("FINAL") ? "Bu buyurtma yakunlangan" : "Holatni o'zgartirib bo'lmadi", true);
      return json({ ok: true });
    }
    const data = JSON.parse(text);
    order = Array.isArray(data) ? data[0] : data;
  } catch (e) {
    await answer("Xatolik, qayta urinib ko'ring", true);
    return json({ ok: true });
  }

  await answer(STATUS[order.status].uz);

  if (q.message) {
    await tg(env, "editMessageReplyMarkup", {
      chat_id: q.message.chat.id,
      message_id: q.message.message_id,
      reply_markup: adminKeyboard(order.id, order.status)
    });
  }

  // Mijozga o'z tilida xabar (bot bloklangan bo'lsa jim o'tadi)
  const lang = pickLang(order.lang);
  await tg(env, "sendMessage", {
    chat_id: Number(order.tg_user_id),
    text: NOTIFY[lang](order.id, STATUS[order.status][lang])
  });

  return json({ ok: true });
}
