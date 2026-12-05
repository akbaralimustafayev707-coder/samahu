// POST /api/order  (JSON, header: X-Telegram-Init-Data)
// Buyurtmani qabul qiladi: narx va qoldiqni bazadan QAYTA hisoblaydi, qoldiqni atomik ayiradi,
// so'ng adminga bot orqali yuboradi. Mijoz yuborgan narx/nom e'tiborga olinmaydi.
import { getUser, json } from "../_lib/auth.js";
import { sb } from "../_lib/sb.js";
import { unitPrice } from "../_lib/pricing.js";
import { tg, adminKeyboard } from "../_lib/tg.js";
import { STATUS, NOTIFY, pickLang } from "../_lib/i18n.js";

const PHONE = /^\+998 \d{2} \d{3} \d{2} \d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_QTY = 999;
const MAX_LINES = 40;

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const money = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " so'm";
const h = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const conflict = msg => json({ error: msg }, 409);

// Bir xil (tovar + variant + razmer) qatorlar birlashtiriladi. Xato bo'lsa matn qaytadi.
function parseLines(raw) {
  const list = Array.isArray(raw) ? raw : [];
  if (!list.length) return { error: "Korzinka bo'sh" };
  if (list.length > MAX_LINES) return { error: "Juda ko'p qator" };

  const merged = new Map();

  for (const i of list) {
    const id = str(i && i.id, 40);
    const variantId = str(i && i.variantId, 40).toLowerCase();
    const size = str(i && i.size, 8);
    const qty = Number(i && i.qty);

    if (!ID.test(id) || (variantId && !UUID.test(variantId))) return { error: "Tovar ma'lumoti noto'g'ri" };
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return { error: "Miqdor 1 dan 999 gacha bo'lishi kerak" };

    const key = [id, variantId, size].join("|");
    const old = merged.get(key);
    const sum = (old ? old.qty : 0) + qty;
    if (sum > MAX_QTY) return { error: "Bitta qatorda ko'pi bilan 999 ta" };

    merged.set(key, { id, variantId, size, qty: sum });
  }
  return { lines: [...merged.values()] };
}

const rpcStock = (env, lines, sign) =>
  sb(env, "rpc/adjust_stock", "POST", {
    p_sign: sign,
    p_lines: lines.map(l => ({ variant_id: l.variantId, size: l.size, qty: l.qty }))
  });

