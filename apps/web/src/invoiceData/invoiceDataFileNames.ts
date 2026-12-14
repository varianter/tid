import { formatMonth } from "@tid/calendar/dateDisplay";

/** Names a project's PDF or CSV after its code, like the legacy export: `AKS1000.pdf`. */
export const invoiceDataFileName = (projectCode: string, extension: "pdf" | "csv") =>
  `${safeFileName(projectCode)}.${extension}`;

/** Names a subcontractor's PDF or CSV after it and the contract owner: `norge-trondheim.pdf`. */
export const subcontractorInvoiceDataFileName = (
  subcontractor: string,
  contractOwner: string,
  extension: "pdf" | "csv",
) => `${safeFileName(`${subcontractor}-${contractOwner}`)}.${extension}`;

/**
 * Where a client invoice's files go in the month's zip: under the contract owner, by its legal
 * name, then the invoicing lead who sends it.
 */
export const clientInvoiceDataFolder = (contractOwner: string, invoicingLead: string | null) =>
  `${safeFileName(contractOwner)}/${safeFileName(invoicingLead ?? "Uten ansvarlig")}`;

/** Where a subcontractor's invoice files go in the month's zip: under it, by its legal name. */
export const subcontractorInvoiceDataFolder = (subcontractor: string) =>
  `${safeFileName(subcontractor)}/Internfakturering`;

// Replaces characters some file systems refuse.
const safeFileName = (name: string) => name.replace(/[/\\:*?"<>|\p{Cc}]/gu, "-");

/** Like "10 October - invoice data.zip". The number sorts a year's zips in a folder. */
export const invoiceDataZipFileName = (month: Temporal.PlainYearMonth) =>
  `${String(month.month).padStart(2, "0")} ${formatMonth(month, "monthName")} - invoice data.zip`;
