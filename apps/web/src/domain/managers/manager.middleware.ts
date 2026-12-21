import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { UserEnv } from "../users/user";

// Any manager: they change every project, client and organization. Month locks check
// managesOrganization instead.
export const managersOnly = createMiddleware<UserEnv>(async (c, next) => {
  if (!c.get("user").isManager)
    throw new HTTPException(403, { message: "Only managers can do this" });
  await next();
});
