import { users } from "@tid/db/schema";
import { eq } from "drizzle-orm";
import type { WorkingTime } from "../domain/expectedHours/expectedHours";
import { database } from "../framework/database";

export async function loadConsultant(userId: number) {
  const [consultant] = await database
    .select({
      id: users.id,
      name: users.name,
      orgId: users.orgId,
      workingTime: users.workingTime,
    })
    .from(users)
    .where(eq(users.id, userId));
  return consultant;
}

export const saveWorkingTime = (userId: number, workingTime: WorkingTime) =>
  database.update(users).set({ workingTime }).where(eq(users.id, userId));
