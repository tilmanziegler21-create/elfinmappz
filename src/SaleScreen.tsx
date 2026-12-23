import { useEffect, useMemo, useState } from "react";
import { lineTitle } from "./catalogLine";
import { isDisposableCategory } from "./categoryRules";
import { euro, giftKey, lineKey, priceCart, type Product, type Variant } from "./products";
import { giftsAllowed, isLiquids1, saleGiftGroup, saleUnitPrice } from "../saleRules.js";
import { SetBuilder } from "./SetBuilder";
import { physicalCart } from "./setBundle";
import { mediaByBrand, mediaBySku } from "./productMedia";

type Mode = "hub" | "liquids" | "disposables" | "chaser" | "sets" | "gift";
type Row = { product: Product; variant: Variant };

const saleSets = [
  { id: "3", title: "XROS 6 Mini + 2 жидкости", price: 45, old: 50 },
  { id: "4", title: "XROS 6 Mini + 2 жидкости + 2 картриджа", price: 54, old: 60 },
  { id: "2", title: "4 картриджа + 2 жидкости", price: 40, old: 45 },
] as const;

function left(endsAt: string) {
  const ms = Math.max(0, Date.parse(endsAt) - Date.now());
  const sec = Math.floor(ms / 1000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(Math.floor(sec / 86400))}д ${pad(Math.floor((sec % 86400) / 3600))}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`;
}

function shot(product: Product, variant: Variant) {
  return mediaBySku(variant.id, variant.label)?.image || mediaByBrand(lineTitle(product), product.id)?.image || product.catalogImage || "";
}

function flavor(product: Product, variant: Variant) {
  return variant.label && variant.label !== "—" ? variant.label : product.flavor || lineTitle(product);
}

export function SaleBanner({ endsAt, onOpen }: { endsAt: string; onOpen: () => void }) {
  const [clock, setClock] = useState(() => left(endsAt));
  useEffect(() => {
    const id = window.setInterval(() => setClock(left(endsAt)), 1000);
    return () => window.clearInterval(id);
  }, [endsAt]);
  return (
    <button type="button" className="sale-timer" onClick={onOpen}>
      <span>До конца распродажи</span>
      <strong>{endsAt ? clock : "1+1=3"}</strong>
    </button>
  );
}

export function SaleScreen({
  products,
  cart,
  endsAt,
  onBack,
  onQty,
  onAddBundle,
  onCart,
  openGift = false,
}: {
  products: Product[];
  cart: Record<string, number>;
  endsAt: string;
  onBack: () => void;
  onQty: (key: string, qty: number) => void;
  onAddBundle: (offerId: string, lines: Record<string, number>) => "added" | "limit";
  onCart: () => void;
  openGift?: boolean;
}) {
  const [mode, setMode] = useState<Mode>("hub");
  const [deal, setDeal] = useState<2 | 4>(2);
  const [giftGroup, setGiftGroup] = useState<"liquids" | "disposables">("liquids");
  const [opened, setOpened] = useState(false);
  const [setOffer, setSetOffer] = useState("");
  const [giftAnim, setGiftAnim] = useState(0);
  useEffect(() => {
    if (!openGift) return;
    const liquidsPaid = products.filter((item) => saleGiftGroup({ category: item.category, brand: item.brand }) === "liquids")
      .flatMap((product) => product.variants.map((variant) => cart[lineKey(product.id, variant.id)] ?? 0))
      .reduce((sum, qty) => sum + qty, 0);
    setGiftGroup(liquidsPaid >= 2 ? "liquids" : "disposables");
    setOpened(false);
    setMode("gift");
  }, [openGift]);
  const used = physicalCart(cart);
  const priced = priceCart(cart);

  const liquids = products.filter((item) => saleGiftGroup({ category: item.category, brand: item.brand }) === "liquids");
  const disposables = products.filter((item) => isDisposableCategory(item.category));
  const chaser = products.filter((item) => isLiquids1(item));
  const pods = products.filter((item) => ["pod", "pods"].includes(item.category.trim().toLowerCase()));
  const cartridges = products.filter((item) => ["cartridge", "cartridges"].includes(item.category.trim().toLowerCase()));
  const setLiquids = products.filter((item) => ["liquids", "liquids1"].includes(item.category.trim().toLowerCase()));

  function rows(list: Product[]): Row[] {
    return list.flatMap((product) => product.variants.map((variant) => ({ product, variant })));
  }

  function paidQty(group: "liquids" | "disposables") {
    return rows(group === "liquids" ? liquids : disposables).reduce((sum, row) => sum + (cart[lineKey(row.product.id, row.variant.id)] ?? 0), 0);
  }

  function giftQty(group: "liquids" | "disposables") {
    return Object.entries(cart).reduce((sum, [key, qty]) => {
      if (!key.startsWith("gift:")) return sum;
      const product = products.find((item) => item.id === key.slice(5).split(":")[0]);
      return product && saleGiftGroup({ category: product.category, brand: product.brand }) === group ? sum + qty : sum;
    }, 0);
  }

  const group = mode === "disposables" ? "disposables" : mode === "gift" ? giftGroup : "liquids";
  const paid = paidQty(group === "disposables" ? "disposables" : "liquids");
  const gifts = giftQty(group === "disposables" ? "disposables" : "liquids");
  const unlocked = giftsAllowed(paid);
  const chaserQty = rows(chaser).reduce((sum, row) => sum + (cart[lineKey(row.product.id, row.variant.id)] ?? 0), 0);
  const paidTotal = rows(group === "disposables" ? disposables : liquids).reduce((sum, row) => {
    const qty = cart[lineKey(row.product.id, row.variant.id)] ?? 0;
    return sum + qty * saleUnitPrice({ category: row.product.category, brand: row.product.brand, price: row.variant.price });
  }, 0);

  const giftChoices = useMemo(() => {
    const source = giftGroup === "liquids" ? liquids : disposables;
    const cheapest = rows(source).reduce((min, row) => {
      const qty = cart[lineKey(row.product.id, row.variant.id)] ?? 0;
      return qty ? Math.min(min, saleUnitPrice({ category: row.product.category, brand: row.product.brand, price: row.variant.price })) : min;
    }, Infinity);
    return rows(source).map((row) => ({
      ...row,
      allowed: row.variant.stock > 0 && saleUnitPrice({ category: row.product.category, brand: row.product.brand, price: row.variant.price }) <= cheapest,
    }));
  }, [cart, disposables, giftGroup, liquids]);

  function change(product: Product, variantId: string, delta: number, gift = false) {
    const key = gift ? giftKey(product.id, variantId) : lineKey(product.id, variantId);
    onQty(key, Math.max(0, (cart[key] ?? 0) + delta));
  }

  function ProductCard({ row, gift = false, cap }: { row: Row; gift?: boolean; cap?: number }) {
    const key = gift ? giftKey(row.product.id, row.variant.id) : lineKey(row.product.id, row.variant.id);
    const qty = cart[key] ?? 0;
    const stockLeft = row.variant.stock - (used[lineKey(row.product.id, row.variant.id)] ?? 0);
    const price = saleUnitPrice({ category: row.product.category, brand: row.product.brand, price: row.variant.price });
    const blocked = gift ? !("allowed" in row ? (row as Row & { allowed: boolean }).allowed : true) || (qty < 1 && (giftsAllowed(paidQty(giftGroup)) - giftQty(giftGroup) < 1 || stockLeft < 1)) : stockLeft < 1 || (cap != null && paid >= cap && qty < 1);
    const image = shot(row.product, row.variant);
    return (
      <article className={qty ? "sale-card is-on" : "sale-card"}>
        <div className="sale-card-art">{image ? <img src={image} alt="" /> : null}</div>
        <strong>{flavor(row.product, row.variant)}</strong>
        {gift ? <span className={qty ? "is-gift" : blocked ? "is-off" : "is-gift"}>{qty ? "0€" : blocked ? "Недоступен" : "Подарок"}</span> : <span>{euro(price)}</span>}
        {qty ? (
          <div className="qty">
            <button type="button" onClick={() => change(row.product, row.variant.id, -1, gift)}>−</button>
            <span>{qty}</span>
            <button type="button" disabled={blocked || stockLeft < 1} onClick={() => change(row.product, row.variant.id, 1, gift)}>+</button>
          </div>
        ) : (
          <button type="button" className="sale-plus" disabled={blocked} onClick={() => change(row.product, row.variant.id, 1, gift)}>+</button>
        )}
      </article>
    );
  }

  if (mode === "sets") {
    const setSum = priced.bundles.reduce((sum, bundle) => sum + bundle.price, 0);
    return (
      <div className="sale-page">
        <header className="sale-head">
          <button type="button" onClick={() => { setSetOffer(""); setMode("hub"); }}>‹</button>
          <h2>Выгодные наборы</h2>
        </header>
        {setOffer ? (
          <SetBuilder pods={pods} liquids={setLiquids} cartridges={cartridges} cart={cart} initialOffer={setOffer} onAddBundle={onAddBundle} />
        ) : (
          <>
            <div className="sale-sets-hero">
              <span>Новогодние наборы</span>
              <strong>от 40 €</strong>
            </div>
            {saleSets.map((item) => (
              <button key={item.id} type="button" className="sale-set" onClick={() => setSetOffer(item.id)}>
                <span>
                  <strong>{item.title}</strong>
                  <em>{item.price}€ <s>{item.old}€</s></em>
                </span>
                <b>+</b>
              </button>
            ))}
          </>
        )}
        {setOffer ? null : (
          <div className="sale-foot">
            <p><span>Наборы в корзине</span><strong>{euro(setSum)}</strong></p>
            <button type="button" className="btn btn-primary" onClick={onCart}>В корзину →</button>
          </div>
        )}
      </div>
    );
  }

  if (mode === "gift") {
    const chosen = giftQty(giftGroup);
    const room = giftsAllowed(paidQty(giftGroup));
    return (
      <div className="sale-page">
        {!opened ? (
          <div className="sale-gift-open">
            <p className="sale-chip">Акция 1+1=3</p>
            <div key={giftAnim} className="sale-box" aria-hidden="true"><i /><b /></div>
            <h2>Ваш подарок разблокирован</h2>
            <p>Выберите бесплатный товар.</p>
            <button type="button" className="btn btn-primary" onClick={() => setOpened(true)}>Выбрать подарок →</button>
            <button type="button" className="sale-replay" onClick={() => setGiftAnim((value) => value + 1)}>Повторить анимацию</button>
          </div>
        ) : (
          <>
            <header className="sale-head">
              <button type="button" onClick={() => setOpened(false)}>‹</button>
              <h2>Выберите подарок</h2>
            </header>
            <p className="sale-avail">Доступно подарков: {room}</p>
            <div className="sale-grid">
              {giftChoices.map((row) => <ProductCard key={giftKey(row.product.id, row.variant.id)} row={row} gift />)}
            </div>
            <div className="sale-foot">
              <p><span>Выбрано {chosen} из {room}</span><strong>0€</strong></p>
              <button type="button" className="btn btn-primary" onClick={onCart}>В корзину →</button>
            </div>
          </>
        )}
      </div>
    );
  }

  if (mode === "chaser") {
    const trio = Math.min(3, chaserQty);
    return (
      <div className="sale-page">
        <header className="sale-head">
          <button type="button" onClick={() => setMode("hub")}>‹</button>
          <h2>CHASER / PUFFY</h2>
        </header>
        <div className="sale-sets-hero">
          <span>Специальные цены</span>
          <strong>3 за 45€</strong>
          <em>Обычная цена 54€ · 1 шт. 16€</em>
        </div>
        <div className="sale-progress">
          <p><span>До цены за 3 шт.</span><b>{trio}/3</b></p>
          <div className="sale-bars">{[0, 1, 2].map((step) => <i key={step} className={step < trio ? "is-on" : ""} />)}</div>
          <small>{chaserQty >= 3 ? "Акционная цена применена" : "Добавьте товары"}</small>
        </div>
        <div className="sale-grid">
          {rows(chaser).map((row) => <ProductCard key={lineKey(row.product.id, row.variant.id)} row={row} />)}
        </div>
        <div className="sale-foot">
          <button type="button" className="btn btn-primary" onClick={onCart}>В корзину →</button>
        </div>
      </div>
    );
  }

  if (mode === "liquids" || mode === "disposables") {
    const list = mode === "disposables" ? disposables : liquids;
    const ready = unlocked > gifts;
    return (
      <div className="sale-page">
        <header className="sale-head">
          <button type="button" onClick={() => setMode("hub")}>‹</button>
          <h2>{mode === "disposables" ? "Одноразки" : "Жидкости"}</h2>
        </header>
        <div className="sale-tabs">
          <button type="button" className={deal === 2 ? "is-on" : ""} onClick={() => setDeal(2)}>1+1=3</button>
          <button type="button" className={deal === 4 ? "is-on" : ""} onClick={() => setDeal(4)}>2+2=6</button>
        </div>
        <div className="sale-progress">
          <p><span>Выберите {deal} товара</span><b>{Math.min(paid, deal)}/{deal}</b></p>
          <div className="sale-bars">{Array.from({ length: deal }, (_, step) => <i key={step} className={step < paid ? "is-on" : ""} />)}</div>
          <small>{ready || paid >= deal ? "Подарок доступен" : "Подарок откроется после выбора"}</small>
        </div>
        <div className="sale-grid">
          {rows(list).filter((row) => row.variant.stock > 0).map((row) => <ProductCard key={lineKey(row.product.id, row.variant.id)} row={row} cap={deal} />)}
        </div>
        {rows(list).every((row) => row.variant.stock <= 0) ? <p className="sale-note">Сейчас нет товаров в наличии.</p> : null}
        <div className="sale-foot">
          <p><span>Выбрано {Math.min(paid, deal)} из {deal}</span><strong>{euro(paidTotal)}</strong></p>
          {ready ? (
            <button type="button" className="btn btn-primary" onClick={() => { setGiftGroup(mode); setOpened(false); setMode("gift"); }}>Открыть подарок</button>
          ) : (
            <button type="button" className="btn btn-primary" disabled>Открыть подарок</button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="sale-page">
      <header className="sale-head">
        <button type="button" onClick={onBack}>‹</button>
        <h2>Страница распродажи</h2>
      </header>
      <SaleBanner endsAt={endsAt} onOpen={() => undefined} />
      <button type="button" className="sale-offer" onClick={() => setMode("liquids")}>
        <i>◇</i><span><strong>Жидкости</strong><em>36€ за 3 шт. · 72€ за 6 шт.</em></span><b>1+1=3</b>
      </button>
      <button type="button" className="sale-offer" onClick={() => setMode("disposables")}>
        <i>▣</i><span><strong>Одноразки</strong><em>Третий товар в подарок</em></span><b>1+1=3</b>
      </button>
      <button type="button" className="sale-offer" onClick={() => setMode("chaser")}>
        <i>○</i><span><strong>CHASER / PUFFY</strong><em>3 шт. — 45€</em></span><b>16€ ›</b>
      </button>
      <button type="button" className="sale-offer" onClick={() => setMode("sets")}>
        <i>□</i><span><strong>Выгодные наборы</strong><em>3 предложения</em></span><b>от 40€ ›</b>
      </button>
    </div>
  );
}
