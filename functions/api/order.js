// POST /api/order  (JSON, header: X-Telegram-Init-Data)
// Buyurtmani qabul qiladi: narx va qoldiqni bazadan QAYTA hisoblaydi, qoldiqni atomik ayiradi,
// so'ng adminga bot orqali yuboradi. Mijoz yuborgan narx/nom e'tiborga olinmaydi.
import { getInit, json } from "../_lib/auth.js";
import { sb } from "../_lib/sb.js";
import { unitPrice, promoDiscount, maxBonusSpend, applyLooks } from "../_lib/pricing.js";
import { getSettings, getAccount, ensureAccount, cleanCode, rpc } from "../_lib/bonus.js";
import { tg, adminKeyboard } from "../_lib/tg.js";
import { STATUS, NOTIFY, pickLang, err } from "../_lib/i18n.js";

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
function parseLines(raw, lang) {
  const list = Array.isArray(raw) ? raw : [];
  if (!list.length) return { error: err(lang, "emptyCart") };
  if (list.length > MAX_LINES) return { error: err(lang, "tooManyLines") };

  const merged = new Map();

  for (const i of list) {
    const id = str(i && i.id, 40);
    const variantId = str(i && i.variantId, 40).toLowerCase();
    const size = str(i && i.size, 8);
    const look = str(i && i.look, 40);
    const qty = Number(i && i.qty);

    if (!ID.test(id) || (variantId && !UUID.test(variantId)) || (look && !ID.test(look))) return { error: err(lang, "badItem") };
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return { error: err(lang, "badQty") };

    const key = [id, variantId, size, look].join("|");
    const old = merged.get(key);
    const sum = (old ? old.qty : 0) + qty;
    if (sum > MAX_QTY) return { error: err(lang, "lineMax") };

    merged.set(key, { id, variantId, size, look, qty: sum });
  }
  return { lines: [...merged.values()] };
}

const rpcStock = (env, lines, sign) =>
  sb(env, "rpc/adjust_stock", "POST", {
    p_sign: sign,
    p_lines: lines.map(l => ({ variant_id: l.variantId, size: l.size, qty: l.qty }))
  });

