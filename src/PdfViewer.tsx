import { PdfPageCanvas } from './PdfPageCanvas'
import type { PDFDocumentProxy } from './pdfjs'
import { MIN_SLICE_PT, MIN_TOP_PT } from './splitPdf'

const LINE_HIT_PX = 8

type Props = {
  pdf: PDFDocumentProxy
  cutsByPage: number[][]
  onCutsChange: (next: number[][]) => void
}

export function PdfViewer({ pdf, cutsByPage, onCutsChange }: Props) {
  const pageCount = pdf.numPages

  const addOrRemoveCut = (
    pageIndex: number,
    clientY: number,
    target: HTMLElement,
    pageHeightCss: number,
    pageHeightPdf: number,
  ) => {
    const rect = target.getBoundingClientRect()
    const yFromTopCss = clientY - rect.top
    const pdfY = pageHeightPdf * (1 - yFromTopCss / pageHeightCss)
    const existing = cutsByPage[pageIndex] ?? []
    const nearest = nearestCut(existing, pdfY, pageHeightPdf, pageHeightCss)

    let nextCuts: number[]
    if (nearest !== null) {
      nextCuts = existing.filter((y) => y !== nearest)
    } else if (pdfY > MIN_SLICE_PT && pdfY < pageHeightPdf - MIN_TOP_PT) {
      nextCuts = [...existing, pdfY]
    } else {
      return
    }

    onCutsChange(
      cutsByPage.map((cuts, i) => (i === pageIndex ? nextCuts : cuts)),
    )
  }

  const removeCut = (pageIndex: number, cutY: number) => {
    onCutsChange(
      cutsByPage.map((cuts, i) =>
        i === pageIndex ? cuts.filter((y) => y !== cutY) : cuts,
      ),
    )
  }

  return (
    <div className="pages">
      {Array.from({ length: pageCount }, (_, i) => {
        const pageNumber = i + 1
        const cuts = cutsByPage[i] ?? []
        return (
          <section className="page-block" key={pageNumber}>
            <div className="page-label">Page {pageNumber}</div>
            <PdfPageCanvas pdf={pdf} pageNumber={pageNumber}>
              {(size) => (
                <CutOverlay
                  cuts={cuts}
                  cssHeight={size.height}
                  pdfHeight={size.pdfHeight}
                  onPointer={(clientY, el) =>
                    addOrRemoveCut(
                      i,
                      clientY,
                      el,
                      size.height,
                      size.pdfHeight,
                    )
                  }
                  onRemove={(cutY) => removeCut(i, cutY)}
                />
              )}
            </PdfPageCanvas>
          </section>
        )
      })}
    </div>
  )
}

function CutOverlay({
  cuts,
  cssHeight,
  pdfHeight,
  onPointer,
  onRemove,
}: {
  cuts: number[]
  cssHeight: number
  pdfHeight: number
  onPointer: (clientY: number, el: HTMLElement) => void
  onRemove: (cutY: number) => void
}) {
  return (
    <div
      className="cut-layer"
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('.cut-remove')) return
        onPointer(event.clientY, event.currentTarget)
      }}
    >
      {cuts.map((pdfY) => (
        <div
          className="cut-line"
          key={pdfY}
          style={{ top: `${((1 - pdfY / pdfHeight) * cssHeight)}px` }}
        >
          <button
            type="button"
            className="cut-remove"
            aria-label="Remove cut line"
            onClick={(event) => {
              event.stopPropagation()
              onRemove(pdfY)
            }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  )
}

function nearestCut(
  cuts: number[],
  pdfY: number,
  pageHeightPdf: number,
  pageHeightCss: number,
): number | null {
  const threshold = (LINE_HIT_PX / pageHeightCss) * pageHeightPdf
  let best: number | null = null
  let bestDist = threshold
  for (const y of cuts) {
    const dist = Math.abs(y - pdfY)
    if (dist <= bestDist) {
      best = y
      bestDist = dist
    }
  }
  return best
}
