// Lays out a `SubcontractorInvoiceData` from invoiceDataPdf.ts, which formats every value.
#let data = json(bytes(sys.inputs.data))
#import "invoiceDataPage.typ": header-fill, invoice-data-page, rule
#show: invoice-data-page.with(data)
#let in-currency(label) = if data.currency == none { label } else [#label (#data.currency)]

#{
  set text(size: 8pt)
  table(
    columns: (auto, auto, 1fr, auto, auto, auto),
    align: (x, _) => if x < 3 { left + bottom } else { right + bottom },
    inset: (top: 6pt, bottom: 4pt, x: 6pt),
    fill: (_, y) => if y == 0 { header-fill },
    stroke: (x, y) => (left: if x > 0 { rule }, bottom: if y > 0 { rule }),
    table.header(
      strong[End client], strong[Project], strong[Consultant], strong[Hours], strong(in-currency[Rate]), strong(in-currency[Amount]),
    ),
    ..data.lines.map(line => (line.client, line.project, line.consultant, line.hours, line.rate, line.amount)).flatten(),
    table.footer(repeat: false, strong[Total], [], [], strong(data.hours), [], strong(data.amount)),
  )
}
