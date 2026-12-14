import assert from "node:assert/strict";
import test from "node:test";
import { berlinDate, courierDays, courierSlots, deliveryDates, validCourierSlot } from "./slots.js";

const shift = (time_from, time_to) => ({ time_from, time_to });
const winter = new Date("2026-12-05T11:00:00.000Z");
const lateShift = shift("12:00", "15:30");

test("slots use the actual shift and must start strictly after now", () => {
  assert.deepEqual(courierSlots(lateShift, winter), ["13:00", "14:00", "15:00"]);
  assert.deepEqual(courierSlots(lateShift, new Date(+winter - 1)), ["12:00", "13:00", "14:00", "15:00"]);
  assert.deepEqual(courierSlots(shift("12:00:01", "14:00"), winter), ["13:00"]);
  assert.deepEqual(courierSlots(shift("12:30", "13:00"), winter), []);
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
  for (const time of ["12:00", "13:00:00", "13:00 ", "14:30", "16:00", "25:00", ["13:00"]]) {
    assert.equal(validCourierSlot(lateShift, "2026-12-05", time, winter), false);
  }
});

test("Berlin skips nonexistent hours and uses the first occurrence of repeated hours", () => {
  const earlyShift = shift("00:00", "05:00");
  assert.deepEqual(courierSlots(earlyShift, new Date("2026-03-28T23:59:59Z")), ["01:00", "03:00", "04:00"]);
  assert.deepEqual(courierSlots(earlyShift, new Date("2026-10-25T00:00:00Z")), ["03:00", "04:00"]);
  assert.deepEqual(courierSlots(earlyShift, new Date("2026-10-24T23:59:59Z")), ["02:00", "03:00", "04:00"]);
});

test("customer can book today, tomorrow and the day after tomorrow", () => {
  assert.deepEqual(deliveryDates(winter), ["2026-12-05", "2026-12-06", "2026-12-07"]);
  assert.deepEqual(deliveryDates(new Date("2026-12-31T23:30:00.000Z")), ["2027-01-01", "2027-01-02", "2027-01-03"]);
  assert.deepEqual(deliveryDates(new Date("2026-02-27T23:30:00.000Z")), ["2026-02-28", "2026-03-01", "2026-03-02"]);
  assert.deepEqual(courierDays(lateShift, winter), [
    { date: "2026-12-05", slots: ["13:00", "14:00", "15:00"] },
    { date: "2026-12-06", slots: ["12:00", "13:00", "14:00", "15:00"] },
    { date: "2026-12-07", slots: ["12:00", "13:00", "14:00", "15:00"] },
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
  assert.equal(days[1].slots.length, 4);
  assert.equal(validCourierSlot(lateShift, "2026-12-06", "13:00", evening), true);
});

test("future days respect daylight-saving changes", () => {
  const early = shift("00:00", "05:00");
  const before = new Date("2026-03-27T12:00:00.000Z");
  assert.deepEqual(courierSlots(early, before, "2026-03-29"), ["00:00", "01:00", "03:00", "04:00"]);
  assert.deepEqual(courierSlots(early, before, "2026-03-28"), ["00:00", "01:00", "02:00", "03:00", "04:00"]);
  assert.equal(validCourierSlot(early, "2026-03-29", "02:00", before), false);
  assert.equal(validCourierSlot(early, "2026-03-29", "03:00", before), true);
});
