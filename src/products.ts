import { liquidGroup, matchingSet, shelfPrices, tierUnitAt, unitCents } from "../shopRules.js";
import { chaserTrioDiscount, isChaserPuffy, saleActive, saleGiftGroup, saleUnitPrice } from "../saleRules.js";
import { migrateLegacyBundle, physicalCart, readBundleKey } from "./setBundle";

export type Availability = "in" | "low" | "out";

export type Variant = {
  id: string;
  label: string;
  price: number;
  oldPrice?: number;
  availability: Availability;
  stock: number;
};

export type Product = {
  id: string;
  name: string;
  flavor: string;
  brand?: string;
  productLine?: string;
  category: string;
  price: number;
  oldPrice?: number;
  availability: Availability;
  featured: boolean;
  preview?: boolean;
  description: string;
  variants: Variant[];
  catalogImage?: string;
  heroImage?: string;
};

export function euro(value: number, locale = "de-DE") {
  return new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" }).format(value);
}

export const availabilityLabel: Record<Availability, string> = {
  in: "В наличии",
  low: "Мало",
  out: "Нет",
};

let stockCounts = false;

export function setStockCounts(on: boolean) {
  stockCounts = on;
}

export function stockLine(t: (key: string) => string, availability: string, count: number) {
  if (availability === "out" || count <= 0) return t("stock.out");
  return stockCounts ? `${t(`stock.${availability}`)} · ${count}` : t(`stock.${availability}`);
}

let sheetCatalog: Product[] = [];
let shelfOn = false;

export function setSheetCatalog(items: Product[]) {
  sheetCatalog = items;
}

export function setShelfPrices(on: boolean) {
  shelfOn = on;
}

export function tierUnit(category: string, quantity: number, brand?: string) {
  const bucket = liquidGroup(category, brand);
  if (!shelfOn || !bucket || quantity <= 0) return null;
  return tierUnitAt(shelfPrices[bucket], quantity);
}

export function lineUnit(category: string, rowPrice: number, quantity: number, brand?: string) {
  return unitCents(rowPrice, tierUnit(category, quantity, brand)) / 100;
}

export function shownUnit(category: string, rowPrice: number, quantity: number, brand?: string) {
  if (saleActive()) return saleUnitPrice({ category, brand, price: rowPrice });
  return lineUnit(category, rowPrice, quantity, brand);
}

export function needsLiquidQuote(_category?: string, _qty?: number, _brand?: string) {
  return false;
}

export type QuantityStep = {
  qty: number;
  total: number;
  full: number;
  save: number;
  percent: number;
  talk: boolean;
};

export function quantityOffer(category: string, rowPrice?: number, brand?: string) {
  const bucket = liquidGroup(category, brand);
  if (!shelfOn || !bucket) return null;
  const base = rowPrice == null ? shelfPrices[bucket][1] : lineUnit(bucket, rowPrice, 1);
  const marks = Object.keys(shelfPrices[bucket]).map(Number);
  const steps: QuantityStep[] = marks.map((qty) => {
    const unit = lineUnit(bucket, base, qty);
    const total = unit * qty;
    const full = base * qty;
    const save = Math.max(0, full - total);
    return { qty, total, full, save, percent: save > 0 ? Math.round((save / full) * 100) : 0, talk: false };
  });
  return { base, steps };
}

export function findProduct(id: string) {
  return sheetCatalog.find((item) => item.id === id) ?? null;
}

export function catalogVariants() {
  return sheetCatalog.flatMap((product) => product.variants.map((variant) => ({ product, variant })));
}

export function defaultVariant(product: Product) {
  return product.variants.find((item) => item.availability !== "out" && item.stock > 0) ?? null;
}

export function lineKey(productId: string, variantId: string) {
  return `${productId}:${variantId}`;
}

export function unitsFor(cart: Record<string, number>, productId: string) {
  const prefix = `${productId}:`;
  return Object.entries(cart).reduce((sum, [key, qty]) => (key.startsWith(prefix) ? sum + qty : sum), 0);
}

export const CART_KEY = "elfin-cart";

export function giftKey(productId: string, variantId: string) {
  return `gift:${productId}:${variantId}`;
}

export function resolveCartKey(key: string) {
  const gift = key.startsWith("gift:");
  const parts = (gift ? key.slice(5) : key).split(":");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const product = findProduct(parts[0]);
  const variant = product?.variants.find((item) => item.id === parts[1]) ?? null;
  if (!product || !variant) return null;
  return { product, variant, gift };
}

