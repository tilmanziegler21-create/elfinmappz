import { expect, test, type Page } from "@playwright/test";

const rows = [
  ["LQ-0027", "Watermelon", "liquids", "ELFLIQ", 3],
  ["LQ-0013", "Blue Razz Ice", "liquids", "ELFLIQ", 3],
  ["LQ-0090", "Turbo Mint", "liquids1", "CHASER LUX", 3],
  ["VOEX-PEPPER-MINT", "Pepper Mint", "liquids", "VOEX", 3],
  ["PD-01", "Black", "PODS", "XROS 6 MINI", 3],
  ["PD-004", "Jelly Green", "PODS", "XROS 6 MINI", 3],
  ["PD-0013", "Cartridge 0.8Om /pack", "CARTRIDGE", "CARTRIDGE XROS", 3],
  ["EL-001", "Cartridge 0.8Om /1pc", "CARTRIDGE", "CARTRIDGE XROS", 3],
  ["EL-0029", "Pink Lemonade", "ELECTRONICS", "VapSolo 80K", 0],
] as const;

async function openShop(page: Page, botUsername: string | null = "elfin_fixture_bot") {
  await page.addInitScript(() => {
    sessionStorage.setItem("elfin-age", "ok");
    sessionStorage.setItem("elfin-catalog-ui", JSON.stringify({
      query: "старый поиск", section: "Жидкости", brand: "ELFLIQ", savedOnly: true, inStock: true,
    }));
  });
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) => route.fulfill({ contentType: "application/javascript", body: "" }));
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET") return route.abort();
    if (url.pathname === "/api/config") return route.fulfill({ json: { city: "HH", devAuth: false, catalog: "sheets", botUsername } });
    if (url.pathname === "/api/couriers") return route.fulfill({ json: { couriers: [] } });
    if (url.pathname === "/api/catalog") return route.fulfill({
      json: {
        source: "sheets",
        products: rows.map(([sku, name, category, brand, stock]) => ({
          id: sku, sku, name, category, brand, stock, price: 18, active: true,
          image: "/products/elfliq-watermelon.png",
        })),
      },
    });
    return route.fulfill({ status: 404, json: {} });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Главная", exact: true })).toBeVisible();
}

