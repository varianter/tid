import { thisMonthInOslo } from "@tid/calendar/osloClock";
import { createMiddleware } from "hono/factory";
import { z } from "zod";

/** A day in a form or URL, as `YYYY-MM-DD`. Temporal reads other spellings too; this keeps one. */
export const dayParam = (message?: string) =>
  z.codec(z.iso.date(message), z.instanceof(Temporal.PlainDate), {
    decode: (text) => Temporal.PlainDate.from(text),
    encode: (day) => day.toString(),
  });

/** A month in a page's path, as `YYYY-MM`, so each month has one URL. */
export const monthParam = z.codec(
  z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  z.instanceof(Temporal.PlainYearMonth),
  { decode: (text) => Temporal.PlainYearMonth.from(text), encode: (month) => month.toString() },
);

/** `?month=YYYY-MM`, falling back to this month. Spread into a page's query. */
export const monthField = { month: monthParam.catch(thisMonthInOslo) };

/** Words a link can use for a month relative to today, so a bookmark keeps following the calendar. */
export const monthKeywords = ["current", "previous"] as const;

export type MonthKeyword = (typeof monthKeywords)[number];

/** A month, or a word naming one relative to today. `resolveMonth` turns it into a month. */
export type MonthChoice = Temporal.PlainYearMonth | MonthKeyword;

/**
 * `?month=YYYY-MM`, `current` or `previous`, falling back to this month. A word stays in the URL,
 * so the page shows another month as time passes.
 */
export const monthChoiceField = {
  month: z.union([z.enum(monthKeywords), monthParam]).catch(thisMonthInOslo),
};

export function resolveMonth(choice: MonthChoice): Temporal.PlainYearMonth {
  if (choice === "current") return thisMonthInOslo();
  if (choice === "previous") return thisMonthInOslo().subtract({ months: 1 });
  return choice;
}

export type MonthParamEnv = { Variables: { month: Temporal.PlainYearMonth } };

/** Reads the `:month` route param into `month`, or answers not found when it isn't one. */
export const monthFromParam = createMiddleware<MonthParamEnv>(async (c, next) => {
  const month = monthParam.safeParse(c.req.param("month"));
  if (!month.success) return c.notFound();
  c.set("month", month.data);
  await next();
});
