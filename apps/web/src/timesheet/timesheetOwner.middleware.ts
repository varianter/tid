import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { managesOrganization } from "../domain/managers/manager";
import type { User, UserEnv } from "../domain/users/user";
import { findUserById } from "../domain/users/user.data";
import { ownTimesheetPath, teammateTimesheetPath } from "./timesheet.url";

/** Whose timesheet the request reads or changes, and the path its pages live under. */
export type TimesheetEnv = { Variables: { owner: User; timesheetPath: string } };

export const ownTimesheet = createMiddleware<UserEnv & TimesheetEnv>(async (c, next) => {
  c.set("owner", c.get("user"));
  c.set("timesheetPath", ownTimesheetPath);
  await next();
});

/**
 * The timesheet of the `:userId` in the path, for a manager of their organization. Your own id
 * leads to your own timesheet, so it has one address.
 */
export const teammateTimesheet = createMiddleware<UserEnv & TimesheetEnv>(async (c, next) => {
  const viewer = c.get("user");
  const userId = Number(c.req.param("userId"));
  if (userId === viewer.id) {
    const url = new URL(c.req.url);
    if (c.req.method === "GET") {
      return c.redirect(
        url.pathname.replace(teammateTimesheetPath(userId), ownTimesheetPath) + url.search,
      );
    }
    c.set("owner", viewer);
    c.set("timesheetPath", ownTimesheetPath);
    return next();
  }
  const owner = await findUserById(userId);
  if (!owner) return c.notFound();
  if (!managesOrganization(viewer, owner.orgId)) {
    throw new HTTPException(403, {
      message: "Only managers of their organization can register their hours",
    });
  }
  c.set("owner", owner);
  c.set("timesheetPath", teammateTimesheetPath(userId));
  await next();
});
