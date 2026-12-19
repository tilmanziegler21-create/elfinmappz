import { liquidGroup, tierUnitAt, unitCents } from "../shopRules.js";

export function activeCampaigns(list, now = Date.now()) {
  return (Array.isArray(list) ? list : []).filter((item) => {
    if (!item?.active) return false;
    const start = item.startsAt ? Date.parse(item.startsAt) : 0;
    const end = item.endsAt ? Date.parse(item.endsAt) : Infinity;
    return (!start || start <= now) && (!end || end >= now);
  });
}

function matches(item, campaign) {
  const brand = String(campaign.brand || "").trim().toLowerCase();
  const sku = String(campaign.sku || "").trim();
  if (sku && String(item.sku || item.id || "") !== sku) return false;
  if (brand && String(item.brand || "").trim().toLowerCase() !== brand) return false;
  return Boolean(brand || sku);
}

export function campaignDiscount(items, campaigns, liquidPrices) {
  const live = activeCampaigns(campaigns);
  if (!live.length) return 0;
  const quantities = { liquids: 0, liquids1: 0 };
  for (const item of items) {
    const group = liquidGroup(item.category, item.brand);
    if (group) quantities[group] += Number(item.quantity);
  }
  const tiers = {
    liquids: tierUnitAt(liquidPrices?.liquids, quantities.liquids),
    liquids1: tierUnitAt(liquidPrices?.liquids1, quantities.liquids1),
  };
  let cents = 0;
  for (const campaign of live) {
    for (const item of items) {
      if (!matches(item, campaign)) continue;
      const group = liquidGroup(item.category, item.brand);
      const unit = unitCents(item.price, group ? tiers[group] : null);
      const qty = Number(item.quantity);
      if (campaign.kind === "bogo") cents += Math.floor(qty / 3) * unit;
      if (campaign.kind === "percent") {
        const percent = Math.min(100, Math.max(0, Number(campaign.percent) || 0));
        cents += Math.round(unit * qty * percent / 100);
      }
    }
  }
  return cents / 100;
}
