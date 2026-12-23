import { liquidGroup, tierUnitAt, unitCents } from "../shopRules.js";
import { campaignDiscount } from "./campaigns.js";
import { chaserTrioDiscount, isChaserPuffy, saleUnitPrice } from "../saleRules.js";
export { shelfPrices } from "../shopRules.js";

function splitRules(liquidPrices) {
  if (!liquidPrices || typeof liquidPrices !== "object" || Array.isArray(liquidPrices)) {
    return { liquids: null, liquids1: null, ambiguous: false };
  }
  const keys = Object.keys(liquidPrices);
  if (keys.length === 0) return { liquids: null, liquids1: null, ambiguous: false };
  if (!keys.every((key) => key === "liquids" || key === "liquids1")) {
    return { liquids: null, liquids1: null, ambiguous: true };
  }
  return {
    liquids: liquidPrices.liquids || null,
    liquids1: liquidPrices.liquids1 || null,
    ambiguous: false,
  };
}

export function liquidTierMap(rules) {
  const liquids = {};
  for (const rule of rules || []) {
    const qty = Number(rule?.qtyFrom);
    const price = Number(rule?.price);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price <= 0) continue;
    liquids[qty] = price;
  }
  return Object.keys(liquids).length ? { liquids } : null;
}

export function calculateOrderPricing(items, liquidPrices) {
  const rules = splitRules(liquidPrices);
  let subtotal = 0;
  let discount = 0;
  const quantities = { liquids: 0, liquids1: 0 };
  for (const item of items) {
    const group = liquidGroup(item.category, item.brand);
    if (group) quantities[group] += Number(item.quantity);
  }
  const tiers = {
    liquids: tierUnitAt(rules.liquids, quantities.liquids),
    liquids1: tierUnitAt(rules.liquids1, quantities.liquids1),
  };
  for (const item of items) {
    const group = liquidGroup(item.category, item.brand);
    const base = unitCents(item.price);
    const charged = unitCents(item.price, group ? tiers[group] : null);
    subtotal += base * Number(item.quantity);
    discount += (base - charged) * Number(item.quantity);
  }
  return {
    subtotal: subtotal / 100,
    discount: discount / 100,
    ambiguous: rules.ambiguous,
    requiresQuote: false,
  };
}

function priceSaleOrder(items, promoCode) {
  if (String(promoCode || "").trim()) return { ok: false, error: "Промокоды на время распродажи отключены" };
  let subtotal = 0;
  let chaserQty = 0;
  for (const item of items) {
    const qty = Number(item.quantity) || 0;
    const unit = saleUnitPrice(item);
    subtotal += unit * qty;
    if (!item.gift && isChaserPuffy(item.brand)) chaserQty += qty;
  }
  const discount = chaserTrioDiscount(chaserQty);
  const total = Math.round((subtotal - discount) * 100) / 100;
  if (!(total > 0)) return { ok: false, error: "INVALID_ORDER" };
  return { ok: true, subtotal: Math.round(subtotal * 100) / 100, discount, total, promo: "", usedDeferred: 0 };
}

export function evaluatePromo(promo, amount, promos) {
  const code = String(promo || "").trim();
  if (!code) return { valid: true, discount: 0, code: "" };
  const found = promos.find((item) => String(item.id) === code);
  if (!found) return { valid: false, discount: 0, message: "Промокод не найден" };
  if (!found.active) return { valid: false, discount: 0, message: "Промокод неактивен" };
  const now = Date.now();
  if ((found.startsAt && Date.parse(found.startsAt) > now) || (found.endsAt && Date.parse(found.endsAt) < now)) {
    return { valid: false, discount: 0, message: "Срок действия промокода истёк" };
  }
  const base = Math.max(0, Number(amount || 0));
  if (base < Number(found.minTotal || 0)) {
    return { valid: false, discount: 0, message: `Минимальная сумма для промокода: ${found.minTotal}` };
  }
  const type = String(found.type || "").toLowerCase();
  let discount = 0;
  if (type === "percent") discount = (base * Number(found.value || 0)) / 100;
  else if (type === "fixed" || type === "amount") discount = Number(found.value || 0);
  else return { valid: false, discount: 0, message: "Неподдерживаемый тип промокода" };
  discount = Math.min(base, Math.round(Math.max(0, discount) * 100) / 100);
  if (discount <= 0) return { valid: false, discount: 0, message: "Промокод не даёт скидку" };
  return { valid: true, discount, code };
}

export function priceOrder(items, liquidPrices, promoCode, user, promos, campaigns = [], saleOn = false) {
  if (saleOn) return priceSaleOrder(items, promoCode);
  const base = calculateOrderPricing(items, liquidPrices);
  if (!Number.isFinite(base.subtotal) || base.subtotal <= 0) return { ok: false, error: "INVALID_ORDER" };
  if (base.ambiguous) return { ok: false, error: "PRICE_RULES_AMBIGUOUS" };
  const liquidCount = items.reduce((sum, item) => sum + (liquidGroup(item.category, item.brand) === "liquids" ? Number(item.quantity) : 0), 0);
  if (liquidCount >= 5) {
    return { ok: true, pricePending: true, subtotal: base.subtotal, discount: 0, total: 0, promo: "", usedDeferred: 0 };
  }
  let discount = base.discount + campaignDiscount(items, campaigns, liquidPrices);
  let amount = Math.max(0, base.subtotal - discount);
  const promo = evaluatePromo(promoCode, amount, promos);
  if (!promo.valid) return { ok: false, error: promo.message || "INVALID_PROMO" };
  discount += promo.discount;
  amount = Math.max(0, amount - promo.discount);
  let usedDeferred = 0;
  const deferred = Number(user?.deferred_discount || 0);
  if (deferred > 0 && amount > 0) {
    usedDeferred = Math.min(amount, Math.round(deferred * 100) / 100);
    discount += usedDeferred;
    amount = Math.max(0, amount - usedDeferred);
  }
  return {
    ok: true,
    subtotal: base.subtotal,
    discount: Math.round(discount * 100) / 100,
    total: Math.round(amount * 100) / 100,
    promo: promo.code || "",
    usedDeferred,
  };
}
