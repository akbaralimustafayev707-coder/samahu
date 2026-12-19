// POST /api/translate   (faqat admin)
// body: { texts: ["Oversize hudi", ...], from: "uz", to: ["ru", "en"] }
// javob: { results: { ru: ["Оверсайз худи", ...], en: ["Oversize hoodie", ...] }, provider: "google" | "workers-ai" }
//
// Qaysi tarjimon ishlashi sozlamaga qarab:
//   1) GOOGLE_TRANSLATE_KEY bor bo'lsa: Google Cloud Translation (eng yaxshi sifat, oyiga 500 ming belgi bepul)
//   2) aks holda "AI" nomli Workers AI binding bor bo'lsa: Cloudflare m2m100 modeli (bepul limit ichida)
//   3) ikkalasi ham yo'q bo'lsa: 501 va tushunarli xabar (mahsulotlar o'zbekcha ko'rinaveradi)
import { requireAdmin, json } from "../_lib/auth.js";

const LANGS = ["uz", "ru", "en"];
const MAX_TEXTS = 12;
const MAX_LEN = 200;

async function viaGoogle(env, texts, from, to) {
  const r = await fetch(
    `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(env.GOOGLE_TRANSLATE_KEY)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: texts, source: from, target: to, format: "text" })
    }
  );
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error && j.error.message) || "Google xatosi " + r.status);
  const list = j.data && j.data.translations;
  if (!Array.isArray(list) || list.length !== texts.length) throw new Error("Google javobi noto'g'ri");
  return list.map(x => String(x.translatedText || ""));
}

async function viaWorkersAi(env, texts, from, to) {
  return Promise.all(texts.map(async text => {
    const out = await env.AI.run("@cf/meta/m2m100-1.2b", { text, source_lang: from, target_lang: to });
    return String((out && out.translated_text) || "");
  }));
}

export async function onRequestPost({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;

  let b;
  try {
    b = await request.json();
  } catch (e) {
    return json({ error: "Noto'g'ri so'rov" }, 400);
  }

  const from = LANGS.includes(b && b.from) ? b.from : "uz";
  const to = (Array.isArray(b && b.to) ? b.to : []).filter((x, i, a) => LANGS.includes(x) && x !== from && a.indexOf(x) === i);
  const texts = (Array.isArray(b && b.texts) ? b.texts : [])
    .map(x => (typeof x === "string" ? x.trim().slice(0, MAX_LEN) : ""));

  if (!to.length || !texts.length || texts.length > MAX_TEXTS || texts.every(x => !x)) {
    return json({ error: "Tarjima uchun matn yoki til noto'g'ri" }, 400);
  }

  const provider = env.GOOGLE_TRANSLATE_KEY ? "google" : (env.AI && env.AI.run ? "workers-ai" : "");
  if (!provider) {
    return json({
      error: "Tarjimon sozlanmagan: Cloudflare Pages'da Workers AI binding (nomi: AI) yoki GOOGLE_TRANSLATE_KEY kiriting"
    }, 501);
  }

  // Bo'sh matnlar tarjimaga yuborilmaydi, o'rni bo'sh qoladi
  const idx = texts.map((x, i) => (x ? i : -1)).filter(i => i >= 0);
  const send = idx.map(i => texts[i]);

  try {
    const results = {};
    for (const lg of to) {
      const got = provider === "google"
        ? await viaGoogle(env, send, from, lg)
        : await viaWorkersAi(env, send, from, lg);
      const row = texts.map(() => "");
      idx.forEach((at, k) => {
        row[at] = (got[k] || "").trim().slice(0, MAX_LEN);
      });
      results[lg] = row;
    }
    return json({ results, provider });
  } catch (e) {
    return json({ error: "Tarjima qilib bo'lmadi: " + String(e && e.message || e).slice(0, 120) }, 502);
  }
}
