import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib'
import { splitPdf } from '../src/splitPdf.ts'

const src = await PDFDocument.create()
const font = await src.embedFont(StandardFonts.Helvetica)
const page = src.addPage([792, 612])
page.setRotation(degrees(90))
page.drawText('HEADER', {
  x: 40,
  y: 40,
  size: 28,
  font,
  color: rgb(0.7, 0, 0),
})
page.drawText('BODY', {
  x: 350,
  y: 280,
  size: 28,
  font,
})

const bytes = await src.save()
const split = await splitPdf(bytes, [[]])
const out = await PDFDocument.load(split)
if (out.getPageCount() !== 1) {
  throw new Error(`expected 1 page, got ${out.getPageCount()}`)
}
const upright = out.getPage(0)
if (upright.getRotation().angle !== 90) {
  throw new Error(`expected to keep /Rotate 90, got ${upright.getRotation().angle}`)
}
const { width, height } = upright.getSize()
if (Math.abs(width - 792) > 0.5 || Math.abs(height - 612) > 0.5) {
  throw new Error(`full copy should keep media 792x612, got ${width}x${height}`)
}

const halves = await splitPdf(bytes, [[396]])
const halved = await PDFDocument.load(halves)
if (halved.getPageCount() !== 2) {
  throw new Error(`expected 2 split pages, got ${halved.getPageCount()}`)
}

for (const p of halved.getPages()) {
  const crop = p.getCropBox()
  const text = p.getRotation().angle
  if (text !== 90) throw new Error('split pages must keep rotation')
  if (Math.abs(crop.height - 612) > 1) {
    throw new Error(`expected crop height 612, got ${crop.height}`)
  }
  if (Math.abs(crop.width - 396) > 1) {
    throw new Error(`expected crop width 396, got ${crop.width}`)
  }
}

console.log('rotation crop checks passed')
