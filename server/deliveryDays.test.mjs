import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

test("an order can be booked for today, tomorrow and the day after tomorrow", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "elfin-days-"));
  Object.assign(process.env, {
    NODE_ENV: "test",
    DATA_DIR: dir,
    DATABASE_URL: "",
    RENDER_DISK_MOUNT: "",
    CITY_CODE: "HH",
    CITY_CODES: "HH",
    DEMO_CATALOG: "1",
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
    JWT_SECRET: "isolated-days-test",
    ENABLE_LIVE_ORDERS: "1",
    ORDER_FIXTURES: "1",
    ORDER_FIXTURE_NOW: "2026-12-05T11:00:00Z",
    TELEGRAM_BOT_TOKEN: "synthetic-days-test",
    TELEGRAM_WEBHOOK_SECRET: "synthetic-secret",
    TELEGRAM_TEST_MODE: "0",
  });
  const localFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (url, options) => {
    if (new URL(url).hostname === "127.0.0.1") return localFetch(url, options);
    assert.equal(new URL(url).hostname, "api.telegram.org");
    return Promise.resolve(Response.json({ ok: true, result: { message_id: 1 } }));
  });

  const { app } = await import("./index.js");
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
  const product = workbook().products.find((item) => item.sku === "north:10");
  const courier = workbook().couriers.find((item) => item.courier_id === "courier-north");
  const create = { city: "HH", items: [{ productId: product.sku, quantity: 1 }] };

  const schedule = (await call("/api/couriers")).data;
  const shown = schedule.couriers.find((row) => row.courier_id === courier.courier_id);
  assert.deepEqual(shown.days.map((day) => day.date), ["2026-12-05", "2026-12-06", "2026-12-07"]);

  async function book(date, time) {
    const draft = await call("/api/order/create", create);
    assert.equal(draft.status, 200);
    const result = await call("/api/order/confirm", {
      city: "HH",
      orderId: draft.data.orderId,
      deliveryMethod: "pickup",
      courier_id: courier.courier_id,
      delivery_date: date,
      delivery_time: time,
      courierData: { address: "", comment: "" },
    });
    return { id: draft.data.orderId, result };
  }

  for (const day of shown.days) {
    const time = day.slots[0];
    assert.ok(time, `slots on ${day.date}`);
    const { id, result } = await book(day.date, time);
    assert.equal(result.status, 200, day.date);
    assert.equal(db().orders[id].delivery_date, day.date);
    assert.equal(db().orders[id].delivery_time, time);
    assert.equal(db().orders[id].status, "pending");
  }

  // Not available: yesterday, in three days, today's hour that has already passed, tomorrow's hour outside the shift.
  for (const [date, time] of [["2026-12-04", "13:00"], ["2026-12-08", "13:00"], ["2026-12-05", "10:00"], ["2026-12-06", "23:00"]]) {
    const { result } = await book(date, time);
    assert.deepEqual(result, { status: 400, data: { error: "SLOT_UNAVAILABLE" } }, `${date} ${time}`);
  }

  // After the shift is over today, tomorrow and the day after are still open.
  process.env.ORDER_FIXTURE_NOW = "2026-12-05T21:00:00Z";
  const evening = (await call("/api/couriers")).data.couriers.find((row) => row.courier_id === courier.courier_id);
  assert.deepEqual(evening.slots, []);
  assert.deepEqual(evening.days.map((day) => day.date), ["2026-12-05", "2026-12-06", "2026-12-07"]);
  assert.ok(evening.days[1].slots.length > 0 && evening.days[2].slots.length > 0);
  assert.equal((await book("2026-12-07", evening.days[2].slots[0])).result.status, 200);
});
