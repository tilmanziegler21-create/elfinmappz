const berlin = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const hourMs = 60 * 60 * 1000;

function wallClock(value) {
  const parts = Object.fromEntries(berlin.formatToParts(value).map(({ type, value }) => [type, value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}:${parts.second}`,
  };
}

export function berlinDate(now = new Date()) {
  return wallClock(now).date;
}

// A customer may book for today, tomorrow and the day after tomorrow.
export const DELIVERY_DAYS = 3;

function shiftDate(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 24 * hourMs).toISOString().slice(0, 10);
}

export function deliveryDates(now = new Date()) {
  const today = berlinDate(now);
  return Array.from({ length: DELIVERY_DAYS }, (_, index) => shiftDate(today, index));
}

function seconds(value) {
  const match = typeof value === "string" && value.match(/^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] || 0);
}

export function courierSlots(courier, now = new Date(), date = berlinDate(now)) {
  const start = seconds(courier?.time_from);
  const end = seconds(courier?.time_to);
  if (start === null || end === null || end <= start) return [];

  const midnight = Date.parse(`${date}T00:00:00Z`);
  const offsets = new Set([-24, 0, 24].map((hours) => {
    const instant = midnight + hours * hourMs;
    const local = wallClock(instant);
    return Date.parse(`${local.date}T${local.time}Z`) - instant;
  }));
  const step = 10 * 60;
  const list = [];
  for (let mark = Math.ceil(start / step) * step; mark < end; mark += step) {
    const time = `${String(Math.floor(mark / 3600)).padStart(2, "0")}:${String((mark % 3600) / 60).padStart(2, "0")}`;
    const local = `${time}:00`;
    let first = Infinity;
    for (const offset of offsets) {
      const instant = midnight + mark * 1000 - offset;
      const actual = wallClock(instant);
      if (actual.date === date && actual.time === local) first = Math.min(first, instant);
    }
    // Date and time do not encode an offset; a repeated clock time uses its first occurrence.
    if (Number.isFinite(first) && first > Number(now)) list.push(time);
  }
  return list;
}

export function courierDays(courier, now = new Date()) {
  return deliveryDates(now).map((date) => ({ date, slots: courierSlots(courier, now, date) }));
}

export function validCourierSlot(courier, date, time, now = new Date()) {
  return deliveryDates(now).includes(date) && courierSlots(courier, now, date).includes(time);
}
