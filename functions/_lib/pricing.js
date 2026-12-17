// Narx hisobi (serverda yagona manba). Klientdagi hisob shunga AYNAN mos bo'lishi shart.

export const round1000 = n => Math.round(n / 1000) * 1000;

export const finalPrice = (price, discount) =>
  round1000(price * (1 - (discount || 0) / 100));

// Tovarning jami miqdoriga (barcha variant/razmerlar yig'indisi) mos eng katta foiz
export function tierPercent(tiers, qty) {
  let best = 0;

  for (const t of Array.isArray(tiers) ? tiers : []) {
    if (qty >= t.min && t.percent > best) {
      best = t.percent;
    }
  }
  return best;
}

// Narx ustuvorligi: razmer narxi > variant narxi > tovar narxi. Chegirma: variant > tovar.
export function unitPrice(product, variant, totalQty, size) {
  const sizePrice = variant && variant.size_prices && typeof variant.size_prices[size] === "number"
    ? variant.size_prices[size]
    : null;
  const own = variant && variant.price != null ? variant.price : product.price;
  const price = sizePrice !== null ? sizePrice : own;
  const discount = variant && variant.discount != null ? variant.discount : product.discount;
  const base = finalPrice(price, discount);
  const pct = tierPercent(product.bulk_tiers, totalQty);

  return { base, pct, unit: pct ? finalPrice(base, pct) : base };
}

// Promokod chegirmasi: jami summadan foiz, 1000 so'mgacha PASTGA yaxlitlanadi (mijozga foydali emas, lekin aniq).
// Klientdagi hisob shunga AYNAN mos bo'lishi shart.
export const promoDiscount = (subtotal, percent) =>
  Math.floor((subtotal * percent) / 100 / 1000) * 1000;

// Bonus bilan to'lash mumkin bo'lgan eng ko'p summa: balans va buyurtmaning maxPercent foizi (1000 ga pastga)
export const maxBonusSpend = (payable, balance, maxPercent) =>
  Math.max(0, Math.min(balance, Math.floor((payable * maxPercent) / 100 / 1000) * 1000));

// Set (look) chegirmasi: faqat TO'LIQ set olinsa. items: [{id, look, unit}], looks: [{id, discount, items:[{pid}], is_active}].
// Set tegi bor qatorlar narxi finalPrice(unit, discount) ga tushadi; to'liq bo'lmasa narx o'zgarmaydi.
export function applyLooks(items, looks) {
  for (const L of looks) {
    if (!L || L.is_active === false || !Array.isArray(L.items) || !L.items.length) continue;

    const pids = L.items.map(x => x.pid);
    const tagged = items.filter(i => i.look === L.id && pids.includes(i.id));
    if (!pids.every(pid => tagged.some(i => i.id === pid))) continue;

    for (const i of tagged) {
      i.unit = finalPrice(i.unit, L.discount);
      i.lookPct = L.discount;
    }
  }
  return items;
}
