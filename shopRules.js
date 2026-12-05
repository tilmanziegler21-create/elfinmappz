// Customer price list supplied on 2026-11-21. Sheets supplies stock and SKU prices,
// not the storefront quantity promotions.
export const shelfPrices = {
  liquids: { 1: 18, 2: 16, 3: 14 },
  liquids1: { 1: 20, 2: 18, 3: 17, 5: 15 },
};

export const manualLiquidQuantity = 5;

export const setOffers = [
  { id: "1", liquids: 1, cartridges: 2, pod: false, pods: 0, price: 25, oldPrice: 30 },
  { id: "2", liquids: 2, cartridges: 4, pod: false, pods: 0, price: 45, oldPrice: 56 },
  { id: "3", liquids: 2, cartridges: 0, pod: true, pods: 1, price: 50, oldPrice: 62 },
  { id: "4", liquids: 2, cartridges: 2, pod: true, pods: 1, price: 60, oldPrice: 76 },
  { id: "5", liquids: 4, cartridges: 0, pod: true, pods: 1, price: 70, oldPrice: 94 },
  { id: "6", liquids: 4, cartridges: 4, pod: true, pods: 1, price: 90, oldPrice: 118 },
  { id: "7", liquids: 4, cartridges: 0, pod: true, pods: 2, price: 90, oldPrice: 124 },
];

export function liquidGroup(category, brand) {
  const value = String(category || "").trim().toLowerCase();
  if (value !== "liquids" && value !== "liquids1") return null;
  const label = String(brand || "").trim().toUpperCase();
  if (/^(CHASER|PUFFY)(?:[\s-]|$)/.test(label)) return "liquids1";
  if (/^(HQD|ELFLIQ|ELFLIC|VOZOL)(?:[\s-]|$)/.test(label)) return "liquids";
  // Keep the SKU's existing price group when the brand alone does not determine it.
  return value;
}

export function tierUnitAt(table, quantity) {
  if (!table || quantity <= 0) return null;
  const tiers = Object.entries(table)
    .map(([qty, price]) => [Number(qty), Number(price)])
    .filter(([qty, price]) => Number.isSafeInteger(qty) && qty > 0 && Number.isFinite(price) && price > 0)
    .sort(([a], [b]) => a - b);
  let unit = null;
  for (const [qty, price] of tiers) {
    if (qty > quantity) break;
    unit = price;
  }
  return unit;
}

export function unitCents(rowPrice, tier) {
  const price = tier == null ? Number(rowPrice) : Math.min(Number(rowPrice), tier);
  return Math.round(price * 100);
}

export function setPartKind(category) {
  const value = String(category || "").trim().toLowerCase();
  if (value === "pod" || value === "pods") return "pods";
  if (value === "liquids") return "liquids";
  if (value === "cartridge") return "cartridges";
  return null;
}

export function matchingSet(offerId, parts) {
  const offer = setOffers.find((item) => item.id === offerId);
  if (!offer || !parts.length) return null;
  const counts = { pods: 0, cartridges: 0, liquids: 0 };
  for (const part of parts) {
    const kind = setPartKind(part.category);
    if (!kind || !Number.isSafeInteger(part.qty) || part.qty < 1) return null;
    counts[kind] += part.qty;
  }
  return counts.pods === offer.pods && counts.cartridges === offer.cartridges && counts.liquids === offer.liquids ? offer : null;
}
