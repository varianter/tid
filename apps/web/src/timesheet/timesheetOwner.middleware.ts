import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { managesOrganization } from "../domain/managers/manager";
import type { User, UserEnv } from "../domain/users/user";
import { findUserById } from "../domain/users/user.data";

/** Whose timesheet the request reads or changes. */
export type TimesheetEnv = { Variables: { owner: User } };

/**
 * The timesheet of the `:userId` in the path: your own, or a teammate's when you manage their
 * organization.
 */
export const timesheetOwner = createMiddleware<UserEnv & TimesheetEnv>(async (c, next) => {
  const viewer = c.get("user");
  const userId = Number(c.req.param("userId"));
  const owner = userId === viewer.id ? viewer : await findUserById(userId);
  if (!owner) return c.notFound();
  if (owner !== viewer && !managesOrganization(viewer, owner.orgId)) {
    throw new HTTPException(403, {
      message: "Only managers of their organization can register their hours",
    });
  }
  c.set("owner", owner);
  await next();
});
