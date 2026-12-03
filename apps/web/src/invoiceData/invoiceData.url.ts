import { z } from "zod";
import { monthField } from "../framework/calendarParams";
import { idParam, pageUrl } from "../framework/pageUrl";

/** Every invoice on month close's invoice data page, each as its PDF and CSV, in one zip. */
export const invoiceDataZipUrl = pageUrl("/invoice-data/zip", z.object(monthField));

const clientInvoiceDataQuery = z.object({ projectId: idParam, ...monthField });

/** One project's hours in a month, as the PDF that goes with its invoice to the client. */
export const invoiceDataPdfUrl = pageUrl("/invoice-data/:projectId/pdf", clientInvoiceDataQuery);

/** The same project's entries in a month, one row each, as the legacy system exported them. */
export const invoiceDataCsvUrl = pageUrl("/invoice-data/:projectId/csv", clientInvoiceDataQuery);

// Organizations by slug.
const subcontractorInvoiceDataQuery = z.object({
  subcontractor: z.string(),
  contractOwner: z.string(),
  ...monthField,
});

/** A subcontractor's consultants' hours on a contract owner's projects in a month, as a PDF. */
export const subcontractorInvoiceDataPdfUrl = pageUrl(
  "/invoice-data/subcontracts/:subcontractor/:contractOwner/pdf",
  subcontractorInvoiceDataQuery,
);

/** The same hours' entries, one row each, in the legacy export's format. */
export const subcontractorInvoiceDataCsvUrl = pageUrl(
  "/invoice-data/subcontracts/:subcontractor/:contractOwner/csv",
  subcontractorInvoiceDataQuery,
);
