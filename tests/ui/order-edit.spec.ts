import { expect, test, type Page } from "@playwright/test";

const rows = [
  { sku: "QA-LQ", name: "QA Frost", category: "liquids", brand: "ELFLIQ", price: 18, stock: 8, active: true },
  { sku: "QA-LQ2", name: "QA Berry", category: "liquids", brand: "ELFLIQ", price: 18, stock: 8, active: true },
  { sku: "QA-CART", name: "QA Cartridge", category: "cartridge", brand: "XROS", price: 9, stock: 8, active: true },
];

function historyOrder(extra: Record<string, unknown> = {}) {
  return {
    orderId: "ORD-QA",
    displayNumber: 1001,
    status: "pending",
    totalAmount: 18,
    finalAmount: null,
    deliveryMethod: "courier",
    time: "13:00",
    date: "2026-12-05",
    place: "QA street",
    comment: "",
    courierId: "qa",
    username: "qa_user",
    lines: [{ name: "QA Frost", variant: "", qty: 1, brand: "ELFLIQ", text: "ELFLIQ — QA Frost × 1" }],
    units: 1,
    editable: true,
    items: [{ productId: "QA-LQ", quantity: 1, label: "ELFLIQ — QA Frost" }],
    ...extra,
  };
}

async function openOrders(page: Page, handler: (path: string, body: unknown, key: string | undefined) => { status?: number; json: object }, order = historyOrder()) {
  await page.addInitScript(() => sessionStorage.setItem("elfin-age", "ok"));
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.route("**/api/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/config") return route.fulfill({ json: { city: "HH", catalog: "sheets", devAuth: true, ordersAvailable: true, paymentMethods: ["cash"] } });
    if (path === "/api/auth/dev") return route.fulfill({ json: { token: "qa", city: "HH", user: { tgId: "123456789", username: "qa", firstName: "QA", status: "customer" } } });
    if (path === "/api/catalog") return route.fulfill({ json: { source: "sheets", products: rows } });
    if (path === "/api/couriers") return route.fulfill({
      json: { ordersAvailable: true, deliveryDate: "2026-12-05", couriers: [{ courier_id: "qa", name: "QA courier", time_from: "12:00", time_to: "16:00", slots: ["13:00"] }] },
    });
    if (path === "/api/order/history") return route.fulfill({ json: { orders: [order] } });
    if (path === "/api/order/edit") return route.fulfill(handler(path, request.postDataJSON(), request.headers()["idempotency-key"]));
    return route.fulfill({ status: 404, json: {} });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Разделы" })).toBeVisible();
  await page.getByRole("navigation", { name: "Разделы" }).getByRole("button", { name: "Заказы", exact: true }).click();
  await page.getByRole("button", { name: "Подробнее" }).first().click();
}

test("покупатель добавляет позицию в ожидающий заказ и сохраняет", async ({ page }) => {
  const calls: Array<{ body: any; key?: string }> = [];
  await openOrders(page, (_path, body, key) => {
    calls.push({ body, key });
    return { json: { success: true, changed: true, orderId: "ORD-QA", totalAmount: 27, finalAmount: null } };
  });
  await page.getByRole("button", { name: "Изменить заказ" }).click();
  const editor = page.locator(".order-edit");
  await expect(editor).toContainText("ELFLIQ — QA Frost");
  await expect(editor.getByRole("button", { name: "Сохранить изменения" })).toBeDisabled();
  await editor.getByRole("button", { name: "Добавить товар" }).click();
  await editor.getByRole("searchbox", { name: "Поиск товара" }).fill("cartridge");
  await editor.locator(".order-edit-add").getByRole("button", { name: "Добавить", exact: true }).click();
  await expect(editor.locator(".order-edit-total")).toContainText("27,00");
  await editor.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(page.getByText("Заказ изменён. Курьер получит обновлённый состав.")).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(calls[0].body).toEqual({
    orderId: "ORD-QA",
    city: "HH",
    expectedTotal: 27,
    items: [{ productId: "QA-LQ", quantity: 1 }, { productId: "QA-CART", quantity: 1 }],
  });
  expect(calls[0].key).toMatch(/^edit-/);
});

test("правка: нельзя убрать последнюю позицию, цена по лестнице, устаревшая сумма подтверждается заново", async ({ page }) => {
  const bodies: any[] = [];
  await openOrders(page, (_path, body) => {
    bodies.push(body);
    if (bodies.length === 1) return { status: 409, json: { error: "PRICE_CHANGED", totalAmount: 33 } };
    return { json: { success: true, changed: true, orderId: "ORD-QA", totalAmount: 33, finalAmount: null } };
  });
  await page.getByRole("button", { name: "Изменить заказ" }).click();
  const editor = page.locator(".order-edit");
  await expect(editor.getByRole("button", { name: "Убрать" })).toBeDisabled();
  await editor.getByRole("button", { name: "Больше", exact: true }).click();
  await expect(editor.locator(".order-edit-total")).toContainText("32,00");
  await editor.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(editor).toContainText("Сумма изменилась: 33,00");
  await expect(editor.locator(".order-edit-total")).toContainText("33,00");
  await editor.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(page.getByText("Заказ изменён. Курьер получит обновлённый состав.")).toBeVisible();
  expect(bodies.map((body) => body.expectedTotal)).toEqual([32, 33]);
});

test("кнопки правки нет, если заказ уже нельзя менять", async ({ page }) => {
  await openOrders(page, () => ({ json: {} }), historyOrder({ status: "assigned", editable: false, items: undefined }));
  await expect(page.getByRole("button", { name: "Изменить заказ" })).toHaveCount(0);
});

test("заказ принят курьером во время правки: показано сообщение и список обновляется", async ({ page }) => {
  await openOrders(page, () => ({ status: 409, json: { error: "ORDER_NOT_EDITABLE" } }));
  await page.getByRole("button", { name: "Изменить заказ" }).click();
  const editor = page.locator(".order-edit");
  await editor.getByRole("button", { name: "Больше", exact: true }).click();
  await editor.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(editor).toContainText("Заказ уже нельзя изменить");
  await expect(editor.getByRole("button", { name: "Сохранить изменения" })).toBeDisabled();
});
