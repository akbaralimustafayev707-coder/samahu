// Admin statistikasi: buyurtmalar ro'yxatidan hisoblanadi (toza funksiya, sinash oson).
// Kun chegarasi Toshkent vaqti (UTC+5) bo'yicha.

const TZ = 5 * 3600 * 1000;
const DAY = 24 * 3600 * 1000;

export const dayStart = nowMs => Math.floor((nowMs + TZ) / DAY) * DAY - TZ;

export const sinceIso = nowMs => new Date(dayStart(nowMs) - 29 * DAY).toISOString();

const ymd = ms => new Date(ms + TZ).toISOString().slice(5, 10);

export function buildStats(rows, nowMs) {
  const today0 = dayStart(nowMs);
  const week0 = today0 - 6 * DAY;
  const month0 = today0 - 29 * DAY;

  const empty = () => ({ orders: 0, sum: 0, delivered: 0, deliveredSum: 0 });
  const periods = { today: empty(), week: empty(), month: empty() };
  const byStatus = { new: 0, preparing: 0, shipping: 0, delivered: 0, cancelled: 0 };
  const users = new Set();
  const top = new Map();
  const days = [];
  const bonus = { spent: 0, cashback: 0, referral: 0, promoDiscount: 0 };

  for (let i = 6; i >= 0; i--) {
    days.push({ day: ymd(today0 - i * DAY), sum: 0, start: today0 - i * DAY });
  }

  for (const o of Array.isArray(rows) ? rows : []) {
    const t = new Date(o.created_at).getTime();
    if (!(t >= month0) || t > nowMs + DAY) continue;

    if (byStatus[o.status] !== undefined) byStatus[o.status] += 1;
    if (o.status === "cancelled") continue;

    const total = Number(o.total) || 0;
    users.add(o.tg_user_id);
    bonus.spent += Number(o.bonus_used) || 0;
    bonus.cashback += Number(o.cashback) || 0;
    bonus.referral += Number(o.ref_reward) || 0;
    bonus.promoDiscount += Number(o.discount) || 0;

    const put = p => {
      p.orders += 1;
      p.sum += total;
      if (o.status === "delivered") {
        p.delivered += 1;
        p.deliveredSum += total;
      }
    };
    put(periods.month);
    if (t >= week0) put(periods.week);
    if (t >= today0) put(periods.today);

    for (const d of days) {
      if (t >= d.start && t < d.start + DAY) d.sum += total;
    }

    for (const i of Array.isArray(o.items) ? o.items : []) {
      const key = String(i.name || "?");
      const row = top.get(key) || { name: key, qty: 0, sum: 0 };
      row.qty += Number(i.qty) || 0;
      row.sum += (Number(i.unit) || 0) * (Number(i.qty) || 0);
      top.set(key, row);
    }
  }

  return {
    periods,
    byStatus,
    customers: users.size,
    days: days.map(d => ({ day: d.day, sum: d.sum })),
    top: [...top.values()].sort((a, b) => b.qty - a.qty || b.sum - a.sum).slice(0, 5),
    bonus
  };
}