test("баннеры главной открывают свои категории и каждый раз сбрасывают фильтры", async ({ page }) => {
  test.setTimeout(60_000);
  await openShop(page);

  const home = page.locator(".home");
  const catalog = page.locator(".catalog-tools");
  const search = catalog.getByRole("textbox", { name: "Поиск" });
  const saved = catalog.getByRole("button", { name: "Избранное", exact: true });
  const stock = page.getByRole("button", { name: "По наличию", exact: true });
  const destinations = [
    ["Новый завоз — открыть жидкости", "Жидкости"],
    ["Всё в одном месте — открыть каталог", "Все"],
    ["Популярное — открыть каталог", "Все"],
    ["Попробуй новинку — открыть устройства", "Одноразки"],
    ["Снова в наличии — открыть жидкости", "Жидкости"],
    ["Жидкости", "Жидкости"],
    ["POD-системы", "POD"],
    ["Картриджи", "Картриджи"],
    ["Одноразки", "Одноразки"],
    ["Наборы", "Наборы"],
    ["Выгодные наборы", "Наборы"],
    ["Весь каталог", "Все"],
    ["Смотреть всё", "Все"],
    ["Новый завоз — открыть жидкости", "Жидкости"],
  ] as const;

  for (const [label, target] of destinations) {
    await home.getByRole("button", { name: label, exact: true }).click();
    await expect(catalog.getByRole("tab", { name: target, exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(search).toHaveValue("");
    await expect(saved).toHaveAttribute("aria-pressed", "false");
    if (target !== "Наборы") await expect(stock).toHaveAttribute("aria-pressed", "false");
    if (target === "Жидкости") {
      await expect(catalog.getByRole("tab", { name: "Все бренды", exact: true })).toHaveAttribute("aria-selected", "true");
    }

    await catalog.getByRole("tab", { name: "Жидкости", exact: true }).click();
    await catalog.getByRole("tab", { name: "ELFLIQ", exact: true }).click();
    await stock.click();
    await search.fill("не найдётся");
    await saved.click();
    await page.getByRole("button", { name: "Главная", exact: true }).click();
  }

  await page.getByRole("button", { name: "Каталог", exact: true }).click();
  await expect(search).toHaveValue("не найдётся");
  await expect(saved).toHaveAttribute("aria-pressed", "true");
  await expect(catalog.getByRole("tab", { name: "ELFLIQ", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("точное фото варианта показывается там, где оно подтверждено, у остальных — общее фото бренда", async ({ page }) => {
  await openShop(page);
  await page.locator(".home-cats").getByRole("button", { name: "Жидкости", exact: true }).click();
  const product = page.locator(".product-page");
  const hero = product.locator(".hero-scene");
  const card = (name: string) => page.locator("article[data-card=catalog]").filter({
    has: page.getByRole("heading", { name, exact: true }),
  });
  const choose = (button: string, option: RegExp) => product.getByRole("button", { name: button, exact: true }).click()
    .then(() => page.getByRole("option", { name: option }).click());
  const back = () => product.locator(".back-btn").click();

  await expect(card("ELFLIQ").locator("img")).toHaveAttribute("src", "/products/elfliq-watermelon.png");
  await expect(card("CHASER LUX").locator("img")).toHaveAttribute("src", "/assets/products/liquids/chaser-lux-turbo-mint.png");
  await card("ELFLIQ").getByRole("button", { name: "Выбрать вкус" }).click();
  await expect(hero.locator("img")).toHaveAttribute("src", "/products/elfliq-watermelon.png");
  await choose("Выбрать вкус", /Watermelon/);
  await expect(hero.locator("img")).toHaveAttribute("src", "/products/elfliq-watermelon.png");
  await choose("Выбрать вкус", /Blue Razz Ice/);
  await expect(hero.locator("img")).toHaveAttribute("src", "/products/elfliq-watermelon.png");
  await back();

  await card("Pepper Mint").getByRole("heading").click();
  await expect(hero.locator("img")).toHaveCount(0);
  await expect(hero.getByText("Нет фото", { exact: true })).toBeVisible();
  await back();

  await page.getByRole("tab", { name: "POD", exact: true }).click();
  await expect(card("XROS 6 MINI")).toContainText("Вариантов: 2");
  await card("XROS 6 MINI").getByRole("button", { name: "Выбрать вариант" }).click();
  await expect(hero.locator("img")).toHaveAttribute("src", "/assets/products/pods/xros-6-mini.png");
  await product.getByRole("button", { name: "Выбрать вариант" }).click();
  const sheet = page.getByRole("dialog", { name: "Вариант", exact: true });
  await expect(sheet.getByRole("textbox", { name: "Поиск варианта" })).toBeVisible();
  await sheet.getByRole("option", { name: /Jelly Green/ }).click();
  await expect(hero.locator("img")).toHaveAttribute("src", "/assets/products/pods/xros-6-mini.png");
  await expect(product.locator(".facts")).toContainText("ВариантJelly Green");
  await expect(product.locator(".facts")).not.toContainText("Вкус");
  await back();

  await page.getByRole("tab", { name: "Картриджи", exact: true }).click();
  await card("CARTRIDGE XROS").getByRole("button", { name: "Выбрать вариант" }).click();
  await expect(hero.locator("img")).toHaveAttribute("src", "/assets/products/pods/xros-08-mesh-4pcs.png");
  await choose("Выбрать вариант", /\/pack/);
  await expect(hero.locator("img")).toHaveAttribute("src", "/assets/products/pods/xros-08-mesh-4pcs.png");
  await choose("Выбрать вариант", /\/1pc/);
  await expect(hero.locator("img")).toHaveAttribute("src", "/assets/products/pods/xros-08-mesh-4pcs.png");
  await expect(product.locator(".facts")).not.toContainText("Вкус");
  await back();

  await page.getByRole("tab", { name: "Одноразки", exact: true }).click();
  await card("VAPSOLO 80K").getByRole("heading").click();
  await expect(hero.locator("img")).toHaveAttribute("src", "/assets/products/devices/vapsolo-quads-80k.png");
});

test("профиль ведёт в настроенный бот и не называет возраст проверенным", async ({ page }) => {
  await openShop(page);
  await page.getByRole("button", { name: "Профиль", exact: true }).click();
  const support = page.getByRole("link", { name: "Поддержка в Telegram" });
  await expect(support).toHaveAttribute("href", "https://t.me/elfin_fixture_bot");
  await expect(support).toHaveAccessibleDescription("Отправьте боту команду /help и выберите «Поддержка».");
  await expect(page.getByText("18+ по отметке пользователя")).toBeVisible();
  await expect(page.getByText("подтверждён", { exact: true })).toHaveCount(0);
});

test("без настроенного бота профиль не предлагает нерабочую ссылку", async ({ page }) => {
  await openShop(page, null);
  await page.getByRole("button", { name: "Профиль", exact: true }).click();
  await expect(page.getByRole("link", { name: "Поддержка в Telegram" })).toHaveCount(0);
  await expect(page.getByText("Ссылка на бота поддержки не настроена.")).toBeVisible();
});
