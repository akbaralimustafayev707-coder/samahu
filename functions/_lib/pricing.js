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
