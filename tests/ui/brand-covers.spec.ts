import { expect, test } from "@playwright/test";

test("обложки VOEX (флакон) и ELFBAR Duke (устройство), у Pepper Mint чужой флакон не показывается", async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem("elfin-age", "ok"));
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/config") return route.fulfill({ json: { city: "HH", catalog: "sheets", devAuth: true, ordersAvailable: true, paymentMethods: ["cash"] } });
    if (path === "/api/auth/dev") return route.fulfill({ json: { token: "qa", city: "HH", user: { tgId: "123456789", username: "qa", firstName: "QA", status: "customer" } } });
    if (path === "/api/catalog") {
      return route.fulfill({ json: { source: "sheets", products: [
        { sku: "VX-1", name: "Blueberry Bubble Gum", category: "liquids", brand: "VOEX", price: 18, stock: 4, active: true },
        { sku: "VX-2", name: "Mint Ice", category: "liquids", brand: "VOEX", price: 18, stock: 4, active: true },
        { sku: "VOEX-PEPPER-MINT", name: "Pepper Mint", category: "liquids", brand: "VOEX", price: 18, stock: 4, active: true },
        { sku: "DK-1", name: "Blackberry Ice", category: "devices", brand: "ELFBAR DUKE", price: 20, stock: 3, active: true },
        { sku: "DK-2", name: "Blue Razz", category: "devices", brand: "ELFBAR DUKE", price: 20, stock: 3, active: true },
      ] } });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto("/");
  await expect(page.locator(".splash")).toHaveCount(0);
  await page.getByRole("navigation").getByRole("button", { name: "Каталог", exact: true }).click();
  const card = (title: string) => page.locator("article[data-card=catalog]").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
  await expect(card("VOEX").locator("img")).toHaveAttribute("src", "/assets/products/liquids/voex-bottle.png");
  await expect(card("Pepper Mint").locator("img")).toHaveCount(0);
  await page.getByRole("tab", { name: "Одноразки", exact: true }).click();
  await expect(card("ELFBAR DUKE").locator("img")).toHaveAttribute("src", "/assets/products/devices/elfbar-duke.png");
});
