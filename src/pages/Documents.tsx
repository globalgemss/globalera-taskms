import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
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
  Lock,
  MoveRight,
  Star,
  Table2,
  Upload,
  Users,
  ShieldCheck,
} from 'lucide-react'
import { toast } from 'sonner'
import { api, uploadEvidenceFile } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useI18n } from '../lib/i18n'
import { Badge, Btn, Card, Empty, Field, Loader, PageTitle, SearchInput, Select, Surface, TextInput } from '../components/UI'
import { dateLabel } from '../lib/utils'

type Visibility = 'admin' | 'manager' | 'team_view' | 'team_upload'
type DriveFolder = {
  id: string
  parent_id: string | null
  name: string
  color: string
  visibility: Visibility
  is_starred: number
  archived_at: string | null
  created_at: string
}
type DriveFile = {
  id: string
  folder_id: string | null
  name: string
  file_url: string
  mime_type: string | null
  size_bytes: number
  notes: string | null
  is_starred: number
  archived_at: string | null
  uploaded_by: string | null
  created_at: string
}

const FOLDER_COLORS = ['#142b4c', '#2563eb', '#059669', '#d97706', '#db2777', '#7c3aed', '#e11d48']
const VIS_META: Record<Visibility, { label: string; badge: string }> = {
  admin: { label: 'Admin Only', badge: 'Urgent' },
  manager: { label: 'Admin + Manager', badge: 'Waiting' },
  team_view: { label: 'All Staff (View Only)', badge: 'In Progress' },
  team_upload: { label: 'All Staff (Can Upload)', badge: 'Completed' },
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
  const [view, setView] = useState<'grid' | 'table'>('grid')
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

  const { data, isLoading, error } = useQuery({
    queryKey: ['drive_list'],
    queryFn: () => api<{ folders: DriveFolder[]; files: DriveFile[] }>('drive_list'),
  })

  const refresh = () => qc.invalidateQueries({ queryKey: ['drive_list'] })
  const allFolders = data?.folders || []
  const allFiles = data?.files || []
  const folderMap = useMemo(() => new Map(allFolders.map((f) => [f.id, f])), [allFolders])
  const currentFolder = currentFolderId ? folderMap.get(currentFolderId) || null : null

  const isAdmin = profile?.role === 'admin'
  const isManager = profile?.role === 'manager' || isAdmin
  const canUploadHere = isManager || (currentFolder?.visibility === 'team_upload')

  // Build Breadcrumb trail
  const breadcrumbs = useMemo(() => {
    const chain: DriveFolder[] = []
    let cur = currentFolder
    let guard = 0
    while (cur && guard < 12) {
      chain.unshift(cur)
      cur = cur.parent_id ? folderMap.get(cur.parent_id) || null : null
      guard++
    }
    return chain
  }, [currentFolder, folderMap])

  const foldersHere = useMemo(() => {
    return allFolders.filter((f) => {
      if (!showArchived && f.archived_at) return false
      if (showArchived && !f.archived_at) return false
      if (q.trim()) return f.name.toLowerCase().includes(q.toLowerCase())
      return f.parent_id === currentFolderId
    })
  }, [allFolders, currentFolderId, q, showArchived])

  const filesHere = useMemo(() => {
    return allFiles.filter((fi) => {
      if (!showArchived && fi.archived_at) return false
      if (showArchived && !fi.archived_at) return false
      if (typeFilter === 'starred' && !fi.is_starred) return false
      if (typeFilter !== 'all' && typeFilter !== 'starred') {
        const k = fileKind(fi.mime_type, fi.name)
        if (k !== typeFilter) return false
      }
      if (q.trim()) return fi.name.toLowerCase().includes(q.toLowerCase())
      return fi.folder_id === currentFolderId
    })
  }, [allFiles, currentFolderId, q, showArchived, typeFilter])

  async function saveFolder(e: React.FormEvent) {
    e.preventDefault()
    if (!folderForm.name.trim()) return
    setBusy(true)
    try {
      if (folderForm.id) {
        await api('drive_update_folder', folderForm)
        toast.success('Folder updated')
      } else {
        await api('drive_create_folder', { ...folderForm, parent_id: currentFolderId })
        toast.success('Folder created')
      }
      setFolderModal(false)
      await refresh()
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
        await api('drive_add_file', {
          folder_id: currentFolderId,
          name: up.name,
          file_url: up.url,
          mime_type: file.type,
          size_bytes: file.size,
        })
        ok++
      }
      toast.success(`Uploaded ${ok} file${ok > 1 ? 's' : ''} to R2 Drive`)
      await refresh()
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
    try {
      await api('drive_update_file', { id: fi.id, archived: !fi.archived_at })
      toast.success(fi.archived_at ? 'File restored' : 'File archived')
      await refresh()
    } catch (err) { toast.error((err as Error).message) }
  }

  async function doMoveFile(e: React.FormEvent) {
    e.preventDefault()
    if (!moveFile) return
    setBusy(true)
    try {
      await api('drive_update_file', { id: moveFile.id, folder_id: moveTarget || null })
      toast.success('File moved')
      setMoveFile(null)
      await refresh()
    } catch (err) { toast.error((err as Error).message) } finally { setBusy(false) }
  }

  async function doRenameFile(e: React.FormEvent) {
    e.preventDefault()
    if (!renameFile || !renameText.trim()) return
    setBusy(true)
    try {
      await api('drive_update_file', { id: renameFile.id, name: renameText.trim() })
      toast.success('File renamed')
      setRenameFile(null)
      await refresh()
    } catch (err) { toast.error((err as Error).message) } finally { setBusy(false) }
  }

  const renderFileIcon = (fi: DriveFile, size = 18) => {
    const k = fileKind(fi.mime_type, fi.name)
    if (k === 'image') return <FileImage size={size} style={{ color: '#059669' }} />
    if (k === 'pdf') return <FileText size={size} style={{ color: '#e11d48' }} />
    if (k === 'sheet') return <FileSpreadsheet size={size} style={{ color: '#0284c7' }} />
    return <FileText size={size} style={{ color: '#4f46e5' }} />
  }

  return (
    <div className="fade-in">
      <PageTitle
        title={lang === 'ne' ? 'कागजात र फोल्डर (Drive)' : 'Documents & Drive'}
        description={lang === 'ne' ? 'सुरक्षित R2 फोल्डर, सब-फोल्डर, अनुमति नियम र प्रत्यक्ष फाइल पूर्वावलोकन' : 'Nested R2 folders, role-based permissions, and live file preview'}
        action={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {isManager && (
              <Btn variant="secondary" onClick={() => { setFolderForm({ id: '', name: '', color: '#2563eb', visibility: currentFolder?.visibility || 'team_upload' }); setFolderModal(true) }}>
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
        <button type="button" className="trello-qpill" style={{ height: 30, padding: '0 10px' }} onClick={() => setCurrentFolderId(null)}>
          <HardDrive size={13} /> Drive
        </button>
        {breadcrumbs.map((b) => (
          <span key={b.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <ChevronRight size={14} className="muted" />
            <button type="button" className="trello-qpill" style={{ height: 30, padding: '0 10px', borderColor: b.color }} onClick={() => setCurrentFolderId(b.id)}>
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

      <Card className="list-panel">
        <div className="list-toolbar">
          <SearchInput value={q} onChange={setQ} placeholder="Search folders or files…" />
          <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)} style={{ maxWidth: 140 }}>
            <option value="all">All Types</option>
            <option value="pdf">PDF</option>
            <option value="image">Images</option>
            <option value="sheet">Sheets / CSV</option>
            <option value="starred">Starred</option>
          </Select>
          <button type="button" className="tbl-icon-btn" style={{ width: 'auto', padding: '0 10px', gap: 5, display: 'inline-flex', border: '1px solid var(--ds-border)', background: showArchived ? 'var(--ds-info-bg)' : undefined }} onClick={() => setShowArchived((v) => !v)}>
            <Archive size={14} /><span style={{ fontSize: 12, fontWeight: 600 }}>{showArchived ? 'Archived' : 'Active'}</span>
          </button>
          <div className="view-switch">
            <button type="button" className={view === 'grid' ? 'active' : ''} onClick={() => setView('grid')}><Grid2x2 size={14} /><span>Grid</span></button>
            <button type="button" className={view === 'table' ? 'active' : ''} onClick={() => setView('table')}><Table2 size={14} /><span>Table</span></button>
          </div>
        </div>

        {isLoading ? (
          <Loader />
        ) : error ? (
          <div className="error-box">{(error as Error).message}</div>
        ) : !foldersHere.length && !filesHere.length ? (
          <Empty title={currentFolder ? 'This folder is empty' : 'No matching items'} description={canUploadHere ? 'Upload a PDF, photo, Word or Excel file to store it securely in R2.' : 'Only Admin/Manager can upload into this folder.'} />
        ) : view === 'grid' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {foldersHere.length > 0 && (
              <div className="task-card-grid">
                {foldersHere.map((f) => {
                  const childCount = allFiles.filter((x) => x.folder_id === f.id && !x.archived_at).length + allFolders.filter((x) => x.parent_id === f.id && !x.archived_at).length
                  return (
                    <div key={f.id} className="task-card-pro tcard-ultra" style={{ ['--card-accent' as string]: f.color, cursor: 'pointer' }} onClick={() => setCurrentFolderId(f.id)}>
                      <div className="task-card-pro-head">
                        <span className="task-mini-icon" style={{ background: `${f.color}18`, color: f.color }}>
                          <Folder size={18} fill={`${f.color}30`} />
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }} onClick={(e) => e.stopPropagation()}>
                          <button type="button" className="tbl-icon-btn" title="Star" onClick={(e) => void toggleStarFolder(f, e)}>
                            <Star size={14} fill={f.is_starred ? '#f59e0b' : 'none'} style={{ color: f.is_starred ? '#f59e0b' : undefined }} />
                          </button>
                          {isManager && (
                            <button type="button" className="tbl-icon-btn" title="Folder Settings" onClick={() => { setFolderForm({ id: f.id, name: f.name, color: f.color, visibility: f.visibility }); setFolderModal(true) }}>
                              <Edit3 size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                      <strong style={{ fontSize: 15 }}>{f.name}</strong>
                      <div className="task-card-pro-foot">
                        <span className="muted" style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          {f.visibility === 'admin' ? <Lock size={12} /> : f.visibility === 'manager' ? <ShieldCheck size={12} /> : <Users size={12} />}
                          {VIS_META[f.visibility]?.label}
                        </span>
                        <span className="muted" style={{ fontSize: 12, fontWeight: 600 }}>{childCount} items</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {filesHere.length > 0 && (
              <div className="task-card-grid">
                {filesHere.map((fi) => (
                  <div key={fi.id} className="task-card-pro">
                    <div className="task-card-pro-head">
                      <span className="task-mini-icon">{renderFileIcon(fi, 18)}</span>
                      <div style={{ display: 'flex', gap: 2 }}>
                        <button type="button" className="tbl-icon-btn" title="Preview" onClick={() => setPreviewFile(fi)}><Eye size={14} /></button>
                        <button type="button" className="tbl-icon-btn" title="Star" onClick={() => void toggleStarFile(fi)}>
                          <Star size={14} fill={fi.is_starred ? '#f59e0b' : 'none'} style={{ color: fi.is_starred ? '#f59e0b' : undefined }} />
                        </button>
                        <a className="tbl-icon-btn" title="Download" href={fi.file_url} target="_blank" rel="noopener noreferrer"><Download size={14} /></a>
                      </div>
                    </div>
                    <strong style={{ fontSize: 14, wordBreak: 'break-word' }}>{fi.name}</strong>
                    <div className="task-card-pro-foot">
                      <small className="muted">{fmtSize(fi.size_bytes)} · {dateLabel(fi.created_at)}</small>
                      {(isManager || fi.uploaded_by === profile?.id) && (
                        <div className="tbl-actions">
                          <button type="button" className="tbl-icon-btn" title="Rename" onClick={() => { setRenameFile(fi); setRenameText(fi.name) }}><Edit3 size={13} /></button>
                          <button type="button" className="tbl-icon-btn" title="Move" onClick={() => { setMoveFile(fi); setMoveTarget(fi.folder_id || '') }}><MoveRight size={13} /></button>
                          <button type="button" className="tbl-icon-btn" title={fi.archived_at ? 'Restore' : 'Archive'} onClick={() => void archiveFile(fi)}><Archive size={13} /></button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th className="th-sn">SN</th>
                  <th>Name</th>
                  <th>Type / Permission</th>
                  <th>Size</th>
                  <th>Date</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {foldersHere.map((f, idx) => (
                  <tr key={f.id} className="click-row" onClick={() => setCurrentFolderId(f.id)}>
                    <td className="td-sn">{idx + 1}</td>
                    <td><span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Folder size={16} style={{ color: f.color }} /><strong>{f.name}</strong></span></td>
                    <td><Badge value={VIS_META[f.visibility]?.badge || 'In Progress'}>{VIS_META[f.visibility]?.label}</Badge></td>
                    <td>—</td>
                    <td>{dateLabel(f.created_at)}</td>
                    <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                      {isManager && <button type="button" className="tbl-icon-btn" onClick={() => { setFolderForm({ id: f.id, name: f.name, color: f.color, visibility: f.visibility }); setFolderModal(true) }}><Edit3 size={14} /></button>}
                    </td>
                  </tr>
                ))}
                {filesHere.map((fi, idx) => (
                  <tr key={fi.id}>
                    <td className="td-sn">{foldersHere.length + idx + 1}</td>
                    <td><span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>{renderFileIcon(fi, 16)}<strong>{fi.name}</strong></span></td>
                    <td>{fileKind(fi.mime_type, fi.name).toUpperCase()}</td>
                    <td>{fmtSize(fi.size_bytes)}</td>
                    <td>{dateLabel(fi.created_at)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="tbl-actions">
                        <button type="button" className="tbl-icon-btn" title="Preview" onClick={() => setPreviewFile(fi)}><Eye size={14} /></button>
                        <a className="tbl-icon-btn" title="Download" href={fi.file_url} target="_blank" rel="noopener noreferrer"><Download size={14} /></a>
                        {(isManager || fi.uploaded_by === profile?.id) && (
                          <button type="button" className="tbl-icon-btn" title="Move" onClick={() => { setMoveFile(fi); setMoveTarget(fi.folder_id || '') }}><MoveRight size={14} /></button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Create / Edit Folder */}
      <Surface
        open={folderModal}
        onOpenChange={setFolderModal}
        size="compact"
        title={folderForm.id ? 'Folder Settings' : 'Create New Folder'}
        footer={<><Btn variant="secondary" onClick={() => setFolderModal(false)}>Cancel</Btn><Btn form="df-form" type="submit" loading={busy}>Save Folder</Btn></>}
      >
        <form id="df-form" className="form-stack" onSubmit={saveFolder}>
          <Field label="Folder Name *"><TextInput required value={folderForm.name} onChange={(e) => setFolderForm({ ...folderForm, name: e.target.value })} placeholder="e.g. Batch 2083 Documents" /></Field>
          <Field label="Permission Rule">
            <Select value={folderForm.visibility} onChange={(e) => setFolderForm({ ...folderForm, visibility: e.target.value as Visibility })}>
              {isAdmin && <option value="admin">Admin Only (Private)</option>}
              <option value="manager">Admin + Manager</option>
              <option value="team_view">All Staff — View Only</option>
              <option value="team_upload">All Staff — Can Upload</option>
            </Select>
          </Field>
          <Field label="Folder Color">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {FOLDER_COLORS.map((c) => (
                <button key={c} type="button" className={`trello-swatch ${folderForm.color === c ? 'active' : ''}`} style={{ background: c }} onClick={() => setFolderForm({ ...folderForm, color: c })} />
              ))}
            </div>
          </Field>
        </form>
      </Surface>

      {/* Live Preview */}
      <Surface
        open={Boolean(previewFile)}
        onOpenChange={(v) => !v && setPreviewFile(null)}
        size="wide"
        title={previewFile?.name || 'File Preview'}
        footer={previewFile ? <><Btn variant="secondary" onClick={() => setPreviewFile(null)}>Close</Btn><a className="btn btn-primary" href={previewFile.file_url} target="_blank" rel="noopener noreferrer"><Download size={15} /> Open / Download</a></> : undefined}
      >
        {previewFile && (
          fileKind(previewFile.mime_type, previewFile.name) === 'image' ? (
            <img src={previewFile.file_url} alt={previewFile.name} style={{ maxWidth: '100%', maxHeight: '65vh', borderRadius: 12, display: 'block', margin: '0 auto' }} />
          ) : fileKind(previewFile.mime_type, previewFile.name) === 'pdf' ? (
            <iframe src={previewFile.file_url} title={previewFile.name} style={{ width: '100%', height: '65vh', border: '1px solid var(--ds-border)', borderRadius: 10 }} />
          ) : (
            <div className="qv-cell" style={{ textAlign: 'center', padding: 24 }}>
              <p className="muted">Preview not available for this file type. Click <b>Open / Download</b> below.</p>
            </div>
          )
        )}
      </Surface>

      {/* Move File */}
      <Surface open={Boolean(moveFile)} onOpenChange={(v) => !v && setMoveFile(null)} size="compact" title={`Move "${moveFile?.name || ''}"`} footer={<><Btn variant="secondary" onClick={() => setMoveFile(null)}>Cancel</Btn><Btn form="mv-form" type="submit" loading={busy}>Move</Btn></>}>
        <form id="mv-form" onSubmit={doMoveFile}>
          <Field label="Destination Folder">
            <Select value={moveTarget} onChange={(e) => setMoveTarget(e.target.value)}>
              {isManager && <option value="">Drive Root</option>}
              {allFolders.filter((f) => !f.archived_at && (isManager || f.visibility === 'team_upload')).map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </Select>
          </Field>
        </form>
      </Surface>

      {/* Rename File */}
      <Surface open={Boolean(renameFile)} onOpenChange={(v) => !v && setRenameFile(null)} size="compact" title="Rename File" footer={<><Btn variant="secondary" onClick={() => setRenameFile(null)}>Cancel</Btn><Btn form="rn-form" type="submit" loading={busy}>Rename</Btn></>}>
        <form id="rn-form" onSubmit={doRenameFile}>
          <Field label="New Name"><TextInput required value={renameText} onChange={(e) => setRenameText(e.target.value)} /></Field>
        </form>
      </Surface>
    </div>
  )
}
