import { STATUS } from "./i18n.js";

// Telegram Bot API chaqiruvi. Xato bo'lsa { ok: false } qaytaradi (hech qachon throw qilmaydi).
export async function tg(env, method, body) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    return await r.json();
  } catch (e) {
    return { ok: false };
  }
}

// Admin xabaridagi holat tugmalari. Yakuniy holatda faqat belgi qoladi.
export function adminKeyboard(id, current, paid) {
  if (current === "delivered" || current === "cancelled") {
    return { inline_keyboard: [[{ text: "✅ " + STATUS[current].uz, callback_data: "noop" }]] };
  }
  const btn = s => ({
    text: (s === current ? "✅ " : "") + STATUS[s].uz,
    callback_data: `os:${id}:${s}`
  });
  return {
    inline_keyboard: [
      [btn("preparing"), btn("shipping")],
      [btn("delivered"), btn("cancelled")],
      [paid
        ? { text: "✅ To'langan (bekor qilish)", callback_data: `op:${id}:0` }
        : { text: "💰 To'landi", callback_data: `op:${id}:1` }]
    ]
  };
}
