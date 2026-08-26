import { readFileSync } from 'node:fs'
import { PDFDocument } from 'pdf-lib'

const MIN_SLICE_PT = 2

async function splitPdf(bytes, cutsByPage) {
  const src = await PDFDocument.load(bytes)
  const out = await PDFDocument.create()
  const pageCount = src.getPageCount()

  for (let i = 0; i < pageCount; i++) {
    const srcPage = src.getPage(i)
    const { width, height } = srcPage.getSize()
    const uniqueCuts = uniqueSortedCuts(cutsByPage[i] ?? [], height)
    const bounds = [height, ...uniqueCuts, 0]
    const [embedded] = await out.embedPages([srcPage])

    for (let b = 0; b < bounds.length - 1; b++) {
      const top = bounds[b]
      const bottom = bounds[b + 1]
      const sliceHeight = top - bottom
      if (sliceHeight < MIN_SLICE_PT) continue
      const page = out.addPage([width, sliceHeight])
      page.drawPage(embedded, { x: 0, y: -bottom, width, height })
    }
  }

  return out.save()
}

function uniqueSortedCuts(cuts, height) {
  const sorted = [...cuts]
    .filter((y) => y > MIN_SLICE_PT && y < height - MIN_SLICE_PT)
    .sort((a, b) => b - a)
  const unique = []
  for (const y of sorted) {
    const last = unique[unique.length - 1]
    if (last === undefined || Math.abs(last - y) >= MIN_SLICE_PT) unique.push(y)
  }
  return unique
}

async function copyKeptPages(bytes, keepIndices) {
  const src = await PDFDocument.load(bytes)
  const out = await PDFDocument.create()
  const pages = await out.copyPages(src, keepIndices)
  for (const page of pages) out.addPage(page)
  return out.save()
}

const original = readFileSync('public/sample.pdf')
const split = await splitPdf(original, [
  [700, 80],
  [700, 80],
])
const splitDoc = await PDFDocument.load(split)
if (splitDoc.getPageCount() !== 6) {
  throw new Error(`expected 6 split pages, got ${splitDoc.getPageCount()}`)
}

const kept = await copyKeptPages(split, [1, 4])
const keptDoc = await PDFDocument.load(kept)
if (keptDoc.getPageCount() !== 2) {
  throw new Error(`expected 2 kept pages, got ${keptDoc.getPageCount()}`)
}

console.log('split and keep-pages checks passed')
