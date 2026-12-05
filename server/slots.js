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

function seconds(value) {
  const match = typeof value === "string" && value.match(/^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] || 0);
}

export function courierSlots(courier, now = new Date()) {
  const start = seconds(courier?.time_from);
  const end = seconds(courier?.time_to);
  if (start === null || end === null || end <= start) return [];

  const date = berlinDate(now);
  const midnight = Date.parse(`${date}T00:00:00Z`);
  const offsets = new Set([-24, 0, 24].map((hours) => {
    const instant = midnight + hours * hourMs;
    const local = wallClock(instant);
    return Date.parse(`${local.date}T${local.time}Z`) - instant;
  }));
  const list = [];
  for (let hour = Math.ceil(start / 3600); hour * 3600 < end; hour += 1) {
    const time = `${String(hour).padStart(2, "0")}:00`;
    const local = `${time}:00`;
    let first = Infinity;
    for (const offset of offsets) {
      const instant = midnight + hour * hourMs - offset;
      const actual = wallClock(instant);
      if (actual.date === date && actual.time === local) first = Math.min(first, instant);
    }
    // Date and time do not encode an offset; a repeated clock hour uses its first occurrence.
    if (Number.isFinite(first) && first > Number(now)) list.push(time);
  }
  return list;
}

export function validCourierSlot(courier, date, time, now = new Date()) {
  return date === berlinDate(now) && courierSlots(courier, now).includes(time);
}
