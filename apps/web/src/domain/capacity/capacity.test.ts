import { expect, test } from "bun:test";
import { capacityMinutes } from "./capacity";

const may = Temporal.PlainYearMonth.from("2026-05");
const fullDays = { fullDaysExpected: true };

test("capacity leaves out weekends and the organization's holidays", () => {
  // May 2026 has 21 weekdays; 1 May, Ascension Day and Whit Monday fall on three of them.
  expect(capacityMinutes(may, "NO", 60, fullDays)).toBe(18 * 60);
  // Sweden has no Whit Monday off.
  expect(capacityMinutes(may, "SE", 60, fullDays)).toBe(19 * 60);
  expect(
    capacityMinutes(may, "NO", 60, { ...fullDays, until: Temporal.PlainDate.from("2026-05-08") }),
  ).toBe(5 * 60);
});

test("someone without full days expected has no capacity at all, rather than none left", () => {
  expect(capacityMinutes(may, "NO", 60, { fullDaysExpected: false })).toBeNull();
});
