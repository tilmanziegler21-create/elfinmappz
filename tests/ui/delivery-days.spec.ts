import { expect, test, type Page } from "@playwright/test";

const rows = [{ sku: "QA-LQ", name: "QA Frost", category: "liquids", brand: "ELFLIQ", price: 18, stock: 8, active: true }];

type Day = { date: string; slots: string[] };

async function openCheckout(page: Page, days: Day[], confirms: Array<Record<string, unknown>>, schedule: { fail: boolean; confirmFails?: number; createError?: string } = { fail: false }) {
  await page.addInitScript(() => sessionStorage.setItem("elfin-age", "ok"));
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.route("**/api/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/config") return route.fulfill({ json: { city: "HH", catalog: "sheets", devAuth: true, ordersAvailable: true, paymentMethods: ["cash"] } });
    if (path === "/api/auth/dev") return route.fulfill({ json: { token: "qa", city: "HH", user: { tgId: "123456789", username: "qa", firstName: "QA", status: "customer" } } });
    if (path === "/api/catalog") return route.fulfill({ json: { source: "sheets", products: rows } });
    if (path === "/api/couriers") {
      if (schedule.fail) return route.fulfill({ status: 503, json: { error: "SHEETS_TIMEOUT" } });
      return route.fulfill({
      json: {
        ordersAvailable: true,
        deliveryDate: days[0].date,
        couriers: [{ courier_id: "qa", name: "QA courier", time_from: "12:00", time_to: "16:00", slots: days[0].slots, days }],
      },
    });
    }
    if (path === "/api/order/create") {
      if (schedule.createError) {
        const error = schedule.createError;
        schedule.createError = "";
        return route.fulfill({ status: 409, json: { error } });
      }
      return route.fulfill({ json: { orderId: "ORD-FIXTURE", displayNumber: 1001, totalAmount: 18 } });
    }
    if (path === "/api/order/confirm") {
      confirms.push(request.postDataJSON());
      if ((schedule.confirmFails ?? 0) > 0) {
        schedule.confirmFails = (schedule.confirmFails ?? 0) - 1;
        return route.fulfill({ status: 503, json: { error: "ORDERS_UNAVAILABLE" } });
      }
      return route.fulfill({ json: { displayNumber: 1001, telegram: true } });
    }
    if (path === "/api/order/payment") return route.fulfill({ json: { status: "pending", finalAmount: 18 } });
    return route.fulfill({ status: 404, json: {} });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Разделы" });
  await nav.getByRole("button", { name: "Каталог", exact: true }).click();
  await page.getByRole("tab", { name: "Жидкости", exact: true }).click();
  await page.locator("article[data-card=catalog]").getByRole("heading", { name: "ELFLIQ" }).click();
  await page.getByRole("button", { name: /^В корзину ·/ }).click();
  await page.locator(".back-btn").click();
  await nav.getByRole("button", { name: /^Корзина(?: |$)/ }).click();
  await page.getByRole("button", { name: "К оформлению" }).click();
  return page.getByRole("dialog");
}

test("можно выбрать сегодня, завтра и послезавтра; заказ уходит с выбранным днём", async ({ page }) => {
  const confirms: Array<Record<string, unknown>> = [];
  const sheet = await openCheckout(page, [
    { date: "2026-12-05", slots: ["13:00", "14:00"] },
    { date: "2026-12-06", slots: ["12:00", "13:00", "14:00"] },
    { date: "2026-12-07", slots: ["15:00"] },
  ], confirms);
  await sheet.getByRole("combobox", { name: "Курьер", exact: true }).selectOption("qa");
  const days = sheet.getByRole("listbox", { name: "День" });
  await expect(days.getByRole("button")).toHaveText(["Сегодня · 05.12", "Завтра · 06.12", "Послезавтра · 07.12"]);
  // Today is selected first, with its first slot.
  await expect(days.getByRole("button", { name: /Сегодня/ })).toHaveClass(/is-on/);
  const times = sheet.getByRole("listbox", { name: "Время" });
  await expect(times.getByRole("button")).toHaveText(["13:00", "14:00"]);

  await days.getByRole("button", { name: /Завтра/ }).click();
  await expect(times.getByRole("button")).toHaveText(["12:00", "13:00", "14:00"]);
  await expect(times.getByRole("button", { name: "12:00" })).toHaveClass(/is-on/);

  await days.getByRole("button", { name: /Послезавтра/ }).click();
  await expect(times.getByRole("button")).toHaveText(["15:00"]);
  await expect(times.getByRole("button", { name: "15:00" })).toHaveClass(/is-on/);

  await sheet.getByRole("button", { name: "Подтвердить заказ" }).click();
  await expect(sheet.getByRole("heading", { name: "Заказ успешно оформлен!" })).toBeVisible();
  await expect(sheet.getByText("Время: Послезавтра · 07.12, 15:00")).toBeVisible();
  expect(confirms).toHaveLength(1);
  expect(confirms[0]).toMatchObject({ courier_id: "qa", delivery_date: "2026-12-07", delivery_time: "15:00" });
});

