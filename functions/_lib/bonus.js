// Bonus, promokod va taklif uchun serverdagi yordamchilar.
import { sb } from "./sb.js";

export const DEFAULTS = { cashback_percent: 3, referral_bonus: 20000, bonus_max_percent: 50 };

const REF = /^ref_(\d{1,15})$/;
const CODE = /^[A-Za-z0-9_-]{3,20}$/;

export const cleanCode = v => {
  const s = typeof v === "string" ? v.trim().toUpperCase() : "";
  return CODE.test(s) ? s : "";
};

// Sozlamalar: bazadagi qiymat yoki standart. O'qib bo'lmasa standart.
export async function getSettings(env) {
  const out = { ...DEFAULTS };
  try {
    const r = await sb(env, "app_settings?select=key,value");
    if (r.ok) {
      for (const row of await r.json()) {
        if (row.key in out && /^\d{1,9}$/.test(String(row.value))) {
          out[row.key] = Number(row.value);
        }
      }
    }
  } catch (e) {
    // standart qiymatlar
  }
  return out;
}

export async function getAccount(env, uid) {
  const r = await sb(env, `bonus_accounts?select=balance,invited_by&tg_user_id=eq.${Number(uid)}`);
  if (!r.ok) throw new Error("db");
  const row = (await r.json())[0];
  return { balance: row ? Number(row.balance) : 0, invitedBy: row ? row.invited_by : null };
}

// Hisobni yaratadi (bo'lsa tegmaydi). startparam "ref_<id>" bo'lsa va o'zi bo'lmasa taklif qiluvchi yoziladi.
export async function ensureAccount(env, uid, startParam) {
  const m = REF.exec(startParam || "");
  const inviter = m && Number(m[1]) !== Number(uid) && Number.isSafeInteger(Number(m[1])) ? Number(m[1]) : null;
  const row = { tg_user_id: Number(uid) };
  if (inviter) row.invited_by = inviter;

  const r = await sb(env, "bonus_accounts?on_conflict=tg_user_id", "POST", row, "resolution=ignore-duplicates,return=minimal");
  if (!r.ok) throw new Error("db");
}

export const rpc = (env, name, body) => sb(env, "rpc/" + name, "POST", body);
