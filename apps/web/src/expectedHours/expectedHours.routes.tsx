import { Hono } from "hono";
import type { UserEnv } from "../domain/users/user";
import { setExpectedHours } from "./setExpectedHours.command";

export const expectedHoursRoutes = new Hono<UserEnv>().on(["GET", "POST"], "/", setExpectedHours);
