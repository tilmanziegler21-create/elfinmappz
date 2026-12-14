import assert from "node:assert/strict";
import test from "node:test";
import { berlinDate, courierDays, courierSlots, deliveryDates, validCourierSlot } from "./slots.js";

const shift = (time_from, time_to) => ({ time_from, time_to });
const winter = new Date("2026-12-05T11:00:00.000Z");
const lateShift = shift("12:00", "15:30");

function tens(from, to) {
  const minutes = (value) => {
    const [hour, minute] = value.split(":").map(Number);
    return hour * 60 + minute;
  };
  const list = [];
  for (let mark = minutes(from); mark < minutes(to); mark += 10) {
    list.push(`${String(Math.floor(mark / 60)).padStart(2, "0")}:${String(mark % 60).padStart(2, "0")}`);
  }
  return list;
}

test("slots use the actual shift and must start strictly after now", () => {
  assert.deepEqual(courierSlots(lateShift, winter), tens("12:10", "15:30"));
  assert.deepEqual(courierSlots(lateShift, new Date(+winter - 1)), tens("12:00", "15:30"));
  assert.deepEqual(courierSlots(shift("12:00:01", "14:00"), winter), tens("12:10", "14:00"));
  assert.deepEqual(courierSlots(shift("12:30", "13:00"), winter), ["12:30", "12:40", "12:50"]);
  assert.deepEqual(courierSlots(shift("18:10", "19:00"), winter), ["18:10", "18:20", "18:30", "18:40", "18:50"]);
  for (const invalid of [null, shift("12:99", "17:00"), shift("24:00", "25:00"), shift("22:00", "01:00"), shift("13:00", "13:00")]) {
    assert.deepEqual(courierSlots(invalid, winter), []);
  }
});

test("checkout validates the exact date and time in Berlin", () => {
  const midnight = new Date("2026-12-04T23:00:00.000Z");
  assert.equal(berlinDate(midnight), "2026-12-05");
  assert.equal(berlinDate(new Date(+midnight - 1)), "2026-12-04");
  assert.equal(validCourierSlot(lateShift, "2026-12-05", "13:00", winter), true);
  for (const date of ["2026-12-04", "2026-12-08", "2026-12-32", "2026-2-5", "2026-12-05\n", null]) {
    assert.equal(validCourierSlot(lateShift, date, "13:00", winter), false);
  }
  assert.equal(validCourierSlot(lateShift, "2026-12-05", "14:30", winter), true);
  assert.equal(validCourierSlot(lateShift, "2026-12-05", "15:30", winter), false);
  for (const time of ["12:00", "13:00:00", "13:00 ", "16:00", "18:15", "25:00", ["13:00"]]) {
    assert.equal(validCourierSlot(lateShift, "2026-12-05", time, winter), false);
  }
});

test("Berlin skips nonexistent hours and uses the first occurrence of repeated hours", () => {
  const earlyShift = shift("00:00", "05:00");
  const spring = courierSlots(earlyShift, new Date("2026-03-28T23:59:59Z"));
  assert.deepEqual(spring, [...tens("01:00", "02:00"), ...tens("03:00", "05:00")]);
  assert.equal(spring.includes("02:00"), false);
  const repeated = courierSlots(earlyShift, new Date("2026-10-25T00:00:00Z"));
  assert.deepEqual(repeated, tens("02:10", "05:00"));
  assert.equal(repeated.filter((time) => time === "02:10").length, 1);
  assert.deepEqual(courierSlots(earlyShift, new Date("2026-10-24T23:59:59Z")), tens("02:00", "05:00"));
});

test("customer can book today, tomorrow and the day after tomorrow", () => {
  assert.deepEqual(deliveryDates(winter), ["2026-12-05", "2026-12-06", "2026-12-07"]);
  assert.deepEqual(deliveryDates(new Date("2026-12-31T23:30:00.000Z")), ["2027-01-01", "2027-01-02", "2027-01-03"]);
  assert.deepEqual(deliveryDates(new Date("2026-02-27T23:30:00.000Z")), ["2026-02-28", "2026-03-01", "2026-03-02"]);
  assert.deepEqual(courierDays(lateShift, winter), [
    { date: "2026-12-05", slots: tens("12:10", "15:30") },
    { date: "2026-12-06", slots: tens("12:00", "15:30") },
    { date: "2026-12-07", slots: tens("12:00", "15:30") },
  ]);
  for (const date of ["2026-12-06", "2026-12-07"]) assert.equal(validCourierSlot(lateShift, date, "12:00", winter), true);
  assert.equal(validCourierSlot(lateShift, "2026-12-05", "12:00", winter), false);
  assert.equal(validCourierSlot(lateShift, "2026-12-08", "13:00", winter), false);
  assert.equal(validCourierSlot(lateShift, "2026-12-06", "11:00", winter), false);
});

test("after the shift ends today tomorrow is still bookable", () => {
  const evening = new Date("2026-12-05T20:00:00.000Z");
  const days = courierDays(lateShift, evening);
  assert.deepEqual(days[0].slots, []);
  assert.deepEqual(days[1].slots, tens("12:00", "15:30"));
  assert.equal(validCourierSlot(lateShift, "2026-12-06", "13:00", evening), true);
});

test("future days respect daylight-saving changes", () => {
  const early = shift("00:00", "05:00");
  const before = new Date("2026-03-27T12:00:00.000Z");
  const changed = courierSlots(early, before, "2026-03-29");
  assert.deepEqual(changed, [...tens("00:00", "02:00"), ...tens("03:00", "05:00")]);
  assert.equal(changed.includes("02:30"), false);
  assert.deepEqual(courierSlots(early, before, "2026-03-28"), tens("00:00", "05:00"));
  assert.equal(validCourierSlot(early, "2026-03-29", "02:00", before), false);
  assert.equal(validCourierSlot(early, "2026-03-29", "03:00", before), true);
});
