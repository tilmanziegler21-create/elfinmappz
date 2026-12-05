import { expect, test, type Page } from "@playwright/test";

const rows = [
  { sku: "QA-LQ", name: "QA Frost", category: "liquids", brand: "ELFLIQ", price: 18, stock: 8, active: true },
  { sku: "QA-CART", name: "QA Cartridge", category: "cartridge", brand: "XROS", price: 9, stock: 8, active: true },
];

async function openShop(page: Page, orderApi?: (path: string, body: unknown, key: string | undefined) => { status?: number; json: object }) {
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
    if (path.startsWith("/api/order/") && orderApi) return route.fulfill(orderApi(path, request.postDataJSON(), request.headers()["idempotency-key"]));
    return route.fulfill({ status: 404, json: {} });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Разделы" })).toBeVisible();
}

function nav(page: Page, name: string) {
  return page.getByRole("navigation", { name: "Разделы" }).getByRole("button",
    name === "Корзина" ? { name: /^Корзина(?: |$)/ } : { name, exact: true });
}

async function addBottle(page: Page, count: number) {
  await nav(page, "Каталог").click();
  await page.getByRole("tab", { name: "Жидкости", exact: true }).click();
  await page.locator("article[data-card=catalog]").getByRole("heading", { name: "ELFLIQ" }).click();
  for (let i = 1; i < count; i++) await page.getByRole("button", { name: "Больше", exact: true }).click();
  const buy = page.getByRole("button", { name: /^В корзину ·/ });
  if (count === 3) await expect(buy).toContainText("42,00");
  await buy.click();
  await page.locator(".back-btn").click();
}

async function addSet(page: Page) {
  await nav(page, "Каталог").click();
  await page.getByRole("tab", { name: "Наборы", exact: true }).click();
  await page.getByRole("button", { name: /^Базовый набор/ }).click();
  await page.getByRole("checkbox", { name: "QA Frost" }).click();
  await page.getByRole("button", { name: /^Собрать в корзину/ }).click();
  await expect(page.getByText("Набор добавлен", { exact: true })).toBeVisible();
}

for (const setFirst of [true, false]) {
  test(`одна позиция набора и отдельный SKU, набор ${setFirst ? "до" : "после"} товара`, async ({ page }) => {
    await openShop(page);
    if (setFirst) await addSet(page);
    await addBottle(page, 1);
    if (!setFirst) await addSet(page);
    await nav(page, "Корзина").click();
    const items = page.locator(".cart-item");
    await expect(items).toHaveCount(2);
    await expect(page.locator(".cart-bar")).toContainText("43,00");
    const bundle = items.filter({ hasText: "Базовый набор" });
    await expect(bundle).toContainText("QA Frost");
    await expect(bundle).toContainText("QA Cartridge");
    await bundle.locator(".cart-remove").click();
    await expect(items).toHaveCount(1);
    await expect(page.locator(".cart-bar")).toContainText("18,00");
    await page.locator(".cart-undo").getByRole("button").click();
    await expect(page.locator(".cart-bar")).toContainText("43,00");
    await page.reload();
    await nav(page, "Корзина").click();
    await expect(page.locator(".cart-bar")).toContainText("43,00");
    await expect(items).toHaveCount(2);
  });
}

test("покупатель видит новую сумму до подтверждения и при повторе не создаётся новый заказ", async ({ page }) => {
  const creates: Array<{ key?: string; body: unknown }> = [];
  let confirms = 0;
  await openShop(page, (path, body, key) => {
    if (path === "/api/order/create") {
      creates.push({ key, body });
      if (creates.length === 1) return { status: 409, json: { error: "PRICE_CHANGED", totalAmount: 41 } };
      return { json: { orderId: "ORD-FIXTURE", displayNumber: 1001, totalAmount: 41 } };
    }
    if (path === "/api/order/confirm") {
      confirms++;
      return confirms === 1 ? { status: 503, json: { error: "TRANSIENT" } } : { json: { displayNumber: 1001, telegram: false } };
    }
    if (path === "/api/order/payment") return { json: { status: "pending", finalAmount: 41 } };
    return { status: 404, json: {} };
  });
  await addBottle(page, 3);
  await nav(page, "Корзина").click();
  await expect(page.locator(".cart-bar")).toContainText("42,00");
  await page.getByRole("button", { name: "К оформлению" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("combobox", { name: "Курьер", exact: true }).selectOption("qa");
  const button = sheet.getByRole("button", { name: "Подтвердить заказ" });
  await button.click();
  await expect(sheet.getByRole("alert")).toContainText("Сумма изменилась");
  await expect(sheet.locator("strong.is-total")).toContainText("41,00");
  expect(confirms).toBe(0);
  await button.click();
  await expect(sheet.getByRole("alert")).toContainText("Попробуйте ещё раз");
  await expect(sheet.locator("strong.is-total")).toContainText("41,00");
  await button.click();
  await expect(sheet.getByRole("heading", { name: "Заказ успешно оформлен!" })).toBeVisible();
  await expect(sheet.getByText(/Сумма:.*41,00/)).toBeVisible();
  expect(confirms).toBe(2);
  expect(creates).toHaveLength(2);
  expect(creates[0].key).toBeTruthy();
  expect(creates[1].key).toBe(creates[0].key);
  expect(creates[0].body).toMatchObject({ expectedTotal: 42, items: [{ productId: "QA-LQ", quantity: 3 }] });
  expect(creates[1].body).toMatchObject({ expectedTotal: 41 });
});
