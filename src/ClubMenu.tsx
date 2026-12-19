import { useState } from "react";
import { useI18n } from "./i18n";
import { errorText } from "./errorText";

export type ClubView = "club" | "gifts" | "perks" | "invite" | "history";

export type ClubData = {
  code: string;
  points: number;
  invitePoints?: number;
  spent: number;
  level: string;
  percent: number;
  toNext: number;
  next: string;
  referredBy: string;
  canRefer?: boolean;
  cashbackPercent: number;
  referralEvery: number;
  referralBonus: number;
  referralEarned?: number;
  invites: { no: string; name: string; confirmed: boolean }[];
  ledger: { id: string; at: string; points: number }[];
};

const levels = [
  { id: "SILVER", mark: "◇", from: "0 €" },
  { id: "GOLD", mark: "✦", from: "40 €" },
  { id: "PLATINUM", mark: "◇", from: "90 €" },
  { id: "LEGEND", mark: "♛", from: "150 €" },
] as const;

export function ClubMenu({
  view,
  club,
  onView,
  onBack,
  onRefer,
}: {
  view: ClubView;
  club: ClubData | null;
  onView: (view: ClubView) => void;
  onBack: () => void;
  onRefer: (code: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [hold, setHold] = useState("");
  const [code, setCode] = useState("");
  const back = view === "history" ? () => onView("invite") : onBack;
  const confirmed = club?.invites.filter((item) => item.confirmed).length ?? 0;

  async function copyCode() {
    if (!club) return;
    try {
      await navigator.clipboard.writeText(club.code);
      setCopied(true);
      setHold("");
    } catch {
      setCopied(false);
      setHold(t("invite.copyFailed"));
    }
  }

  async function attach() {
    setHold("");
    try {
      await onRefer(code);
      setCode("");
    } catch (reason) {
      setHold(reason instanceof Error ? errorText(reason.message, t) : t("club.referMiss"));
    }
  }

  if (!club) {
    return (
      <div className="club">
        <div className="club-head">
          <button type="button" className="club-back" onClick={onBack}>{t("club.back")}</button>
          <strong>{t("club.brand")}</strong>
        </div>
        <p className="club-note">{t("club.login")}</p>
      </div>
    );
  }

  return (
    <div className="club">
      <div className="club-head">
        <button type="button" className="club-back" onClick={back}>{t("club.back")}</button>
        <strong>{view === "gifts" ? t("gifts.history") : view === "history" ? t("invite.history") : t("club.brand")}</strong>
      </div>

      {view === "club" || view === "perks" ? (
        <>
          {view === "club" ? (
            <section className="club-hero">
              <div>
                <span>{t("club.level")}</span>
                <strong>{club.level}</strong>
              </div>
              <div>
                <span>{t("club.balance")}</span>
                <strong>{club.points}</strong>
                <em>{t("club.points")}</em>
              </div>
              <div className="club-meter" aria-hidden="true"><span style={{ width: club.next ? `${Math.min(100, (club.spent / (club.spent + club.toNext)) * 100)}%` : "100%" }} /></div>
              <p>{t("club.spentLabel", { sum: club.spent })}</p>
              <p>{club.next ? t("club.toNextLabel", { level: club.next, sum: club.toNext }) : t("club.top")}</p>
            </section>
          ) : null}
          {view === "club" ? (
            <button type="button" className="club-row" onClick={() => onView("gifts")}>
              <span>{t("gifts.history")}</span>
              <b>›</b>
            </button>
          ) : null}
          <div className="club-section">
            <h2>{t("club.statuses")}</h2>
            {view === "club" ? <button type="button" onClick={() => onView("perks")}>{t("club.allLevels")}</button> : null}
          </div>
          <div className="club-levels">
            {levels.map((level) => (
              <div key={level.id} className={level.id === club.level ? "is-on" : ""}>
                <span aria-hidden="true">{level.mark}</span>
                <strong>{level.id}</strong>
                <em>{t("club.from")} {level.from}</em>
              </div>
            ))}
          </div>
        </>
      ) : null}

      {view === "gifts" ? (
        <>
          <section className="club-balance">
            <span>{t("club.balance")}</span>
            <strong>{club.points} {t("club.points")}</strong>
          </section>
          <h2 className="club-kicker">{t("gifts.history")}</h2>
          {club.ledger.length === 0 ? <p className="club-lead">{t("gifts.none")}</p> : club.ledger.map((row) => (
            <div key={`${row.id}-${row.at}`} className="club-ledger">
              <span><strong>#{row.id}</strong><em>{row.at}</em></span>
              <b>{row.points > 0 ? `+${row.points}` : row.points}</b>
            </div>
          ))}
        </>
      ) : null}

      {view === "invite" ? (
        <>
          <div className="club-people" aria-hidden="true">👥</div>
          <h2 className="club-title">{t("home.inviteTitle")}</h2>
          <div className="club-split">
            <span><b>{club.referralBonus}</b><em>{t("invite.youBonus")}</em></span>
            <span><b>{club.referralEvery}</b><em>{t("invite.every")}</em></span>
          </div>
          <button type="button" className="club-row" onClick={() => onView("gifts")}>
            <span>{t("gifts.history")}</span>
            <b>›</b>
          </button>
          <section className="club-code">
            <span>{t("invite.code")}</span>
            <strong>{club.code}</strong>
            <button type="button" onClick={copyCode}>{copied ? t("invite.copied") : t("invite.copy")}</button>
          </section>
          {club.referredBy ? <p className="club-lead">{t("invite.bound", { code: club.referredBy })}</p> : club.canRefer !== false ? (
            <section className="club-code">
              <span>{t("club.refer")}</span>
              <input value={code} onChange={(event) => setCode(event.target.value)} aria-label={t("club.refer")} />
              <button type="button" onClick={attach} disabled={!code.trim()}>{t("club.attach")}</button>
            </section>
          ) : null}
          <div className="club-stats">
            <span><b>{club.invites.length}</b><em>{t("invite.invited")}</em></span>
            <span><b>{confirmed}</b><em>{t("invite.confirmed")}</em></span>
          </div>
          <button type="button" className="club-row" onClick={() => onView("history")}>
            <span>{t("invite.history")}</span>
            <b>›</b>
          </button>
        </>
      ) : null}

      {view === "history" ? (
        <>
          <div className="club-stats">
            <span><b>{club.invites.length}</b><em>{t("invite.invited")}</em></span>
            <span><b>{confirmed}</b><em>{t("invite.confirmed")}</em></span>
            <span><b>{club.referralEarned ?? 0}</b><em>{t("invite.accrued")}</em></span>
          </div>
          {club.invites.length === 0 ? <p className="club-lead">{t("invite.none")}</p> : club.invites.map((item) => (
            <article key={item.no} className="club-invite">
              <span>
                <strong>{t("invite.item")} №{item.no}</strong>
                <em>{item.name}</em>
              </span>
              <b className={item.confirmed ? "done" : "wait"}>{item.confirmed ? t("invite.done") : t("invite.pending")}</b>
            </article>
          ))}
          <section className="club-rules">
            <strong>{t("invite.rules")}</strong>
            <p>{t("invite.ruleLive", { every: club.referralEvery, bonus: club.referralBonus })}</p>
            <p>{t("invite.rule4")}</p>
            <button type="button" onClick={() => onView("gifts")}>{t("gifts.history")}</button>
          </section>
        </>
      ) : null}

      {hold ? <p className="club-hold" role="status">{hold}</p> : null}
      <p className="club-note">Баллы за друзей: {club.invitePoints || 0}. Друг купил — 35 баллов. 70 баллов — одна жидкость.</p>
      <p className="club-note">1 жидкость — 18 €, 2 — по 16 €, 3 — по 14 €. С 4 штук цена за штуку как за 3. От 5 жидкостей цену называет менеджер, заказ при этом оформляется.</p>
      <p className="club-note">{t("club.note")}</p>
    </div>
  );
}
