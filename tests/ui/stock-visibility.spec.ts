import { expect, test, type Page } from "@playwright/test";

const rows = [
  { sku: "QA-1", name: "QA Frost", category: "liquids", brand: "ELFLIQ", price: 18, stock: 6, active: true },
  { sku: "QA-2", name: "QA Berry", category: "liquids", brand: "ELFLIQ", price: 18, stock: 1, active: true },
];

async function open(page: Page, status: string) {
  await page.addInitScript(() => sessionStorage.setItem("elfin-age", "ok"));
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/config") return route.fulfill({ json: { city: "HH", catalog: "sheets", devAuth: true, ordersAvailable: true, paymentMethods: ["cash"] } });
    if (path === "/api/auth/dev") return route.fulfill({ json: { token: "qa", city: "HH", user: { tgId: "123456789", username: "qa", firstName: "QA", status } } });
    if (path === "/api/catalog") return route.fulfill({ json: { source: "sheets", products: rows } });
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto("/");
  await expect(page.locator(".splash")).toHaveCount(0);
  await page.getByRole("navigation").getByRole("button", { name: "Каталог", exact: true }).click();
}

test("покупатель не видит количество на складе", async ({ page }) => {
  await open(page, "customer");
  const card = page.locator("article[data-card=catalog]").first();
  await expect(card.locator(".stock")).toHaveText("В наличии");
  await card.getByRole("button", { name: "Выбрать вкус" }).click();
  await page.locator(".product-page").getByRole("button", { name: "Выбрать вкус" }).click();
  await expect(page.getByRole("option", { name: /QA Berry/ })).not.toContainText("· 1");
  await expect(page.getByRole("option", { name: /QA Frost/ })).not.toContainText("· 6");
});

for (const status of ["courier", "admin"]) {
  test(`${status} видит количество на складе`, async ({ page }) => {
    await open(page, status);
    const card = page.locator("article[data-card=catalog]").first();
    await expect(card.locator(".stock")).toHaveText("В наличии · 7");
    await card.getByRole("button", { name: "Выбрать вкус" }).click();
    await page.locator(".product-page").getByRole("button", { name: "Выбрать вкус" }).click();
    await expect(page.getByRole("option", { name: /QA Berry/ })).toContainText("· 1");
    await expect(page.getByRole("option", { name: /QA Frost/ })).toContainText("· 6");
  });
}
