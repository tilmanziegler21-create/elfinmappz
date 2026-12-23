function isDisposableCategory(category) {
  const value = String(category || "").trim().toLowerCase();
  return value === "electronics" || value === "device" || value === "devices";
}

export const SALE_LIQUID_UNIT = 18;
export const SALE_CHASER_UNIT = 16;
export const SALE_CHASER_TRIO = 45;
export const SALE_SET_PRICES = { 2: 40, 3: 45, 4: 54 };

let saleOn = false;

export function setSaleActive(on) {
  saleOn = Boolean(on);
}

export function saleActive() {
  return saleOn;
}

export function saleState(raw, now = Date.now()) {
  const sale = raw && typeof raw === "object" ? raw : {};
  const starts = sale.startsAt ? Date.parse(sale.startsAt) : 0;
  const ends = sale.endsAt ? Date.parse(sale.endsAt) : 0;
  const active = Boolean(sale.enabled) && (!starts || starts <= now) && (!ends || ends > now);
  return {
    enabled: Boolean(sale.enabled),
    startsAt: String(sale.startsAt || ""),
    endsAt: String(sale.endsAt || ""),
    active,
  };
}

export function isChaserPuffy(brand) {
  return /^(CHASER|PUFFY)(?:[\s-]|$)/i.test(String(brand || "").trim());
}

export function saleCategory(category) {
  return String(category || "").trim().toLowerCase();
}

export function isSaleLiquid(item) {
  return saleCategory(item?.category) === "liquids";
}

export function isLiquids1(item) {
  return saleCategory(item?.category) === "liquids1";
}

export function saleGiftGroup(item) {
  if (!item || item.setOffer || item.category === "sets") return null;
  if (isSaleLiquid(item)) return "liquids";
  if (isDisposableCategory(String(item.category || ""))) return "disposables";
  return null;
}

export function saleSetPrice(offer) {
  if (!offer) return 0;
  if (!saleOn) return Number(offer.price) || 0;
  return SALE_SET_PRICES[offer.id] ?? (Number(offer.price) || 0);
}

export function saleUnitPrice(item) {
  if (item?.gift) return 0;
  if (item?.setOffer || item?.category === "sets") {
    const id = String(item.setOffer || "").replace(/^SET-/, "");
    return SALE_SET_PRICES[id] ?? (Number(item.price) || 0);
  }
  if (isLiquids1(item)) return SALE_CHASER_UNIT;
  if (isSaleLiquid(item)) return SALE_LIQUID_UNIT;
  return Number(item.price) || 0;
}

export function chaserTrioDiscount(quantity) {
  return Math.floor(Math.max(0, Number(quantity) || 0) / 3) * (SALE_CHASER_UNIT * 3 - SALE_CHASER_TRIO);
}

export function validateSaleGifts(items) {
  const rows = Array.isArray(items) ? items : [];
  for (const group of ["liquids", "disposables"]) {
    const paid = rows.filter((item) => !item.gift && saleGiftGroup(item) === group);
    const gifts = rows.filter((item) => item.gift && saleGiftGroup(item) === group);
    const paidQty = paid.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    const giftQty = gifts.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    if (giftQty > Math.floor(paidQty / 2)) return { ok: false, error: "GIFT_NOT_UNLOCKED" };
    const cheapest = paid.reduce((min, item) => Math.min(min, saleUnitPrice(item)), Infinity);
    if (giftQty && gifts.some((item) => Number(item.price) > cheapest)) return { ok: false, error: "GIFT_TOO_EXPENSIVE" };
  }
  if (rows.some((item) => item.gift && !saleGiftGroup(item))) return { ok: false, error: "GIFT_NOT_ALLOWED" };
  return { ok: true };
}

export function giftsAllowed(paidQty) {
  return Math.floor(Math.max(0, Number(paidQty) || 0) / 2);
}
