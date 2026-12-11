import { fixedMonthlyHours } from "@tid/db/schema";
import { inArray } from "drizzle-orm";
import { database } from "../../framework/database";
import type { FixedMonthlyHours } from "./capacity";

/** Each consultant's fixed hours, for `capacityMinutes`. Consultants without any get an empty list. */
export async function loadFixedMonthlyHours(userIds: number[]) {
  const byUser = new Map<number, FixedMonthlyHours[]>(userIds.map((userId) => [userId, []]));
  if (userIds.length === 0) return byUser;
  const rows = await database
    .select()
    .from(fixedMonthlyHours)
    .where(inArray(fixedMonthlyHours.userId, userIds));
  for (const { userId, fromMonth, minutes } of rows)
    byUser.get(userId)?.push({ fromMonth, minutes });
  return byUser;
}
