import { useEffect, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  Maximize2,
  Minimize2,
  MoveRight,
  RotateCcw,
  RotateCw,
  Star,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { toast } from 'sonner'
import { Btn, Loader } from './UI'
import { dateLabel } from '../lib/utils'

export type PreviewableFile = {
  id: string
  folder_id: string | null
  name: string
  file_url: string
  mime_type: string | null
  size_bytes: number
  is_starred: number
  archived_at: string | null
  uploaded_by: string | null
  created_at: string
}

function fmtSize(bytes: number) {
  if (!bytes) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function detectKind(mime?: string | null, name = ''): 'image' | 'pdf' | 'docx' | 'sheet' | 'text' | 'other' {
  const m = (mime || '').toLowerCase()
  const n = name.toLowerCase()
  if (m.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(n)) return 'image'
  if (m === 'application/pdf' || n.endsWith('.pdf')) return 'pdf'
  if (n.endsWith('.docx') || m.includes('wordprocessingml')) return 'docx'
  if (/\.(xlsx?|csv)$/.test(n) || m.includes('spreadsheet') || m.includes('excel') || m === 'text/csv') return 'sheet'
  if (/\.(txt|md|json|log)$/.test(n) || m.startsWith('text/')) return 'text'
  return 'other'
}

export function FilePreviewModal({
  file,
  files,
  canEdit,
  onSelectFile,
  onClose,
  onStar,
  onRename,
  onMove,
  onTrash,
  onDeleteForever,
}: {
  file: PreviewableFile | null
  files: PreviewableFile[]
  canEdit: boolean
  onSelectFile: (f: PreviewableFile) => void
  onClose: () => void
  onStar: (f: PreviewableFile) => void
  onRename: (f: PreviewableFile) => void
  onMove: (f: PreviewableFile) => void
  onTrash: (f: PreviewableFile) => void
  onDeleteForever: (f: PreviewableFile) => void
}) {
  const [zoom, setZoom] = useState(1)
  const [fitMode, setFitMode] = useState<'width' | 'page'>('width')
  const [fullScreen, setFullScreen] = useState(false)
  const [rotate, setRotate] = useState(0)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [docHtml, setDocHtml] = useState('')
  const [textBody, setTextBody] = useState('')
  const [sheets, setSheets] = useState<{ name: string; rows: string[][] }[]>([])
  const [activeSheet, setActiveSheet] = useState(0)

  const kind = file ? detectKind(file.mime_type, file.name) : 'other'
  const idx = file ? files.findIndex((f) => f.id === file.id) : -1
  const prevFile = idx > 0 ? files[idx - 1] : null
  const nextFile = idx >= 0 && idx < files.length - 1 ? files[idx + 1] : null

  useEffect(() => {
    setZoom(1)
    setFitMode('width')
    setRotate(0)
    setErr('')
    setDocHtml('')
    setTextBody('')
    setSheets([])
    setActiveSheet(0)
    if (!file) return
    const k = detectKind(file.mime_type, file.name)
    if (!['docx', 'sheet', 'text'].includes(k)) return

    let cancelled = false
    setLoading(true)
    ;(async () => {
      try {
        const res = await fetch(file.file_url, { credentials: 'include' })
        if (!res.ok) throw new Error(`Failed to load file (${res.status})`)
        if (k === 'text') {
          const txt = await res.text()
          if (!cancelled) setTextBody(txt.slice(0, 100_000))
        } else if (k === 'docx') {
          const buf = await res.arrayBuffer()
          const mammoth = await import('mammoth')
          const out = await mammoth.convertToHtml({ arrayBuffer: buf })
          const clean = (out.value || '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/on\w+="[^"]*"/gi, '')
          if (!cancelled) setDocHtml(clean)
        } else if (k === 'sheet') {
          const buf = await res.arrayBuffer()
          const XLSX = await import('xlsx')
          const wb = XLSX.read(buf, { type: 'array' })
          const parsed = wb.SheetNames.slice(0, 8).map((name) => {
            const rows = XLSX.utils.sheet_to_json<string[]>(wb.Sheets[name], { header: 1, defval: '' }) as string[][]
            return { name, rows: rows.slice(0, 250).map((r) => (r || []).map((c) => String(c ?? ''))) }
          })
          if (!cancelled) setSheets(parsed)
        }
      } catch (e) {
        if (!cancelled) setErr((e as Error).message || 'Could not preview file')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [file?.id])

  useEffect(() => {
    if (!file) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft' && prevFile) onSelectFile(prevFile)
      if (e.key === 'ArrowRight' && nextFile) onSelectFile(nextFile)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [file, prevFile, nextFile, onClose, onSelectFile])

  if (!file) return null

  const curSheet = sheets[activeSheet]

  return (
    <div className="trello-backdrop" style={fullScreen ? { padding: 0 } : undefined} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="trello-sheet" style={{ width: fullScreen ? '100vw' : 'min(1120px, 100%)', height: fullScreen ? '100vh' : undefined, maxHeight: fullScreen ? '100vh' : '94vh', borderRadius: fullScreen ? 0 : undefined, display: 'flex', flexDirection: 'column' }} role="dialog" aria-modal="true" aria-label={file.name}>
        {/* Header */}
        <div className="trello-head">
          <div className="trello-head-left">
            <span className="trello-inbox-pill">{kind.toUpperCase()}</span>
            <strong style={{ fontSize: 14, wordBreak: 'break-word' }}>{file.name}</strong>
            <small className="muted">{fmtSize(file.size_bytes)} · {dateLabel(file.created_at)}</small>
          </div>
          <div className="trello-head-actions">
            {kind === 'image' && (
              <>
                <button type="button" className={`trello-qpill ${fitMode === 'width' ? 'is-running' : ''}`} style={{ height: 28, padding: '0 8px', fontSize: 11 }} title="Fit to readable width (great for A4 letters)" onClick={() => { setFitMode('width'); setZoom(1) }}>Fit Width</button>
                <button type="button" className={`trello-qpill ${fitMode === 'page' ? 'is-running' : ''}`} style={{ height: 28, padding: '0 8px', fontSize: 11 }} title="Fit full page in view" onClick={() => { setFitMode('page'); setZoom(1) }}>Fit Page</button>
                <button type="button" className="trello-icon-btn" title="Zoom out" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}><ZoomOut size={16} /></button>
                <span className="muted" style={{ fontSize: 11.5, minWidth: 38, textAlign: 'center', fontWeight: 700 }}>{Math.round(zoom * 100)}%</span>
                <button type="button" className="trello-icon-btn" title="Zoom in" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(3.5, Number((z + 0.25).toFixed(2))))}><ZoomIn size={16} /></button>
                <button type="button" className="trello-icon-btn" title="Rotate 90°" aria-label="Rotate image" onClick={() => setRotate((r) => (r + 90) % 360)}><RotateCw size={16} /></button>
              </>
            )}
            <button type="button" className="trello-icon-btn" title={fullScreen ? 'Exit full screen' : 'Full screen'} aria-label="Toggle full screen" onClick={() => setFullScreen((v) => !v)}>
              {fullScreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
            {prevFile && <button type="button" className="trello-icon-btn" title="Previous file" aria-label="Previous file" onClick={() => onSelectFile(prevFile)}><ChevronLeft size={18} /></button>}
            {nextFile && <button type="button" className="trello-icon-btn" title="Next file" aria-label="Next file" onClick={() => onSelectFile(nextFile)}><ChevronRight size={18} /></button>}
            <button type="button" className="trello-icon-btn" title="Close" aria-label="Close preview" onClick={onClose}><X size={18} /></button>
          </div>
        </div>

        {/* Body */}
        <div
          style={{
            flex: 1,
            overflow: 'auto',
            padding: kind === 'image' ? '18px 20px' : 18,
            background: kind === 'image' ? '#0f172a' : 'var(--ds-surface-subtle)',
            minHeight: 380,
            display: 'flex',
            flexDirection: 'column',
            alignItems: kind === 'image' ? 'center' : 'stretch',
          }}
          onWheel={(e) => {
            if (kind === 'image' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              setZoom((z) => Math.min(3.5, Math.max(0.5, Number((z + (e.deltaY < 0 ? 0.2 : -0.2)).toFixed(2)))))
            }
          }}
        >
          {loading ? (
            <Loader />
          ) : err ? (
            <div className="error-box" style={{ margin: 'auto' }}>{err}</div>
          ) : kind === 'image' ? (
            <img
              src={file.file_url}
              alt={file.name}
              title="Double-click to toggle zoom · Ctrl+Scroll to zoom"
              onDoubleClick={() => setZoom((z) => (z > 1.2 ? 1 : 1.75))}
              style={{
                width: fitMode === 'width' ? `${Math.round(Math.min(920, 920) * zoom)}px` : undefined,
                maxWidth: fitMode === 'width' && zoom <= 1 ? '100%' : 'none',
                maxHeight: fitMode === 'page' && zoom <= 1 ? (fullScreen ? '82vh' : '72vh') : undefined,
                height: 'auto',
                borderRadius: 6,
                background: '#fff',
                boxShadow: '0 10px 30px rgba(0,0,0,.45)',
                transform: rotate ? `rotate(${rotate}deg)` : undefined,
                transformOrigin: 'center center',
                transition: 'width .16s ease, transform .18s ease',
                cursor: zoom > 1.1 ? 'zoom-out' : 'zoom-in',
                display: 'block',
                flexShrink: 0,
              }}
            />
          ) : kind === 'pdf' ? (
            <iframe src={file.file_url} title={file.name} style={{ width: '100%', height: '70vh', border: '1px solid var(--ds-border)', borderRadius: 10, background: '#fff' }} />
          ) : kind === 'docx' ? (
            <div
              className="docx-paper"
              dangerouslySetInnerHTML={{ __html: docHtml || '<p>Empty document.</p>' }}
            />
          ) : kind === 'sheet' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {sheets.length > 1 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {sheets.map((s, si) => (
                    <button key={s.name} type="button" className={`trello-qpill ${si === activeSheet ? 'is-running' : ''}`} style={{ height: 30, fontSize: 12 }} onClick={() => setActiveSheet(si)}>{s.name}</button>
                  ))}
                </div>
              )}
              {curSheet && curSheet.rows.length ? (
                <div className="responsive-table" style={{ background: '#fff', borderRadius: 10, border: '1px solid var(--ds-border)' }}>
                  <table>
                    <tbody>
                      {curSheet.rows.map((row, ri) => (
                        <tr key={ri}>
                          {row.map((cell, ci) => ri === 0 ? <th key={ci}>{cell}</th> : <td key={ci}>{cell}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="muted" style={{ textAlign: 'center' }}>Empty spreadsheet.</p>
              )}
            </div>
          ) : kind === 'text' ? (
            <div style={{ background: '#fff', border: '1px solid var(--ds-border)', borderRadius: 12, padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
                <Btn variant="secondary" onClick={() => { void navigator.clipboard.writeText(textBody); toast.success('Copied text') }}><Copy size={13} /> Copy</Btn>
              </div>
              <pre style={{ margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 13, lineHeight: 1.55, color: '#0f172a' }}>{textBody}</pre>
            </div>
          ) : (
            <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--ds-text-muted)' }}>
              <p>In-browser preview is not available for this file type. Click <b>Download</b> below.</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="trello-head" style={{ borderTop: '1px solid var(--ds-border)', borderBottom: 0, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <Btn variant="secondary" onClick={() => onStar(file)}><Star size={14} fill={file.is_starred ? '#f59e0b' : 'none'} style={{ color: file.is_starred ? '#f59e0b' : undefined }} /> {file.is_starred ? 'Starred' : 'Star'}</Btn>
            {canEdit && !file.archived_at && (
              <>
                <Btn variant="secondary" onClick={() => onRename(file)}><Edit3 size={14} /> Rename</Btn>
                <Btn variant="secondary" onClick={() => onMove(file)}><MoveRight size={14} /> Move</Btn>
              </>
            )}
            {canEdit && (
              <Btn variant="secondary" onClick={() => onTrash(file)}>
                {file.archived_at ? <RotateCcw size={14} /> : <Trash2 size={14} />}
                {file.archived_at ? 'Restore' : 'Trash'}
              </Btn>
            )}
            {canEdit && file.archived_at && (
              <Btn variant="secondary" style={{ color: 'var(--ds-danger-fg)' }} onClick={() => onDeleteForever(file)}><Trash2 size={14} /> Delete Forever</Btn>
            )}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <Btn variant="secondary" onClick={onClose}>Close</Btn>
            <a className="btn btn-primary" href={file.file_url} target="_blank" rel="noopener noreferrer"><Download size={15} /> Download</a>
          </div>
        </div>
      </div>
    </div>
  )
}
