import JSZip from 'jszip'
import { formatNumberedFileName } from './fileNamePattern'
import { loadPdf, renderPageToJpegBlob } from './pdfjs'
import { splitPdf } from './splitPdf'

const JPEG_DPI = 300

export async function exportSplitPagesAsJpegs(options: {
  pdfBytes: Uint8Array
  cutsByPage: number[][]
  keepIndices: number[]
  headerText: string
  fileNamePattern: string
  startNumber: number
}): Promise<Blob> {
  const splitBytes = await splitPdf(
    options.pdfBytes,
    options.cutsByPage,
    options.keepIndices,
    options.headerText,
  )
  const pdf = await loadPdf(splitBytes.slice())
  const zip = new JSZip()
  const start = Number.isFinite(options.startNumber)
    ? Math.max(0, Math.floor(options.startNumber))
    : 1

  try {
    for (let i = 0; i < pdf.numPages; i++) {
      const page = await pdf.getPage(i + 1)
      const blob = await renderPageToJpegBlob(page, JPEG_DPI)
      const name = formatNumberedFileName(options.fileNamePattern, start + i)
      zip.file(name, blob)
    }
  } finally {
    void pdf.cleanup()
  }

  return zip.generateAsync({ type: 'blob' })
}
