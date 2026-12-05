import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { google } from "googleapis";
import { priceOrder, shelfPrices } from "./pricing.js";

const liquid = { productId: "QA-LQ", quantity: 1 };
const chaser = { productId: "QA-CH", quantity: 1 };
const cartridge = { productId: "QA-CART", quantity: 2 };
const set = { offerId: "1", quantity: 1, components: [liquid, cartridge] };

test("price tiers, mixed SKU prices and rounding in cents", () => {
  const price = (items) => priceOrder(items, shelfPrices, "", {}, []);
  const standard = { price: 18, category: "liquids" };
  const premium = { price: 20, category: "liquids1" };
  assert.deepEqual([1, 2, 3, 4].map((quantity) => price([{ ...standard, quantity }]).total), [18, 32, 42, 56]);
  assert.equal(price([{ ...standard, quantity: 5 }]).error, "LIQUID_QUOTE_REQUIRED");
  assert.equal(price([{ ...standard, quantity: 6 }]).error, "LIQUID_QUOTE_REQUIRED");
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((quantity) => price([{ ...premium, quantity }]).total), [20, 36, 51, 68, 75, 90]);
  assert.equal(price([{ ...standard, quantity: 2 }, { ...premium, category: "liquids", brand: "PUFFY 7%", quantity: 3 }]).total, 83);
  assert.equal(price([{ ...premium, brand: "VOEX", quantity: 3 }]).total, 51);
  assert.equal(price([
    { ...standard, quantity: 2 },
    { ...standard, price: 11.99, quantity: 1 },
    { ...premium, quantity: 2 },
    { category: "sets", price: 25, quantity: 1 },
  ]).total, 100.99);
});

