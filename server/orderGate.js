import { sheetCode } from "./sheetsRead.js";

export function orderFixtures() {
  return process.env.ORDER_FIXTURES === "1"
    && (process.env.NODE_ENV === "test" || (process.env.NODE_ENV !== "production" && process.env.DEMO_CATALOG === "1"));
}

export function warehouseConfirmed(localCatalog) {
  const warehouse = String(process.env.SHEETS_CONFIRMED_WAREHOUSE_ID || "").trim();
  return !localCatalog && sheetCode() === "HH" && warehouse !== ""
    && warehouse === String(process.env.GOOGLE_SHEETS_SPREADSHEET_ID || "").trim();
}

export function orderSourceMode(localCatalog) {
  if (process.env.ENABLE_LIVE_ORDERS !== "1") return null;
  if (localCatalog && orderFixtures()) return "fixtures";
  return warehouseConfirmed(localCatalog) ? "sheets" : null;
}

export function slotNow() {
  if (orderFixtures()) {
    const fixed = Date.parse(process.env.ORDER_FIXTURE_NOW || "");
    if (Number.isFinite(fixed)) return new Date(fixed);
  }
  return new Date();
}
