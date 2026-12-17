// Yordamchi modul (o'zi endpoint emas: onRequest* eksporti yo'q).
// Telegram Mini App initData imzosini tekshiradi va foydalanuvchi admin ekanini aniqlaydi.

const enc = new TextEncoder();

async function hmac(key, data) {
  const k = await crypto.subtle.importKey(
    "raw",
    typeof key === "string" ? enc.encode(key) : key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
}

const toHex = bytes => [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });

async function parseInit(initData, token) {
  if (!token || !initData || initData.length > 4096) return null;

  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");

  const check = [...params.entries()]
    .map(([k, v]) => k + "=" + v)
    .sort()
    .join("\n");

  const secret = await hmac("WebAppData", token);
  const calc = toHex(await hmac(secret, check));
  if (!safeEqual(calc, hash)) return null;

  const age = Date.now() / 1000 - Number(params.get("auth_date") || 0);
  if (!(age < 86400)) return null; // 24 soatdan eski bo'lsa yaroqsiz

  try {
    const user = JSON.parse(params.get("user") || "null");
    return user ? { user, startParam: String(params.get("start_param") || "").slice(0, 64) } : null;
  } catch (e) {
    return null;
  }
}

// Imzosi to'g'ri bo'lsa { user, startParam }: startParam = t.me/bot/app?startapp=... dagi qiymat
export const getInit = (request, env) =>
  parseInit(request.headers.get("x-telegram-init-data") || "", env.BOT_TOKEN);

// Telegram ichidan kirgan har qanday haqiqiy foydalanuvchi (imzosi to'g'ri bo'lsa)
export const getUser = async (request, env) => {
  const init = await getInit(request, env);
  return init ? init.user : null;
};

// Admin bo'lsa { user }, bo'lmasa { error: Response } qaytaradi
export async function requireAdmin(request, env) {
  const user = await getUser(request, env);
  if (!user) {
    return { error: json({ error: "Mini App'ni Telegram ichida qayta oching" }, 401) };
  }
  if (!env.ADMIN_ID || String(user.id) !== String(env.ADMIN_ID)) {
    return { error: json({ error: "Ruxsat yo'q" }, 403) };
  }
  return { user };
}
