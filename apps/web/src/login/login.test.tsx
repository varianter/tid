import { beforeAll, expect, test } from "bun:test";
import { rebuildDatabase } from "@tid/db/client";
import { userRoles, users } from "@tid/db/schema";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type { PublicEnv } from "../domain/users/user";
import { database } from "../framework/database";
import { organizationIdBySlug } from "../testing/rows";
import { signupRouter } from "./login.routes";
import { requireProxyUser } from "./proxyLogin.middleware";

const app = new Hono<PublicEnv>()
  .route("/signup", signupRouter("tenant"))
  .use(requireProxyUser("tenant"))
  .get("/", (c) => c.text(String(c.get("user")?.id)));

function requestAs(headers: Record<string, string>, path = "/") {
  return app.request(path, { headers });
}

function signUp(headers: Record<string, string>, form: Record<string, string>) {
  return app.request("/signup", { method: "POST", headers, body: new URLSearchParams(form) });
}

/** An ID token as oauth2-proxy forwards it, carrying `claims`. */
function idToken(claims: Record<string, string>) {
  return `Bearer header.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.signature`;
}

const anna = { "x-auth-request-user": "anna-sub", "x-auth-request-email": "anna@variant.se" };
let kariId: number;

beforeAll(async () => {
  await rebuildDatabase(database);
  const [kari] = await database
    .insert(users)
    .values({ name: "Kari", email: "kari@variant.no", orgId: await organizationIdBySlug("oslo") })
    .returning();
  if (!kari) throw new Error("Expected a user");
  kariId = kari.id;
});

test("rejects requests without the proxy headers", async () => {
  expect((await requestAs({})).status).toBe(401);
  expect((await requestAs({ "x-auth-request-email": "kari@variant.no" })).status).toBe(401);
});

test("sends people who aren't users to sign up", async () => {
  const response = await requestAs({
    "x-auth-request-user": "stranger",
    "x-auth-request-email": "stranger@variant.no",
  });
  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe("/signup");
});

test("links by email on first login, then by subject", async () => {
  const first = await requestAs({
    "x-auth-request-user": "kari-sub",
    "x-auth-request-email": "Kari@Variant.no",
  });
  expect(await first.text()).toBe(String(kariId));

  const afterEmailChange = await requestAs({
    "x-auth-request-user": "kari-sub",
    "x-auth-request-email": "kari.nordmann@variant.no",
  });
  expect(await afterEmailChange.text()).toBe(String(kariId));
});

test("links by the sign-in name when the email is an alias the user wasn't registered with", async () => {
  const [registered] = await database
    .insert(users)
    .values({ name: "Siv", email: "sh@variant.no", orgId: await organizationIdBySlug("oslo") })
    .returning();
  const response = await requestAs({
    "x-auth-request-user": "siv-sub",
    "x-auth-request-email": "siv.hansen@variant.no",
    authorization: idToken({ preferred_username: "SH@variant.no" }),
  });
  expect(await response.text()).toBe(String(registered?.id));
});

test("links by the email when the email and the sign-in name are registered to different users", async () => {
  const oslo = await organizationIdBySlug("oslo");
  const [byEmail] = await database
    .insert(users)
    .values([
      { name: "Lea", email: "lea@variant.no", orgId: oslo },
      { name: "Lars", email: "lh@variant.no", orgId: oslo },
    ])
    .returning();
  const response = await requestAs({
    "x-auth-request-user": "lea-sub",
    "x-auth-request-email": "lea@variant.no",
    authorization: idToken({ preferred_username: "lh@variant.no" }),
  });
  expect(await response.text()).toBe(String(byEmail?.id));
});

test("names the registered address when the sign-in name's user is linked to someone else", async () => {
  const oslo = await organizationIdBySlug("oslo");
  await database.insert(users).values({ name: "Tor", email: "tor@variant.no", orgId: oslo });
  await requestAs({ "x-auth-request-user": "tor-sub", "x-auth-request-email": "tor@variant.no" });

  const response = await requestAs({
    "x-auth-request-user": "another-sub",
    "x-auth-request-email": "tor.alias@variant.no",
    authorization: idToken({ preferred_username: "tor@variant.no" }),
  });
  expect(response.status).toBe(403);
  expect(await response.text()).toContain("tor@variant.no is already linked");
});