test("Hamburg API ignores obsolete €45 tier, reserves a set with separate items, and replays without duplicates", async (t) => {
  Object.assign(process.env, {
    NODE_ENV: "test",
    DATA_DIR: mkdtempSync(path.join(tmpdir(), "elfin-pricing-")),
    DATABASE_URL: "",
    DEMO_CATALOG: "0",
    SHEETS_CATALOG: "1",
    CITY_CODE: "HH",
    CITY_CODES: "HH",
    SHEETS_TAB_CODE: "HH",
    SHEETS_CONFIRMED_WAREHOUSE_ID: "synthetic-pricing",
    GOOGLE_SHEETS_SPREADSHEET_ID: "synthetic-pricing",
    GOOGLE_SERVICE_ACCOUNT_EMAIL: "fixture@example.invalid",
    GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\nfixture\n-----END PRIVATE KEY-----",
    ALLOW_DEV_AUTH: "1",
    JWT_SECRET: "isolated-pricing-test",
    ENABLE_LIVE_ORDERS: "1",
    ORDER_FIXTURES: "1",
    ORDER_FIXTURE_NOW: "2026-12-05T11:00:00Z",
    TELEGRAM_BOT_TOKEN: "",
    TELEGRAM_TEST_MODE: "1",
  });
  const tables = {
    products_HH: [
      ["sku", "name", "category", "brand", "price", "stock", "active"],
      ["QA-LQ", "QA Frost", "liquids", "ELFLIQ", 18, 20, "TRUE"],
      ["QA-CH", "QA Cherry", "liquids1", "CHASER F/P", 20, 20, "TRUE"],
      ["QA-CART", "QA 0.6 Ω", "cartridge", "XROS", 9, 10, "TRUE"],
    ],
    LiquidPrices_HH: [["city", "qty_from", "qty_to", "price"], ["HH", 3, 4, 15]],
    couriers_HH: [["courier_id", "name", "tg_id", "active", "time_from", "time_to"], ["qa", "QA", "12340001", "TRUE", "12:00", "16:00"]],
    orders_HH: [],
    metrics_HH: [],
  };
  t.mock.method(google, "sheets", () => ({
    spreadsheets: {
      get: async () => ({ data: { sheets: Object.keys(tables).map((title) => ({ properties: { title } })) } }),
      values: { get: async ({ range }) => ({ data: { values: tables[range.split("'")[1]] } }) },
    },
  }));
  const fetchLocal = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (url, options) => {
    assert.equal(new URL(url).hostname, "127.0.0.1");
    return fetchLocal(url, options);
  });

  const { app } = await import("./index.js");
  const { db } = await import("./store.js");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  let token;
  async function call(url, body, key) {
    const response = await fetch(`${base}${url}`, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(key ? { "Idempotency-Key": key } : {}) },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  }
  token = (await call("/api/auth/dev", { tgId: "123456789" })).data.token;
  assert.ok(token);
  assert.deepEqual((await call("/api/catalog?city=HH")).data.liquidPrices, shelfPrices);
  const create = (items, expectedTotal, key) => call("/api/order/create", { city: "HH", items, expectedTotal }, key);
  const rejected = await create([{ ...liquid, quantity: 3 }], 45, "three");
  assert.deepEqual(rejected, { status: 409, data: { error: "PRICE_CHANGED", totalAmount: 42 } });
  assert.equal(Object.keys(db().orders).length, 0);
  assert.equal(db().reservations.length, 0);
  assert.equal((await create([{ ...liquid, quantity: 3 }], 42, "three")).data.totalAmount, 42);
  assert.equal((await create([{ ...liquid, quantity: 5 }], 70, "quote")).data.error, "LIQUID_QUOTE_REQUIRED");
  assert.equal((await create([{ ...chaser, quantity: 5 }], 75, "premium")).data.totalAmount, 75);

  const first = await create([set, liquid], 43, "set-first");
  const reverse = await create([liquid, set], 43, "set-last");
  for (const result of [first, reverse]) {
    assert.equal(result.status, 200);
    assert.equal(result.data.totalAmount, 43);
    const lines = db().items.filter((item) => item.order_id === result.data.orderId);
    assert.equal(lines.length, 2);
    assert.equal(lines.find((item) => item.category === "sets").price, 25);
    assert.deepEqual(lines.find((item) => item.category === "sets").components.map(({ sku, qty }) => [sku, qty]), [["QA-LQ", 1], ["QA-CART", 2]]);
    assert.equal(db().reservations.filter((row) => row.order_id === result.data.orderId && row.product_id === liquid.productId).reduce((sum, row) => sum + row.qty, 0), 2);
  }
  assert.equal((await create([set, { ...liquid, quantity: 3 }], 67, "set-with-three")).data.totalAmount, 67);
  assert.equal((await create([{ ...set, components: [liquid] }], 25, "invalid-set")).data.error, "INVALID_SET");
  assert.equal((await create([set, { ...cartridge, quantity: 7 }], 88, "stock-overlap")).data.error, "INSUFFICIENT_STOCK");
  const replay = await create([set, liquid], 43, "set-first");
  assert.deepEqual(replay, first);
  assert.equal((await create([liquid], 18, "set-first")).data.error, "IDEMPOTENCY_CONFLICT");
  const simultaneous = await Promise.all([create([liquid], 18, "double"), create([liquid], 18, "double")]);
  assert.ok(simultaneous.some((result) => result.status === 200));
  assert.ok(simultaneous.every((result) => result.status === 200 || result.data.error === "ORDER_IN_PROGRESS"));
  const repeated = await create([liquid], 18, "double");
  assert.equal(repeated.data.orderId, simultaneous.find((result) => result.status === 200).data.orderId);
  assert.equal(Object.keys(db().orders).length, 6);

  const schedule = (await call("/api/couriers?city=HH")).data;
  const confirm = { city: "HH", orderId: first.data.orderId, deliveryMethod: "pickup", courier_id: "qa", delivery_date: schedule.deliveryDate, delivery_time: schedule.couriers[0].slots[0] };
  assert.equal((await call("/api/order/confirm", confirm)).status, 200);
  assert.equal((await call("/api/order/confirm", confirm)).status, 200);
  assert.equal((await call("/api/order/payment", { city: "HH", orderId: first.data.orderId, paymentMethod: "cash" })).data.finalAmount, 43);
  const history = (await call("/api/order/history?city=HH")).data.orders.find((order) => order.orderId === first.data.orderId);
  assert.equal(history.totalAmount, 43);
  assert.equal(history.lines.length, 2);
  assert.match(history.lines[0].text, /QA Frost.*QA 0\.6 Ω/);
  assert.equal(db().stockMoves.filter((move) => move.order_id === first.data.orderId && move.type === "commit").length, 1);
});
