import { matchingSet } from "../shopRules.js";
import { formatLine } from "./lineLabel.js";

export function setOrderLine(offerId, items) {
  const offer = matchingSet(String(offerId || ""), items.map((item) => ({
    category: item.category,
    qty: item.quantity,
  })));
  if (!offer) return null;
  return {
    productId: `SET-${offer.id}`,
    setOffer: offer.id,
    name: `Набор №${offer.id}`,
    variant: items.map((item) => formatLine(item).text).join("; "),
    brand: "",
    category: "sets",
    quantity: 1,
    price: offer.price,
    components: items.map((item) => ({ sku: item.productId, qty: item.quantity, name: item.name, brand: item.brand, variant: item.variant })),
  };
}