test("после смены дня выбранное время не остаётся от прошлого дня", async ({ page }) => {
  const confirms: Array<Record<string, unknown>> = [];
  const sheet = await openCheckout(page, [
    { date: "2026-12-05", slots: ["13:00", "14:00"] },
    { date: "2026-12-06", slots: ["12:00", "13:00"] },
    { date: "2026-12-07", slots: ["12:00", "13:00"] },
  ], confirms);
  await sheet.getByRole("combobox", { name: "Курьер", exact: true }).selectOption("qa");
  const times = sheet.getByRole("listbox", { name: "Время" });
  await times.getByRole("button", { name: "14:00" }).click();
  await sheet.getByRole("listbox", { name: "День" }).getByRole("button", { name: /Завтра/ }).click();
  await expect(times.getByRole("button", { name: "12:00" })).toHaveClass(/is-on/);
  await sheet.getByRole("button", { name: "Подтвердить заказ" }).click();
  await expect(sheet.getByText("Время: Завтра · 06.12, 12:00")).toBeVisible();
  expect(confirms[0]).toMatchObject({ delivery_date: "2026-12-06", delivery_time: "12:00" });
});

test("когда смена на сегодня закончилась, выбирается завтра, а сегодня недоступно", async ({ page }) => {
  const confirms: Array<Record<string, unknown>> = [];
  const sheet = await openCheckout(page, [
    { date: "2026-12-05", slots: [] },
    { date: "2026-12-06", slots: ["12:00", "13:00"] },
    { date: "2026-12-07", slots: ["12:00"] },
  ], confirms);
  await sheet.getByRole("combobox", { name: "Курьер", exact: true }).selectOption("qa");
  const days = sheet.getByRole("listbox", { name: "День" });
  await expect(days.getByRole("button", { name: /Сегодня/ })).toBeDisabled();
  await expect(days.getByRole("button", { name: /Завтра/ })).toHaveClass(/is-on/);
  await sheet.getByRole("button", { name: "Подтвердить заказ" }).click();
  await expect(sheet.getByRole("heading", { name: "Заказ успешно оформлен!" })).toBeVisible();
  expect(confirms[0]).toMatchObject({ delivery_date: "2026-12-06", delivery_time: "12:00" });
});

test("сбой обновления расписания не сбрасывает уже выбранную доставку", async ({ page }) => {
  const confirms: Array<Record<string, unknown>> = [];
  const schedule = { fail: false };
  const sheet = await openCheckout(page, [
    { date: "2026-12-05", slots: ["13:00"] },
    { date: "2026-12-06", slots: ["12:00"] },
    { date: "2026-12-07", slots: ["12:00"] },
  ], confirms, schedule);
  await sheet.getByRole("combobox", { name: "Курьер", exact: true }).selectOption("qa");
  const failed = page.waitForResponse((response) => response.url().includes("/api/couriers") && response.status() === 503);
  schedule.fail = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await failed;
  const confirm = sheet.getByRole("button", { name: "Подтвердить заказ" });
  await expect(confirm).toBeEnabled();
  await expect(sheet.getByText("Оформление заказов пока недоступно.")).toHaveCount(0);
  await confirm.click();
  await expect(sheet.getByRole("heading", { name: "Заказ успешно оформлен!" })).toBeVisible();
  expect(confirms[0]).toMatchObject({ courier_id: "qa", delivery_date: "2026-12-05", delivery_time: "13:00" });
});

test("сбой таблицы при подтверждении повторяется один раз и заказ оформляется", async ({ page }) => {
  const confirms: Array<Record<string, unknown>> = [];
  const sheet = await openCheckout(page, [
    { date: "2026-12-05", slots: ["13:00"] },
    { date: "2026-12-06", slots: ["12:00"] },
    { date: "2026-12-07", slots: ["12:00"] },
  ], confirms, { fail: false, confirmFails: 1 });
  await sheet.getByRole("combobox", { name: "Курьер", exact: true }).selectOption("qa");
  await sheet.getByRole("button", { name: "Подтвердить заказ" }).click();
  await expect(sheet.getByRole("heading", { name: "Заказ успешно оформлен!" })).toBeVisible();
  expect(confirms).toHaveLength(2);
});

test("нехватка товара называется прямо, а не общей ошибкой сохранения", async ({ page }) => {
  const confirms: Array<Record<string, unknown>> = [];
  const sheet = await openCheckout(page, [
    { date: "2026-12-05", slots: ["13:00"] },
    { date: "2026-12-06", slots: ["12:00"] },
    { date: "2026-12-07", slots: ["12:00"] },
  ], confirms, { fail: false, createError: "INSUFFICIENT_STOCK" });
  await sheet.getByRole("combobox", { name: "Курьер", exact: true }).selectOption("qa");
  await sheet.getByRole("button", { name: "Подтвердить заказ" }).click();
  await expect(sheet.getByRole("alert")).toContainText("Этого товара уже не хватает");
  expect(confirms).toHaveLength(0);
});
