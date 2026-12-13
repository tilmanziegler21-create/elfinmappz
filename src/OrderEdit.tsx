import { useMemo, useRef, useState } from "react";
import { api, ApiError, type ApiEditItem, type ApiOrder } from "./api";
import { shopSection } from "./categoryRules";
import { moneyLocale, useI18n } from "./i18n";
import { cartTitle, orderNumber } from "./lineLabel";
import { catalogVariants, euro, lineKey, lineUnit, priceCart } from "./products";
import { setOffers } from "../shopRules.js";

const listLimit = 30;

function quantities(items: ApiEditItem[]) {
  const total = new Map<string, number>();
  for (const item of items) {
    if (item.components) {
      for (const part of item.components) total.set(part.productId, (total.get(part.productId) ?? 0) + part.quantity);
    } else if (item.productId) total.set(item.productId, (total.get(item.productId) ?? 0) + item.quantity);
  }
  return total;
}

function payload(items: ApiEditItem[]) {
  return items.map((item) => (item.offerId
    ? { offerId: item.offerId, quantity: 1, components: (item.components ?? []).map((part) => ({ productId: part.productId, quantity: part.quantity })) }
    : { productId: item.productId, quantity: item.quantity }));
}

export function OrderEdit({
  order,
  token,
  city,
  onClose,
}: {
  order: ApiOrder;
  token: string;
  city: string;
  onClose: (result: "saved" | "closed" | "stale") => void;
}) {
  const { t, lang } = useI18n();
  const money = moneyLocale(lang);
  const original = useMemo(() => order.items ?? [], [order]);
  const [draft, setDraft] = useState<ApiEditItem[]>(original);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [quoted, setQuoted] = useState<number | null>(null);
  const [stale, setStale] = useState(false);
  const attempt = useRef<{ snapshot: string; key: string } | null>(null);
  const catalog = useMemo(() => catalogVariants(), []);
  const bySku = useMemo(() => new Map(catalog.map((entry) => [entry.variant.id, entry])), [catalog]);
  const before = useMemo(() => quantities(original), [original]);
  const used = quantities(draft);
  const changed = JSON.stringify(payload(draft)) !== JSON.stringify(payload(original));

  function room(sku: string) {
    const stock = bySku.get(sku)?.variant.stock ?? 0;
    return stock + (before.get(sku) ?? 0) - (used.get(sku) ?? 0);
  }

  function update(next: ApiEditItem[]) {
    setDraft(next);
    setQuoted(null);
    setNote(null);
  }

  const preview = useMemo(() => {
    const cart: Record<string, number> = {};
    let sets = 0;
    for (const item of draft) {
      if (item.offerId) {
        const offer = setOffers.find((entry) => entry.id === item.offerId);
        if (!offer) return { total: null, quote: false };
        sets += Math.round(offer.price * 100);
        continue;
      }
      const hit = item.productId ? bySku.get(item.productId) : undefined;
      if (!hit) return { total: null, quote: false };
      const key = lineKey(hit.product.id, hit.variant.id);
      cart[key] = (cart[key] ?? 0) + item.quantity;
    }
    const priced = priceCart(cart);
    return { total: priced.requiresQuote ? null : (Math.round(priced.total * 100) + sets) / 100, quote: priced.requiresQuote };
  }, [draft, bySku]);
  const total = quoted ?? preview.total;

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase().replace(/[^a-z0-9а-яёіїєґäöüß]+/gi, "");
    return catalog.filter(({ product, variant }) => {
      if (variant.availability === "out" || variant.stock <= 0 || shopSection(product.category) === "Наборы") return false;
      if (!needle) return true;
      return cartTitle(product, variant).toLowerCase().replace(/[^a-z0-9а-яёіїєґäöüß]+/gi, "").includes(needle);
    }).slice(0, listLimit);
  }, [catalog, query]);

  function step(sku: string, delta: number) {
    update(draft.map((item) => (item.productId === sku && !item.offerId
      ? { ...item, quantity: Math.max(1, item.quantity + delta) }
      : item)));
  }

  function add(sku: string) {
    const hit = bySku.get(sku);
    if (!hit || room(sku) < 1) return;
    const exists = draft.some((item) => !item.offerId && item.productId === sku);
    update(exists
      ? draft.map((item) => (!item.offerId && item.productId === sku ? { ...item, quantity: item.quantity + 1 } : item))
      : [...draft, { productId: sku, quantity: 1, label: cartTitle(hit.product, hit.variant) }]);
  }

  function fail(reason: unknown) {
    const code = reason instanceof Error ? reason.message : "";
    if (reason instanceof ApiError && code === "PRICE_CHANGED" && typeof reason.data.totalAmount === "number") {
      setQuoted(reason.data.totalAmount);
      setNote(t("edit.priceChanged", { sum: euro(reason.data.totalAmount, money) }));
      return;
    }
    if (code === "ORDER_NOT_EDITABLE") {
      setStale(true);
      setNote(t("edit.notEditable"));
    }
    else if (code === "INSUFFICIENT_STOCK" || code === "PRODUCT_NOT_FOUND") setNote(t("edit.unavailable"));
    else if (code === "LIQUID_QUOTE_REQUIRED") setNote(t("product.qtyInfo"));
    else if (code === "EMPTY_ORDER") setNote(t("edit.emptyOrder"));
    else if (code === "ORDERS_UNAVAILABLE") setNote(t("checkout.ordersUnavailable"));
    else setNote(t("edit.fail"));
  }

  async function save() {
    if (busy || !changed || draft.length === 0 || preview.quote) return;
    setBusy(true);
    setNote(null);
    const body = { orderId: order.orderId, city, items: payload(draft), ...(total != null ? { expectedTotal: total } : {}) };
    const snapshot = JSON.stringify(body);
    if (attempt.current?.snapshot !== snapshot) attempt.current = { snapshot, key: `edit-${crypto.randomUUID()}` };
    try {
      await api("/api/order/edit", { method: "POST", token, body, headers: { "Idempotency-Key": attempt.current.key } });
      onClose("saved");
    } catch (reason) {
      fail(reason);
      setBusy(false);
    }
  }

  return (
    <section className="order-edit" aria-label={t("edit.title", { id: orderNumber(order) })}>
      <h3>{t("edit.title", { id: orderNumber(order) })}</h3>
      <p className="order-edit-hint">{t("edit.hint")}</p>
      <ul className="order-edit-list">
        {draft.map((item) => {
          const sku = item.productId ?? "";
          const stock = bySku.get(sku);
          const set = Boolean(item.offerId);
          const atMax = !set && (!stock || room(sku) < 1);
          return (
            <li key={set ? `set-${item.offerId}-${item.components?.map((part) => part.productId).join(",")}` : sku} className="order-edit-row">
              <span className="order-edit-name">
                {set ? t(`set.${item.offerId}.title`) : stock ? cartTitle(stock.product, stock.variant) : item.label}
                {set ? <small>{(item.components ?? []).map((part) => `${part.label} × ${part.quantity}`).join(", ")}</small> : null}
              </span>
              {set ? <span className="order-edit-qty">1</span> : (
                <div className="qty">
                  <button type="button" onClick={() => step(sku, -1)} disabled={item.quantity <= 1 || busy} aria-label={t("product.less")}>−</button>
                  <span>{item.quantity}</span>
                  <button type="button" onClick={() => step(sku, 1)} disabled={atMax || busy} aria-label={t("product.more")}>+</button>
                </div>
              )}
              <button
                type="button"
                className="btn btn-ghost choice-btn order-edit-remove"
                disabled={draft.length === 1 || busy}
                onClick={() => update(draft.filter((entry) => entry !== item))}
              >
                {t("edit.remove")}
              </button>
            </li>
          );
        })}
      </ul>
      {draft.length === 1 ? <p className="order-edit-hint">{t("edit.emptyOrder")}</p> : null}
      <button type="button" className="btn btn-ghost choice-btn" aria-expanded={adding} onClick={() => setAdding((value) => !value)} disabled={busy}>
        {adding ? t("edit.addHide") : t("edit.add")}
      </button>
      {adding ? (
        <div className="order-edit-add">
          <label className="search">
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("edit.search")}
              aria-label={t("edit.search")}
            />
          </label>
          {matches.length === 0 ? <p className="order-edit-hint">{t("edit.noMatch")}</p> : (
            <ul className="order-edit-list">
              {matches.map(({ product, variant }) => (
                <li key={variant.id} className="order-edit-row">
                  <span className="order-edit-name">
                    {cartTitle(product, variant)}
                    <small>{euro(lineUnit(product.category, variant.price, 1, product.brand), money)}</small>
                  </span>
                  <button type="button" className="btn btn-ghost choice-btn" disabled={room(variant.id) < 1 || busy} onClick={() => add(variant.id)}>
                    {t("edit.addItem")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
      <p className="order-edit-total">{t("edit.total", { sum: preview.quote ? t("product.qtyTalk") : total != null ? euro(total, money) : "—" })}</p>
      {preview.quote ? <p className="order-edit-note" role="alert">{t("product.qtyInfo")}</p> : null}
      {note ? <p className="order-edit-note" role="alert">{note}</p> : null}
      <div className="order-edit-actions">
        <button type="button" className="btn btn-primary choice-btn" onClick={save} disabled={busy || stale || !changed || preview.quote}>
          {t("edit.save")}
        </button>
        <button type="button" className="btn btn-ghost choice-btn" onClick={() => onClose(stale ? "stale" : "closed")} disabled={busy}>{t("edit.cancel")}</button>
      </div>
    </section>
  );
}
