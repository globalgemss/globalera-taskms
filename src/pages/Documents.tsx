import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderPlus,
  Grid2x2,
  HardDrive,
  Info,
  LayoutGrid,
  LayoutList,
  List,
  Lock,
  MoveRight,
  PanelRight,
  RotateCcw,
  ShieldCheck,
  Star,
  Table2,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { api, uploadEvidenceFile } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useI18n } from '../lib/i18n'
import { Badge, Btn, Card, Empty, Field, Loader, PageTitle, SearchInput, Select, Surface, TextInput } from '../components/UI'
import { dateLabel } from '../lib/utils'

type Visibility = 'admin' | 'manager' | 'team_view' | 'team_upload' | 'personal'
type DriveViewMode = 'xlarge' | 'large' | 'medium' | 'small' | 'list' | 'details' | 'tiles' | 'content'
type SidePane = 'none' | 'details' | 'preview'

type DriveFolder = {
  id: string; parent_id: string | null; name: string; color: string
  visibility: Visibility; is_starred: number; archived_at: string | null; created_at: string
}
type DriveFile = {
  id: string; folder_id: string | null; name: string; file_url: string
  mime_type: string | null; size_bytes: number; notes: string | null
  is_starred: number; archived_at: string | null; uploaded_by: string | null; created_at: string
}

const VIEW_KEY = 'taskms_drive_view_v2'
const PANE_KEY = 'taskms_drive_pane_v1'
const VIEW_OPTIONS: { id: DriveViewMode; label: string; icon: typeof Grid2x2 }[] = [
  { id: 'xlarge', label: 'Extra large icons', icon: LayoutGrid },
  { id: 'large', label: 'Large icons', icon: Grid2x2 },
  { id: 'medium', label: 'Medium icons', icon: Grid2x2 },
  { id: 'small', label: 'Small icons', icon: Grid2x2 },
  { id: 'list', label: 'List', icon: List },
  { id: 'details', label: 'Details (Table)', icon: Table2 },
  { id: 'tiles', label: 'Tiles', icon: LayoutList },
  { id: 'content', label: 'Content', icon: LayoutList },
]

const FOLDER_COLORS = ['#142b4c', '#2563eb', '#059669', '#d97706', '#db2777', '#7c3aed', '#e11d48']
const VIS_META: Record<Visibility, { label: string; badge: string }> = {
  admin: { label: 'Admin Only', badge: 'Urgent' },
  manager: { label: 'Admin + Manager', badge: 'Waiting' },
  team_view: { label: 'All Staff (View Only)', badge: 'In Progress' },
  team_upload: { label: 'All Staff (Can Upload)', badge: 'Completed' },
  personal: { label: 'Personal (Owner + Admin)', badge: 'Completed' },
}

