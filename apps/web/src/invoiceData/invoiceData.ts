import { formatMonth } from "@tid/calendar/dateDisplay";
import { formatHours, formatTotalHours } from "@tid/elements/hours";
import { formatAmount, formatAmounts, sumAmounts } from "../domain/amount/amount";
import type { ProjectReport } from "../projects/projectReport";

/** What `invoiceData.typ` lays out. Every value is formatted here, so the PDF reads like the app. */
export type InvoiceData = {
  title: string;
  client: string;
  project: string;
  period: string;
  amount?: string;
  days: { label: string; dayOff: boolean }[];
  consultants: { name: string; days: string[]; total: string }[];
  totals: { days: string[]; total: string };
};

export const invoiceDataTemplate = `${import.meta.dir}/invoiceData.typ`;

export function toInvoiceData({
  project,
  period,
  days,
  calendar,
  consultants,
  hours,
  amount,
}: ProjectReport): InvoiceData {
  // A dash shows the day was looked at, where a blank could look like a missing value.
  const dayHours = (dayHours: number) => formatHours(Math.round(dayHours * 60)) || "-";
  const hoursOn = (day: Temporal.PlainDate) =>
    consultants.reduce((total, consultant) => total + (consultant.hoursByDay.get(day.day) ?? 0), 0);
  return {
    title: `Invoice details – ${project.client} – ${period}`,
    client: project.client,
    project: project.name,
    period,
    amount:
      amount !== undefined && project.currency
        ? formatAmount(amount, project.currency, "exact")
        : undefined,
    days: days.map((day) => ({
      label: String(day.day),
      dayOff: !calendar.isWorkday(day),
    })),
    consultants: consultants.map((consultant) => ({
      name: consultant.name,
      days: days.map((day) => dayHours(consultant.hoursByDay.get(day.day) ?? 0)),
      total: formatTotalHours(consultant.hours * 60),
    })),
    totals: {
      days: days.map((day) => dayHours(hoursOn(day))),
      total: formatTotalHours(hours * 60),
    },
  };
}

/** What `subcontractorInvoiceData.typ` lays out, formatted like the app. */
export type SubcontractorInvoiceData = {
  title: string;
  /** The contract owner. */
  client: string;
  period: string;
  lines: {
    client: string;
    project: string;
    consultant: string;
    hours: string;
    rate: string;
    amount: string;
  }[];
  hours: string;
  amount: string;
};

/** A consultant's billable hours on a project in a month, at their rate that month. */
export type SubcontractedHours = {
  client: string;
  projectCode: string;
  projectName: string;
  consultant: string;
  billableHours: number;
  rate: number | null;
  amount: number;
  currency: string | null;
};

export const subcontractorInvoiceDataTemplate = `${import.meta.dir}/subcontractorInvoiceData.typ`;

/**
 * A subcontractor's invoice to the contract owner, `client`, a line per consultant on each
 * project, which names the project's own client: who the work was for.
 */
export function toSubcontractorInvoiceData(
  client: string,
  month: Temporal.PlainYearMonth,
  lines: SubcontractedHours[],
): SubcontractorInvoiceData {
  const period = formatMonth(month);
  const currencies = new Set(lines.flatMap((line) => line.currency ?? []));
  // Amounts in different currencies need theirs named.
  const style = currencies.size > 1 ? "withCurrency" : "exact";
  const money = (amount: number | null, currency: string | null) =>
    amount !== null && currency ? formatAmount(amount, currency, style) : "";
  const total = sumAmounts(lines);
  const [someCurrency] = Object.keys(total);
  return {
    title: `Invoice details – ${client} – ${period}`,
    client,
    period,
    lines: lines.map((line) => ({
      client: line.client,
      project: `${line.projectName} (${line.projectCode})`,
      consultant: line.consultant,
      hours: formatTotalHours(line.billableHours * 60),
      rate: money(line.rate, line.currency),
      amount: line.rate === null ? "" : money(line.amount, line.currency),
    })),
    hours: formatTotalHours(lines.reduce((sum, line) => sum + line.billableHours, 0) * 60),
    amount:
      someCurrency === undefined
        ? ""
        : style === "exact"
          ? formatAmount(total[someCurrency] ?? 0, someCurrency, style)
          : formatAmounts(total, someCurrency),
  };
}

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
