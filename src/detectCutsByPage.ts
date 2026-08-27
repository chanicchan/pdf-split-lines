import { renderPageImageData, type PDFDocumentProxy } from './pdfjs'
import { detectCutYsFromImage, optionEndsFromTextItems } from './detectQuestions'
import { MIN_SLICE_PT, MIN_TOP_PT } from './splitPdf'

export async function detectCutsByPage(
  pdf: PDFDocumentProxy,
): Promise<number[][]> {
  const pages: number[][] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i)
    const viewport = page.getViewport({ scale: 1 })
    const visH = viewport.height
    const text = await page.getTextContent()
    const fromText = optionEndsFromTextItems(
      text.items.flatMap((item) => {
        if (!('str' in item) || !item.str.trim()) return []
        const [, , , , x, y] = item.transform
        const [, topY] = viewport.convertToViewportPoint(x, y)
        return [
          {
            str: item.str,
            x,
            y: visH - topY,
            height: item.height,
          },
        ]
      }),
      visH,
    )
    if (fromText.length > 0) {
      pages.push(
        fromText.filter((pdfY) => pdfY > MIN_SLICE_PT && pdfY < visH - MIN_TOP_PT),
      )
      continue
    }

    const image = await renderPageImageData(page, 2)
    const ys = detectCutYsFromImage(image.data, image.width, image.height)
    pages.push(
      ys
        .map((y) => (1 - y / image.height) * image.visH)
        .filter((pdfY) => pdfY > MIN_SLICE_PT && pdfY < image.visH - MIN_TOP_PT),
    )
  }
  return pages
}
