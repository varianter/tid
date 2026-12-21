import { expect, test } from "bun:test";
import { expectedMinutes } from "./expectedHours";

const may = Temporal.PlainYearMonth.from("2026-05");
const norway = { country: "NO", fullDayMinutes: 60 } as const;
const staying = { lastDay: null, workingTime: "full_time" } as const;

test("expected hours leave out weekends and the organization's holidays", () => {
  // May 2026 has 21 weekdays; 1 May, Ascension Day and Whit Monday fall on three of them.
  expect(expectedMinutes(may, norway, staying)).toBe(18 * 60);
  // Sweden has no Whit Monday off.
  expect(expectedMinutes(may, { ...norway, country: "SE" }, staying)).toBe(19 * 60);
});

test("expected hours stop at the last day or when hours are due, whichever comes first", () => {
  const leaving = { ...staying, lastDay: Temporal.PlainDate.from("2026-05-08") };
  expect(expectedMinutes(may, norway, leaving)).toBe(5 * 60);
  expect(expectedMinutes(may, norway, leaving, Temporal.PlainDate.from("2026-05-31"))).toBe(5 * 60);
  expect(expectedMinutes(may, norway, staying, Temporal.PlainDate.from("2026-05-08"))).toBe(5 * 60);
});

test("someone working as needed has no expected hours at all, rather than none left", () => {
  expect(expectedMinutes(may, norway, { ...staying, workingTime: "as_needed" })).toBeNull();
});