export async function onRequestPost({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return json({ error: "Mini App'ni Telegram ichida qayta oching" }, 401);
  if (!env.BOT_TOKEN || !env.ADMIN_ID) return json({ error: "Server sozlanmagan" }, 500);
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return json({ error: "Server sozlanmagan" }, 500);

  let b;
  try {
    b = await request.json();
  } catch (e) {
    return json({ error: "Noto'g'ri so'rov" }, 400);
  }
  if (!b || typeof b !== "object") return json({ error: "Noto'g'ri so'rov" }, 400);

  const name = str(b.name, 60);
  const phone = str(b.phone, 20);
  const delivery = b.delivery === "pickup" ? "pickup" : "delivery";
  const address = str(b.address, 200);
  const pay = b.pay === "card" ? "card" : "cash";
  const comment = str(b.comment, 300);

  if (name.length < 2) return json({ error: "Ism kiritilmagan" }, 400);
  if (!PHONE.test(phone)) return json({ error: "Telefon raqam noto'g'ri" }, 400);
  if (delivery === "delivery" && address.length < 5) return json({ error: "Manzil kiritilmagan" }, 400);

  const parsed = parseLines(b.items);
  if (parsed.error) return json({ error: parsed.error }, 400);
  const lines = parsed.lines;

  // 1) Bazadan tovar va faol variantlarni olish
  let products;
  let variants;
  try {
    const ids = [...new Set(lines.map(l => l.id))].join(",");
    const [pr, vr] = await Promise.all([
      sb(env, `products?select=id,name,price,discount,sizes,bulk_tiers&id=in.(${ids})`),
      sb(env, `product_variants?select=*&product_id=in.(${ids})&is_active=eq.true`)
    ]);
    if (!pr.ok || !vr.ok) throw new Error("db");
    products = new Map((await pr.json()).map(x => [x.id, x]));
    variants = await vr.json();
  } catch (e) {
    return json({ error: "Narxlarni tekshirib bo'lmadi, qayta urinib ko'ring" }, 503);
  }

  const variantMap = new Map(variants.map(v => [v.id, v]));
  const hasVariants = new Set(variants.map(v => v.product_id));

  // Ulgurji pog'ona: tovarning jami miqdori (barcha variant va razmerlar yig'indisi)
  const totalQty = new Map();
  lines.forEach(l => totalQty.set(l.id, (totalQty.get(l.id) || 0) + l.qty));

  // 2) Har qatorni tekshirish va narxlash
  const items = [];

  for (const l of lines) {
    const p = products.get(l.id);
    if (!p) return conflict("Ba'zi tovarlar sotuvdan olingan. Savatni yangilang");

    let v = null;
    if (l.variantId) {
      v = variantMap.get(l.variantId);
      if (!v || v.product_id !== p.id) {
        return conflict(`«${p.name}» varianti endi mavjud emas. Savatni yangilang`);
      }
    } else if (hasVariants.has(p.id)) {
      return conflict(`«${p.name}» yangilangan: versiya va rangni qayta tanlang`);
    }

    const sizes = Array.isArray(p.sizes) ? p.sizes : [];
    if (sizes.length ? !sizes.includes(l.size) : l.size !== "") {
      return conflict(`«${p.name}»: razmer topilmadi. Savatni yangilang`);
    }

    const label = v ? `${p.name} (${[v.version, v.color_name].filter(Boolean).join(", ")}, ${l.size})` : p.name;
    const left = v && v.stock && typeof v.stock[l.size] === "number" ? v.stock[l.size] : null;

    if (left !== null && left < l.qty) {
      return conflict(left <= 0 ? `«${label}» tugagan` : `«${label}»: faqat ${left} ta qoldi`);
    }

    const price = unitPrice(p, v, totalQty.get(p.id), l.size);
    items.push({
      id: p.id,
      name: p.name,
      version: v ? v.version : null,
      color: v ? v.color_name : null,
      variantId: l.variantId,
      size: l.size,
      qty: l.qty,
      unit: price.unit,
      pct: price.pct
    });
  }

  const total = items.reduce((s, i) => s + i.unit * i.qty, 0);

  // 3) Qoldiqni atomik ayirish. Buyurtma qabul qilinganda ayiriladi (rezerv): shunda
  //    ikki mijoz oxirgi donani bir vaqtda ololmaydi. Funksiya qatorni qulflaydi.
  const tracked = items.filter(i => i.variantId);
  if (tracked.length) {
    try {
      const r = await rpcStock(env, tracked, -1);
      if (!r.ok) {
        const t = await r.text().catch(() => "");
        if (t.includes("STOCK:")) return conflict("Ba'zi tovarlar qoldig'i yetmaydi. Savatni yangilang");
        if (t.includes("VARIANT_GONE")) return conflict("Ba'zi variantlar endi mavjud emas. Savatni yangilang");
        return json({ error: "Qoldiqni tekshirib bo'lmadi, qayta urinib ko'ring" }, 503);
      }
    } catch (e) {
      return json({ error: "Qoldiqni tekshirib bo'lmadi, qayta urinib ko'ring" }, 503);
    }
  }

  // 4) Buyurtmani bazaga yozish (mijoz o'zinikini /api/orders orqali ko'radi)
  const lang = pickLang(b.lang);
  let orderId;
  try {
    const r = await sb(env, "orders", "POST", {
      tg_user_id: Number(user.id),
      items: items.map(i => ({
        id: i.id,
        variantId: i.variantId || null,
        name: i.name,
        version: i.version,
        color: i.color,
        size: i.size,
        qty: i.qty,
        unit: i.unit
      })),
      total: total,
      delivery: delivery,
      address: delivery === "delivery" ? address : null,
      pay: pay,
      name: name,
      phone: phone,
      comment: comment || null,
      lang: lang
    }, "return=representation");
    if (!r.ok) throw new Error("db");
    orderId = (await r.json())[0].id;
  } catch (e) {
    if (tracked.length) {
      await rpcStock(env, tracked, 1).catch(() => {});
    }
    return json({ error: "Buyurtmani saqlab bo'lmadi, qayta urinib ko'ring" }, 503);
  }

  // 5) Adminga yuborish
  const uname = user.username ? ` (@${h(user.username)})` : "";
  const full = [user.first_name, user.last_name].filter(Boolean).join(" ") || "Mijoz";

  const text =
    `🛍 <b>Yangi buyurtma №${orderId}</b>\n\n` +
    `👤 ${h(name)}${uname}\n` +
    `📞 ${h(phone)}\n` +
    `💬 <a href="tg://user?id=${Number(user.id)}">${h(full)}</a> bilan Telegram'da yozish\n\n` +
    `🚚 ${delivery === "delivery" ? "Yetkazib berish" : "Olib ketish"}\n` +
    (delivery === "delivery" ? `📍 ${h(address)}\n` : "") +
    `💳 ${pay === "card" ? "Karta" : "Naqd pul"}\n` +
    (comment ? `📝 ${h(comment)}\n` : "") +
    `\n` +
    items.map((i, k) => {
      const opts = [i.version, i.color, i.size && `razmer ${i.size}`].filter(Boolean).map(h).join(", ");
      const bulk = i.pct ? ` (ulgurji −${i.pct}%)` : "";
      return `${k + 1}) ${h(i.name)}${opts ? " — " + opts : ""} × ${i.qty} = ${money(i.unit * i.qty)}${bulk}`;
    }).join("\n") +
    `\n\n<b>Jami: ${money(total)}</b>`;

  const sent = await tg(env, "sendMessage", {
    chat_id: env.ADMIN_ID,
    text: text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: adminKeyboard(orderId, "new")
  });

  if (!sent.ok) {
    // Admin xabari ketmadi: buyurtma bekor qilinadi, qoldiq atomik qaytadi
    await sb(env, "rpc/set_order_status", "POST", { p_id: orderId, p_status: "cancelled" }).catch(() => {});
    return json({ error: "Telegram'ga ulanib bo'lmadi" }, 502);
  }

  // Mijozga tasdiq (u botni ishga tushirmagan bo'lsa jim o'tadi)
  await tg(env, "sendMessage", {
    chat_id: Number(user.id),
    text: NOTIFY[lang](orderId, STATUS.new[lang])
  });

  return json({ ok: true, id: orderId, total });
}
