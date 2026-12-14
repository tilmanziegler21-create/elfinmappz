import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

test("checkout gate, Berlin slots, safe replay and public readiness", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "elfin-gate-"));
  const fixtureNow = "2026-12-05T11:00:00Z";
  Object.assign(process.env, {
    NODE_ENV: "test",
    DATA_DIR: dir,
    DATABASE_URL: "",
    RENDER_DISK_MOUNT: "",
    CITY_CODE: "HH",
    CITY_CODES: "HH",
    SHEETS_CATALOG: "0",
    SHEETS_TAB_CODE: "HG",
    SHEETS_CONFIRMED_WAREHOUSE_ID: "",
    GOOGLE_SHEETS_SPREADSHEET_ID: "",
    GOOGLE_SERVICE_ACCOUNT_EMAIL: "",
    GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: "",
    GOOGLE_SERVICE_ACCOUNT_CREDENTIALS: "",
    GOOGLE_SERVICE_ACCOUNT_JSON_PATH: "",
    GOOGLE_APPLICATION_CREDENTIALS: "",
    GOOGLE_CREDENTIALS_BASE64: "",
    ALLOW_DEV_AUTH: "1",
    JWT_SECRET: "isolated-gate-test",
    ENABLE_LIVE_ORDERS: "0",
    ORDER_FIXTURES: "1",
    ORDER_FIXTURE_NOW: fixtureNow,
    TELEGRAM_BOT_TOKEN: "synthetic-gate-test",
    TELEGRAM_WEBHOOK_SECRET: "synthetic-secret",
    TELEGRAM_TEST_MODE: "0",
  });
  let sends = 0;
  const localFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (url, options) => {
    if (new URL(url).hostname === "127.0.0.1") return localFetch(url, options);
    assert.equal(new URL(url).hostname, "api.telegram.org");
    sends += 1;
    return Promise.resolve(Response.json({ description: "Mock failure" }, { status: 500 }));
  });

  const { app, resumeStockMoves, retryOpenNotices } = await import("./index.js");
  const { db, workbook } = await import("./store.js");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  let token;
  async function call(url, body) {
    const response = await fetch(`${base}${url}`, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  }
  token = (await call("/api/auth/dev", { tgId: "123456789" })).data.token;
  assert.ok(token);
  const product = workbook().products.find((item) => item.sku === "north:10");
  const courier = workbook().couriers.find((item) => item.courier_id === "courier-north");
  const stock = product.stock;
  const create = { city: "HH", items: [{ productId: product.sku, quantity: 1 }] };
  const disabled = { status: 503, data: { error: "ORDERS_UNAVAILABLE" } };
  assert.deepEqual(await call("/api/order/create", create), disabled);
  assert.equal((await call("/api/config")).data.ordersAvailable, false);
  assert.equal((await call("/api/couriers")).data.ordersAvailable, false);
  assert.equal(Object.keys(db().orders).length, 0);

  process.env.ENABLE_LIVE_ORDERS = "1";
  process.env.ORDER_FIXTURES = "0";
  assert.deepEqual(await call("/api/order/create", create), disabled);
  process.env.ORDER_FIXTURES = "1";

  // Production never serves the local catalog, so a configured warehouse id is reported as confirmed.
  process.env.NODE_ENV = "production";
  process.env.RENDER_DISK_MOUNT = dir;
  process.env.SHEETS_TAB_CODE = "HH";
  process.env.GOOGLE_SHEETS_SPREADSHEET_ID = "fixture-book";
  process.env.SHEETS_CONFIRMED_WAREHOUSE_ID = "fixture-book";
  assert.deepEqual(await call("/api/order/create", create), disabled);
  assert.equal((await call("/api/config")).data.warehouseConfirmed, true);
  process.env.SHEETS_TAB_CODE = "HG";
  assert.deepEqual(await call("/api/order/create", create), disabled);
  process.env.SHEETS_TAB_CODE = "HH";
  process.env.SHEETS_CONFIRMED_WAREHOUSE_ID = "different-book";
  assert.deepEqual(await call("/api/order/create", create), disabled);
  process.env.SHEETS_CONFIRMED_WAREHOUSE_ID = "fixture-book";
  assert.equal((await call("/api/config")).data.warehouseConfirmed, true);
  assert.deepEqual(await call("/api/order/create", create), disabled); // warehouse is configured but not readable

  process.env.NODE_ENV = "test";
  process.env.RENDER_DISK_MOUNT = "";
  const schedule = (await call("/api/couriers")).data;
  assert.equal(schedule.ordersAvailable, true);
  assert.equal(schedule.deliveryDate, "2026-12-05");
  const shown = schedule.couriers.find((row) => row.courier_id === courier.courier_id).slots;
  assert.equal(shown[0], "12:10");
  assert.equal(shown.at(-1), "17:50");
  assert.equal(shown.includes("13:00"), true);
  assert.equal(shown.includes("18:00"), false);
  const days = schedule.couriers.find((row) => row.courier_id === courier.courier_id).days;
  assert.deepEqual(days.map((day) => day.date), ["2026-12-05", "2026-12-06", "2026-12-07"]);
  assert.deepEqual(days[0].slots, shown);
  assert.ok(days[1].slots.length > 0 && days[2].slots.length > 0);

  const draft = await call("/api/order/create", create);
  assert.equal(draft.status, 200);
  const id = draft.data.orderId;
  const meeting = {
    city: "HH",
    orderId: id,
    deliveryMethod: "pickup",
    courier_id: courier.courier_id,
    delivery_date: schedule.deliveryDate,
    delivery_time: "13:00",
    courierData: { address: "", comment: "" },
  };
  for (const fields of [
    { delivery_date: "2026-12-04" },
    { delivery_date: "2026-12-08" },
    { delivery_date: ["2026-12-05"] },
    { delivery_time: "12:00" },
    { delivery_time: "13:00:00" },
    { delivery_time: "18:00" },
  ]) {
    assert.deepEqual(await call("/api/order/confirm", { ...meeting, ...fields }), {
      status: 400, data: { error: "SLOT_UNAVAILABLE" },
    });
  }
  assert.equal(product.stock, stock);
  assert.equal(db().notices.length, 0);
  assert.equal(sends, 0);

  process.env.ENABLE_LIVE_ORDERS = "0";
  assert.deepEqual(await call("/api/order/confirm", meeting), disabled);
  db().stockMoves.push({ id: `commit:${id}`, order_id: id, type: "commit", status: "pending", lines: [{ sku: product.sku, qty: 1 }] });
  resumeStockMoves();
  assert.equal(product.stock, stock);
  assert.equal(db().notices.length, 0);

  process.env.ENABLE_LIVE_ORDERS = "1";
  const confirmed = await call("/api/order/confirm", meeting);
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.data.success, true);
  assert.equal(sends, 1);
  assert.equal(db().notices.length, 1);
  assert.equal(product.stock, stock - 1);

  process.env.ORDER_FIXTURE_NOW = "2026-12-06T00:00:00Z";
  process.env.ENABLE_LIVE_ORDERS = "0";
  courier.active = false;
  assert.equal((await call("/api/order/confirm", meeting)).status, 200);
  assert.deepEqual(await call("/api/order/confirm", { ...meeting, delivery_time: "14:00" }), {
    status: 409, data: { error: "CONFIRM_CONFLICT" },
  });
  await retryOpenNotices();
  assert.equal(sends, 1);
  assert.equal(db().notices[0].attempts, 1);
  assert.equal(product.stock, stock - 1);

  assert.deepEqual(await call("/api/ready"), {
    status: 200,
    data: { api: "ready", telegram: "configured", sheets: "unavailable", database: "ephemeral", writes: false },
  });
});
