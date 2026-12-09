import { Hono } from "hono";
import type { UserEnv } from "../domain/users/user";
import {
  invoiceDataCsv,
  invoiceDataPdf,
  invoiceDataZip,
  subcontractorInvoiceDataCsv,
  subcontractorInvoiceDataPdf,
} from "./invoiceData.query";

export const invoiceData = new Hono<UserEnv>()
  .get("/zip", invoiceDataZip)
  .get("/subcontracts/:subcontractor/:contractOwner/pdf", subcontractorInvoiceDataPdf)
  .get("/subcontracts/:subcontractor/:contractOwner/csv", subcontractorInvoiceDataCsv)
  .get("/:projectId/pdf", invoiceDataPdf)
  .get("/:projectId/csv", invoiceDataCsv);
