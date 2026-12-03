// The page every invoice data PDF is set on: its type, footer, heading and who is invoiced.
#let rule = 0.75pt + rgb("#cdcdcd")
#let margin = 28pt
#let header-fill = rgb("#f4f4f4")

// `details` are label and value pairs under the heading, after the client.
#let invoice-data-page(data, details: (), body) = {
  set document(title: data.title)
  set text(font: "Britti Sans", size: 10pt, number-type: "lining", number-width: "tabular")
  set strong(delta: 200)
  set page(
    paper: "a4",
    flipped: true,
    margin: (top: 36pt, x: margin, bottom: 72pt),
    // In the background, so it repeats on every page at the same distance from the edge.
    background: place(bottom + left, dx: margin, dy: -24pt, box(width: 100% - 2 * margin, {
      set text(size: 7pt)
      grid(
        columns: (1fr, auto),
        align: horizon,
        [Invoice details · #data.client · #data.period], image("variant-wordmark.svg", width: 67pt),
      )
    })),
  )

  grid(
    columns: (1fr, auto),
    text(size: 40pt, weight: 600, tracking: -0.02em)[Invoice details],
    image("variant-symbol.svg", width: 28pt),
  )
  v(48pt)

  grid(
    columns: 2,
    column-gutter: 8pt,
    row-gutter: 6pt,
    [Client], strong(data.client),
    ..details.map(((label, value)) => (label, strong(value))).flatten(),
    [Period], strong(data.period),
  )
  v(24pt)

  body
}
