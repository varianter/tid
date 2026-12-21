import { Hono } from "hono";
import type { UserEnv } from "../domain/users/user";
import { setWorkingTime } from "./setWorkingTime.command";

export const workingTimeRoutes = new Hono<UserEnv>().on(["GET", "POST"], "/", setWorkingTime);
