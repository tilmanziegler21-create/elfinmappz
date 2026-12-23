import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { CrystalIllustration } from "./CrystalIllustration";
import { EmptyState } from "./EmptyState";
import { api, ApiError, type ApiCourier, type AuthPhase, type SessionUser } from "./api";
import { courierChatLink } from "./telegram";
import { cartTitle, orderNumber } from "./lineLabel";
import { priceCart, euro } from "./products";
import { tapSpring } from "./motion";
import { moneyLocale, useI18n } from "./i18n";

type CreatedOrder = { orderId: string; displayNumber?: number | null; totalAmount: number; pricePending?: boolean };
type Meeting = { courierId: string; courierName: string; method: "courier" | "pickup"; date: string; time: string };
type Attempt = { snapshot: string; key: string; created?: CreatedOrder; meeting?: Meeting };
const ATTEMPT_KEY = "elfin-checkout-attempt";

// Today, tomorrow and the day after: the server sends them as `days`; an older server only knows today.
function courierDays(courier: ApiCourier, today: string) {
  return courier.days ?? (today ? [{ date: today, slots: courier.slots }] : []);
}

function storedAttempts(): Attempt[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(ATTEMPT_KEY) || "[]");
    if (Array.isArray(saved)) return saved.filter((item) => typeof item?.snapshot === "string" && typeof item.key === "string");
  } catch { /* private mode */ }
  return [];
}

function storeAttempt({ snapshot, key, meeting }: Attempt) {
  try {
    const others = storedAttempts().filter((item) => item.snapshot !== snapshot);
    sessionStorage.setItem(ATTEMPT_KEY, JSON.stringify([...others, { snapshot, key, meeting }]));
  } catch { /* private mode */ }
}

function savedAttempt(snapshot: string): Attempt {
  const saved = storedAttempts().find((item) => item.snapshot === snapshot);
  if (saved) return saved;
  const attempt = { snapshot, key: `checkout-${crypto.randomUUID()}` };
  storeAttempt(attempt);
  return attempt;
}

function clearAttempt(snapshot: string) {
  try {
    const others = storedAttempts().filter((item) => item.snapshot !== snapshot);
    if (others.length) sessionStorage.setItem(ATTEMPT_KEY, JSON.stringify(others));
    else sessionStorage.removeItem(ATTEMPT_KEY);
  } catch { /* private mode */ }
}

