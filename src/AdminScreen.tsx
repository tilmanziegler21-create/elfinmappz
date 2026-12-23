import { useEffect, useState } from "react";
import { api, customerStatus, type ApiOrder } from "./api";
import { orderNumber } from "./lineLabel";

const nextStep: Record<string, { status: string; label: string } | undefined> = {
  pending: { status: "assigned", label: "Назначить курьера" },
  assigned: { status: "picked_up", label: "В пути" },
  picked_up: { status: "delivered", label: "Доставлено" },
};

export function AdminScreen({ token, city }: { token: string; city: string }) {
  const [orders, setOrders] = useState<ApiOrder[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saleOn, setSaleOn] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  function load() {
    return api<{ orders: ApiOrder[] }>(`/api/admin/orders?city=${encodeURIComponent(city)}`, { token })
      .then((data) => setOrders(data.orders))
      .catch((reason: Error) => setError(reason.message === "Forbidden" ? "Нет прав администратора" : reason.message));
  }

  useEffect(() => {
    api<{ enabled?: boolean }>("/api/sale").then((data) => setSaleOn(Boolean(data.enabled))).catch(() => undefined);
  }, []);

  useEffect(() => {
    let alive = true;
    api<{ orders: ApiOrder[] }>(`/api/admin/orders?city=${encodeURIComponent(city)}`, { token })
      .then((data) => {
        if (alive) setOrders(data.orders);
      })
      .catch((reason: Error) => {
        if (alive) setError(reason.message === "Forbidden" ? "Нет прав администратора" : reason.message);
      });
    return () => {
      alive = false;
    };
  }, [token, city]);

  async function setStatus(orderId: string, status: string) {
    if (busyId) return;
    setBusyId(orderId);
    setError(null);
    try {
      await api("/api/admin/orders/status", { method: "POST", token, body: { city, orderId, status } });
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? (reason.message === "Forbidden" ? "Нет прав администратора" : reason.message) : "Ошибка запроса");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="order-list">
      <form className="order-card" onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setError(null);
        setNote(null);
        void api<{ active?: boolean }>("/api/admin/sale", {
          method: "POST",
          token,
          body: { enabled: saleOn, startsAt: data.get("startsAt"), endsAt: data.get("endsAt") },
        }).then((saved) => setNote(saved.active ? "Распродажа включена" : "Распродажа сохранена")).catch((reason: Error) => setError(reason.message === "Forbidden" ? "Нет прав администратора" : reason.message));
      }}>
        <h2>Распродажа</h2>
        <label><input type="checkbox" checked={saleOn} onChange={(event) => setSaleOn(event.target.checked)} /> Режим распродажи</label>
        <input name="startsAt" type="datetime-local" />
        <input name="endsAt" type="datetime-local" />
        <button type="submit" className="btn btn-primary">Сохранить распродажу</button>
      </form>
      <form className="order-card" onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void api("/api/admin/campaigns", {
          method: "POST",
          token,
          body: {
            title: data.get("title"),
            kind: data.get("kind"),
            percent: Number(data.get("percent") || 0),
            brand: data.get("brand"),
            startsAt: data.get("startsAt"),
            endsAt: data.get("endsAt"),
            active: true,
          },
        }).then(() => {
          event.currentTarget.reset();
          setNote("Акция сохранена");
        }).catch((reason: Error) => setError(reason.message === "Forbidden" ? "Нет прав администратора" : reason.message));
      }}>
        <h2>Акция</h2>
        <input name="title" placeholder="Название" required />
        <select name="kind" defaultValue="percent">
          <option value="percent">Процент</option>
          <option value="bogo">1+1=3</option>
        </select>
        <input name="percent" type="number" min="0" max="100" placeholder="Процент" />
        <input name="brand" placeholder="Бренд" required />
        <input name="startsAt" type="datetime-local" />
        <input name="endsAt" type="datetime-local" />
        <button type="submit" className="btn btn-primary">Сохранить акцию</button>
      </form>
      {error ? <p className="checkout-error" role="alert">{error}</p> : null}
      {note ? <p className="cart-caption" role="status">{note}</p> : null}
      {orders.length === 0 ? <p className="empty-text">Заказов нет.</p> : null}
      {orders.map((order) => {
        const step = nextStep[order.status];
        const canCancel = order.status === "pending" || order.status === "assigned";
        return (
          <article key={order.orderId} className="order-card">
            <div className="order-head">
              <h2>Заказ {orderNumber(order)}</h2>
              <p className="cart-caption">{order.orderId}</p>
              <span className={`order-status is-${order.status}`}>{customerStatus[order.status] || order.status}</span>
            </div>
            <p>{order.place || "Без адреса"} · {order.time || "без времени"}</p>
            {order.pricePending ? (
              <form className="choice-row" onSubmit={(event) => {
                event.preventDefault();
                const value = Number(new FormData(event.currentTarget).get("price"));
                void api("/api/admin/orders/price", { method: "POST", token, body: { orderId: order.orderId, totalAmount: value } }).then(load).catch((reason: Error) => setError(reason.message === "Forbidden" ? "Нет прав администратора" : reason.message));
              }}>
                <input name="price" type="number" min="0.01" step="0.01" placeholder="Цена от менеджера" required />
                <button type="submit" className="btn btn-primary choice-btn">Сохранить цену</button>
              </form>
            ) : null}
            <div className="choice-row">
              {step ? <button type="button" className="btn btn-primary choice-btn" disabled={busyId === order.orderId} onClick={() => setStatus(order.orderId, step.status)}>{busyId === order.orderId ? "Сохраняем" : step.label}</button> : null}
              {canCancel ? <button type="button" className="btn btn-ghost choice-btn" disabled={busyId === order.orderId} onClick={() => setStatus(order.orderId, "cancelled")}>Отменить</button> : null}
            </div>
          </article>
        );
      })}
    </div>
  );
}
