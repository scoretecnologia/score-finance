import { useRef, useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { financialTitles as titlesApi, settings as settingsApi } from '@/lib/api'
import { toast } from 'sonner'
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist'
import {
  Paperclip,
  Upload,
  Download,
  Trash2,
  X,
  Loader2,
  FileText,
  Eye,
  Plus,
  Pencil,
  Check,
} from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import type { AttachmentPreview } from '@/components/transaction-attachments'
import type { FinancialTitleAttachment } from '@/types'

GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.mjs', import.meta.url).href

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function getFileExtension(filename: string): string {
  return filename.includes('.') ? filename.split('.').pop()!.toLowerCase() : ''
}

function isImageType(contentType: string): boolean {
  return contentType.startsWith('image/')
}

function sanitizeFilename(filename: string): string {
  const dotIdx = filename.lastIndexOf('.')
  let name = dotIdx > 0 ? filename.slice(0, dotIdx) : filename
  const ext = dotIdx > 0 ? filename.slice(dotIdx + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : ''
  name = name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '')
  if (!name) name = 'file'
  return ext ? `${name}.${ext}` : name
}

interface OptimisticAttachment {
  id: string
  filename: string
  content_type: string
  size: number
  isUploading: true
}

export function FinancialTitleAttachments({
  titleId,
  onPreviewChange,
  activePreviewId,
  readOnly = false,
}: {
  titleId: string
  onPreviewChange?: (preview: AttachmentPreview | null) => void
  activePreviewId?: string | null
  readOnly?: boolean
}) {
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const renameInputRef = useRef<HTMLInputElement>(null)
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({})
  const [optimisticFiles, setOptimisticFiles] = useState<OptimisticAttachment[]>([])

  const queryKey = ['financial-title-attachments', titleId]

  const { data: attachmentSettings } = useQuery({
    queryKey: ['settings', 'attachments'],
    queryFn: () => settingsApi.attachments(),
    staleTime: 5 * 60 * 1000,
  })

  const allowedExtensions = attachmentSettings?.allowed_extensions ?? [
    'jpg',
    'jpeg',
    'png',
    'webp',
    'gif',
    'heic',
    'pdf',
  ]
  const maxFileSize = (attachmentSettings?.max_file_size_mb ?? 10) * 1024 * 1024
  const maxAttachments = attachmentSettings?.max_attachments_per_transaction ?? 10

  const { data: attachments, isLoading } = useQuery({
    queryKey,
    queryFn: () => titlesApi.attachments.list(titleId),
  })

  // Render thumbnails for images and PDFs
  useEffect(() => {
    if (!attachments) return
    let cancelled = false
    const urls: string[] = []

    const renderPdfThumbnail = async (blobUrl: string): Promise<string> => {
      const pdf = await getDocument(blobUrl).promise
      const page = await pdf.getPage(1)
      const scale = 200 / page.getViewport({ scale: 1 }).width
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = viewport.width
      canvas.height = viewport.height
      await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport }).promise
      const dataUrl = canvas.toDataURL('image/png')
      pdf.destroy()
      return dataUrl
    }

    const loadThumbnails = async () => {
      const newThumbnails: Record<string, string> = {}
      for (const att of attachments) {
        if (thumbnails[att.id]) continue
        const isImage = isImageType(att.content_type)
        const isPdf = att.content_type === 'application/pdf'
        if (!isImage && !isPdf) continue

        try {
          const blobUrl = await titlesApi.attachments.downloadUrl(titleId, att.id)
          if (cancelled) {
            URL.revokeObjectURL(blobUrl)
            return
          }
          if (isImage) {
            newThumbnails[att.id] = blobUrl
            urls.push(blobUrl)
          } else {
            const dataUrl = await renderPdfThumbnail(blobUrl)
            URL.revokeObjectURL(blobUrl)
            if (cancelled) return
            newThumbnails[att.id] = dataUrl
          }
        } catch {
          // ignore thumbnail error
        }
      }
      if (!cancelled && Object.keys(newThumbnails).length > 0) {
        setThumbnails((prev) => ({ ...prev, ...newThumbnails }))
      }
    }

    loadThumbnails()
    return () => {
      cancelled = true
      urls.forEach(URL.revokeObjectURL)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attachments?.map((a) => a.id).join(',')])

  useEffect(() => {
    return () => {
      Object.values(thumbnails).forEach(URL.revokeObjectURL)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const uploadMutation = useMutation({
    mutationFn: ({ file }: { file: File; optimisticId: string }) =>
      titlesApi.attachments.upload(titleId, file),
    onMutate: ({ file, optimisticId }) => {
      const optimistic: OptimisticAttachment = {
        id: optimisticId,
        filename: sanitizeFilename(file.name),
        content_type: file.type || 'application/octet-stream',
        size: file.size,
        isUploading: true,
      }
      if (isImageType(file.type)) {
        const url = URL.createObjectURL(file)
        setThumbnails((prev) => ({ ...prev, [optimisticId]: url }))
      }
      setOptimisticFiles((prev) => [...prev, optimistic])
    },
    onSuccess: (_data, { optimisticId }) => {
      setOptimisticFiles((prev) => prev.filter((f) => f.id !== optimisticId))
      if (thumbnails[optimisticId]) {
        URL.revokeObjectURL(thumbnails[optimisticId])
        setThumbnails((prev) => {
          const next = { ...prev }
          delete next[optimisticId]
          return next
        })
      }
      queryClient.invalidateQueries({ queryKey })
      queryClient.invalidateQueries({ queryKey: ['financial-titles'] })
      toast.success('Anexo enviado com sucesso.')
    },
    onError: (error: unknown, { optimisticId }) => {
      setOptimisticFiles((prev) => prev.filter((f) => f.id !== optimisticId))
      if (thumbnails[optimisticId]) {
        URL.revokeObjectURL(thumbnails[optimisticId])
        setThumbnails((prev) => {
          const next = { ...prev }
          delete next[optimisticId]
          return next
        })
      }
      const msg = (error as { response?: { data?: { detail?: string } } })?.response?.data?.detail
      toast.error(msg || 'Erro ao enviar anexo.')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (attachmentId: string) => titlesApi.attachments.delete(titleId, attachmentId),
    onSuccess: (_data, attachmentId) => {
      if (activePreviewId === attachmentId) {
        onPreviewChange?.(null)
      }
      if (thumbnails[attachmentId]) {
        URL.revokeObjectURL(thumbnails[attachmentId])
        setThumbnails((prev) => {
          const next = { ...prev }
          delete next[attachmentId]
          return next
        })
      }
      queryClient.invalidateQueries({ queryKey })
      queryClient.invalidateQueries({ queryKey: ['financial-titles'] })
      toast.success('Anexo removido.')
      setDeletingId(null)
      setConfirmDeleteId(null)
    },
    onError: () => {
      toast.error('Erro ao remover anexo.')
      setDeletingId(null)
    },
  })

  const renameMutation = useMutation({
    mutationFn: ({ attachmentId, filename }: { attachmentId: string; filename: string }) =>
      titlesApi.attachments.rename(titleId, attachmentId, filename),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey })
      setRenamingId(null)
      toast.success('Anexo renomeado.')
    },
    onError: () => {
      toast.error('Erro ao renomear anexo.')
    },
  })

  const startRename = (att: FinancialTitleAttachment) => {
    const dotIdx = att.filename.lastIndexOf('.')
    const nameWithoutExt = dotIdx > 0 ? att.filename.slice(0, dotIdx) : att.filename
    setRenamingId(att.id)
    setRenameValue(nameWithoutExt)
    setTimeout(() => renameInputRef.current?.select(), 0)
  }

  const commitRename = (att: FinancialTitleAttachment) => {
    const trimmed = renameValue.trim()
    if (!trimmed) {
      setRenamingId(null)
      return
    }
    const ext = getFileExtension(att.filename)
    const fullName = ext ? `${trimmed}.${ext}` : trimmed
    if (fullName === att.filename) {
      setRenamingId(null)
      return
    }
    renameMutation.mutate({ attachmentId: att.id, filename: fullName })
  }

  const handleFiles = (files: FileList | File[]) => {
    if (readOnly) return
    const list = Array.from(files)
    let currentTotal = (attachments?.length ?? 0) + optimisticFiles.length
    for (const file of list) {
      if (currentTotal >= maxAttachments) {
        toast.error(`Limite máximo de ${maxAttachments} anexos atingido.`)
        break
      }
      const ext = getFileExtension(file.name)
      if (!allowedExtensions.includes(ext)) {
        toast.error(`Tipo de arquivo ".${ext}" não permitido.`)
        continue
      }
      if (file.size > maxFileSize) {
        toast.error(`Arquivo muito grande (máximo ${attachmentSettings?.max_file_size_mb ?? 10} MB).`)
        continue
      }
      currentTotal++
      uploadMutation.mutate({ file, optimisticId: `opt-${Date.now()}-${Math.random()}` })
    }
  }

  const handlePreview = async (att: FinancialTitleAttachment) => {
    if (activePreviewId === att.id) {
      onPreviewChange?.(null)
      return
    }
    try {
      const url = await titlesApi.attachments.downloadUrl(titleId, att.id)
      onPreviewChange?.({
        attachmentId: att.id,
        url,
        contentType: att.content_type,
        filename: att.filename,
      })
    } catch {
      toast.error('Erro ao abrir visualização do anexo.')
    }
  }

  const handleDownload = async (att: FinancialTitleAttachment) => {
    try {
      const url = await titlesApi.attachments.downloadUrl(titleId, att.id)
      const a = document.createElement('a')
      a.href = url
      a.download = att.filename
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch {
      toast.error('Erro ao baixar anexo.')
    }
  }

  const totalCount = (attachments?.length ?? 0) + optimisticFiles.length
  const atMax = totalCount >= maxAttachments

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Paperclip className="size-3.5" />
        <span>Anexos (boleto, NF, comprovante)</span>
        {totalCount > 0 && (
          <span className="text-xs text-muted-foreground font-normal">({totalCount})</span>
        )}
      </div>

      {isLoading ? (
        <div className="grid grid-cols-3 gap-2">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
        </div>
      ) : totalCount > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {attachments?.map((att) => {
            const thumb = thumbnails[att.id]
            const isPreviewable = isImageType(att.content_type) || att.content_type === 'application/pdf'
            const isActive = activePreviewId === att.id
            const isConfirming = confirmDeleteId === att.id
            const isRenaming = renamingId === att.id

            return (
              <div
                key={att.id}
                className={`group relative rounded-xl overflow-hidden border transition-all bg-card ${
                  isActive ? 'ring-2 ring-primary border-primary' : 'border-border hover:border-foreground/30'
                }`}
              >
                <div
                  className={`h-24 bg-muted/40 flex items-center justify-center relative overflow-hidden ${
                    isPreviewable ? 'cursor-pointer' : ''
                  }`}
                  onClick={() => isPreviewable && handlePreview(att)}
                >
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={att.filename}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1 text-muted-foreground">
                      <FileText className="size-6" />
                      <span className="text-[10px] font-semibold uppercase">
                        {getFileExtension(att.filename) || 'ARQ'}
                      </span>
                    </div>
                  )}

                  {isPreviewable && (
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                      <Eye className="size-5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                  )}
                </div>

                <div className="p-2 space-y-1">
                  {isRenaming ? (
                    <div className="flex items-center gap-1">
                      <input
                        ref={renameInputRef}
                        type="text"
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            commitRename(att)
                          } else if (e.key === 'Escape') {
                            setRenamingId(null)
                          }
                        }}
                        className="w-full text-xs bg-background border border-border rounded px-1.5 py-0.5 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => commitRename(att)}
                        className="p-0.5 text-emerald-600 hover:bg-muted rounded cursor-pointer"
                      >
                        <Check className="size-3.5" />
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs font-medium truncate" title={att.filename}>
                      {att.filename}
                    </p>
                  )}

                  <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>{formatFileSize(att.size)}</span>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => handleDownload(att)}
                        className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                        title="Baixar"
                      >
                        <Download className="size-3" />
                      </button>
                      {!readOnly && (
                        <>
                          <button
                            type="button"
                            onClick={() => startRename(att)}
                            className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                            title="Renomear"
                          >
                            <Pencil className="size-3" />
                          </button>
                          {isConfirming ? (
                            <button
                              type="button"
                              onClick={() => {
                                setDeletingId(att.id)
                                deleteMutation.mutate(att.id)
                              }}
                              disabled={deletingId === att.id}
                              className="px-1.5 py-0.5 rounded bg-destructive text-destructive-foreground text-[10px] font-medium cursor-pointer"
                            >
                              {deletingId === att.id ? '...' : 'Excluir'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(att.id)}
                              className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-destructive cursor-pointer"
                              title="Remover"
                            >
                              <Trash2 className="size-3" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )
          })}

          {optimisticFiles.map((opt) => (
            <div
              key={opt.id}
              className="rounded-xl overflow-hidden border border-border bg-card opacity-75"
            >
              <div className="h-24 bg-muted/40 flex items-center justify-center">
                <Loader2 className="size-5 animate-spin text-primary" />
              </div>
              <div className="p-2">
                <p className="text-xs font-medium truncate">{opt.filename}</p>
                <p className="text-[10px] text-muted-foreground">Enviando...</p>
              </div>
            </div>
          ))}

          {!readOnly && !atMax && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault()
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragOver(false)
                if (e.dataTransfer.files?.length) handleFiles(e.dataTransfer.files)
              }}
              className={`min-h-[132px] rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-1.5 text-xs transition-colors cursor-pointer ${
                dragOver
                  ? 'border-primary bg-primary/5 text-primary'
                  : 'border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground'
              }`}
            >
              <Plus className="size-5" />
              <span>Adicionar</span>
            </button>
          )}
        </div>
      ) : !readOnly ? (
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragOver(false)
            if (e.dataTransfer.files?.length) handleFiles(e.dataTransfer.files)
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`rounded-xl border-2 border-dashed p-5 text-center cursor-pointer transition-colors ${
            dragOver
              ? 'border-primary bg-primary/5 text-primary'
              : 'border-border hover:border-foreground/30 text-muted-foreground'
          }`}
        >
          <Upload className="size-5 mx-auto mb-1.5 opacity-70" />
          <p className="text-xs font-medium text-foreground">
            Arraste boleto, nota fiscal ou comprovante aqui, ou clique para selecionar
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {allowedExtensions.map((e) => e.toUpperCase()).join(', ')} · até{' '}
            {attachmentSettings?.max_file_size_mb ?? 10} MB
          </p>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Nenhum anexo vinculado.</p>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={allowedExtensions.map((ext) => `.${ext}`).join(',')}
        onChange={(e) => {
          if (e.target.files?.length) {
            handleFiles(e.target.files)
            e.target.value = ''
          }
        }}
        className="hidden"
      />
    </div>
  )
}