export function CheckoutScreen({
  cart,
  token,
  city,
  user,
  verified = false,
  authPhase = "unauthenticated",
  payments = ["cash"],
  botUrl = null,
  invitePoints = 0,
  couriers,
  ordersAvailable,
  deliveryDate,
  onClearCart,
  onCatalog,
  onHome,
  onOrders,
  onClose,
  authFailed = false,
}: {
  cart: Record<string, number>;
  token: string;
  city: string;
  user: SessionUser;
  verified?: boolean;
  authPhase?: AuthPhase;
  payments?: string[];
  botUrl?: string | null;
  invitePoints?: number;
  couriers: ApiCourier[];
  ordersAvailable: boolean;
  deliveryDate: string;
  onClearCart: (purchased: Record<string, number>) => void;
  onCatalog: () => void;
  onHome?: () => void;
  onOrders: () => void;
  onClose?: () => void;
  authFailed?: boolean;
}) {
  const reduce = useReducedMotion();
  const { t, lang } = useI18n();
  const money = moneyLocale(lang);
  const priced = priceCart(cart);
  const [spendPoints, setSpendPoints] = useState(false);
  const liquidLine = priced.lines.find((line) => line.bucket === "liquids");
  const pointsOff = spendPoints && invitePoints >= 70 && liquidLine && !priced.requiresQuote ? liquidLine.unitPrice : 0;
  const payable = Math.max(0, Math.round((priced.total - pointsOff) * 100) / 100);
  const lines = priced.lines;
  const positions = lines.length + priced.bundles.length;
  const toItem = (line: { variant: { id: string }; qty: number; gift?: boolean }) => ({ productId: line.variant.id, quantity: line.qty, gift: Boolean(line.gift) });
  const items = [...lines.map(toItem), ...priced.bundles.map((bundle) => ({
    offerId: bundle.offerId,
    quantity: 1,
    components: bundle.components.map(toItem),
  }))];
  const snapshot = JSON.stringify([user.tgId, city, items, priced.bundles.map((bundle) => bundle.key)]);
  const attempt = useRef<Attempt | null>(null);
  const retryMeeting = (attempt.current?.snapshot === snapshot ? attempt.current : storedAttempts().find((item) => item.snapshot === snapshot))?.meeting;
  const submitting = useRef(false);
  const [quotedTotal, setQuotedTotal] = useState<{ snapshot: string; total: number } | null>(null);
  const total = quotedTotal?.snapshot === snapshot ? quotedTotal.total : payable;
  const [fulfillment, setFulfillment] = useState<"delivery" | "pickup">("delivery");
  const [courierId, setCourierId] = useState("");
  const courier = couriers.find((item) => item.courier_id === courierId) ?? null;
  const days = courier ? courierDays(courier, deliveryDate) : [];
  const [selection, setSelection] = useState({ date: "", time: "" });
  const slots = days.find((item) => item.date === selection.date)?.slots ?? [];
  const time = slots.includes(selection.time) ? selection.time : "";
  const [payment, setPayment] = useState("cash");
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<"form" | "loading" | "done">("form");
  const [orderId, setOrderId] = useState<string | null>(null);
  const [displayNumber, setDisplayNumber] = useState<number | null>(null);
  const [doneTotal, setDoneTotal] = useState(total);
  const [doneMeeting, setDoneMeeting] = useState({ courier: "", time: "" });
  const [noticePending, setNoticePending] = useState(false);
  const [writeCourier, setWriteCourier] = useState<{ url?: string; start?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const signedOut = !verified && (!token || authPhase === "expired" || authPhase === "error" || authFailed);
  const telegramGate = !(Boolean(user.tgId) && !signedOut);
  const slotsAvailable = couriers.some((item) => courierDays(item, deliveryDate).some((day) => day.slots.length > 0));
  const checkoutBlocked = busy || telegramGate || (!retryMeeting && (!ordersAvailable || !slotsAvailable));

  function setTime(next: string) {
    setSelection({ date: selection.date, time: next });
    setError(null);
  }

  function chooseDay(date: string) {
    setSelection({ date, time: days.find((item) => item.date === date)?.slots[0] ?? "" });
    setError(null);
  }

  function chooseCourier(id: string) {
    const next = couriers.find((item) => item.courier_id === id);
    const first = next ? courierDays(next, deliveryDate).find((item) => item.slots.length > 0) : undefined;
    setCourierId(id);
    setSelection({ date: first?.date ?? "", time: first?.slots[0] ?? "" });
    setError(null);
  }

  useEffect(() => {
    if (retryMeeting || !selection.time || time) return;
    setError(t("checkout.needTime"));
  }, [retryMeeting, selection.time, time, t]);

  function dayLabel(date: string) {
    const index = days.findIndex((item) => item.date === date);
    const name = index === 0 ? t("checkout.dayToday") : index === 1 ? t("checkout.dayTomorrow") : index === 2 ? t("checkout.dayAfter") : "";
    const [, month, day] = date.split("-");
    return [name, month && day ? `${day}.${month}` : date].filter(Boolean).join(" · ");
  }

  function reportCheckout(code: string) {
    const requestId = attempt.current?.key ?? `checkout-${crypto.randomUUID()}`;
    void api("/api/order/trace", {
      method: "POST",
      headers: { "x-request-id": requestId },
      body: { stage: "CHECKOUT_SUBMIT", code },
    }).catch(() => undefined);
  }

  async function submit() {
    if (submitting.current || phase === "loading" || !positions) return;
    if (telegramGate) {
      reportCheckout(!token ? "NO_BEARER" : "AUTH_PHASE");
      setError(authFailed || authPhase === "expired" || authPhase === "error"
        ? t("checkout.auth")
        : t("checkout.gate"));
      return;
    }
    if (!retryMeeting && (!ordersAvailable || !deliveryDate)) {
      setError(t("checkout.ordersUnavailable"));
      return;
    }
    if (!payments.includes(payment)) {
      reportCheckout("PAYMENT_UNAVAILABLE");
      setError(t("checkout.badPay"));
      return;
    }
    if (!retryMeeting && !courier) {
      reportCheckout("NO_COURIER");
      setError(t("checkout.needCourier"));
      return;
    }
    if (!retryMeeting && !time) {
      reportCheckout("NO_SLOT");
      setError(t("checkout.needTime"));
      return;
    }
    const meeting = retryMeeting ?? {
      courierId: courier?.courier_id || "",
      courierName: courier?.name || "",
      method: fulfillment === "delivery" ? "courier" : "pickup",
      date: selection.date,
      time,
    } satisfies Meeting;
    setError(null);
    submitting.current = true;
    setBusy(true);
    setPhase("loading");
    const current = attempt.current?.snapshot === snapshot ? attempt.current : savedAttempt(snapshot);
    attempt.current = current;
    let orderConfirmed = false;
    const onceMore = async <T,>(run: () => Promise<T>): Promise<T> => {
      try {
        return await run();
      } catch (reason) {
        const message = reason instanceof Error ? reason.message : "";
        if (message !== "Сервер не ответил." && message !== "ORDERS_UNAVAILABLE" && message !== "ORDER_IN_PROGRESS") throw reason;
        await new Promise((resolve) => setTimeout(resolve, 400));
        return run();
      }
    };
    try {
      let placed = current.created;
      if (!placed) {
        const created = await onceMore(() => api<CreatedOrder>("/api/order/create", {
          method: "POST",
          token,
          headers: { "Idempotency-Key": current.key, "x-request-id": current.key },
          body: {
            city,
            promoCode: "",
            expectedTotal: priced.requiresQuote ? null : total,
            spendPoints: pointsOff > 0,
            items,
          },
        }));
        if (!created.orderId || (!created.pricePending && !Number.isFinite(created.totalAmount))) throw new Error("INVALID_ORDER_RESPONSE");
        current.created = created;
        placed = created;
        if (!created.pricePending && Math.round(created.totalAmount * 100) !== Math.round(total * 100)) {
          throw new ApiError("PRICE_CHANGED", { totalAmount: created.totalAmount });
        }
      }
      setQuotedTotal({ snapshot, total: placed.totalAmount });
      current.meeting = meeting;
      storeAttempt(current);
      const confirmed = await onceMore(() => api<{ telegram?: boolean; displayNumber?: number | null; writeCourier?: { url?: string; start?: string } }>("/api/order/confirm", {
        method: "POST",
        token,
        headers: { "x-request-id": current.key },
        body: {
          orderId: placed.orderId,
          city,
          deliveryMethod: meeting.method,
          courier_id: meeting.courierId,
          delivery_date: meeting.date,
          delivery_time: meeting.time,
          courierData: { address: "", comment: "" },
        },
      }));
      orderConfirmed = true;
      setDisplayNumber(confirmed.displayNumber ?? placed.displayNumber ?? null);
      setNoticePending(confirmed.telegram === false);
      setWriteCourier(confirmed.writeCourier ?? null);
      const paid = await onceMore(() => api<{ finalAmount?: number | null; status?: string }>("/api/order/payment", {
        method: "POST",
        token,
        body: { orderId: placed.orderId, city, paymentMethod: payment, bonusApplied: 0 },
      }));
      if (paid.status === "cancelled") throw new ApiError("ORDER_CANCELLED", {});
      setDoneTotal(typeof paid.finalAmount === "number" && Number.isFinite(paid.finalAmount) ? paid.finalAmount : placed.totalAmount);
      setOrderId(placed.orderId);
      setDoneMeeting({
        courier: meeting.courierName,
        time: !meeting.date || meeting.date === deliveryDate ? meeting.time : `${dayLabel(meeting.date)}, ${meeting.time}`,
      });
      setPhase("done");
      clearAttempt(snapshot);
      attempt.current = null;
      setQuotedTotal(null);
      onClearCart(cart);
    } catch (reason) {
      setPhase("form");
      const message = reason instanceof Error ? reason.message : "";
      if (["SLOT_UNAVAILABLE", "ORDERS_UNAVAILABLE", "INSUFFICIENT_STOCK", "Выберите курьера", "Выберите время", "CONFIRM_CONFLICT"].includes(message) && !orderConfirmed) {
        delete current.meeting;
        storeAttempt(current);
      }
      if (reason instanceof ApiError && message === "PRICE_CHANGED" && typeof reason.data.totalAmount === "number" && Number.isFinite(reason.data.totalAmount)) {
        setQuotedTotal({ snapshot, total: reason.data.totalAmount });
      }
      if (message === "ORDER_EXPIRED" || message === "ORDER_CANCELLED") {
        attempt.current = null;
        clearAttempt(snapshot);
        setQuotedTotal(null);
      }
      if (message === "Сервер не ответил.") reportCheckout("SERVER_UNREACHABLE");
      setError(orderConfirmed && message !== "ORDER_CANCELLED" ? t("checkout.paymentRetry") : checkoutNotice(message, t));
    } finally {
      setBusy(false);
      submitting.current = false;
    }
  }

  if (phase === "done" && orderId && positions === 0) {
    const writeHref = courierChatLink(writeCourier, botUrl);
    return (
      <div className="empty-state">
        <div className="empty-crystal">
          <span className="empty-glow" />
          <span className="empty-float">
            <CrystalIllustration variant="orders" />
          </span>
        </div>
        <h2 className="empty-title">{t("checkout.done")}</h2>
        <p className="empty-text">{t("checkout.order", { id: orderNumber({ displayNumber, orderId }) })}</p>
        <p className="empty-text">{t("checkout.status")}</p>
        <p className="empty-text">{t("checkout.courierLine", { name: doneMeeting.courier || t("checkout.assigned") })}</p>
        <p className="empty-text">{t("checkout.when", { time: doneMeeting.time })}</p>
        <p className="empty-text">{t("checkout.sum", { sum: euro(doneTotal, money) })}</p>
        {noticePending ? <p className="checkout-note">{t("checkout.notice")}</p> : null}
        <div className="empty-actions">
          {writeHref ? <a className="btn btn-primary empty-cta" href={writeHref} target="_blank" rel="noopener noreferrer">{t("checkout.write")}</a> : null}
          <button type="button" className="btn btn-ghost empty-cta" onClick={onOrders}>{t("checkout.myOrders")}</button>
          <button type="button" className="btn btn-ghost empty-cta" onClick={onHome || onCatalog}>{t("checkout.home")}</button>
        </div>
      </div>
    );
  }

  if (!positions) {
    return (
      <EmptyState
        variant="cart"
        title={t("cart.empty")}
        description={t("checkout.emptyText")}
        primaryAction={{ label: t("cart.toCatalog"), onClick: onCatalog }}
      />
    );
  }

  if (phase === "loading") {
    return (
      <div className="empty-state">
        <div className="empty-crystal">
          <span className="empty-glow" />
          <span className="empty-float">
            <CrystalIllustration variant="orders" />
          </span>
        </div>
        <h2 className="empty-title">{t("checkout.loading")}</h2>
        <p className="empty-text">{t("checkout.loadingText")}</p>
      </div>
    );
  }

  return (
    <div className="checkout-page order-sheet">
      {onClose ? (
        <div className="sheet-head">
          <span className="sheet-grip" aria-hidden="true" />
          <button type="button" className="sheet-close" onClick={onClose}>{t("checkout.close")}</button>
        </div>
      ) : null}
      <div className="checkout-scroll">
        <div className="order-seg" role="group" aria-label={t("checkout.method")}>
          <button type="button" className={fulfillment === "pickup" ? "is-on" : ""} disabled={Boolean(retryMeeting)} onClick={() => { setFulfillment("pickup"); setError(null); }}>{t("checkout.pickup")}</button>
          <button type="button" className={fulfillment === "delivery" ? "is-on" : ""} disabled={Boolean(retryMeeting)} onClick={() => { setFulfillment("delivery"); setError(null); }}>{t("checkout.delivery")}</button>
        </div>
        <div className="checkout-card">
          {priced.bundles.map((bundle) => (
            <div className="checkout-line" key={bundle.key}>
              <span>{t(`set.${bundle.offerId}.title`)} · {bundle.components.map((line) => `${cartTitle(line.product, line.variant)} × ${line.qty}`).join(", ")}</span>
              <strong>1</strong>
            </div>
          ))}
          {lines.map((line) => (
            <div className="checkout-line" key={line.key}>
              <span>{cartTitle(line.product, line.variant)}</span>
              <strong>{line.qty}</strong>
            </div>
          ))}
        </div>
        {authPhase === "initializing" ? <p className="cart-caption">{t("checkout.checking")}</p> : null}
        {user.tgId && !signedOut ? (
          <div className="facts">
            <div className="fact"><span>Telegram ID</span><strong>{user.tgId}</strong></div>
          </div>
        ) : null}
        <div className="order-block">
          <label className={courierId ? "order-field is-set" : "order-field"}>
            <span>{t("checkout.courier")}</span>
            <select value={courierId} onChange={(event) => chooseCourier(event.target.value)} disabled={Boolean(retryMeeting)}>
              <option value="">{t("checkout.pickCourier")}</option>
              {retryMeeting && !courier ? <option value={retryMeeting.courierId}>{retryMeeting.courierName}</option> : null}
              {couriers.map((item) => (
                <option key={item.courier_id} value={item.courier_id} disabled={!courierDays(item, deliveryDate).some((day) => day.slots.length > 0)}>{item.name} · {item.time_from}–{item.time_to}</option>
              ))}
            </select>
          </label>
          {retryMeeting?.date || days.length > 1 ? (
            <label className={selection.date || retryMeeting?.date ? "order-field is-set" : "order-field"}>
              <span>{t("checkout.day")}</span>
              <select value={retryMeeting?.date ?? selection.date} onChange={(event) => chooseDay(event.target.value)} disabled={Boolean(retryMeeting) || !courier}>
                <option value="">{courier ? t("checkout.day") : t("checkout.timeFirst")}</option>
                {retryMeeting?.date && !days.some((item) => item.date === retryMeeting.date) ? <option value={retryMeeting.date}>{dayLabel(retryMeeting.date)}</option> : null}
                {days.map((day) => <option key={day.date} value={day.date} disabled={!day.slots.length}>{dayLabel(day.date)}</option>)}
              </select>
              {!retryMeeting && days.length > 0 ? (
                <div className="time-picks" role="listbox" aria-label={t("checkout.day")}>
                  {days.map((day) => (
                    <button key={day.date} type="button" className={selection.date === day.date ? "is-on" : ""} disabled={!day.slots.length} onClick={() => chooseDay(day.date)}>{dayLabel(day.date)}</button>
                  ))}
                </div>
              ) : null}
            </label>
          ) : null}
          <label className={time || retryMeeting ? "order-field is-set" : "order-field"}>
            <span>{t("checkout.time")}</span>
            <select value={retryMeeting?.time ?? time} onChange={(event) => setTime(event.target.value)} disabled={Boolean(retryMeeting) || !courier || !slots.length}>
              <option value="">{courier ? t("checkout.time") : t("checkout.timeFirst")}</option>
              {retryMeeting && !slots.includes(retryMeeting.time) ? <option value={retryMeeting.time}>{retryMeeting.time}</option> : null}
              {slots.map((slot) => <option key={slot} value={slot}>{slot}</option>)}
            </select>
            {!retryMeeting && slots.length > 0 ? (
              <div className="time-picks" role="listbox" aria-label={t("checkout.time")}>
                {slots.map((slot) => (
                  <button key={slot} type="button" className={time === slot ? "is-on" : ""} onClick={() => setTime(slot)}>{slot}</button>
                ))}
              </div>
            ) : null}
          </label>
        </div>
      </div>
      <div className="order-dock">
        <p className="checkout-error" role={error ? "alert" : undefined}>{error ?? ""}</p>
        {telegramGate ? <p className="checkout-note">{authPhase === "expired" || authPhase === "error" || authFailed ? t("checkout.auth") : t("checkout.gate")}{botUrl && /^https:\/\/t\.me\/(?!\d+$)[A-Za-z0-9_]{5,32}$/.test(botUrl) ? <> <a href={botUrl} target="_blank" rel="noopener noreferrer">{t("checkout.openTg")}</a></> : null}</p> : null}
        {!telegramGate && !retryMeeting && !ordersAvailable ? <p className="checkout-note">{t("checkout.ordersUnavailable")}</p> : null}
        {!telegramGate && !retryMeeting && ordersAvailable && !slotsAvailable ? <p className="checkout-note">{t("checkout.slotsUnavailable")}</p> : null}
        <div className="pay-row" role="group" aria-label={t("checkout.pay")}>
          <button type="button" className={payment === "cash" ? "pay-tile is-on" : "pay-tile"} aria-pressed={payment === "cash"} disabled={!payments.includes("cash")} onClick={() => setPayment("cash")}>
            {payment === "cash" ? <svg className="pay-check" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.2 6.2 11.5 13 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg> : null}
            {t("checkout.cash")}
          </button>
          <button type="button" className="pay-tile" disabled title={t("checkout.cardTitle")}>{t("checkout.card")}</button>
          <button type="button" className="pay-tile" disabled title={t("checkout.otherTitle")}>{t("checkout.other")}</button>
        </div>
        <p className="cart-caption">{t("checkout.cashOnly")}</p>
        {invitePoints >= 70 && liquidLine && !priced.requiresQuote ? (
          <label className="checkout-note">
            <input type="checkbox" checked={spendPoints} onChange={(event) => setSpendPoints(event.target.checked)} />
            Списать 70 баллов за одну жидкость
          </label>
        ) : null}
        <div className="order-sum">
          <span>{t("checkout.goods")}</span>
          <strong>{priced.requiresQuote ? t("checkout.managerPrice") : euro(priced.total, money)}</strong>
          <span>{t("checkout.fulfillment")}</span>
          <strong>{fulfillment === "pickup" ? t("checkout.pickup") : t("checkout.delivery")}</strong>
          <span className="is-total">{t("cart.total")}</span>
          <strong className="is-total">{priced.requiresQuote ? t("checkout.managerPrice") : euro(total, money)}</strong>
        </div>
        <motion.button
          type="button"
          className="btn btn-primary"
          onClick={submit}
          disabled={checkoutBlocked}
          whileTap={reduce || checkoutBlocked ? undefined : { scale: 0.97 }}
          transition={tapSpring}
        >
          {t("checkout.confirm")}
        </motion.button>
      </div>
    </div>
  );
}

function checkoutNotice(message: string, t: (key: string) => string) {
  if (message === "PRICE_CHANGED") return t("checkout.priceChanged");
  if (message === "LIQUID_QUOTE_REQUIRED") return t("product.qtyInfo");
  if (message === "ORDER_EXPIRED" || message === "ORDER_CANCELLED") return t("checkout.orderExpired");
  if (message === "ORDERS_NEED_DATABASE") return t("checkout.noDb");
  if (message === "ORDERS_UNAVAILABLE") return t("checkout.ordersUnavailable");
  if (message === "SLOT_UNAVAILABLE") return t("checkout.needTime");
  if (message === "INSUFFICIENT_STOCK") return t("checkout.noStock");
  if (message === "PRODUCT_NOT_FOUND") return t("checkout.missingProduct");
  if (message === "INVALID_PRODUCT_PRICE") return t("checkout.badPrice");
  if (message === "CONFIRM_CONFLICT") return t("checkout.conflict");
  if (message === "ORDER_IN_PROGRESS" || message === "IDEMPOTENCY_CONFLICT") return t("checkout.busy");
  if (message === "RATE_LIMIT") return t("checkout.rate");
  if (message === "Invalid token" || message === "Authentication required" || message === "Expired initData") return t("checkout.auth");
  if (message === "Выберите курьера") return t("checkout.needCourier");
  if (message === "Выберите время") return t("checkout.needTime");
  if (message === "Укажите адрес" || message === "Укажите точку встречи") return message.endsWith(".") ? message : `${message}.`;
  if (message === "Этот способ оплаты недоступен.") return t("checkout.badPay");
  return t("checkout.saveFail");
}