test("sign-up sends someone registered under their sign-in name home, without a second account", async () => {
  const oslo = await organizationIdBySlug("oslo");
  await database.insert(users).values({ name: "Mona", email: "mo@variant.no", orgId: oslo });
  const mona = {
    "x-auth-request-user": "mona-sub",
    "x-auth-request-email": "mona.olsen@variant.no",
    authorization: idToken({ preferred_username: "mo@variant.no" }),
  };

  const page = await requestAs(mona, "/signup");
  expect(page.status).toBe(302);
  expect(page.headers.get("location")).toBe("/");
  const submitted = await signUp(mona, { name: "Mona", organizationId: String(oslo) });
  expect(submitted.status).toBe(302);
  expect(submitted.headers.get("location")).toBe("/");
  const created = await database
    .select()
    .from(users)
    .where(eq(users.email, "mona.olsen@variant.no"));
  expect(created).toEqual([]);
});

test("rejects a new subject that reuses a linked user's email", async () => {
  const response = await requestAs({
    "x-auth-request-user": "new-hire-sub",
    "x-auth-request-email": "kari@variant.no",
  });
  expect(response.status).toBe(403);
});

test("sign-up offers only the organizations in the country of the email domain", async () => {
  const page = await (await requestAs(anna, "/signup")).text();
  expect(page).toContain("Linköping");
  expect(page).not.toContain("Oslo");
});

test("sign-up prefills the name from the Entra ID token", async () => {
  const ola = {
    "x-auth-request-user": "ola-sub",
    "x-auth-request-email": "ola@variant.no",
    authorization: idToken({ name: "Ola Martin Nordmann" }),
  };
  const page = await (await requestAs(ola, "/signup")).text();
  expect(page).toContain('value="Ola Martin Nordmann"');
});

test("sign-up turns away email domains that aren't Variant's", async () => {
  const guest = { "x-auth-request-user": "guest-sub", "x-auth-request-email": "guest@example.com" };
  const response = await requestAs(guest, "/signup");
  expect(response.status).toBe(403);
  expect(await response.text()).toContain("Tid is for Variant employees");
});

test("sign-up rejects an organization in another country", async () => {
  const oslo = String(await organizationIdBySlug("oslo"));
  const response = await signUp(anna, {
    name: "Anna Svensson",
    organizationId: oslo,
  });
  expect(response.status).toBe(422);
});

test("sign-up creates the user in the chosen organization, who is then logged in", async () => {
  const stockholm = await organizationIdBySlug("stockholm");
  const form = { name: " Anna Svensson ", organizationId: String(stockholm) };
  expect((await signUp(anna, form)).status).toBe(303);

  const [user] = await database.select().from(users).where(eq(users.email, "anna@variant.se"));
  expect(user).toMatchObject({ name: "Anna Svensson", orgId: stockholm });
  expect(await (await requestAs(anna)).text()).toBe(String(user?.id));
  expect((await requestAs(anna, "/signup")).status).toBe(302);
});

test("sign-up makes the bootstrap managers managers, and no one else", async () => {
  process.env.BOOTSTRAP_MANAGER_EMAILS = "someone@variant.se, Erik@Variant.se";
  const stockholm = String(await organizationIdBySlug("stockholm"));
  const erik = { "x-auth-request-user": "erik-sub", "x-auth-request-email": "erik@variant.se" };
  const lisa = { "x-auth-request-user": "lisa-sub", "x-auth-request-email": "lisa@variant.se" };
  await signUp(erik, { name: "Erik", organizationId: stockholm });
  await signUp(lisa, { name: "Lisa", organizationId: stockholm });
  delete process.env.BOOTSTRAP_MANAGER_EMAILS;

  const managers = await database
    .select({ email: users.email })
    .from(userRoles)
    .innerJoin(users, eq(users.id, userRoles.userId));
  expect(managers).toEqual([{ email: "erik@variant.se" }]);
});
