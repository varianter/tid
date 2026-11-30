import { organizations, userIdentities, userRoles, users } from "@tid/db/schema";
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { database } from "../framework/database";
import { formAction } from "../framework/formAction";
import { employeeCountry } from "./employeeEmail";
import { NotAnEmployeePage } from "./notAnEmployeePage";
import { readProxyIdentity } from "./proxyLogin.middleware";
import { SignUpFormPage, type SignUpProps, signUpForm } from "./signUp.form";
import {
  findNamesakeWithoutLogin,
  findUserByEmail,
  findUserByIdentity,
  identityProvider,
} from "./userIdentity.data";

type Identity = { subject: string; email: string; signInName?: string; name?: string };

// Someone has to be the first manager, since managers assign everyone else's role. Only granted on
// sign-up, so removing the role later sticks.
function isBootstrapManager(email: string) {
  const emails = process.env.BOOTSTRAP_MANAGER_EMAILS?.split(",") ?? [];
  return emails.some((manager) => manager.trim().toLowerCase() === email.toLowerCase());
}

// Lets people who log in for the first time become users, by choosing their organization.
export const signUp = (
  tenantId: string,
  readIdentity: (c: Context) => Identity | undefined = readProxyIdentity,
) =>
  formAction<typeof signUpForm, SignUpProps>({
    schema: signUpForm,
    loader: async (c) => {
      const identity = readIdentity(c);
      if (!identity) throw new HTTPException(401, { message: "Not logged in" });
      const existingUser =
        (await findUserByIdentity(tenantId, identity.subject)) ??
        (await findUserByEmail(identity.email, identity.signInName));
      if (existingUser) return c.redirect("/");
      const country = employeeCountry(identity.email);
      if (!country) {
        c.status(403);
        return c.render(NotAnEmployeePage({ email: identity.email }));
      }
      return {
        ...identity,
        organizations: await database
          .select({ id: organizations.id, name: organizations.name })
          .from(organizations)
          .where(eq(organizations.country, country))
          .orderBy(organizations.name),
      };
    },
    onSubmit: async (_c, { name, organizationId }, props) => {
      if (!props.organizations.some((organization) => organization.id === organizationId)) {
        return { fieldErrors: { organizationId: ["Choose your organization"] } };
      }
      // A second account would split the person's hours in two. A different person by the same
      // name is rarer, and the developers can sort that out by hand.
      const namesake = await findNamesakeWithoutLogin(name, organizationId);
      if (namesake) {
        return {
          formError: `${namesake.name} already has an account, registered as ${namesake.email}. If that's you, ask the developers to connect it to ${props.email}, rather than signing up again.`,
        };
      }
      await database.transaction(async (transaction) => {
        const [user] = await transaction
          .insert(users)
          .values({ name, email: props.email, orgId: organizationId })
          // Another request signed this person up first; the login middleware takes it from here.
          .onConflictDoNothing()
          .returning();
        if (!user) return;
        await transaction.insert(userIdentities).values({
          userId: user.id,
          provider: identityProvider,
          tenantId,
          subject: props.subject,
        });
        if (isBootstrapManager(user.email)) {
          await transaction.insert(userRoles).values({ userId: user.id, role: "manager" });
        }
      });
      return { redirect: "/" };
    },
    view: SignUpFormPage,
  });
