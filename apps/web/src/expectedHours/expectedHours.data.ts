import { users } from "@tid/db/schema";
import { eq } from "drizzle-orm";
import { database } from "../framework/database";

export async function loadConsultant(userId: number) {
  const [consultant] = await database
    .select({
      id: users.id,
      name: users.name,
      orgId: users.orgId,
      fullDaysExpected: users.fullDaysExpected,
    })
    .from(users)
    .where(eq(users.id, userId));
  return consultant;
}

export const setFullDaysExpected = (userId: number, fullDaysExpected: boolean) =>
  database.update(users).set({ fullDaysExpected }).where(eq(users.id, userId));