export async function onRequestPost({ request, env }) {
  // Xabarlar tili: tanadagi lang (noto'g'ri bo'lsa uz). Tana o'qilguncha uz.
  let lang = "uz";
  const init = await getInit(request, env);
  if (!init) return json({ error: err(lang, "authFail") }, 401);
  const user = init.user;
  if (!env.BOT_TOKEN || !env.ADMIN_ID) return json({ error: err(lang, "notConfigured") }, 500);
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return json({ error: err(lang, "notConfigured") }, 500);

  let b;
  try {
    b = await request.json();
  } catch (e) {
    return json({ error: err(lang, "badRequest") }, 400);
  }
  if (!b || typeof b !== "object") return json({ error: err(lang, "badRequest") }, 400);
  lang = pickLang(b.lang);

  const name = str(b.name, 60);
  const phone = str(b.phone, 20);
  const delivery = b.delivery === "pickup" ? "pickup" : "delivery";
  const address = str(b.address, 200);
  const pay = b.pay === "card" ? "card" : "cash";
  const comment = str(b.comment, 300);

  if (name.length < 2) return json({ error: err(lang, "noName") }, 400);
  if (!PHONE.test(phone)) return json({ error: err(lang, "badPhone") }, 400);
  if (delivery === "delivery" && address.length < 5) return json({ error: err(lang, "noAddress") }, 400);

  const parsed = parseLines(b.items, lang);
  if (parsed.error) return json({ error: parsed.error }, 400);
  const lines = parsed.lines;

  // 1) Bazadan tovar va faol variantlarni olish
  let products;
  let variants;
  let looks = [];
  try {
    const ids = [...new Set(lines.map(l => l.id))].join(",");
    const lookIds = [...new Set(lines.map(l => l.look).filter(Boolean))].join(",");
    const [pr, vr, lr] = await Promise.all([
      sb(env, `products?select=id,name,price,discount,sizes,bulk_tiers&id=in.(${ids})`),
      sb(env, `product_variants?select=*&product_id=in.(${ids})&is_active=eq.true`),
      lookIds ? sb(env, `looks?select=id,discount,items,is_active&id=in.(${lookIds})`) : null
    ]);
    if (!pr.ok || !vr.ok || (lr && !lr.ok)) throw new Error("db");
    products = new Map((await pr.json()).map(x => [x.id, x]));
    variants = await vr.json();
    looks = lr ? await lr.json() : [];
  } catch (e) {
    return json({ error: err(lang, "priceCheckFail") }, 503);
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
    if (!p) return conflict(err(lang, "productGone"));

    let v = null;
    if (l.variantId) {
      v = variantMap.get(l.variantId);
      if (!v || v.product_id !== p.id) {
        return conflict(err(lang, "variantGone", { x: p.name }));
      }
    } else if (hasVariants.has(p.id)) {
      return conflict(err(lang, "pickVariant", { x: p.name }));
    }

    const sizes = Array.isArray(p.sizes) ? p.sizes : [];
    if (sizes.length ? !sizes.includes(l.size) : l.size !== "") {
      return conflict(err(lang, "sizeGone", { x: p.name }));
    }

    const label = v ? `${p.name} (${[v.version, v.color_name].filter(Boolean).join(", ")}, ${l.size})` : p.name;
    const left = v && v.stock && typeof v.stock[l.size] === "number" ? v.stock[l.size] : null;

    if (left !== null && left < l.qty) {
      return conflict(left <= 0 ? err(lang, "soldOut", { x: label }) : err(lang, "onlyLeft", { x: label, n: left }));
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
      pct: price.pct,
      look: l.look || null
    });
  }

  // To'liq set olingan bo'lsa set chegirmasi (klientdagi hisob bilan bir xil)
  applyLooks(items, looks);

  const subtotal = items.reduce((s, i) => s + i.unit * i.qty, 0);

  // 3) Qoldiqni atomik ayirish. Buyurtma qabul qilinganda ayiriladi (rezerv): shunda
  //    ikki mijoz oxirgi donani bir vaqtda ololmaydi. Funksiya qatorni qulflaydi.
  const tracked = items.filter(i => i.variantId);
  if (tracked.length) {
    try {
      const r = await rpcStock(env, tracked, -1);
      if (!r.ok) {
        const t = await r.text().catch(() => "");
        if (t.includes("STOCK:")) return conflict(err(lang, "stockShort"));
        if (t.includes("VARIANT_GONE")) return conflict(err(lang, "variantsGone"));
        return json({ error: err(lang, "stockCheckFail") }, 503);
      }
    } catch (e) {
      return json({ error: err(lang, "stockCheckFail") }, 503);
    }
  }

  // 3b) Promokod va bonus. Qaysi biri yiqilsa, avval olingani qaytariladi.
  let promoCode = null;
  let discount = 0;
  let bonusUsed = 0;

  const undo = async () => {
    if (tracked.length) await rpcStock(env, tracked, 1).catch(() => {});
    if (promoCode) await rpc(env, "release_promo", { p_code: promoCode }).catch(() => {});
    if (bonusUsed) await rpc(env, "refund_bonus", { p_user: Number(user.id), p_amount: bonusUsed }).catch(() => {});
  };

  if (b.promo) {
    const code = cleanCode(b.promo);
    if (!code) {
      await undo();
      return conflict(err(lang, "promoBad"));
    }
    try {
      const r = await rpc(env, "use_promo", { p_code: code });
      const t = await r.text();
      if (!r.ok) {
        await undo();
        return t.includes("PROMO_BAD") ? conflict(err(lang, "promoBad")) : json({ error: err(lang, "priceCheckFail") }, 503);
      }
      promoCode = code;
      discount = promoDiscount(subtotal, Number(JSON.parse(t)));
    } catch (e) {
      await undo();
      return json({ error: err(lang, "priceCheckFail") }, 503);
    }
  }

  if (b.useBonus === true) {
    try {
      const [acc, settings] = await Promise.all([getAccount(env, user.id), getSettings(env)]);
      const spend = maxBonusSpend(subtotal - discount, acc.balance, settings.bonus_max_percent);
      if (spend > 0) {
        const r = await rpc(env, "spend_bonus", { p_user: Number(user.id), p_amount: spend });
        if (!r.ok) {
          await undo();
          return conflict(err(lang, "bonusShort"));
        }
        bonusUsed = spend;
      }
    } catch (e) {
      await undo();
      return json({ error: err(lang, "priceCheckFail") }, 503);
    }
  }

  const total = subtotal - discount - bonusUsed;

  // Taklif orqali kelgan bo'lsa hisobga yozib qo'yamiz (bo'lmasa jim o'tadi)
  if (init.startParam) {
    await ensureAccount(env, user.id, init.startParam).catch(() => {});
  }

  // 4) Buyurtmani bazaga yozish (mijoz o'zinikini /api/orders orqali ko'radi)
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
        unit: i.unit,
        look: i.lookPct ? i.look : null,
        lookPct: i.lookPct || 0
      })),
      total: total,
      discount: discount,
      promo_code: promoCode,
      bonus_used: bonusUsed,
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
    await undo();
    return json({ error: err(lang, "saveFail") }, 503);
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
      const bulk = (i.pct ? ` (ulgurji −${i.pct}%)` : "") + (i.lookPct ? ` (set −${i.lookPct}%)` : "");
      return `${k + 1}) ${h(i.name)}${opts ? " — " + opts : ""} × ${i.qty} = ${money(i.unit * i.qty)}${bulk}`;
    }).join("\n") +
    (promoCode || bonusUsed
      ? `\n\nJami: ${money(subtotal)}` +
        (promoCode ? `\n🏷 Promokod ${h(promoCode)}: −${money(discount)}` : "") +
        (bonusUsed ? `\n🎁 Bonus: −${money(bonusUsed)}` : "") +
        `\n<b>To'lanadi: ${money(total)}</b>`
      : `\n\n<b>Jami: ${money(total)}</b>`);

  const sent = await tg(env, "sendMessage", {
    chat_id: env.ADMIN_ID,
    text: text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: adminKeyboard(orderId, "new", false)
  });

  if (!sent.ok) {
    // Admin xabari ketmadi: buyurtma bekor qilinadi, qoldiq atomik qaytadi
    await sb(env, "rpc/set_order_status", "POST", { p_id: orderId, p_status: "cancelled" }).catch(() => {});
    return json({ error: err(lang, "tgFail") }, 502);
  }

  // Mijozga tasdiq (u botni ishga tushirmagan bo'lsa jim o'tadi)
  await tg(env, "sendMessage", {
    chat_id: Number(user.id),
    text: NOTIFY[lang](orderId, STATUS.new[lang])
  });

  return json({ ok: true, id: orderId, total });
}
