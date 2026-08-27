import { useEffect, useMemo, useState } from 'react'
import { PdfViewer } from './PdfViewer'
import { PreviewPages, type PreviewSlice } from './PreviewPages'
import { usePdfFromBytes } from './PdfPageCanvas'
import { clearPreviewImageCache } from './pdfjs'
import { exportSplitPagesAsJpegs } from './exportJpeg'
import { splitPdf, visualBands } from './splitPdf'
import { detectCutsByPage } from './detectCutsByPage'
import './App.css'

type Mode = 'edit' | 'preview'

function App() {
  const [fileName, setFileName] = useState<string | null>(null)
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null)
  const [cutsByPage, setCutsByPage] = useState<number[][]>([])
  const [mode, setMode] = useState<Mode>('edit')
  const [slices, setSlices] = useState<PreviewSlice[]>([])
  const [removed, setRemoved] = useState<Set<number>>(() => new Set())
  const [headerText, setHeaderText] = useState('')
  const [jpegPattern, setJpegPattern] = useState('page_###.jpeg')
  const [jpegStart, setJpegStart] = useState(1)
  const [busy, setBusy] = useState(false)
  const [busyLabel, setBusyLabel] = useState('')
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

  async function detectQuestions() {
    if (!source.pdf) return
    setBusy(true)
    setBusyLabel('Finding questions…')
    setActionError(null)
    try {
      setCutsByPage(await detectCutsByPage(source.pdf))
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not detect questions',
      )
    } finally {
      setBusy(false)
      setBusyLabel('')
    }
  }

  useEffect(() => {
    if (!source.pdf) return
    void detectQuestions()
  }, [source.pdf])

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
    setBusyLabel('Preparing…')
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
      setBusyLabel('')
    }
  }

  function keepIndices() {
    return slices
      .map((slice, index) => (removed.has(slice.id) ? -1 : index))
      .filter((index) => index >= 0)
  }

  async function download() {
    if (!pdfBytes || keptCount === 0) return
    setBusy(true)
    setBusyLabel('Preparing…')
    setActionError(null)
    try {
      const bytes = await splitPdf(pdfBytes, cutsByPage, keepIndices(), headerText)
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
      setBusyLabel('')
    }
  }

  async function downloadJpegs() {
    if (!pdfBytes || keptCount === 0) return
    setBusy(true)
    setBusyLabel('Exporting JPEGs…')
    setActionError(null)
    try {
      const zipBlob = await exportSplitPagesAsJpegs({
        pdfBytes,
        cutsByPage,
        keepIndices: keepIndices(),
        headerText,
        fileNamePattern: jpegPattern,
        startNumber: jpegStart,
      })
      const url = URL.createObjectURL(zipBlob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${(fileName ?? 'pages').replace(/\.pdf$/i, '')}-jpegs.zip`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not export JPEGs')
    } finally {
      setBusy(false)
      setBusyLabel('')
    }
  }

  return (
    <div className="app">
      <aside className="toolbar">
        <div className="brand">
          <h1>PDF split lines</h1>
        </div>

        {fileName ? (
          <div className="status">
            <span className="status-file">{fileName}</span>
            <span className="status-meta">
              {mode === 'edit'
                ? `${cutCount} line${cutCount === 1 ? '' : 's'}`
                : `${keptCount} page${keptCount === 1 ? '' : 's'}`}
            </span>
          </div>
        ) : null}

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

        <label className="header-field">
          Header
          <input
            type="text"
            value={headerText}
            placeholder="Header text"
            onChange={(event) => setHeaderText(event.target.value)}
          />
        </label>
        <label className="header-field">
          JPEG file name
          <input
            type="text"
            value={jpegPattern}
            placeholder="page_###.jpeg"
            onChange={(event) => setJpegPattern(event.target.value)}
          />
        </label>
        <label className="header-field">
          Start number
          <input
            type="number"
            min={0}
            step={1}
            value={jpegStart}
            onChange={(event) => setJpegStart(Number(event.target.value))}
          />
        </label>

        <div className="toolbar-actions">
          {mode === 'edit' ? (
            <>
              <button
                type="button"
                disabled={!source.pdf || busy}
                onClick={() => void detectQuestions()}
              >
                {busy && busyLabel === 'Finding questions…'
                  ? 'Finding questions…'
                  : 'Detect questions'}
              </button>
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
                {busy ? busyLabel || 'Working…' : 'Preview split'}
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
                {busy && busyLabel === 'Preparing…' ? 'Preparing…' : 'Download PDF'}
              </button>
              <button
                type="button"
                disabled={busy || keptCount === 0}
                onClick={() => void downloadJpegs()}
              >
                {busy && busyLabel.startsWith('Exporting')
                  ? 'Exporting JPEGs…'
                  : 'Download JPEGs'}
              </button>
            </>
          )}
        </div>
      </aside>

      <main className="workspace">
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
              headerText={headerText}
              onRemove={(id) => {
                setRemoved(new Set(removed).add(id))
              }}
            />
          )
        ) : null}

        {!pdfBytes && !pdfError ? (
          <p className="empty">Choose a PDF to get started. Click a page to add a horizontal cut.</p>
        ) : null}
      </main>
    </div>
  )
}

export default App