function fmtSize(bytes: number) {
  if (!bytes) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function fileKind(mime?: string | null, name = '') {
  const m = (mime || '').toLowerCase()
  const n = name.toLowerCase()
  if (m.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(n)) return 'image'
  if (m === 'application/pdf' || n.endsWith('.pdf')) return 'pdf'
  if (m.includes('sheet') || m.includes('excel') || /\.(xlsx?|csv)$/.test(n)) return 'sheet'
  return 'doc'
}

export default function Documents() {
  const { profile } = useAuth()
  const { lang } = useI18n()
  const qc = useQueryClient()
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [typeFilter, setTypeFilter] = useState<'all' | 'pdf' | 'image' | 'sheet' | 'starred'>('all')
  const [view, setViewState] = useState<DriveViewMode>(() => {
    try { const v = localStorage.getItem(VIEW_KEY) as DriveViewMode; if (VIEW_OPTIONS.some((o) => o.id === v)) return v } catch { /* ignore */ }
    return 'large'
  })
  const [pane, setPaneState] = useState<SidePane>(() => {
    try { const p = localStorage.getItem(PANE_KEY) as SidePane; if (p === 'none' || p === 'details' || p === 'preview') return p } catch { /* ignore */ }
    return 'preview'
  })
  const [viewMenuOpen, setViewMenuOpen] = useState(false)
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)

  // Modals
  const [folderModal, setFolderModal] = useState(false)
  const [folderForm, setFolderForm] = useState({ id: '', name: '', color: '#2563eb', visibility: 'team_upload' as Visibility })
  const [previewFile, setPreviewFile] = useState<DriveFile | null>(null)
  const [moveFile, setMoveFile] = useState<DriveFile | null>(null)
  const [moveTarget, setMoveTarget] = useState<string>('')
  const [renameFile, setRenameFile] = useState<DriveFile | null>(null)
  const [renameText, setRenameText] = useState('')

  const setView = (v: DriveViewMode) => { setViewState(v); setViewMenuOpen(false); try { localStorage.setItem(VIEW_KEY, v) } catch { /* ignore */ } }
  const setPane = (p: SidePane) => { const next = pane === p ? 'none' : p; setPaneState(next); setViewMenuOpen(false); try { localStorage.setItem(PANE_KEY, next) } catch { /* ignore */ } }

  const { data, isLoading, error } = useQuery({
    queryKey: ['drive_list'],
    queryFn: () => api<{ folders: DriveFolder[]; files: DriveFile[]; my_personal_folder_id?: string }>('drive_list'),
  })

  const refresh = () => qc.invalidateQueries({ queryKey: ['drive_list'] })
  const myPersonalId = data?.my_personal_folder_id || null
  const isAdmin = profile?.role === 'admin'
  const isManager = profile?.role === 'manager' || isAdmin

  // For non-Admins, present their personal folder directly at root as "My Drive" and hide the "Staff Drive" container
  const rawFolders = data?.folders || []
  const staffRootId = !isAdmin ? rawFolders.find((f) => !f.parent_id && f.name === 'Staff Drive')?.id || null : null
  const allFolders = useMemo(() => {
    if (isAdmin) return rawFolders
    return rawFolders
      .filter((f) => f.id !== staffRootId)
      .map((f) => (f.id === myPersonalId ? { ...f, parent_id: null, name: lang === 'ne' ? 'मेरो ड्राइभ' : 'My Drive' } : f))
  }, [rawFolders, isAdmin, staffRootId, myPersonalId, lang])
  const allFiles = data?.files || []
  const trashCount = useMemo(
    () => allFolders.filter((f) => Boolean(f.archived_at)).length + allFiles.filter((f) => Boolean(f.archived_at)).length,
    [allFolders, allFiles],
  )
  const folderMap = useMemo(() => new Map(allFolders.map((f) => [f.id, f])), [allFolders])
  const currentFolder = currentFolderId ? folderMap.get(currentFolderId) || null : null
  const inMyDriveTree = !isAdmin && currentFolder?.visibility === 'personal'
  const canCreateFolderHere = isManager || inMyDriveTree
  const canUploadHere = isManager || currentFolder?.visibility === 'team_upload' || currentFolder?.visibility === 'personal'

  const breadcrumbs = useMemo(() => {
    const chain: DriveFolder[] = []
    let cur = currentFolder, guard = 0
    while (cur && guard < 12) { chain.unshift(cur); cur = cur.parent_id ? folderMap.get(cur.parent_id) || null : null; guard++ }
    return chain
  }, [currentFolder, folderMap])

  const foldersHere = useMemo(() => allFolders.filter((f) => {
    if (!showArchived && f.archived_at) return false
    if (showArchived && !f.archived_at) return false
    if (q.trim()) return f.name.toLowerCase().includes(q.toLowerCase())
    return f.parent_id === currentFolderId
  }), [allFolders, currentFolderId, q, showArchived])

  const filesHere = useMemo(() => allFiles.filter((fi) => {
    if (!showArchived && fi.archived_at) return false
    if (showArchived && !fi.archived_at) return false
    if (typeFilter === 'starred' && !fi.is_starred) return false
    if (typeFilter !== 'all' && typeFilter !== 'starred' && fileKind(fi.mime_type, fi.name) !== typeFilter) return false
    if (q.trim()) return fi.name.toLowerCase().includes(q.toLowerCase())
    return fi.folder_id === currentFolderId
  }), [allFiles, currentFolderId, q, showArchived, typeFilter])

  const selectedFile = useMemo(() => filesHere.find((f) => f.id === selectedFileId) || filesHere[0] || null, [filesHere, selectedFileId])

  async function saveFolder(e: React.FormEvent) {
    e.preventDefault(); if (!folderForm.name.trim()) return; setBusy(true)
    try {
      if (folderForm.id) { await api('drive_update_folder', folderForm); toast.success('Folder updated') }
      else { await api('drive_create_folder', { ...folderForm, parent_id: currentFolderId }); toast.success('Folder created') }
      setFolderModal(false); await refresh()
    } catch (err) { toast.error((err as Error).message) } finally { setBusy(false) }
  }

  async function handleFilesUpload(fileList: FileList | null) {
    if (!fileList?.length) return
    if (!canUploadHere) { toast.error('Open a Team Upload folder to upload files'); return }
    setUploading(true)
    try {
      let ok = 0
      for (const file of Array.from(fileList)) {
        const up = await uploadEvidenceFile(file)
        await api('drive_add_file', { folder_id: currentFolderId, name: up.name, file_url: up.url, mime_type: file.type, size_bytes: file.size })
        ok++
      }
      toast.success(`Uploaded ${ok} file${ok > 1 ? 's' : ''}`); await refresh()
    } catch (err) { toast.error((err as Error).message) } finally { setUploading(false) }
  }

  async function toggleStarFolder(f: DriveFolder, e: React.MouseEvent) {
    e.stopPropagation()
    try { await api('drive_update_folder', { id: f.id, is_starred: !f.is_starred }); await refresh() } catch (err) { toast.error((err as Error).message) }
  }
  async function toggleStarFile(fi: DriveFile) {
    try { await api('drive_update_file', { id: fi.id, is_starred: !fi.is_starred }); await refresh() } catch (err) { toast.error((err as Error).message) }
  }
  async function archiveFile(fi: DriveFile) {
    try { await api('drive_update_file', { id: fi.id, archived: !fi.archived_at }); toast.success(fi.archived_at ? 'Restored from Trash' : 'Moved to Trash'); await refresh() } catch (err) { toast.error((err as Error).message) }
  }
  async function trashFolder(f: DriveFolder, e?: React.MouseEvent) {
    e?.stopPropagation()
    try { await api('drive_update_folder', { id: f.id, archived: !f.archived_at }); toast.success(f.archived_at ? 'Folder restored from Trash' : 'Folder moved to Trash'); await refresh() } catch (err) { toast.error((err as Error).message) }
  }
  async function deleteForever(kind: 'file' | 'folder', id: string, name: string) {
    if (!window.confirm(`Permanently delete "${name}"? This cannot be undone.`)) return
    try {
      await api('drive_delete_permanent', { kind, id })
      toast.success(`"${name}" permanently deleted`)
      setSelectedFileId(null)
      await refresh()
    } catch (err) { toast.error((err as Error).message) }
  }
  async function emptyTrash() {
    if (!window.confirm('Permanently delete ALL items in Trash? This cannot be undone.')) return
    setBusy(true)
    try {
      await api('drive_empty_trash')
      toast.success('Trash emptied')
      setSelectedFileId(null)
      await refresh()
    } catch (err) { toast.error((err as Error).message) } finally { setBusy(false) }
  }
  async function doMoveFile(e: React.FormEvent) {
    e.preventDefault(); if (!moveFile) return; setBusy(true)
    try { await api('drive_update_file', { id: moveFile.id, folder_id: moveTarget || null }); toast.success('File moved'); setMoveFile(null); await refresh() } catch (err) { toast.error((err as Error).message) } finally { setBusy(false) }
  }
  async function doRenameFile(e: React.FormEvent) {
    e.preventDefault(); if (!renameFile || !renameText.trim()) return; setBusy(true)
    try { await api('drive_update_file', { id: renameFile.id, name: renameText.trim() }); toast.success('File renamed'); setRenameFile(null); await refresh() } catch (err) { toast.error((err as Error).message) } finally { setBusy(false) }
  }

  const renderGlyph = (fi: DriveFile, size = 24) => {
    const k = fileKind(fi.mime_type, fi.name)
    if (k === 'image') return <FileImage size={size} style={{ color: '#059669' }} />
    if (k === 'pdf') return <FileText size={size} style={{ color: '#e11d48' }} />
    if (k === 'sheet') return <FileSpreadsheet size={size} style={{ color: '#0284c7' }} />
    return <FileText size={size} style={{ color: '#4f46e5' }} />
  }

  const renderThumb = (fi: DriveFile, size = 32, square = false) => {
    const isImg = fileKind(fi.mime_type, fi.name) === 'image'
    if (square) {
      return (
        <div className="drive-thumb-sq" style={{ width: size, height: size }}>
          {isImg ? <img src={fi.file_url} alt={fi.name} loading="lazy" /> : renderGlyph(fi, Math.max(16, Math.round(size * 0.5)))}
        </div>
      )
    }
    return (
      <div className="drive-thumb">
        {isImg ? <img src={fi.file_url} alt={fi.name} loading="lazy" /> : renderGlyph(fi, view === 'xlarge' ? 48 : view === 'large' ? 38 : 28)}
      </div>
    )
  }

  const curViewLabel = VIEW_OPTIONS.find((o) => o.id === view)?.label || 'View'

  return (
    <div className="fade-in">
      <PageTitle
        title={lang === 'ne' ? 'कागजात र फोल्डर (Drive)' : 'Documents & Drive'}
        description={lang === 'ne' ? 'Windows Explorer जस्तै Views, Live Thumbnail, Preview Pane र R2 सुरक्षित Storage' : 'Explorer-style views, live thumbnails, Preview & Details panes on R2'}
        action={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {canCreateFolderHere && (
              <Btn variant="secondary" onClick={() => { setFolderForm({ id: '', name: '', color: '#2563eb', visibility: inMyDriveTree ? 'personal' : (currentFolder?.visibility || 'team_upload') }); setFolderModal(true) }}>
                <FolderPlus size={16} /> New Folder
              </Btn>
            )}
            <label className="btn btn-primary" style={{ cursor: uploading || !canUploadHere ? 'not-allowed' : 'pointer', opacity: canUploadHere ? 1 : 0.55 }}>
              <Upload size={16} /> {uploading ? 'Uploading…' : 'Upload File'}
              <input type="file" multiple hidden disabled={uploading || !canUploadHere} accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.txt,.csv" onChange={(e) => { void handleFilesUpload(e.target.files); e.target.value = '' }} />
            </label>
          </div>
        }
      />

      {/* Breadcrumbs */}
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 14, fontSize: 13 }}>
        <button type="button" className="trello-qpill" style={{ height: 30, padding: '0 10px' }} onClick={() => { setCurrentFolderId(null); setSelectedFileId(null) }}>
          <HardDrive size={13} /> Drive
        </button>
        {breadcrumbs.map((b) => (
          <span key={b.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <ChevronRight size={14} className="muted" />
            <button type="button" className="trello-qpill" style={{ height: 30, padding: '0 10px', borderColor: b.color }} onClick={() => { setCurrentFolderId(b.id); setSelectedFileId(null) }}>
              <Folder size={13} style={{ color: b.color }} /> {b.name}
            </button>
          </span>
        ))}
        {currentFolder && (
          <span style={{ marginLeft: 'auto' }}>
            <Badge value={VIS_META[currentFolder.visibility]?.badge || 'In Progress'}>{VIS_META[currentFolder.visibility]?.label}</Badge>
          </span>
        )}
      </div>

      <div className={`drive-layout ${pane !== 'none' && filesHere.length > 0 ? 'has-pane' : ''}`}>
        <Card className="list-panel" style={{ minWidth: 0 }}>
          <div className="list-toolbar">
            <SearchInput value={q} onChange={setQ} placeholder="Search folders or files…" />
            <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)} style={{ maxWidth: 130 }}>
              <option value="all">All Types</option>
              <option value="image">Images</option>
              <option value="pdf">PDF</option>
              <option value="sheet">Sheets</option>
              <option value="starred">Starred</option>
            </Select>
            <button type="button" className="tbl-icon-btn" style={{ width: 'auto', padding: '0 10px', gap: 5, display: 'inline-flex', border: '1px solid var(--ds-border)', background: showArchived ? 'var(--ds-danger-bg)' : undefined, color: showArchived ? 'var(--ds-danger-fg)' : undefined }} onClick={() => setShowArchived((v) => !v)}>
              <Trash2 size={14} /><span style={{ fontSize: 12, fontWeight: 600 }}>{showArchived ? `Trash (${trashCount})` : `Trash${trashCount ? ` (${trashCount})` : ''}`}</span>
            </button>

            {/* Explorer View Dropdown */}
            <div className="drive-view-menu-wrap">
              <Btn variant="secondary" onClick={() => setViewMenuOpen((v) => !v)}>
                <LayoutGrid size={15} /> {curViewLabel} <ChevronDown size={14} />
              </Btn>
              {viewMenuOpen && (
                <div className="drive-view-menu" role="menu">
                  {VIEW_OPTIONS.map((opt) => {
                    const Icon = opt.icon
                    return (
                      <button key={opt.id} type="button" className={view === opt.id ? 'active' : ''} onClick={() => setView(opt.id)}>
                        <Icon size={15} /> <span>{opt.label}</span>
                      </button>
                    )
                  })}
                  <div className="drive-view-sep" />
                  <button type="button" className={pane === 'details' ? 'active' : ''} onClick={() => setPane('details')}>
                    <Info size={15} /> <span>Details pane</span>
                  </button>
                  <button type="button" className={pane === 'preview' ? 'active' : ''} onClick={() => setPane('preview')}>
                    <PanelRight size={15} /> <span>Preview pane</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {showArchived && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, padding: '10px 14px', marginBottom: 12, borderRadius: 10, background: 'var(--ds-danger-bg)', border: '1px solid var(--ds-danger-bd)', color: 'var(--ds-danger-fg)', fontSize: 12.5 }}>
              <span><b>Trash:</b> Deleted items stay here safely until you restore or permanently delete them.</span>
              {isAdmin && trashCount > 0 && (
                <Btn variant="secondary" disabled={busy} onClick={() => void emptyTrash()}><Trash2 size={13} /> Empty Trash</Btn>
              )}
            </div>
          )}

          {isLoading ? (
            <Loader />
          ) : error ? (
            <div className="error-box">{(error as Error).message}</div>
          ) : !foldersHere.length && !filesHere.length ? (
            <Empty title={currentFolder ? 'This folder is empty' : 'No matching items'} description={canUploadHere ? 'Upload images, PDFs, Word or Excel files to view live thumbnails.' : 'Only Admin/Manager can upload into this folder.'} />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Folders */}
              {foldersHere.length > 0 && (
                <div className="drive-grid-tiles">
                  {foldersHere.map((f) => {
                    const childCount = allFiles.filter((x) => x.folder_id === f.id && !x.archived_at).length + allFolders.filter((x) => x.parent_id === f.id && !x.archived_at).length
                    return (
                      <div key={f.id} role="button" tabIndex={0} aria-label={`Open folder ${f.name}`} className="drive-item drive-item-row" style={{ borderLeft: `4px solid ${f.color}` }} onClick={() => { setCurrentFolderId(f.id); setSelectedFileId(null) }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setCurrentFolderId(f.id); setSelectedFileId(null) } }}>
                        <span className="task-mini-icon" style={{ background: `${f.color}18`, color: f.color, flexShrink: 0 }}>
                          <Folder size={18} fill={`${f.color}30`} />
                        </span>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="drive-item-name">{f.name}</div>
                          <div className="drive-item-sub" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            {f.visibility === 'admin' ? <Lock size={10} /> : f.visibility === 'manager' ? <ShieldCheck size={10} /> : <Users size={10} />}
                            {childCount} items · {VIS_META[f.visibility]?.label}
                          </div>
                        </div>
                        <div style={{ display: 'flex' }} onClick={(e) => e.stopPropagation()}>
                          {!f.archived_at && (
                            <button type="button" className="tbl-icon-btn" title="Star" aria-label={`Star folder ${f.name}`} onClick={(e) => void toggleStarFolder(f, e)}>
                              <Star size={13} fill={f.is_starred ? '#f59e0b' : 'none'} style={{ color: f.is_starred ? '#f59e0b' : undefined }} />
                            </button>
                          )}
                          {(isManager || (f.visibility === 'personal' && f.id !== myPersonalId)) && !f.archived_at && <button type="button" className="tbl-icon-btn" title="Rename / Settings" aria-label={`Edit folder ${f.name}`} onClick={() => { setFolderForm({ id: f.id, name: f.name, color: f.color, visibility: f.visibility }); setFolderModal(true) }}><Edit3 size={13} /></button>}
                          {(isManager || (f.visibility === 'personal' && f.id !== myPersonalId)) && <button type="button" className="tbl-icon-btn" title={f.archived_at ? 'Restore Folder' : 'Move to Trash'} aria-label={`${f.archived_at ? 'Restore' : 'Delete'} folder ${f.name}`} onClick={(e) => void trashFolder(f, e)}>{f.archived_at ? <RotateCcw size={13} /> : <Trash2 size={13} />}</button>}
                          {isManager && f.archived_at && <button type="button" className="tbl-icon-btn" title="Delete Forever" aria-label={`Permanently delete folder ${f.name}`} style={{ color: 'var(--ds-danger-fg)' }} onClick={() => void deleteForever('folder', f.id, f.name)}><Trash2 size={13} /></button>}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {/* Files — 8 Explorer Views */}
              {filesHere.length > 0 && (
                (view === 'xlarge' || view === 'large' || view === 'medium') ? (
                  <div className={view === 'xlarge' ? 'drive-grid-xlarge' : view === 'large' ? 'drive-grid-large' : 'drive-grid-medium'}>
                    {filesHere.map((fi) => (
                      <div
                        key={fi.id}
                        className={`drive-item ${selectedFile?.id === fi.id ? 'selected' : ''}`}
                        role="button" tabIndex={0} aria-label={`Select file ${fi.name}`}
                        onClick={() => setSelectedFileId(fi.id)}
                        onKeyDown={(e) => { if (e.key === 'Enter') setPreviewFile(fi); else if (e.key === ' ') { e.preventDefault(); setSelectedFileId(fi.id) } }}
                        onDoubleClick={() => setPreviewFile(fi)}
                      >
                        <div style={{ position: 'relative' }}>
                          {renderThumb(fi)}
                          {(isManager || fi.uploaded_by === profile?.id) && (
                            <div className="drive-card-actions" onClick={(e) => e.stopPropagation()}>
                              <button type="button" className="drive-card-act-btn" title="Full Preview" aria-label={`Preview ${fi.name}`} onClick={() => setPreviewFile(fi)}><Eye size={13} /></button>
                              {!fi.archived_at && <button type="button" className="drive-card-act-btn" title="Rename" aria-label={`Rename ${fi.name}`} onClick={() => { setRenameFile(fi); setRenameText(fi.name) }}><Edit3 size={13} /></button>}
                              {!fi.archived_at && <button type="button" className="drive-card-act-btn" title="Move" aria-label={`Move ${fi.name}`} onClick={() => { setMoveFile(fi); setMoveTarget(fi.folder_id || '') }}><MoveRight size={13} /></button>}
                              <button type="button" className={`drive-card-act-btn ${fi.archived_at ? '' : 'danger'}`} title={fi.archived_at ? 'Restore' : 'Move to Trash'} aria-label={`${fi.archived_at ? 'Restore' : 'Delete'} ${fi.name}`} onClick={() => void archiveFile(fi)}>{fi.archived_at ? <RotateCcw size={13} /> : <Trash2 size={13} />}</button>
                            </div>
                          )}
                        </div>
                        <div className="drive-item-cap">
                          <span className="drive-item-name" title={fi.name}>{fi.name}</span>
                          <span className="drive-item-sub">{fmtSize(fi.size_bytes)} · {fileKind(fi.mime_type, fi.name).toUpperCase()}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : view === 'small' || view === 'list' ? (
                  <div className={view === 'small' ? 'drive-grid-small' : 'drive-list-multi'}>
                    {filesHere.map((fi) => (
                      <div
                        key={fi.id}
                        className={`drive-item drive-item-row ${selectedFile?.id === fi.id ? 'selected' : ''}`}
                        onClick={() => setSelectedFileId(fi.id)}
                        onDoubleClick={() => setPreviewFile(fi)}
                      >
                        {renderThumb(fi, view === 'small' ? 30 : 24, true)}
                        <span className="drive-item-name" style={{ flex: 1 }} title={fi.name}>{fi.name}</span>
                      </div>
                    ))}
                  </div>
                ) : view === 'tiles' ? (
                  <div className="drive-grid-tiles">
                    {filesHere.map((fi) => (
                      <div
                        key={fi.id}
                        className={`drive-item drive-item-row ${selectedFile?.id === fi.id ? 'selected' : ''}`}
                        onClick={() => setSelectedFileId(fi.id)}
                        onDoubleClick={() => setPreviewFile(fi)}
                      >
                        {renderThumb(fi, 52, true)}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="drive-item-name" title={fi.name}>{fi.name}</div>
                          <div className="drive-item-sub">{fileKind(fi.mime_type, fi.name).toUpperCase()} · {fmtSize(fi.size_bytes)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : view === 'content' ? (
                  <div className="drive-list-content">
                    {filesHere.map((fi) => (
                      <div
                        key={fi.id}
                        className={`drive-item drive-item-row ${selectedFile?.id === fi.id ? 'selected' : ''}`}
                        style={{ padding: '10px 12px' }}
                        onClick={() => setSelectedFileId(fi.id)}
                        onDoubleClick={() => setPreviewFile(fi)}
                      >
                        {renderThumb(fi, 60, true)}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="drive-item-name" style={{ fontSize: 14 }} title={fi.name}>{fi.name}</div>
                          <div className="drive-item-sub">{fileKind(fi.mime_type, fi.name).toUpperCase()} · {fmtSize(fi.size_bytes)} · {dateLabel(fi.created_at)}</div>
                        </div>
                        <div className="tbl-actions" onClick={(e) => e.stopPropagation()}>
                          <button type="button" className="tbl-icon-btn" title="Open Preview" onClick={() => setPreviewFile(fi)}><Eye size={15} /></button>
                          <a className="tbl-icon-btn" title="Download" href={fi.file_url} target="_blank" rel="noopener noreferrer"><Download size={15} /></a>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="responsive-table">
                    <table>
                      <thead>
                        <tr>
                          <th className="th-sn">SN</th>
                          <th>Name</th>
                          <th>Type</th>
                          <th>Size</th>
                          <th>Date</th>
                          <th style={{ textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filesHere.map((fi, idx) => (
                          <tr key={fi.id} className={`click-row ${selectedFile?.id === fi.id ? 'selected' : ''}`} onClick={() => setSelectedFileId(fi.id)} onDoubleClick={() => setPreviewFile(fi)}>
                            <td className="td-sn">{idx + 1}</td>
                            <td><span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>{renderThumb(fi, 32, true)}<strong>{fi.name}</strong></span></td>
                            <td>{fileKind(fi.mime_type, fi.name).toUpperCase()}</td>
                            <td>{fmtSize(fi.size_bytes)}</td>
                            <td>{dateLabel(fi.created_at)}</td>
                            <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                              <div className="tbl-actions">
                                <button type="button" className="tbl-icon-btn" title="Preview" onClick={() => setPreviewFile(fi)}><Eye size={14} /></button>
                                <a className="tbl-icon-btn" title="Download" href={fi.file_url} target="_blank" rel="noopener noreferrer"><Download size={14} /></a>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              )}
            </div>
          )}
        </Card>

        {/* Right Side Preview / Details Pane */}
        {pane !== 'none' && selectedFile && (
          <aside className="drive-side-pane">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 13 }}>{pane === 'preview' ? 'Preview Pane' : 'Details Pane'}</strong>
              <div style={{ display: 'flex', gap: 2 }}>
                <button type="button" className="tbl-icon-btn" title={pane === 'preview' ? 'Switch to Details' : 'Switch to Preview'} onClick={() => setPane(pane === 'preview' ? 'details' : 'preview')}>
                  {pane === 'preview' ? <Info size={14} /> : <PanelRight size={14} />}
                </button>
                <button type="button" className="tbl-icon-btn" title="Close pane" onClick={() => setPane(pane)}>
                  <X size={14} />
                </button>
              </div>
            </div>

            {fileKind(selectedFile.mime_type, selectedFile.name) === 'image' ? (
              <img
                src={selectedFile.file_url}
                alt={selectedFile.name}
                style={{ width: '100%', maxHeight: pane === 'preview' ? 320 : 180, objectFit: 'contain', borderRadius: 10, background: 'var(--ds-surface-subtle)', border: '1px solid var(--ds-border)', cursor: 'pointer' }}
                onClick={() => setPreviewFile(selectedFile)}
              />
            ) : fileKind(selectedFile.mime_type, selectedFile.name) === 'pdf' && pane === 'preview' ? (
              <iframe src={selectedFile.file_url} title={selectedFile.name} style={{ width: '100%', height: 320, border: '1px solid var(--ds-border)', borderRadius: 10 }} />
            ) : (
              <div style={{ height: 140, display: 'grid', placeItems: 'center', background: 'var(--ds-surface-subtle)', borderRadius: 10, border: '1px solid var(--ds-border)' }}>
                {renderGlyph(selectedFile, 44)}
              </div>
            )}

            <div style={{ wordBreak: 'break-word' }}>
              <strong style={{ fontSize: 14, display: 'block' }}>{selectedFile.name}</strong>
              <small className="muted">{fileKind(selectedFile.mime_type, selectedFile.name).toUpperCase()} · {fmtSize(selectedFile.size_bytes)} · {dateLabel(selectedFile.created_at)}</small>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <Btn variant="secondary" onClick={() => setPreviewFile(selectedFile)}><Eye size={14} /> Full View</Btn>
              <a className="btn btn-primary" href={selectedFile.file_url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}><Download size={14} /> Open</a>
              <button type="button" className="tbl-icon-btn" title="Star" onClick={() => void toggleStarFile(selectedFile)}><Star size={15} fill={selectedFile.is_starred ? '#f59e0b' : 'none'} style={{ color: selectedFile.is_starred ? '#f59e0b' : undefined }} /></button>
              {(isManager || selectedFile.uploaded_by === profile?.id) && (
                <>
                  <button type="button" className="tbl-icon-btn" title="Rename" aria-label={`Rename ${selectedFile.name}`} onClick={() => { setRenameFile(selectedFile); setRenameText(selectedFile.name) }}><Edit3 size={15} /></button>
                  <button type="button" className="tbl-icon-btn" title="Move" aria-label={`Move ${selectedFile.name}`} onClick={() => { setMoveFile(selectedFile); setMoveTarget(selectedFile.folder_id || '') }}><MoveRight size={15} /></button>
                  <button type="button" className="tbl-icon-btn" title={selectedFile.archived_at ? 'Restore from Trash' : 'Move to Trash'} aria-label={`${selectedFile.archived_at ? 'Restore' : 'Delete'} ${selectedFile.name}`} onClick={() => void archiveFile(selectedFile)}>{selectedFile.archived_at ? <RotateCcw size={15} /> : <Trash2 size={15} />}</button>
                  {selectedFile.archived_at && <button type="button" className="tbl-icon-btn" title="Delete Forever" aria-label={`Permanently delete ${selectedFile.name}`} style={{ color: 'var(--ds-danger-fg)' }} onClick={() => void deleteForever('file', selectedFile.id, selectedFile.name)}><Trash2 size={15} /></button>}
                </>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Create / Edit Folder */}
      <Surface open={folderModal} onOpenChange={setFolderModal} size="compact" title={folderForm.id ? 'Folder Settings' : 'Create New Folder'} footer={<><Btn variant="secondary" onClick={() => setFolderModal(false)}>Cancel</Btn><Btn form="df-form" type="submit" loading={busy}>Save Folder</Btn></>}>
        <form id="df-form" className="form-stack" onSubmit={saveFolder}>
          <Field label="Folder Name *"><TextInput required value={folderForm.name} onChange={(e) => setFolderForm({ ...folderForm, name: e.target.value })} placeholder="e.g. Batch 2083 Documents" /></Field>
          {isManager && !inMyDriveTree && (
            <Field label="Permission Rule">
              <Select value={folderForm.visibility} onChange={(e) => setFolderForm({ ...folderForm, visibility: e.target.value as Visibility })}>
                {isAdmin && <option value="admin">Admin Only (Private)</option>}
                <option value="manager">Admin + Manager</option>
                <option value="team_view">All Staff — View Only</option>
                <option value="team_upload">All Staff — Can Upload</option>
              </Select>
            </Field>
          )}
          <Field label="Folder Color">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {FOLDER_COLORS.map((c) => <button key={c} type="button" className={`trello-swatch ${folderForm.color === c ? 'active' : ''}`} style={{ background: c }} onClick={() => setFolderForm({ ...folderForm, color: c })} />)}
            </div>
          </Field>
        </form>
      </Surface>

      {/* Full Screen Preview Modal */}
      <Surface
        open={Boolean(previewFile)}
        onOpenChange={(v) => !v && setPreviewFile(null)}
        size="wide"
        title={previewFile?.name || 'Preview'}
        description={previewFile ? `${fileKind(previewFile.mime_type, previewFile.name).toUpperCase()} · ${fmtSize(previewFile.size_bytes)} · ${dateLabel(previewFile.created_at)}` : undefined}
        footer={previewFile ? (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <Btn variant="secondary" onClick={() => void toggleStarFile(previewFile)}><Star size={14} fill={previewFile.is_starred ? '#f59e0b' : 'none'} style={{ color: previewFile.is_starred ? '#f59e0b' : undefined }} /> {previewFile.is_starred ? 'Starred' : 'Star'}</Btn>
              {(isManager || previewFile.uploaded_by === profile?.id) && !previewFile.archived_at && (
                <>
                  <Btn variant="secondary" onClick={() => { setRenameFile(previewFile); setRenameText(previewFile.name) }}><Edit3 size={14} /> Rename</Btn>
                  <Btn variant="secondary" onClick={() => { setMoveFile(previewFile); setMoveTarget(previewFile.folder_id || '') }}><MoveRight size={14} /> Move</Btn>
                </>
              )}
              {(isManager || previewFile.uploaded_by === profile?.id) && (
                <Btn variant="secondary" onClick={() => { const f = previewFile; setPreviewFile(null); void archiveFile(f) }}>
                  {previewFile.archived_at ? <RotateCcw size={14} /> : <Trash2 size={14} />}
                  {previewFile.archived_at ? 'Restore' : 'Trash'}
                </Btn>
              )}
              {(isManager || previewFile.uploaded_by === profile?.id) && previewFile.archived_at && (
                <Btn variant="secondary" style={{ color: 'var(--ds-danger-fg)' }} onClick={() => { const f = previewFile; setPreviewFile(null); void deleteForever('file', f.id, f.name) }}>
                  <Trash2 size={14} /> Delete Forever
                </Btn>
              )}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <Btn variant="secondary" onClick={() => setPreviewFile(null)}>Close</Btn>
              <a className="btn btn-primary" href={previewFile.file_url} target="_blank" rel="noopener noreferrer"><Download size={15} /> Download</a>
            </div>
          </div>
        ) : undefined}
      >
        {previewFile && (fileKind(previewFile.mime_type, previewFile.name) === 'image' ? (
          <img src={previewFile.file_url} alt={previewFile.name} style={{ maxWidth: '100%', maxHeight: '72vh', borderRadius: 12, display: 'block', margin: '0 auto' }} />
        ) : fileKind(previewFile.mime_type, previewFile.name) === 'pdf' ? (
          <iframe src={previewFile.file_url} title={previewFile.name} style={{ width: '100%', height: '72vh', border: '1px solid var(--ds-border)', borderRadius: 10 }} />
        ) : (
          <div className="qv-cell" style={{ textAlign: 'center', padding: 24 }}><p className="muted">Preview not available for this file type.</p></div>
        ))}
      </Surface>

      {/* Move / Rename */}
      <Surface open={Boolean(moveFile)} onOpenChange={(v) => !v && setMoveFile(null)} size="compact" title={`Move "${moveFile?.name || ''}"`} footer={<><Btn variant="secondary" onClick={() => setMoveFile(null)}>Cancel</Btn><Btn form="mv-form" type="submit" loading={busy}>Move</Btn></>}>
        <form id="mv-form" onSubmit={doMoveFile}>
          <Field label="Destination Folder"><Select value={moveTarget} onChange={(e) => setMoveTarget(e.target.value)}>{isManager && <option value="">Drive Root</option>}{allFolders.filter((f) => !f.archived_at && (isManager || f.visibility === 'team_upload')).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select></Field>
        </form>
      </Surface>
      <Surface open={Boolean(renameFile)} onOpenChange={(v) => !v && setRenameFile(null)} size="compact" title="Rename File" footer={<><Btn variant="secondary" onClick={() => setRenameFile(null)}>Cancel</Btn><Btn form="rn-form" type="submit" loading={busy}>Rename</Btn></>}>
        <form id="rn-form" onSubmit={doRenameFile}><Field label="New Name"><TextInput required value={renameText} onChange={(e) => setRenameText(e.target.value)} /></Field></form>
      </Surface>
    </div>
  )
}
