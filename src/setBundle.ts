import { setOffers } from "../shopRules.js";
import { saleSetPrice } from "../saleRules.js";

const PREFIX = "bundle:";
const LEGACY_KEY = "elfin-set-bundle";

export function bundleKey(offerId: string, lines: Record<string, number>) {
  return `${PREFIX}${crypto.randomUUID()}:${encodeURIComponent(JSON.stringify([offerId, lines]))}`;
}

export function readBundleKey(key: string) {
  if (!key.startsWith(PREFIX)) return null;
  try {
    const [offerId, raw]: [string, Record<string, number>] = JSON.parse(decodeURIComponent(key.split(":")[2] ?? ""));
    const offer = setOffers.find((item) => item.id === offerId);
    if (!offer || !raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const entries = Object.entries(raw);
    if (entries.length < 1 || entries.length > 10 || entries.some(([part, qty]) => !part.includes(":") || part.startsWith(PREFIX) || !Number.isSafeInteger(qty) || qty < 1 || qty > 10)) return null;
    return { key, offerId, price: saleSetPrice(offer), lines: Object.fromEntries(entries) };
  } catch {
    return null;
  }
}

export function physicalCart(cart: Record<string, number>) {
  const quantities: Record<string, number> = {};
  for (const [key, qty] of Object.entries(cart)) {
    if (key.startsWith(PREFIX)) {
      const bundle = readBundleKey(key);
      if (bundle && qty === 1) {
        for (const [part, count] of Object.entries(bundle.lines)) quantities[part] = (quantities[part] ?? 0) + count;
      }
    } else {
      const stockKey = key.startsWith("gift:") ? key.slice(5) : key;
      quantities[stockKey] = (quantities[stockKey] ?? 0) + qty;
    }
  }
  return quantities;
}

export function migrateLegacyBundle(cart: Record<string, number>) {
  try {
    const old = JSON.parse(sessionStorage.getItem(LEGACY_KEY) || "null");
    if (!old || Object.keys(cart).some((key) => key.startsWith(PREFIX))) return cart;
    const key = bundleKey(old.offerId, old.lines);
    const bundle = readBundleKey(key);
    if (!bundle || !Object.entries(bundle.lines).every(([part, qty]) => cart[part] >= qty)) return cart;
    const next = { ...cart };
    for (const [part, qty] of Object.entries(bundle.lines)) {
      next[part] -= qty;
      if (!next[part]) delete next[part];
    }
    return { ...next, [key]: 1 };
  } catch {
    return cart;
  }
}

export function clearLegacyBundle() {
  try { sessionStorage.removeItem(LEGACY_KEY); } catch { /* private mode */ }
}
