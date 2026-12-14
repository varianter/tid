// Lays out an `InvoiceData` from invoiceDataPdf.ts, which formats every value.
#let data = json(bytes(sys.inputs.data))
#import "invoiceDataPage.typ": header-fill, invoice-data-page, rule
#show: invoice-data-page.with(data, details: (([Project], data.project),))

#{
  set text(size: 7pt)
  let days = data.days
  let last = days.len() + 1
  table(
    columns: (1fr, ..days.map(_ => 22pt), auto),
    align: (x, _) => if x == 0 { left + bottom } else { right + bottom },
    inset: (x, _) => (top: 6pt, bottom: 4pt, left: if x == 0 { 4pt } else { 2pt }, right: 4pt),
    fill: (_, y) => if y == 0 { header-fill },
    stroke: (x, y) => (left: if x > 0 { rule }, bottom: if y > 0 { rule }),
    table.header(
      strong[Name],
      ..days.map(day => strong(text(fill: if day.dayOff { rgb("#fe6d6d") } else { black }, day.label))),
      strong[Total],
    ),
    ..data.consultants.map(consultant => (consultant.name, ..consultant.days, strong(consultant.total))).flatten(),
    table.footer(repeat: false, strong[Total], ..data.totals.days.map(strong), strong(data.totals.total)),
  )
}

#if data.at("amount", default: none) != none {
  v(24pt)
  align(right)[Total amount (#data.currency) #h(8pt) #strong(data.amount)]
}
