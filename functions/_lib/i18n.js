// Server xabarlari uchun uch til: uz / ru / en

export const LANGS = ["uz", "ru", "en"];

export const pickLang = v => (LANGS.includes(v) ? v : "uz");

export const STATUS = {
  new: { uz: "Qabul qilindi", ru: "Принят", en: "Received" },
  preparing: { uz: "Tayyorlanmoqda", ru: "Готовится", en: "Preparing" },
  shipping: { uz: "Yo'lda", ru: "В пути", en: "On the way" },
  delivered: { uz: "Yetkazildi", ru: "Доставлен", en: "Delivered" },
  cancelled: { uz: "Bekor qilindi", ru: "Отменён", en: "Cancelled" }
};

export const NOTIFY = {
  uz: (id, status) => `🛍 SAMAHU\nBuyurtma №${id}: ${status}`,
  ru: (id, status) => `🛍 SAMAHU\nЗаказ №${id}: ${status}`,
  en: (id, status) => `🛍 SAMAHU\nOrder #${id}: ${status}`
};
