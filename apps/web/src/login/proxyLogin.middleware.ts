import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { PublicEnv } from "../domain/users/user";
import { signupPath } from "./login.url";
import { findUserByEmail, findUserByIdentity, linkIdentity } from "./userIdentity.data";

// oauth2-proxy logs the user in with Entra and nginx overwrites these headers on every
// request, so they can be trusted as long as only the ingress can reach the app.
const subjectHeader = "x-auth-request-user";
const emailHeader = "x-auth-request-email";

export function readProxyIdentity(c: Context) {
  const subject = c.req.header(subjectHeader);
  const email = c.req.header(emailHeader);
  return subject && email ? { subject, email, ...readIdTokenClaims(c) } : undefined;
}

const optionalClaim = z.string().trim().min(1).optional().catch(undefined);
const idTokenClaims = z.object({ name: optionalClaim, preferred_username: optionalClaim });

// oauth2-proxy forwards the ID token, the only place Entra puts the display name and the sign-in
// name. The sign-in name is often another of the person's addresses than the email claim, the
// one they may have been registered with. nginx overwrites the token like the headers above, so
// the signature isn't checked again. Neither is expiry: the token can outlive it briefly between
// oauth2-proxy's session refreshes.
function readIdTokenClaims(c: Context): { name?: string; signInName?: string } {
  const payload = c.req
    .header("authorization")
    ?.replace(/^Bearer /, "")
    .split(".")[1];
  if (!payload) return {};
  try {
    const claims = idTokenClaims.safeParse(
      JSON.parse(Buffer.from(payload, "base64url").toString()),
    );
    return { name: claims.data?.name, signInName: claims.data?.preferred_username };
  } catch {
    return {};
  }
}

export const requireProxyUser = (tenantId: string) =>
  createMiddleware<PublicEnv>(async (c, next) => {
    const identity = readProxyIdentity(c);
    if (!identity) throw new HTTPException(401, { message: "Not logged in" });
    const { subject, email, signInName } = identity;

    let user = await findUserByIdentity(tenantId, subject);
    if (!user) {
      const registered = await findUserByEmail(email, signInName);
      // A user can't exist without an organization, so new people choose one first.
      if (!registered) return c.redirect(signupPath);
      user = await linkIdentity(tenantId, subject, registered);
      // Names the registered address, which may be the sign-in name rather than the email.
      if (!user)
        throw new HTTPException(403, {
          message: `${registered.email} is already linked to a different sign-in. Ask the developers for help.`,
        });
    }

    c.set("user", user);
    await next();
  });

// Clearing only oauth2-proxy's cookie would let Entra's single sign-on log the user straight
// back in, so it hands over to Entra's logout. The proxy must whitelist login.microsoftonline.com.
export function proxyLogoutUrl(tenantId: string) {
  const entraLogoutUrl = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/logout`;
  return `/oauth2/sign_out?rd=${encodeURIComponent(entraLogoutUrl)}`;
}
