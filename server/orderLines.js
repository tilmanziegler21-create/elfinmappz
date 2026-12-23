import { setPartKind } from "../shopRules.js";
import { setOrderLine } from "./setOffers.js";

export function orderLines(items, legacyOffer, products, free, { fixtureVariants = false, saleOn = false } = {}) {
  const rows = new Map(products.map((row) => [row.sku, row]));
  const claimed = new Map();
  const normalized = [];
  const legacyParts = [];

  function part(item) {
    if (!item || typeof item !== "object") return { status: 400, error: "INVALID_ORDER" };
    const sku = typeof item.productId === "string" ? item.productId.trim() : "";
    const quantity = Number(item.quantity);
    if (!sku || sku.length > 80 || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 500) {
      return { status: 400, error: "INVALID_QUANTITY" };
    }
    const row = rows.get(sku);
    if (!row || row.active === false) return { status: 404, error: "PRODUCT_NOT_FOUND" };
    const price = Number(row.price);
    if (!(Number.isFinite(price) && price > 0)) return { status: 400, error: "INVALID_PRODUCT_PRICE" };
    const needed = (claimed.get(sku) || 0) + quantity;
    if (free(sku) < needed) return { status: 409, error: "INSUFFICIENT_STOCK" };
    claimed.set(sku, needed);
    const name = String(row.name || "").trim();
    const brand = String(row.brand || "").trim();
    const storedVariant = String(row.variant || "").trim();
    const volume = fixtureVariants ? /^([a-z]+):(\d+)$/.exec(sku)?.[2] : null;
    const variant = storedVariant || (volume ? `${volume} мл` : "");
    return { productId: sku, quantity, price, name, brand, category: row.category, variant, gift: item?.gift === true };
  }

  for (const item of items) {
    if (item?.offerId != null) {
      if (legacyOffer || Number(item.quantity) !== 1 || !Array.isArray(item.components) || !item.components.length || item.components.length > 10) {
        return { status: 400, error: "INVALID_SET" };
      }
      const components = item.components.map(part);
      const failure = components.find((component) => component.error);
      if (failure) return failure;
      const bundle = setOrderLine(item.offerId, components, saleOn);
      if (!bundle) return { status: 400, error: "INVALID_SET" };
      normalized.push(bundle);
    } else {
      const line = part(item);
      if (line.error) return line;
      if (legacyOffer && setPartKind(line.category, line.name)) legacyParts.push(line);
      else normalized.push(line);
    }
  }

  // An old client sent a single marker and flat lines. Refuse an ambiguous
  // composition instead of turning a selected set into full-price items.
  if (legacyOffer) {
    const bundle = setOrderLine(legacyOffer, legacyParts, saleOn);
    if (!bundle) return { status: 400, error: "INVALID_SET" };
    normalized.unshift(bundle);
  }
  return { normalized, claimed };
}
