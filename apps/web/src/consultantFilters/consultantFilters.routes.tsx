import { Hono } from "hono";
import type { UserEnv } from "../domain/users/user";
import { deleteConsultantFilter } from "./deleteConsultantFilter.command";
import { editConsultantFilter } from "./editConsultantFilter.command";
import { newConsultantFilter } from "./newConsultantFilter.command";

export const consultantFilters = new Hono<UserEnv>()
  .on(["GET", "POST"], "/new", newConsultantFilter)
  .on(["GET", "POST"], "/:filterId/edit", editConsultantFilter)
  .on(["GET", "POST"], "/:filterId/delete", deleteConsultantFilter);
