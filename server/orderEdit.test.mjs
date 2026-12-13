import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";

process.env.NODE_ENV = "test";
process.env.ORDER_FIXTURES = "1";
process.env.ENABLE_LIVE_ORDERS = "1";
process.env.ORDER_FIXTURE_NOW = "2026-10-15T08:00:00Z";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "elfin-edit-"));
process.env.JWT_SECRET = "test-secret";
process.env.ALLOW_DEV_AUTH = "1";
process.env.CITY_CODE = "one";
delete process.env.TELEGRAM_BOT_TOKEN;

const { app } = await import("./index.js");
const { db, workbook } = await import("./store.js");

const server = await new Promise((resolve) => {
  const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
});
const base = `http://127.0.0.1:${server.address().port}`;
let failed = 0;

function record(id, name, ok, detail) {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${id} ${name} ${detail || ""}`);
}

async function call(urlPath, { method = "GET", token, body, headers } = {}) {
  const response = await fetch(`${base}${urlPath}`, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, data: await response.json().catch(() => ({})) };
}

const stock = (sku) => workbook().products.find((item) => item.sku === sku).stock;
const meeting = (orderId, time) => ({
  orderId,
  city: "one",
  deliveryMethod: "courier",
  courier_id: "courier-north",
  delivery_date: "2026-10-15",
  delivery_time: time,
  courierData: { address: "Ледяная 4", comment: "", user: { tgId: "123456789", username: "customer_example" } },
});

const customer = await call("/api/auth/dev", { method: "POST", body: { tgId: "123456789" } });
const stranger = await call("/api/auth/dev", { method: "POST", body: { tgId: "100000002" } });
const token = customer.data.token;

async function placed(items, time) {
  const created = await call("/api/order/create", { method: "POST", token, body: { city: "one", items } });
  const orderId = created.data.orderId;
  await call("/api/order/confirm", { method: "POST", token, body: meeting(orderId, time) });
  return orderId;
}

const north = stock("north:10");
const frost = stock("frost:10");
const orderId = await placed([{ productId: "north:10", quantity: 1 }], "13:00");
const total0 = db().orders[orderId].total_amount;

const history = await call("/api/order/history?city=one", { token });
const card = (history.data.orders || history.data).find?.((item) => item.orderId === orderId);
record("A", "Pending-заказ отдаёт editable и состав", card?.editable === true && card.items?.[0]?.productId === "north:10" && card.items[0].quantity === 1, JSON.stringify(card?.items));

const added = await call("/api/order/edit", {
  method: "POST",
  token,
  body: { orderId, city: "one", items: [{ productId: "north:10", quantity: 2 }, { productId: "frost:10", quantity: 1 }] },
  headers: { "idempotency-key": "edit-1" },
});
const order = db().orders[orderId];
record("B", "Добавление позиций пересчитывает сумму и склад", added.status === 200 && added.data.changed === true
  && stock("north:10") === north - 2 && stock("frost:10") === frost - 1
  && order.total_amount > total0 && db().items.filter((item) => item.order_id === orderId).length === 2
  && db().stockMoves.find((item) => item.id === `commit:${orderId}`).lines.length === 2, `${added.status} ${JSON.stringify(added.data)}`);

const noticesAfter = db().notices.length;
const replay = await call("/api/order/edit", {
  method: "POST",
  token,
  body: { orderId, city: "one", items: [{ productId: "north:10", quantity: 2 }, { productId: "frost:10", quantity: 1 }] },
  headers: { "idempotency-key": "edit-1" },
});
record("C", "Повтор с тем же ключом не меняет склад", replay.status === 200 && stock("north:10") === north - 2 && db().notices.length === noticesAfter, `${replay.status}`);

const noop = await call("/api/order/edit", {
  method: "POST",
  token,
  body: { orderId, city: "one", items: [{ productId: "north:10", quantity: 2 }, { productId: "frost:10", quantity: 1 }] },
});
record("D", "Без изменений ничего не пишется", noop.status === 200 && noop.data.changed === false && stock("north:10") === north - 2, `${noop.status} ${noop.data.changed}`);

const removed = await call("/api/order/edit", {
  method: "POST",
  token,
  body: { orderId, city: "one", items: [{ productId: "frost:10", quantity: 1 }] },
});
record("E", "Удаление позиции возвращает остаток", removed.status === 200 && stock("north:10") === north && stock("frost:10") === frost - 1 && db().items.filter((item) => item.order_id === orderId).length === 1, `${removed.status}`);

const empty = await call("/api/order/edit", { method: "POST", token, body: { orderId, city: "one", items: [] } });
record("F", "Пустой заказ отклоняется", empty.status === 400 && empty.data.error === "EMPTY_ORDER", `${empty.status} ${empty.data.error}`);

const tooMany = await call("/api/order/edit", { method: "POST", token, body: { orderId, city: "one", items: [{ productId: "frost:10", quantity: frost + 5 }] } });
record("G", "Больше остатка отклоняется без изменений", tooMany.status === 409 && tooMany.data.error === "INSUFFICIENT_STOCK" && stock("frost:10") === frost - 1, `${tooMany.status} ${tooMany.data.error}`);

const price = await call("/api/order/edit", { method: "POST", token, body: { orderId, city: "one", expectedTotal: 0.01, items: [{ productId: "frost:10", quantity: 1 }, { productId: "north:10", quantity: 1 }] } });
record("H", "Устаревшая цена даёт PRICE_CHANGED и ничего не меняет", price.status === 409 && price.data.error === "PRICE_CHANGED" && stock("north:10") === north, `${price.status} ${price.data.error}`);

const foreign = await call("/api/order/edit", { method: "POST", token: stranger.data.token, body: { orderId, city: "one", items: [{ productId: "frost:10", quantity: 1 }] } });
record("I", "Чужой заказ редактировать нельзя", foreign.status === 403, `${foreign.status}`);

const unknown = await call("/api/order/edit", { method: "POST", token, body: { orderId, city: "one", items: [{ productId: "nope:1", quantity: 1 }] } });
record("J", "Неизвестный товар отклоняется", unknown.status === 404 && unknown.data.error === "PRODUCT_NOT_FOUND", `${unknown.status}`);

const last = await placed([{ productId: "quiet:10", quantity: stock("quiet:10") }], "14:00");
const swap = await call("/api/order/edit", { method: "POST", token, body: { orderId: last, city: "one", items: [{ productId: "quiet:10", quantity: db().items.find((item) => item.order_id === last).quantity }, { productId: "frost:10", quantity: 1 }] } });
record("K", "Свои позиции на последнем остатке не блокируют правку", swap.status === 200 && stock("quiet:10") === 0 && stock("frost:10") === frost - 2, `${swap.status} ${swap.data.error || ""}`);

await call("/api/courier/orders/status", { method: "POST", token: (await call("/api/auth/dev", { method: "POST", body: { tgId: "100000001" } })).data.token, body: { city: "one", orderId, status: "assigned" } });
const late = await call("/api/order/edit", { method: "POST", token, body: { orderId, city: "one", items: [{ productId: "frost:10", quantity: 1 }, { productId: "north:10", quantity: 1 }] } });
record("L", "После назначения курьера правка закрыта", late.status === 409 && late.data.error === "ORDER_NOT_EDITABLE" && stock("north:10") === north, `${late.status} ${late.data.error}`);

const after = await call("/api/order/history?city=one", { token });
const done = (after.data.orders || after.data).find?.((item) => item.orderId === orderId);
record("M", "Не-pending заказ не editable", done?.editable === false && done.items === undefined, `${done?.status}`);

server.close();
if (failed) {
  console.log(`FAILED ${failed}`);
  process.exit(1);
}
console.log("OK");
process.exit(0);