export function PendingTitleAttachments({
  files,
  onAddFiles,
  onRemoveFile,
  hint,
}: {
  files: File[]
  onAddFiles: (files: FileList | File[]) => void
  onRemoveFile: (index: number) => void
  hint?: string
}) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)

  const { data: attachmentSettings } = useQuery({
    queryKey: ['settings', 'attachments'],
    queryFn: () => settingsApi.attachments(),
    staleTime: 5 * 60 * 1000,
  })
  const allowedExtensions = attachmentSettings?.allowed_extensions ?? [
    'jpg',
    'jpeg',
    'png',
    'webp',
    'gif',
    'heic',
    'pdf',
  ]
  const maxFileSize = (attachmentSettings?.max_file_size_mb ?? 10) * 1024 * 1024
  const maxAttachments = attachmentSettings?.max_attachments_per_transaction ?? 10

  const validateAndAdd = (incoming: FileList | File[]) => {
    const valid: File[] = []
    let count = files.length
    for (const file of Array.from(incoming)) {
      if (count >= maxAttachments) {
        toast.error(`Limite máximo de ${maxAttachments} anexos atingido.`)
        break
      }
      const ext = getFileExtension(file.name)
      if (!allowedExtensions.includes(ext)) {
        toast.error(`Tipo de arquivo ".${ext}" não permitido.`)
        continue
      }
      if (file.size > maxFileSize) {
        toast.error(`Arquivo muito grande (máximo ${attachmentSettings?.max_file_size_mb ?? 10} MB).`)
        continue
      }
      valid.push(file)
      count++
    }
    if (valid.length > 0) {
      onAddFiles(valid)
    }
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Paperclip className="size-3.5" />
        <span>Anexos (boleto, NF, comprovante)</span>
        {files.length > 0 && (
          <span className="text-xs text-muted-foreground font-normal">({files.length})</span>
        )}
      </div>

      {files.length > 0 && (
        <div className="space-y-1.5">
          {files.map((file, idx) => (
            <div
              key={`${file.name}-${idx}`}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="size-4 text-muted-foreground shrink-0" />
                <span className="truncate font-medium">{file.name}</span>
                <span className="text-muted-foreground shrink-0">
                  ({formatFileSize(file.size)})
                </span>
              </div>
              <button
                type="button"
                onClick={() => onRemoveFile(idx)}
                className="p-1 text-muted-foreground hover:text-destructive rounded cursor-pointer"
                title="Remover"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {files.length < maxAttachments && (
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragOver(false)
            if (e.dataTransfer.files?.length) validateAndAdd(e.dataTransfer.files)
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`rounded-xl border-2 border-dashed p-4 text-center cursor-pointer transition-colors ${
            dragOver
              ? 'border-primary bg-primary/5 text-primary'
              : 'border-border hover:border-foreground/30 text-muted-foreground'
          }`}
        >
          <Upload className="size-4 mx-auto mb-1 opacity-70" />
          <p className="text-xs font-medium text-foreground">
            Arraste arquivos aqui ou clique para anexar
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {hint ||
              `${allowedExtensions.map((e) => e.toUpperCase()).join(', ')} · até ${attachmentSettings?.max_file_size_mb ?? 10} MB`}
          </p>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={allowedExtensions.map((ext) => `.${ext}`).join(',')}
        onChange={(e) => {
          if (e.target.files?.length) {
            validateAndAdd(e.target.files)
            e.target.value = ''
          }
        }}
        className="hidden"
      />
    </div>
  )
}
