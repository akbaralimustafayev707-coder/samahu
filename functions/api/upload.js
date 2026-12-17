// POST /api/upload  (body: JPEG bytes, header: X-Telegram-Init-Data)
// Rasmni maxfiy Telegram kanaliga yuboradi va file_id qaytaradi.
import { requireAdmin, json } from "../_lib/auth.js";

const MAX_BYTES = 6 * 1024 * 1024;

export async function onRequestPost({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;

  if (!env.BOT_TOKEN || !env.CHANNEL_ID) {
    return json({ error: "BOT_TOKEN yoki CHANNEL_ID kiritilmagan" }, 500);
  }

  const buf = new Uint8Array(await request.arrayBuffer());
  if (buf.length < 100) return json({ error: "Rasm noto'g'ri" }, 400);
  if (buf.length > MAX_BYTES) return json({ error: "Rasm juda katta" }, 413);

  // JPEG imzosi: FF D8 FF. PNG imzosi: 89 50 4E 47 (fonsiz rasm; shaffoflik saqlansin uchun hujjat sifatida yuboriladi)
  const jpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const png = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (!jpeg && !png) {
    return json({ error: "Faqat JPEG yoki PNG qabul qilinadi" }, 400);
  }

  try {
    const form = new FormData();
    form.append("chat_id", env.CHANNEL_ID);
    form.append("disable_notification", "true");
    form.append(png ? "document" : "photo", new Blob([buf], { type: png ? "image/png" : "image/jpeg" }), png ? "p.png" : "p.jpg");

    const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${png ? "sendDocument" : "sendPhoto"}`, {
      method: "POST",
      body: form
    });
    const j = await r.json();

    if (png && j.ok && j.result && j.result.document) {
      return json({ file_id: j.result.document.file_id });
    }
    if (!j.ok || !j.result || !j.result.photo || !j.result.photo.length) {
      return json({ error: "Telegram: " + (j.description || "xatolik") }, 502);
    }

    const sizes = j.result.photo;
    return json({ file_id: sizes[sizes.length - 1].file_id }); // eng kattasi oxirida
  } catch (e) {
    return json({ error: "Telegram'ga ulanib bo'lmadi" }, 502);
  }
}
