import assert from "node:assert/strict";
import test from "node:test";
import { berlinDate, courierSlots, validCourierSlot } from "./slots.js";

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
  for (const date of ["2026-12-04", "2026-12-06", "2026-12-32", "2026-2-5", "2026-12-05\n", null]) {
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
