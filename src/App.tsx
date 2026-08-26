import { useEffect, useMemo, useState } from 'react'
import { PdfViewer } from './PdfViewer'
import { PreviewPages, type PreviewSlice } from './PreviewPages'
import { usePdfFromBytes } from './PdfPageCanvas'
import { clearPreviewImageCache } from './pdfjs'
import { splitPdf, visualBands } from './splitPdf'
import './App.css'

type Mode = 'edit' | 'preview'

function App() {
  const [fileName, setFileName] = useState<string | null>(null)
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null)
  const [cutsByPage, setCutsByPage] = useState<number[][]>([])
  const [mode, setMode] = useState<Mode>('edit')
  const [slices, setSlices] = useState<PreviewSlice[]>([])
  const [removed, setRemoved] = useState<Set<number>>(() => new Set())
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const source = usePdfFromBytes(pdfBytes)
  const pdfError = source.error ?? actionError

  useEffect(() => {
    if (!source.pdf) return
    const pageCount = source.pdf.numPages
    setCutsByPage((prev) => {
      if (prev.length === pageCount) return prev
      return Array.from({ length: pageCount }, () => [])
    })
  }, [source.pdf])

  const keptCount = useMemo(
    () => slices.filter((slice) => !removed.has(slice.id)).length,
    [slices, removed],
  )

  const cutCount = cutsByPage.reduce((sum, cuts) => sum + cuts.length, 0)

  async function onFile(file: File | undefined) {
    if (!file) return
    setActionError(null)
    setMode('edit')
    setSlices([])
    setRemoved(new Set())
    setCutsByPage([])
    clearPreviewImageCache()
    const bytes = new Uint8Array(await file.arrayBuffer())
    setFileName(file.name)
    setPdfBytes(bytes)
  }

  async function previewSplit() {
    if (!source.pdf) return
    setBusy(true)
    setActionError(null)
    try {
      const next: PreviewSlice[] = []
      let id = 0
      for (let i = 0; i < source.pdf.numPages; i++) {
        const page = await source.pdf.getPage(i + 1)
        const viewport = page.getViewport({ scale: 1 })
        const bands = visualBands(cutsByPage[i] ?? [], viewport.height)
        for (const band of bands) {
          next.push({
            id,
            sourcePage: i,
            visH: viewport.height,
            visW: viewport.width,
            visTop: band.visTop,
            visBottom: band.visBottom,
          })
          id += 1
        }
      }
      setSlices(next)
      setRemoved(new Set())
      setMode('preview')
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not split PDF')
    } finally {
      setBusy(false)
    }
  }

  async function download() {
    if (!pdfBytes || keptCount === 0) return
    setBusy(true)
    setActionError(null)
    try {
      const keep = slices
        .map((slice, index) => (removed.has(slice.id) ? -1 : index))
        .filter((index) => index >= 0)
      const bytes = await splitPdf(pdfBytes, cutsByPage, keep)
      const blob = new Blob([new Uint8Array(bytes)], {
        type: 'application/pdf',
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      const base = (fileName ?? 'document').replace(/\.pdf$/i, '')
      a.href = url
      a.download = `${base}-split.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not download PDF')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="app">
      <header className="toolbar">
        <div className="brand">
          <h1>PDF split lines</h1>
          <p>
            Open a PDF, click to place cut lines, preview the split, then delete
            leftover header or footer pages before downloading.
          </p>
        </div>
        <div className="toolbar-actions">
          <label className="file-btn">
            Open PDF
            <input
              type="file"
              accept="application/pdf,.pdf"
              onChange={(event) => {
                void onFile(event.target.files?.[0])
                event.target.value = ''
              }}
            />
          </label>
          {mode === 'edit' ? (
            <>
              <button
                type="button"
                disabled={!pdfBytes || busy || cutCount === 0}
                onClick={() =>
                  setCutsByPage(cutsByPage.map(() => []))
                }
              >
                Clear lines
              </button>
              <button
                type="button"
                className="primary"
                disabled={!source.pdf || busy}
                onClick={() => void previewSplit()}
              >
                {busy ? 'Preparing…' : 'Preview split'}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setMode('edit')
                }}
              >
                Back to edit
              </button>
              <button
                type="button"
                disabled={busy || removed.size === 0}
                onClick={() => setRemoved(new Set())}
              >
                Restore all
              </button>
              <button
                type="button"
                className="primary"
                disabled={busy || keptCount === 0}
                onClick={() => void download()}
              >
                {busy ? 'Preparing…' : 'Download PDF'}
              </button>
            </>
          )}
        </div>
      </header>

      {fileName ? (
        <div className="status">
          {fileName}
          {mode === 'edit'
            ? ` · ${cutCount} cut line${cutCount === 1 ? '' : 's'}`
            : ` · ${keptCount} page${keptCount === 1 ? '' : 's'} kept`}
        </div>
      ) : null}

      {pdfError ? <div className="error">{pdfError}</div> : null}

      {pdfBytes && !source.pdf && !pdfError ? (
        <div className="doc-loading" aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          Opening PDF…
        </div>
      ) : null}

      {mode === 'edit' && source.pdf ? (
        <PdfViewer
          pdf={source.pdf}
          cutsByPage={cutsByPage}
          onCutsChange={setCutsByPage}
        />
      ) : null}

      {mode === 'preview' && source.pdf ? (
        keptCount === 0 ? (
          <p className="empty">All split pages were deleted. Restore all or go back to edit.</p>
        ) : (
          <PreviewPages
            pdf={source.pdf}
            slices={slices}
            removed={removed}
            onRemove={(id) => {
              setRemoved(new Set(removed).add(id))
            }}
          />
        )
      ) : null}

      {!pdfBytes && !pdfError ? (
        <p className="empty">Choose a PDF to get started. Click a page to add a horizontal cut.</p>
      ) : null}
    </div>
  )
}

export default App
