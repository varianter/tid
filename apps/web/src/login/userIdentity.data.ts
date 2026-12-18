import { userIdentities, users } from "@tid/db/schema";
import { and, eq, sql } from "drizzle-orm";
import type { User } from "../domain/users/user";
import { selectUsers } from "../domain/users/user.data";
import { database } from "../framework/database";

export const identityProvider = "entra";

export async function findUserByIdentity(
  tenantId: string,
  subject: string,
): Promise<User | undefined> {
  const [user] = await selectUsers()
    .innerJoin(userIdentities, eq(userIdentities.userId, users.id))
    .where(
      and(
        eq(userIdentities.provider, identityProvider),
        eq(userIdentities.tenantId, tenantId),
        eq(userIdentities.subject, subject),
      ),
    );
  return user;
}

/** The user registered with `email`, or else with `otherEmail`, another address of the same person. */
export async function findUserByEmail(
  email: string,
  otherEmail?: string,
): Promise<User | undefined> {
  const [user] = await selectUsers().where(sql`lower(${users.email}) = lower(${email})`);
  const isOtherAddress =
    otherEmail !== undefined && otherEmail.toLowerCase() !== email.toLowerCase();
  return user ?? (isOtherAddress ? findUserByEmail(otherEmail) : undefined);
}

// Registered users have no identity until their first login, so they are matched on email.
export async function linkIdentity(tenantId: string, subject: string, user: User) {
  const [identity] = await database
    .insert(userIdentities)
    .values({ userId: user.id, provider: identityProvider, tenantId, subject })
    // Conflicts when concurrent first requests race, or when the email now belongs to someone
    // other than the subject the user is already linked to. Only the stored owner may log in.
    .onConflictDoNothing()
    .returning();
  if (identity) return user;
  const owner = await findUserByIdentity(tenantId, subject);
  return owner?.id === user.id ? user : undefined;
}
