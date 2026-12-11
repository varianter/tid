import { Hono } from "hono";
import type { UserEnv } from "../domain/users/user";
import { setExpectedHours } from "./setExpectedHours.command";

// Only the consultant's own managers may use it, which the command checks once it knows them.
export const expectedHoursRoutes = new Hono<UserEnv>().on(["GET", "POST"], "/", setExpectedHours);
