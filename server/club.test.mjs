import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { clubSnapshot, codeFor } from "./club.js";

test("Club bonuses settle only through the courier cash confirmation", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "elfin-club-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  Object.assign(process.env, {
    NODE_ENV: "test",
    DATA_DIR: dir,
    CITY_CODE: "HH",
    CITY_CODES: "HH",
    JWT_SECRET: "club-test",
    ALLOW_DEV_AUTH: "1",
    DEMO_CATALOG: "1",
    BONUS_CASHBACK_PERCENT: "10",
    REFERRAL_REQUIRED: "2",
    REFERRAL_BONUS_AMOUNT: "20",
    TELEGRAM_WEBHOOK_SECRET: "club-webhook-test",
  });
  delete process.env.DATABASE_URL;
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.STOCK_FAILPOINT;

  const { app } = await import("./index.js");
  const { db } = await import("./store.js");
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const { users, orders } = db();
  const referrer = users["100000009"];
  referrer.referral_conversions = 1;

  let buyerId = 200000000;
  let orderId = 0;
  let updateId = 0;
  async function call(route, { token, body, webhook = false, expect = 200 } = {}) {
    const response = await fetch(`${base}${route}`, {
      method: body ? "POST" : "GET",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(webhook ? { "x-telegram-bot-api-secret-token": "club-webhook-test" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    assert.equal(response.status, expect, JSON.stringify(data));
    return data;
  }
  async function buyer(fields = {}) {
    const tg_id = String(++buyerId);
    const user = users[tg_id] = { tg_id, bonus_balance: 0, status: "user", ...fields };
    const { token } = await call("/api/auth/dev", { body: { tgId: tg_id } });
    return { user, token };
  }
  function order(user, fields = {}) {
    const id = `ORD-CLUB-${++orderId}`;
    return orders[id] = {
      id,
      user_id: user.tg_id,
      city: "HH",
      courier_id: "courier-north",
      delivery_method: "courier",
      status: "pending",
      total_amount: 10,
      created_at: "2026-10-29T10:00:00Z",
      ...fields,
    };
  }
  function pay(token, order, options = {}) {
    return call("/api/order/payment", { token, body: { orderId: order.id, paymentMethod: "cash", ...options } });
  }
  function cash(order, action = "yes", mode = "full", id = ++updateId) {
    const from = { id: 100000001, language_code: "ru" };
    return call("/api/telegram/webhook", {
      webhook: true,
      body: {
        update_id: id,
        callback_query: { id: `club-${id}`, data: `c:${action}:${order.id}:${mode}`, from, message: { message_id: 1, chat: { id: from.id } } },
      },
    });
  }
  const { token: courier } = await call("/api/auth/dev", { body: { tgId: "100000001" } });
  const status = (order, status, expect = 200) => call("/api/courier/orders/status", {
    token: courier,
    expect,
    body: { orderId: order.id, city: "HH", status, reason: "Тест" },
  });
  const club = (token) => call("/api/club", { token });

  await t.test("cash selection and delivery alone book no cashback; cancellation reverses only posted points", async () => {
    const { user, token } = await buyer({ bonus_balance: 40, referred_by: referrer.tg_id });
    const cancelled = order(user);
    const payment = await pay(token, cancelled, { bonusApplied: 5 });
    assert.equal(payment.bonusApplied, 5);
    assert.deepEqual(await pay(token, cancelled), payment);
    assert.equal(user.bonus_balance, 35);
    assert.equal((await club(token)).spent, 0);
    assert.equal(cancelled.cashback_earned, undefined);
    assert.equal(referrer.referral_conversions, 1);
    await status(cancelled, "cancelled");
    assert.equal((await pay(token, cancelled)).status, "cancelled");
    assert.equal(user.bonus_balance, 40);
    assert.deepEqual((await club(token)).ledger, []);

    const unconfirmed = order(user);
    await pay(token, unconfirmed);
    await status(unconfirmed, "delivered");
    assert.equal(unconfirmed.cash_at, undefined);
    assert.equal(unconfirmed.cashback_earned, undefined);
    assert.equal((await club(token)).spent, 0);
    assert.equal(referrer.referral_conversions, 1);
  });

  await t.test("cash confirmation cannot settle a cancellation interrupted after stock release", async () => {
    const { user, token } = await buyer({ bonus_balance: 10, referred_by: referrer.tg_id });
    const cancelled = order(user);
    await pay(token, cancelled, { bonusApplied: 5 });
    process.env.STOCK_FAILPOINT = "after-return";
    try {
      await status(cancelled, "cancelled", 500);
    } finally {
      delete process.env.STOCK_FAILPOINT;
    }
    await cash(cancelled);
    assert.equal(cancelled.cash_at, undefined);
    assert.equal(user.bonus_balance, 5);
    assert.equal(referrer.referral_conversions, 1);
    await status(cancelled, "cancelled");
    assert.equal(user.bonus_balance, 10);
  });

  await t.test("confirmed partial cash and retry settle once; later purchases don't repeat a referral", async () => {
    const { user, token } = await buyer({ referred_by: referrer.tg_id });
    const first = order(user);
    await pay(token, first);
    await cash(first, "cf", "m2");
    assert.equal(first.cash_at, undefined);
    assert.equal(user.bonus_balance, 0);
    await cash(first, "yes", "m2");
    assert.equal(first.cash_received, 8);
    assert.equal(first.total_amount, 10);
    assert.equal(user.bonus_balance, 0.8);
    assert.equal((await club(token)).spent, 8);
    assert.equal(referrer.bonus_balance, 20);
    assert.equal(referrer.referral_conversions, 2);
    assert.equal((await cash(first, "yes", "m2", updateId)).duplicate, true);
    await cash(first);
    assert.equal(first.cash_received, 8);
    assert.equal(user.bonus_balance, 0.8);

    const second = order(user);
    await pay(token, second);
    await cash(second);
    assert.equal(user.bonus_balance, 1.8);
    assert.equal(referrer.bonus_balance, 20);
    assert.equal(referrer.referral_conversions, 2);
    assert.equal(clubSnapshot(referrer, users, orders, {}).referralEarned, 20);
    assert.equal(user.first_paid_order_at, first.cash_at);
    const checkpoint = JSON.parse(readFileSync(path.join(dir, "checkpoint.json"), "utf8")).state;
    assert.equal(checkpoint.orders[first.id].cashback_earned, 0.8);
    assert.equal(checkpoint.users[referrer.tg_id].referral_conversions, 2);
  });

  await t.test("a legacy customer cannot yield a conversion by attaching a code later", async () => {
    const { user, token } = await buyer();
    order(user, { status: "delivered", payment_method: "cash", final_amount: 10, cashback_earned: 1 });
    assert.equal((await club(token)).canRefer, false);
    await call("/api/club/refer", { token, body: { code: codeFor(referrer.tg_id) } });
    const next = order(user);
    await pay(token, next);
    await cash(next);
    assert.equal(user.bonus_balance, 1);
    assert.equal(next.referral_bonus, undefined);
    assert.equal(referrer.referral_conversions, 2);
  });

  await t.test("legacy cashback is not reposted, and cancel still reverses legacy cashback and referral", async () => {
    const { user } = await buyer({ bonus_balance: 37, referred_by: referrer.tg_id, first_paid_order_at: "2026-10-29" });
    const settled = order(user, { payment_method: "cash", final_amount: 10, cashback_earned: 1 });
    await cash(settled);
    assert.equal(user.bonus_balance, 37);
    const cancelled = order(user, {
      payment_method: "cash", bonus_applied: 4, final_amount: 6, cashback_earned: 1,
      referral_bonus: { tgId: referrer.tg_id, amount: 20, conversions: 1, first: true },
    });
    await status(cancelled, "cancelled");
    assert.equal(user.bonus_balance, 40);
    assert.equal(user.first_paid_order_at, "");
    assert.equal(referrer.bonus_balance, 0);
    assert.equal(referrer.referral_conversions, 1);
  });

  await t.test("zero cash or a card choice does not count as a first confirmed cash purchase", async () => {
    const { user, token } = await buyer({ referred_by: referrer.tg_id });
    const zero = order(user, { total_amount: 2 });
    await pay(token, zero);
    await cash(zero, "yes", "m2");
    assert.equal(zero.cash_received, 0);
    const card = order(user);
    await pay(token, card, { paymentMethod: "card" });
    await cash(card);
    assert.equal(user.bonus_balance, 0);
    assert.equal((await club(token)).spent, 0);
    assert.equal(referrer.referral_conversions, 1);
    const first = order(user);
    await cash(first); // The explicit bot confirmation also works for old orders without payment_method.
    assert.equal(user.bonus_balance, 1);
    assert.equal(user.first_paid_order_at, first.cash_at);
    assert.equal(referrer.referral_conversions, 2);
  });

  await t.test("cashback does not include applied points", async () => {
    const { user, token } = await buyer({ bonus_balance: 10 });
    const discounted = order(user, { total_amount: 9.99 });
    const payment = await pay(token, discounted, { bonusApplied: 10 });
    assert.equal(payment.bonusApplied, 4.99);
    assert.equal(payment.finalAmount, 5);
    await cash(discounted);
    assert.equal(discounted.cashback_earned, 0.5);
    assert.equal(user.bonus_balance, 5.51);
    assert.equal((await club(token)).spent, 5);
  });
});
