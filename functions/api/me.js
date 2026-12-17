// GET /api/me (header: X-Telegram-Init-Data)
// Bonus hisobi, sozlamalar va taklif havolasi. Birinchi kirishda hisob ochiladi va
// "startapp=ref_<id>" bo'lsa, taklif qilgan odam yoziladi (imzolangan initData'dan).
import { getInit, json } from "../_lib/auth.js";
import { sb } from "../_lib/sb.js";
import { getSettings, getAccount, ensureAccount } from "../_lib/bonus.js";

export async function onRequestGet({ request, env }) {
  const init = await getInit(request, env);
  if (!init) return json({ error: "Mini App'ni Telegram ichida qayta oching" }, 401);
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return json({ error: "Server sozlanmagan" }, 500);

  const uid = Number(init.user.id);
  if (!Number.isSafeInteger(uid)) return json({ error: "Noto'g'ri foydalanuvchi" }, 400);

  try {
    await ensureAccount(env, uid, init.startParam);
    const [acc, settings, inv] = await Promise.all([
      getAccount(env, uid),
      getSettings(env),
      sb(env, `bonus_accounts?select=tg_user_id&invited_by=eq.${uid}&limit=500`)
    ]);

    const invited = inv.ok ? (await inv.json()).length : 0;
    const base = String(env.APP_LINK || "").trim().replace(/[?#].*$/, "");
    const link = /^https:\/\/t\.me\/[A-Za-z0-9_]{3,}(\/[A-Za-z0-9_]{1,})?$/.test(base)
      ? `${base}?startapp=ref_${uid}`
      : null;

    return json({
      balance: acc.balance,
      invited: invited,
      link: link,
      cashbackPercent: settings.cashback_percent,
      referralBonus: settings.referral_bonus,
      maxPercent: settings.bonus_max_percent
    });
  } catch (e) {
    return json({ error: "Bonusni yuklab bo'lmadi" }, 503);
  }
}