export function clampLineQty(key: string, qty: number, cart: Record<string, number> = {}) {
  const line = resolveCartKey(key);
  if (!line || line.variant.availability === "out" || line.variant.stock <= 0) return null;
  if (!Number.isFinite(qty) || qty < 1) return null;
  const stockKey = key.startsWith("gift:") ? key.slice(5) : key;
  const room = line.variant.stock - ((physicalCart(cart)[stockKey] ?? 0) - (cart[key] ?? 0));
  return room > 0 ? Math.min(room, Math.floor(qty)) : null;
}

export function cartEntries(cart: Record<string, number>) {
  return Object.entries(cart).flatMap(([key, qty]) => {
    const line = resolveCartKey(key);
    if (!line || qty < 1) return [];
    return [{ key, qty, ...line, sku: line.product.id, category: line.product.category, gift: Boolean(line.gift), total: line.variant.price * qty }];
  });
}

export function bundleEntry(key: string) {
  const bundle = readBundleKey(key);
  if (!bundle) return null;
  const components = cartEntries(bundle.lines);
  if (components.length !== Object.keys(bundle.lines).length || !matchingSet(bundle.offerId, components.map((part) => ({
    category: part.category, qty: part.qty,
  })))) return null;
  return { ...bundle, components };
}

export function fitsBundle(key: string, cart: Record<string, number>) {
  const bundle = bundleEntry(key);
  if (!bundle) return false;
  const used = physicalCart(cart);
  return bundle.components.every((part) => part.variant.availability !== "out" && part.variant.stock - (used[part.key] ?? 0) >= part.qty);
}

let liveCampaigns: { kind: string; percent?: number; brand?: string; sku?: string }[] = [];

export function setCampaigns(next: typeof liveCampaigns) {
  liveCampaigns = Array.isArray(next) ? next : [];
}

function campaignOff(line: { product: Product; qty: number; unitPrice: number }) {
  let off = 0;
  for (const campaign of liveCampaigns) {
    const brand = String(campaign.brand || "").trim().toLowerCase();
    const sku = String(campaign.sku || "").trim();
    if (sku && line.product.id !== sku) continue;
    if (brand && String(line.product.brand || "").trim().toLowerCase() !== brand) continue;
    if (!brand && !sku) continue;
    if (campaign.kind === "bogo") off += Math.floor(line.qty / 3) * line.unitPrice;
    if (campaign.kind === "percent") off += line.unitPrice * line.qty * Math.min(100, Math.max(0, Number(campaign.percent) || 0)) / 100;
  }
  return off;
}

export function priceCart(cart: Record<string, number>) {
  const entries = cartEntries(cart);
  const sale = saleActive();
  const counts = { liquids: 0, liquids1: 0 };
  for (const line of entries) {
    if (line.gift) continue;
    const bucket = liquidGroup(line.category, line.product.brand);
    if (bucket) counts[bucket] += line.qty;
  }
  let cents = 0;
  let chaserQty = 0;
  const lines = entries.map((line) => {
    const bucket = liquidGroup(line.category, line.product.brand);
    const unitPrice = line.gift ? 0 : sale
      ? saleUnitPrice({ category: line.category, brand: line.product.brand, price: line.variant.price })
      : lineUnit(line.category, line.variant.price, bucket ? counts[bucket] : 0, line.product.brand);
    const off = sale || line.gift ? 0 : campaignOff({ product: line.product, qty: line.qty, unitPrice });
    if (sale && !line.gift && isChaserPuffy(line.product.brand)) chaserQty += line.qty;
    cents += Math.round(unitPrice * 100) * line.qty - Math.round(off * 100);
    return { ...line, bucket, unitPrice, total: (Math.round(unitPrice * 100) * line.qty - Math.round(off * 100)) / 100 };
  });
  const bundles = Object.entries(cart).flatMap(([key, qty]) => {
    const bundle = qty === 1 ? bundleEntry(key) : null;
    return bundle ? [bundle] : [];
  });
  for (const bundle of bundles) cents += unitCents(bundle.price);
  if (sale) {
    let left = Math.round(chaserTrioDiscount(chaserQty) * 100);
    cents -= left;
    for (const line of lines) {
      if (!left || line.gift || !isChaserPuffy(line.product.brand)) continue;
      const cut = Math.min(left, Math.round(line.total * 100));
      line.total = (Math.round(line.total * 100) - cut) / 100;
      left -= cut;
    }
  }
  const paidFull = lines.reduce((sum, line) => sum + (line.gift ? line.variant.price * line.qty : 0), 0);
  const requiresQuote = !sale && counts.liquids >= 5;
  return { lines, bundles, total: cents / 100, requiresQuote, saved: sale ? paidFull : 0 };
}

