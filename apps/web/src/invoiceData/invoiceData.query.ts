import { renderPdf } from "@tid/pdf-export";
import { zipSync } from "fflate";
import type { Context } from "hono";
import { getBunServer } from "hono/bun";
import { HTTPException } from "hono/http-exception";
import type { UserEnv } from "../domain/users/user";
import { fileDownload } from "../framework/fileDownload";
import { loadInvoicedProjectReport } from "../projects/projectReport.data";
import {
  loadClientInvoice,
  loadInvoices,
  loadSubcontractedHours,
  loadSubcontractorInvoice,
  type SubcontractorInvoice,
} from "./invoice.data";
import {
  invoiceDataCsvUrl,
  invoiceDataPdfUrl,
  invoiceDataZipUrl,
  subcontractorInvoiceDataCsvUrl,
  subcontractorInvoiceDataPdfUrl,
} from "./invoiceData.url";
import { toInvoiceDataCsv } from "./invoiceDataCsv";
import { loadInvoiceDataCsv, loadSubcontractedEntries } from "./invoiceDataCsv.data";
import {
  clientInvoiceDataFolder,
  invoiceDataFileName,
  invoiceDataZipFileName,
  subcontractorInvoiceDataFileName,
  subcontractorInvoiceDataFolder,
} from "./invoiceDataFileNames";
import {
  invoiceDataTemplate,
  subcontractorInvoiceDataTemplate,
  toInvoiceData,
  toSubcontractorInvoiceData,
} from "./invoiceDataPdf";

type InvoiceDataFile = { name: string; body: Uint8Array };

/** An invoice's files and where they go in the month's zip. Undefined files mean it changed. */
type ZippedInvoice = {
  which: string;
  folder: string;
  makeFiles: () => Promise<(InvoiceDataFile | undefined)[]>;
};

export const invoiceDataPdf = async (c: Context<UserEnv>) => {
  const query = invoiceDataPdfUrl.read(c.req.url);
  const file = query && (await pdfFile(query.projectId, query.month));
  if (!file) return c.notFound();
  return fileDownload(file.body, file.name, "application/pdf");
};

export const invoiceDataCsv = async (c: Context<UserEnv>) => {
  const query = invoiceDataCsvUrl.read(c.req.url);
  const file = query && (await csvFile(query.projectId, query.month));
  if (!file) return c.notFound();
  return fileDownload(file.body, file.name, "text/csv; charset=utf-8");
};

export const subcontractorInvoiceDataPdf = async (c: Context<UserEnv>) => {
  const query = subcontractorInvoiceDataPdfUrl.read(c.req.url);
  const invoice =
    query &&
    (await loadSubcontractorInvoice(query.subcontractor, query.contractOwner, query.month));
  const file = invoice && query && (await subcontractorPdfFile(invoice, query.month));
  if (!file) return c.notFound();
  return fileDownload(file.body, file.name, "application/pdf");
};

export const subcontractorInvoiceDataCsv = async (c: Context<UserEnv>) => {
  const query = subcontractorInvoiceDataCsvUrl.read(c.req.url);
  const invoice =
    query &&
    (await loadSubcontractorInvoice(query.subcontractor, query.contractOwner, query.month));
  const file = invoice && query && (await subcontractorCsvFile(invoice, query.month));
  if (!file) return c.notFound();
  return fileDownload(file.body, file.name, "text/csv; charset=utf-8");
};

