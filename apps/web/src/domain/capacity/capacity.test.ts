import { expect, test } from "bun:test";
import { capacityMinutes } from "./capacity";

test("capacity leaves out weekends and the organization's holidays", () => {
  // May 2026 has 21 weekdays; 1 May, Ascension Day and Whit Monday fall on three of them.
  expect(capacityMinutes(Temporal.PlainYearMonth.from("2026-05"), "NO", 60)).toBe(18 * 60);
  // Sweden has no Whit Monday off.
  expect(capacityMinutes(Temporal.PlainYearMonth.from("2026-05"), "SE", 60)).toBe(19 * 60);
  expect(
    capacityMinutes(
      Temporal.PlainYearMonth.from("2026-05"),
      "NO",
      60,
      Temporal.PlainDate.from("2026-05-08"),
    ),
  ).toBe(5 * 60);
});

test("fixed hours replace the calendar from their month until the next change", () => {
  const month = (text: string) => Temporal.PlainYearMonth.from(text);
  const fixedHours = [
    { fromMonth: month("2026-05"), minutes: 40 * 60 },
    { fromMonth: month("2026-07"), minutes: null },
  ];
  // April has Maundy Thursday, Good Friday and Easter Monday off.
  expect(capacityMinutes(month("2026-04"), "NO", 60, null, fixedHours)).toBe(19 * 60);
  expect(capacityMinutes(month("2026-05"), "NO", 60, null, fixedHours)).toBe(40 * 60);
  expect(capacityMinutes(month("2026-06"), "NO", 60, null, fixedHours)).toBe(40 * 60);
  expect(capacityMinutes(month("2026-07"), "NO", 60, null, fixedHours)).toBe(23 * 60);
});

test("fixed hours fall due by the share of the month's workdays up to the day", () => {
  const may = Temporal.PlainYearMonth.from("2026-05");
  const fixedHours = [{ fromMonth: may, minutes: 36 * 60 }];
  // 5 of May's 18 workdays come by 8 May.
  const untilEighth = Temporal.PlainDate.from("2026-05-08");
  expect(capacityMinutes(may, "NO", 60, untilEighth, fixedHours)).toBe(10 * 60);
});
