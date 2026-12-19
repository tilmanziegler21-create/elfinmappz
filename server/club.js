const ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const LEVELS = [
  { id: "SILVER", from: 0, percent: 0 },
  { id: "GOLD", from: 40, percent: 2 },
  { id: "PLATINUM", from: 90, percent: 5 },
  { id: "LEGEND", from: 150, percent: 8 },
];

export function codeFor(tgId) {
  let n = BigInt(String(tgId || "").replace(/\D/g, "") || "0");
  if (n <= 0n) return "ELFIN-AAAA";
  let out = "";
  while (n > 0n) {
    out = ABC[Number(n % 32n)] + out;
    n /= 32n;
  }
  return `ELFIN-${out}`;
}

export function tgIdFromCode(code) {
  const raw = String(code || "").trim().toUpperCase().replace(/^ELFIN-/, "");
  if (!raw || [...raw].some((char) => !ABC.includes(char))) return "";
  let n = 0n;
  for (const char of raw) n = n * 32n + BigInt(ABC.indexOf(char));
  const id = n.toString();
  return /^\d{1,24}$/.test(id) ? id : "";
}

export function levelFor(spent) {
  const value = Math.max(0, Number(spent) || 0);
  let current = LEVELS[0];
  for (const level of LEVELS) {
    if (value + 0.001 >= level.from) current = level;
  }
  const next = LEVELS.find((level) => level.from > current.from) || null;
  return {
    id: current.id,
    percent: current.percent,
    toNext: next ? Math.round((next.from - value) * 100) / 100 : 0,
    next: next?.id || "",
  };
}

function money(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

function orderStatus(order) {
  return String(order?.status || "").trim().toLowerCase();
}

export function cashPaidAmount(order) {
  if (orderStatus(order) !== "delivered" || !order.cash_at || order.cash_confirmed === false || order.bonus_reversed) return 0;
  const method = String(order.payment_method || "").trim().toLowerCase();
  if (method && method !== "cash") return 0;
  const received = Number(order.cash_received);
  const due = Number(order.final_amount ?? order.total_amount);
  if (!Number.isFinite(received) || !Number.isFinite(due)) return 0;
  return Math.max(0, Math.min(received, due));
}

export function isNewReferralCustomer(user, orders, currentOrder = null) {
  if (!user || user.first_paid_order_at) return false;
  return !Object.values(orders || {}).some((order) => {
    if (!order || order === currentOrder || String(order.user_id) !== String(user.tg_id)) return false;
    const status = orderStatus(order);
    if (status === "cancelled" || order.bonus_reversed) return false;
    // Historical completed orders still establish that the buyer is not new.
    return Boolean(order.referral_bonus?.first)
      || (status === "delivered" && (cashPaidAmount(order) > 0 || !Object.hasOwn(order, "cash_confirmed")));
  });
}

export function clubSnapshot(user, users, orders, rules) {
  const id = String(user?.tg_id || "");
  const list = Object.values(orders || {});
  const mine = list.filter((order) => String(order?.user_id || "") === id);
  const spent = money(mine.reduce((sum, order) => sum + cashPaidAmount(order), 0));
  const level = levelFor(spent);
  const invites = Object.values(users || {})
    .filter((item) => item && String(item.referred_by || "") === id)
    .sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")));
  const referralEarned = money(list.reduce((sum, order) => (
    order?.referral_bonus && String(order.referral_bonus.tgId || "") === id && orderStatus(order) !== "cancelled" && !order.bonus_reversed
      ? sum + Number(order.referral_bonus.amount || 0)
      : sum
  ), 0));
  const ledger = mine
    .filter((order) => orderStatus(order) !== "cancelled" && !order.bonus_reversed)
    .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
    .map((order) => ({
      id: String(order.display_number || order.id || ""),
      at: String(order.created_at || "").slice(0, 10),
      points: money(Number(order.cashback_earned || 0) - Number(order.bonus_applied || 0)),
    }))
    .filter((row) => row.points !== 0);
  return {
    code: codeFor(id),
    points: money(user?.bonus_balance),
    invitePoints: Number(user?.points || 0),
    spent,
    level: level.id,
    percent: level.percent,
    toNext: level.toNext,
    next: level.next,
    referredBy: user?.referred_by ? codeFor(user.referred_by) : "",
    canRefer: !user?.referred_by && isNewReferralCustomer(user, mine),
    cashbackPercent: Number(rules?.cashbackPercent || 0),
    referralEvery: Number(rules?.referralEvery || 0),
    referralBonus: Number(rules?.referralBonus || 0),
    referralEarned,
    invites: invites.map((item, index) => ({
      no: String(index + 1).padStart(3, "0"),
      name: item.first_name || item.username || codeFor(item.tg_id),
      confirmed: Boolean(item.first_paid_order_at),
    })),
    ledger,
  };
}