export function trimSaleGifts(cart: Record<string, number>) {
  if (!saleActive()) {
    return Object.fromEntries(Object.entries(cart).filter(([key]) => !key.startsWith("gift:")));
  }
  const next = { ...cart };
  for (const group of ["liquids", "disposables"] as const) {
    const paid = cartEntries(next).filter((line) => !line.gift && saleGiftGroup({ category: line.category, brand: line.product.brand }) === group);
    const paidQty = paid.reduce((sum, line) => sum + line.qty, 0);
    const cheapest = paid.reduce((min, line) => Math.min(min, saleUnitPrice({ category: line.category, brand: line.product.brand, price: line.variant.price })), Infinity);
    let room = Math.floor(paidQty / 2);
    for (const line of cartEntries(next).filter((item) => item.gift && saleGiftGroup({ category: item.category, brand: item.product.brand }) === group)) {
      if (line.variant.price > cheapest || room <= 0) {
        delete next[line.key];
        continue;
      }
      const keep = Math.min(line.qty, room);
      if (keep < line.qty) next[line.key] = keep;
      room -= keep;
    }
  }
  for (const line of cartEntries(next).filter((item) => item.gift && !saleGiftGroup({ category: item.category, brand: item.product.brand }))) delete next[line.key];
  return next;
}

export function pendingSaleGifts(cart: Record<string, number>) {
  if (!saleActive()) return 0;
  let pending = 0;
  for (const group of ["liquids", "disposables"] as const) {
    const paid = cartEntries(cart).filter((line) => !line.gift && saleGiftGroup({ category: line.category, brand: line.product.brand }) === group).reduce((sum, line) => sum + line.qty, 0);
    const gifts = cartEntries(cart).filter((line) => line.gift && saleGiftGroup({ category: line.category, brand: line.product.brand }) === group).reduce((sum, line) => sum + line.qty, 0);
    pending += Math.max(0, Math.floor(paid / 2) - gifts);
  }
  return pending;
}

export function cartMoney(cart: Record<string, number>) {
  return priceCart(cart).total;
}

export function sanitizeCart(value: unknown): { cart: Record<string, number>; dropped: boolean } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { cart: {}, dropped: true };
  const cart: Record<string, number> = {};
  let dropped = false;
  const entries = Object.entries(value);
  for (const [key, raw] of entries.filter(([key]) => key.startsWith("bundle:"))) {
    if (raw === 1 && fitsBundle(key, cart)) cart[key] = 1;
    else dropped = true;
  }
  for (const [key, raw] of entries.filter(([key]) => !key.startsWith("bundle:"))) {
    const qty = typeof raw === "number" && Number.isFinite(raw) ? Math.floor(raw) : 0;
    const next = clampLineQty(key, qty, cart);
    if (!next || next !== raw) dropped = true;
    if (next) cart[key] = next;
  }
  return { cart, dropped };
}

export function readLooseCart(): Record<string, number> {
  try {
    const raw = localStorage.getItem(CART_KEY);
    if (!raw) return {};
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const cart: Record<string, number> = {};
    for (const [key, rawQty] of Object.entries(value)) {
      const qty = typeof rawQty === "number" && Number.isFinite(rawQty) ? Math.floor(rawQty) : 0;
      const parts = (key.startsWith("gift:") ? key.slice(5) : key).split(":");
      if (key.startsWith("bundle:")) {
        if (qty === 1 && readBundleKey(key)) cart[key] = 1;
        continue;
      }
      if (qty < 1 || parts.length !== 2 || !parts[0] || !parts[1]) continue;
      cart[key] = qty;
    }
    return migrateLegacyBundle(cart);
  } catch {
    return {};
  }
}

export function readStoredCart(): { cart: Record<string, number>; dropped: boolean } {
  try {
    const raw = localStorage.getItem(CART_KEY);
    if (!raw) return { cart: {}, dropped: false };
    return sanitizeCart(readLooseCart());
  } catch {
    return { cart: {}, dropped: true };
  }
}
