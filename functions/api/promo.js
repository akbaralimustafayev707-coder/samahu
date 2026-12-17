// POST /api/promo  { code, lang }  (header: X-Telegram-Init-Data)
// Promokodni faqat TEKSHIRADI (ishlatmaydi): foizni qaytaradi. Ishlatish buyurtma paytida, atomik.
import { getUser, json } from "../_lib/auth.js";
import { sb } from "../_lib/sb.js";
import { cleanCode } from "../_lib/bonus.js";
import { pickLang, err } from "../_lib/i18n.js";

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

  const code = cleanCode(b && b.code);
  if (!code) return json({ error: err(lang, "promoBad") }, 404);

  try {
    const r = await sb(env, `promo_codes?select=code,percent,active,max_uses,uses,expires_at&code=eq.${encodeURIComponent(code)}`);
    if (!r.ok) throw new Error("db");
    const p = (await r.json())[0];

    const live = p && p.active
      && (!p.expires_at || new Date(p.expires_at) > new Date())
      && (p.max_uses == null || p.uses < p.max_uses);
    if (!live) return json({ error: err(lang, "promoBad") }, 404);

    return json({ ok: true, code: p.code, percent: p.percent });
  } catch (e) {
    return json({ error: err(lang, "priceCheckFail") }, 503);
  }
}
