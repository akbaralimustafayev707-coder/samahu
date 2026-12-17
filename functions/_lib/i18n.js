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

// /api/order xato xabarlari (mijoz tilida). {x} joylari err() da to'ldiriladi.
export const ERR = {
  authFail: {
    uz: "Mini App'ni Telegram ichida qayta oching",
    ru: "Откройте Mini App заново внутри Telegram",
    en: "Please reopen the Mini App inside Telegram"
  },
  notConfigured: { uz: "Server sozlanmagan", ru: "Сервер не настроен", en: "Server is not configured" },
  badRequest: { uz: "Noto'g'ri so'rov", ru: "Некорректный запрос", en: "Invalid request" },
  noName: { uz: "Ism kiritilmagan", ru: "Имя не указано", en: "Name is missing" },
  badPhone: { uz: "Telefon raqam noto'g'ri", ru: "Неверный номер телефона", en: "Invalid phone number" },
  noAddress: { uz: "Manzil kiritilmagan", ru: "Адрес не указан", en: "Address is missing" },
  emptyCart: { uz: "Korzinka bo'sh", ru: "Корзина пуста", en: "The cart is empty" },
  tooManyLines: { uz: "Juda ko'p qator", ru: "Слишком много позиций", en: "Too many items" },
  badItem: { uz: "Tovar ma'lumoti noto'g'ri", ru: "Некорректные данные товара", en: "Invalid item data" },
  badQty: {
    uz: "Miqdor 1 dan 999 gacha bo'lishi kerak",
    ru: "Количество должно быть от 1 до 999",
    en: "Quantity must be between 1 and 999"
  },
  lineMax: { uz: "Bitta qatorda ko'pi bilan 999 ta", ru: "В одной позиции не более 999 шт.", en: "At most 999 per line" },
  priceCheckFail: {
    uz: "Narxlarni tekshirib bo'lmadi, qayta urinib ko'ring",
    ru: "Не удалось проверить цены, попробуйте ещё раз",
    en: "Couldn't verify prices, please try again"
  },
  productGone: {
    uz: "Ba'zi tovarlar sotuvdan olingan. Savatni yangilang",
    ru: "Некоторые товары сняты с продажи. Обновите корзину",
    en: "Some items are no longer on sale. Please refresh your cart"
  },
  variantGone: {
    uz: "«{x}» varianti endi mavjud emas. Savatni yangilang",
    ru: "Вариант товара «{x}» больше недоступен. Обновите корзину",
    en: "The variant of “{x}” is no longer available. Please refresh your cart"
  },
  pickVariant: {
    uz: "«{x}» yangilangan: versiya va rangni qayta tanlang",
    ru: "«{x}» обновлён: выберите версию и цвет заново",
    en: "“{x}” was updated: please choose the version and colour again"
  },
  sizeGone: {
    uz: "«{x}»: razmer topilmadi. Savatni yangilang",
    ru: "«{x}»: размер не найден. Обновите корзину",
    en: "“{x}”: size not found. Please refresh your cart"
  },
  soldOut: { uz: "«{x}» tugagan", ru: "«{x}» закончился", en: "“{x}” is sold out" },
  onlyLeft: {
    uz: "«{x}»: faqat {n} ta qoldi",
    ru: "«{x}»: осталось только {n} шт.",
    en: "“{x}”: only {n} left"
  },
  stockShort: {
    uz: "Ba'zi tovarlar qoldig'i yetmaydi. Savatni yangilang",
    ru: "Некоторых товаров не хватает на складе. Обновите корзину",
    en: "Some items are out of stock. Please refresh your cart"
  },
  variantsGone: {
    uz: "Ba'zi variantlar endi mavjud emas. Savatni yangilang",
    ru: "Некоторые варианты больше недоступны. Обновите корзину",
    en: "Some variants are no longer available. Please refresh your cart"
  },
  stockCheckFail: {
    uz: "Qoldiqni tekshirib bo'lmadi, qayta urinib ko'ring",
    ru: "Не удалось проверить остаток, попробуйте ещё раз",
    en: "Couldn't verify stock, please try again"
  },
  saveFail: {
    uz: "Buyurtmani saqlab bo'lmadi, qayta urinib ko'ring",
    ru: "Не удалось сохранить заказ, попробуйте ещё раз",
    en: "Couldn't save the order, please try again"
  },
  tgFail: { uz: "Telegram'ga ulanib bo'lmadi", ru: "Не удалось связаться с Telegram", en: "Couldn't reach Telegram" },
  promoBad: {
    uz: "Promokod noto'g'ri yoki muddati tugagan",
    ru: "Промокод неверный или срок его действия истёк",
    en: "The promo code is invalid or has expired"
  },
  noOrder: { uz: "Buyurtma topilmadi", ru: "Заказ не найден", en: "Order not found" },
  cancelPaid: {
    uz: "Buyurtma to'langan. Bekor qilish uchun menejer bilan bog'laning",
    ru: "Заказ оплачен. Для отмены свяжитесь с менеджером",
    en: "The order is paid. Please contact the manager to cancel it"
  },
  cancelLocked: {
    uz: "Buyurtma yo'lga chiqqan, bekor qilib bo'lmaydi. Menejer bilan bog'laning",
    ru: "Заказ уже в пути, отменить нельзя. Свяжитесь с менеджером",
    en: "The order is already on its way and can't be cancelled. Please contact the manager"
  },
  bonusShort: {
    uz: "Bonus balansi o'zgargan. Qayta urinib ko'ring",
    ru: "Баланс бонусов изменился. Попробуйте ещё раз",
    en: "Your bonus balance has changed. Please try again"
  }
};

export const PAID_MSG = {
  uz: id => `💳 To'lov qabul qilindi. Buyurtma №${id}`,
  ru: id => `💳 Оплата получена. Заказ №${id}`,
  en: id => `💳 Payment received. Order #${id}`
};

// Bonus haqida mijozga xabarlar
export const BONUS_MSG = {
  cashback: {
    uz: n => `🎁 Keshbek: +${n} so'm bonus hisobingizga tushdi`,
    ru: n => `🎁 Кэшбэк: +${n} сум на ваш бонусный счёт`,
    en: n => `🎁 Cashback: +${n} UZS added to your bonus balance`
  },
  referral: {
    uz: n => `🎉 Do'stingiz birinchi buyurtmasini oldi: +${n} so'm bonus`,
    ru: n => `🎉 Ваш друг получил первый заказ: +${n} сум бонусов`,
    en: n => `🎉 Your friend received their first order: +${n} UZS bonus`
  }
};

export const err = (lang, key, params) => {
  const row = ERR[key] || ERR.badRequest;
  const text = row[pickLang(lang)] || row.uz;
  const p = params || {};
  return text.replace(/\{(\w+)\}/g, (m, k) => (k in p ? String(p[k]) : m));
};
