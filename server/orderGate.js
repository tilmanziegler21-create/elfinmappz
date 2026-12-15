import { sheetCode } from "./sheetsRead.js";

export function orderFixtures() {
  return process.env.ORDER_FIXTURES === "1" && process.env.NODE_ENV !== "production";
}

export function warehouseConfirmed(localCatalog) {
  const spreadsheet = String(process.env.GOOGLE_SHEETS_SPREADSHEET_ID || "").trim();
  const confirmed = String(process.env.SHEETS_CONFIRMED_WAREHOUSE_ID || spreadsheet).trim();
  return !localCatalog && spreadsheet !== "" && confirmed === spreadsheet;
}

export function orderSourceMode(localCatalog) {
  // "0" is the explicit stop. The shop spreadsheet otherwise takes orders.
  if (String(process.env.ENABLE_LIVE_ORDERS || "") === "0") return null;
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
