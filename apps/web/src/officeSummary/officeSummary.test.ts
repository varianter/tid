import { expect, test } from "bun:test";
import {
  amountPerConsultant,
  averageRates,
  billablePercentByMonth,
  type LoggedTime,
  summarizeOffices,
  totalOfOffices,
} from "./officeSummary";
import { officeSummaryUrl } from "./officeSummary.url";
import { monthsOf, shiftPeriod, togglePeriod } from "./officeSummaryPeriod";

const offices = [
  { legalName: "Oslo AS", country: "NO" as const, fullDayMinutes: 450 },
  { legalName: "Stockholm AB", country: "SE" as const, fullDayMinutes: 480 },
];

const logged = (time: Partial<LoggedTime>): LoggedTime => ({
  office: "Oslo AS",
  userId: 1,
  lastDay: null,
  month: Temporal.PlainYearMonth.from("2026-09"),
  currency: "NOK",
  hours: 10,
  billableHours: 8,
  billableBaseHours: 10,
  amount: 8000,
  ratedHours: 8,
  ...time,
});

test("an office adds up its consultants' time, counting each consultant's month once", () => {
  const totals = summarizeOffices(offices, [
    logged({}),
    logged({
      currency: "EUR",
      amount: 200,
      ratedHours: 2,
      billableHours: 2,
      hours: 2,
      billableBaseHours: 2,
    }),
    logged({ userId: 2, amount: 0, ratedHours: 0 }),
  ]);
  const oslo = totals.get("Oslo AS");
  // September 2026 has 22 Norwegian workdays of 7.5 hours, for each of the two consultants.
  expect(oslo).toMatchObject({ consultants: 2, hours: 22, capacityHours: 2 * 22 * 7.5 });
  expect(oslo && averageRates(oslo)).toEqual({ NOK: 1000, EUR: 100 });
  expect(oslo && amountPerConsultant(oslo)).toEqual({ NOK: 4000, EUR: 100 });
  expect(totals.get("Stockholm AB")).toMatchObject({ consultants: 0, hours: 0 });
});

test("a consultant with fixed hours counts them as capacity instead of the calendar", () => {
  const september = Temporal.PlainYearMonth.from("2026-09");
  const totals = summarizeOffices(
    offices,
    [logged({ userId: 1 }), logged({ userId: 2 })],
    new Map([[2, [{ fromMonth: september, minutes: 40 * 60 }]]]),
  );
  expect(totals.get("Oslo AS")).toMatchObject({ capacityHours: 22 * 7.5 + 40 });
});

test("the total leaves out money and weighs offices by their hours", () => {
  const totals = summarizeOffices(offices, [
    logged({}),
    logged({
      office: "Stockholm AB",
      userId: 2,
      currency: "SEK",
      billableHours: 0,
      billableBaseHours: 30,
      hours: 30,
    }),
  ]);
  const total = totalOfOffices([...totals.values()]);
  expect(total).not.toHaveProperty("amounts");
  expect(total.billableHours / total.billableBaseHours).toBe(8 / 40);
});

test("a year runs up to this month, and toggles to a month in it", () => {
  expect(monthsOf(2026, Temporal.PlainYearMonth.from("2026-03"))).toEqual([
    Temporal.PlainYearMonth.from("2026-01"),
    Temporal.PlainYearMonth.from("2026-02"),
    Temporal.PlainYearMonth.from("2026-03"),
  ]);
  expect(monthsOf(2025, Temporal.PlainYearMonth.from("2026-03"))).toHaveLength(12);
  expect(shiftPeriod(2026, -1)).toBe(2025);
  expect(shiftPeriod(Temporal.PlainYearMonth.from("2026-01"), -1)).toEqual(
    Temporal.PlainYearMonth.from("2025-12"),
  );
  expect(
    togglePeriod(Temporal.PlainYearMonth.from("2026-03"), Temporal.PlainYearMonth.from("2026-10")),
  ).toBe(2026);
  expect(togglePeriod(2026, Temporal.PlainYearMonth.from("2026-10"))).toEqual(
    Temporal.PlainYearMonth.from("2026-10"),
  );
  expect(togglePeriod(2025, Temporal.PlainYearMonth.from("2026-10"))).toEqual(
    Temporal.PlainYearMonth.from("2025-12"),
  );
});

test("a period keeps its URL text", () => {
  expect(officeSummaryUrl.path({ period: 2026 })).toBe("/office-summary?period=2026");
  expect(officeSummaryUrl.path({ period: Temporal.PlainYearMonth.from("2026-03") })).toBe(
    "/office-summary?period=2026-03",
  );
  expect(officeSummaryUrl.read("http://tid.test/office-summary?period=2026")?.period).toBe(2026);
  expect(officeSummaryUrl.read("http://tid.test/office-summary?period=2026-03")?.period).toEqual(
    Temporal.PlainYearMonth.from("2026-03"),
  );
});

test("each month's billable share adds up every office", () => {
  const byMonth = billablePercentByMonth([
    logged({}),
    logged({ office: "Stockholm AB", billableHours: 2, billableBaseHours: 10 }),
    logged({
      month: Temporal.PlainYearMonth.from("2026-10"),
      billableHours: 0,
      billableBaseHours: 0,
    }),
  ]);
  expect([...byMonth]).toEqual([
    ["2026-09", 50],
    ["2026-10", 0],
  ]);
});