export const invoiceDataZip = async (c: Context<UserEnv>) => {
  const query = invoiceDataZipUrl.read(c.req.url);
  if (!query) return c.notFound();
  // Nothing is sent until every invoice's files are made, which can outlast Bun's idle timeout.
  // Tests call the app without a Bun server.
  if (c.env) getBunServer<Bun.Server<unknown>>(c)?.timeout(c.req.raw, 0);
  const { clientInvoices, subcontractorInvoices } = await loadInvoices(query.month);
  const invoices: ZippedInvoice[] = [
    ...clientInvoices.map((invoice) => ({
      which: `${invoice.name} (${invoice.code})`,
      folder: clientInvoiceDataFolder(invoice.invoicedByLegalName, invoice.invoicingLead),
      makeFiles: async () => [
        await pdfFile(invoice.id, query.month),
        await csvFile(invoice.id, query.month),
      ],
    })),
    ...subcontractorInvoices.map((invoice) => ({
      which: `${invoice.invoicedBy}'s invoice to ${invoice.contractOwner.legalName}`,
      folder: subcontractorInvoiceDataFolder(invoice.subcontractor.legalName),
      makeFiles: async () => [
        await subcontractorPdfFile(invoice, query.month),
        await subcontractorCsvFile(invoice, query.month),
      ],
    })),
  ];
  const files: Record<string, Uint8Array> = {};
  for (const invoice of invoices) {
    for (const file of await invoiceFiles(invoice)) {
      files[`${invoice.folder}/${file.name}`] = file.body;
    }
  }
  // PDFs are compressed already, so the zip only stores them.
  const zip = zipSync(files, { level: 0 });
  return fileDownload(zip, invoiceDataZipFileName(query.month), "application/zip");
};

/** Undefined for a project without a client invoice in `month`. */
async function pdfFile(
  projectId: number,
  month: Temporal.PlainYearMonth,
): Promise<InvoiceDataFile | undefined> {
  if (!(await loadClientInvoice(projectId, month))) return undefined;
  const report = await loadInvoicedProjectReport(projectId, month);
  if (!report) return undefined;
  return {
    name: invoiceDataFileName(report.project.code, "pdf"),
    body: await renderPdf(invoiceDataTemplate, toInvoiceData(report)),
  };
}

/** Undefined for a project without a client invoice in `month`. */
async function csvFile(
  projectId: number,
  month: Temporal.PlainYearMonth,
): Promise<InvoiceDataFile | undefined> {
  if (!(await loadClientInvoice(projectId, month))) return undefined;
  const csv = await loadInvoiceDataCsv(projectId, month);
  if (!csv) return undefined;
  return {
    name: invoiceDataFileName(csv.projectCode, "csv"),
    body: new TextEncoder().encode(toInvoiceDataCsv(csv.entries)),
  };
}

/** Undefined when its hours were cleared since the invoice was loaded. */
async function subcontractorPdfFile(
  invoice: SubcontractorInvoice,
  month: Temporal.PlainYearMonth,
): Promise<InvoiceDataFile | undefined> {
  const { subcontractor, contractOwner } = invoice;
  const hours = await loadSubcontractedHours(invoice, month);
  if (hours.length === 0) return undefined;
  return {
    name: subcontractorInvoiceDataFileName(subcontractor.slug, contractOwner.slug, "pdf"),
    body: await renderPdf(
      subcontractorInvoiceDataTemplate,
      toSubcontractorInvoiceData(contractOwner.legalName, month, hours),
    ),
  };
}

/** Undefined when its entries were cleared since the invoice was loaded. */
async function subcontractorCsvFile(
  { subcontractor, contractOwner, projects }: SubcontractorInvoice,
  month: Temporal.PlainYearMonth,
): Promise<InvoiceDataFile | undefined> {
  const entries = await loadSubcontractedEntries(
    projects.map((project) => project.code),
    subcontractor.legalName,
    month,
  );
  if (entries.length === 0) return undefined;
  return {
    name: subcontractorInvoiceDataFileName(subcontractor.slug, contractOwner.slug, "csv"),
    body: new TextEncoder().encode(toInvoiceDataCsv(entries)),
  };
}

/**
 * One invoice at a time, and failing the whole zip if its files can't be made: a zip missing an
 * invoice's data is easy to send without noticing.
 */
async function invoiceFiles({ which, makeFiles }: ZippedInvoice): Promise<InvoiceDataFile[]> {
  let files: (InvoiceDataFile | undefined)[];
  try {
    files = await makeFiles();
  } catch (error) {
    throw new HTTPException(500, {
      message: `The invoice data of ${which} couldn't be made, so nothing was downloaded`,
      cause: error,
    });
  }
  // The zip only makes the month's invoices, so this one changed while the zip was made.
  if (files.some((file) => !file)) {
    throw new HTTPException(409, {
      message: `${which} changed while the zip was made, so it's no longer invoiced. Try again.`,
    });
  }
  return files.filter((file) => file !== undefined);
}
