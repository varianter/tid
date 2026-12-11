import { fixedMonthlyHours, organizations, users } from "@tid/db/schema";
import { and, eq, gte } from "drizzle-orm";
import { fixedMinutesIn } from "../domain/capacity/capacity";
import { database } from "../framework/database";

/** The consultant whose expected hours a manager is setting, or undefined for no such user. */
export async function loadConsultant(userId: number) {
  const [consultant] = await database
    .select({
      id: users.id,
      name: users.name,
      orgId: users.orgId,
      fullDayMinutes: organizations.fullDayMinutes,
    })
    .from(users)
    .innerJoin(organizations, eq(organizations.id, users.orgId))
    .where(eq(users.id, userId));
  return consultant;
}

/**
 * Sets the consultant's expected hours from `fromMonth` on: fixed minutes a month, or the calendar
 * when null. Changes already set for later months are dropped, since this one replaces them.
 */
export function setExpectedHoursFrom(
  userId: number,
  fromMonth: Temporal.PlainYearMonth,
  minutes: number | null,
) {
  return database.transaction(async (transaction) => {
    const ofUser = eq(fixedMonthlyHours.userId, userId);
    await transaction
      .delete(fixedMonthlyHours)
      .where(and(ofUser, gte(fixedMonthlyHours.fromMonth, fromMonth)));
    const earlier = await transaction
      .select({ fromMonth: fixedMonthlyHours.fromMonth, minutes: fixedMonthlyHours.minutes })
      .from(fixedMonthlyHours)
      .where(ofUser);
    // A row repeating what already applies would only clutter the history.
    if (fixedMinutesIn(earlier, fromMonth) === minutes) return;
    await transaction.insert(fixedMonthlyHours).values({ userId, fromMonth, minutes });
  });
}
