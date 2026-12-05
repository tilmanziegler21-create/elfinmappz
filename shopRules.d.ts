export type LiquidGroup = "liquids" | "liquids1";
export type QuantityTiers = Partial<Record<LiquidGroup, Record<number, number>>>;

export const shelfPrices: Record<LiquidGroup, Record<number, number>>;
export const manualLiquidQuantity: number;
export const setOffers: readonly {
  id: string;
  liquids: number;
  cartridges: number;
  pod: boolean;
  pods: number;
  price: number;
  oldPrice: number;
}[];

export function liquidGroup(category: string, brand?: string): LiquidGroup | null;
export function tierUnitAt(table: Record<number, number> | null | undefined, quantity: number): number | null;
export function unitCents(rowPrice: number, tier?: number | null): number;
export function setPartKind(category: string): "pods" | "cartridges" | "liquids" | null;
export function matchingSet(offerId: string, parts: readonly { category: string; qty: number }[]): typeof setOffers[number] | null;
