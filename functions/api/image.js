// GET /api/image?id=<file_id>
// Telegram'dagi rasmni bot tokenini yashirgan holda mijozga uzatadi (proxy).
export async function onRequestGet(context) {
  const { request, env } = context;
  const id = new URL(request.url).searchParams.get("id") || "";

  if (!env.BOT_TOKEN) return new Response("Sozlanmagan", { status: 500 });
  if (!/^[A-Za-z0-9_-]{20,250}$/.test(id)) return new Response("Noto'g'ri id", { status: 400 });

  // Cloudflare keshi: bir marta olingan rasm Telegram'ga qayta so'ralmaydi
  const cache = caches.default;
  const cacheKey = new Request(request.url, { method: "GET" });
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  try {
    const g = await fetch(
      `https://api.telegram.org/bot${env.BOT_TOKEN}/getFile?file_id=${encodeURIComponent(id)}`
    );
    const j = await g.json();
    const path = j && j.ok && j.result && j.result.file_path;

    // Faqat rasmlar (foto yoki PNG hujjat): boshqa fayllar tashqariga chiqmasin
    const isPng = Boolean(path) && /^documents\/[\w.-]+\.png$/i.test(path);
    if (!path || !(path.startsWith("photos/") || isPng)) return new Response("Topilmadi", { status: 404 });

    const f = await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${path}`);
    if (!f.ok) return new Response("Telegram xatosi", { status: 502 });

    const res = new Response(f.body, {
      status: 200,
      headers: {
        "Content-Type": isPng ? "image/png" : "image/jpeg",
        "Cache-Control": "public, max-age=31536000, immutable"
      }
    });

    context.waitUntil(cache.put(cacheKey, res.clone()));
    return res;
  } catch (e) {
    return new Response("Ulanib bo'lmadi", { status: 502 });
  }
}
