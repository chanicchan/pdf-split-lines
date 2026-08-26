import { writeFileSync } from 'node:fs'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const doc = await PDFDocument.create()
const font = await doc.embedFont(StandardFonts.Helvetica)

for (let i = 0; i < 2; i++) {
  const page = doc.addPage([612, 792])
  const n = i + 1
  page.drawText(`HEADER PAGE ${n}`, {
    x: 50,
    y: 740,
    size: 22,
    font,
    color: rgb(0.7, 0.1, 0.1),
  })
  page.drawText('Main content starts here.', {
    x: 50,
    y: 520,
    size: 16,
    font,
  })
  page.drawText('Place cut lines above and below this block.', {
    x: 50,
    y: 490,
    size: 16,
    font,
  })
  page.drawText('Keep this middle section after splitting.', {
    x: 50,
    y: 400,
    size: 16,
    font,
  })
  page.drawText('FOOTER — discard this band', {
    x: 50,
    y: 40,
    size: 14,
    font,
    color: rgb(0.1, 0.1, 0.6),
  })
}

writeFileSync('public/sample.pdf', await doc.save())
