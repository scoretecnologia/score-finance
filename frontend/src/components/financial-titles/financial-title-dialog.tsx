import { useCallback, useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addMonths, format } from 'date-fns'
import { ChevronLeft, Download } from 'lucide-react'
import { toast } from 'sonner'
import {
  costCenters as costCentersApi,
  financialTitles as titlesApi,
  payees as payeesApi,
} from '@/lib/api'
import { getAccountName } from '@/lib/account-utils'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { DatePickerInput } from '@/components/ui/date-picker-input'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ChartAccountSelect } from '@/components/chart-account-select'
import type { AttachmentPreview } from '@/components/transaction-attachments'
import {
  FinancialTitleAttachments,
  PendingTitleAttachments,
} from '@/components/financial-titles/financial-title-attachments'
import type {
  Account,
  FinancialTitle,
  FinancialTitleCreatePayload,
  FinancialTitleType,
  FinancialTitleUpdatePayload,
} from '@/types'

const PAYMENT_METHODS = [
  { value: '', label: 'Não informado' },
  { value: 'pix', label: 'PIX' },
  { value: 'boleto', label: 'Boleto' },
  { value: 'transfer', label: 'Transferência (TED/DOC)' },
  { value: 'credit_card', label: 'Cartão de Crédito' },
  { value: 'debit_card', label: 'Cartão de Débito' },
  { value: 'cash', label: 'Dinheiro' },
  { value: 'other', label: 'Outro' },
]

function formatBRL(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value)
}

function parseLocalDate(iso: string): Date | null {
  if (!iso) return null
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return null
  return new Date(y, m - 1, d)
}

function isImageType(contentType: string): boolean {
  return contentType.startsWith('image/')
}

interface FinancialTitleDialogProps {
  open: boolean
  onClose: () => void
  type: FinancialTitleType
  title: FinancialTitle | null
  accounts: Account[]
  loading: boolean
  error: string | null
  onCreate: (payload: FinancialTitleCreatePayload, pendingFiles?: File[]) => void
  onUpdate: (id: string, payload: FinancialTitleUpdatePayload, scope: 'single' | 'open_in_group') => void
}

export function FinancialTitleDialog({
  open,
  onClose,
  type,
  title,
  accounts,
  loading,
  error,
  onCreate,
  onUpdate,
}: FinancialTitleDialogProps) {
  const isPayable = type === 'payable'
  const isEditing = !!title
  const [preview, setPreview] = useState<AttachmentPreview | null>(null)

  const handlePreviewChange = useCallback((nextPreview: AttachmentPreview | null) => {
    setPreview((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url)
      return nextPreview
    })
  }, [])

  useEffect(() => {
    return () => {
      if (preview?.url) URL.revokeObjectURL(preview.url)
    }
  }, [preview])

  const handleClose = () => {
    handlePreviewChange(null)
    onClose()
  }

  const handleDownloadPreview = async () => {
    if (!preview || !title) return
    try {
      const url = await titlesApi.attachments.downloadUrl(title.id, preview.attachmentId)
      const a = document.createElement('a')
      a.href = url
      a.download = preview.filename
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch {
      toast.error('Erro ao baixar anexo.')
    }
  }

  const hasPreview = isEditing && !!preview

  return (
    <Dialog open={open} onOpenChange={(next) => !next && handleClose()}>
      <DialogContent
        className={cn(
          'transition-[max-width] duration-300 max-h-[90vh] flex flex-col',
          hasPreview ? 'sm:max-w-5xl max-w-2xl' : 'sm:max-w-2xl max-w-2xl'
        )}
      >
        <div className={isEditing ? 'sm:flex sm:gap-0 sm:h-[80vh] min-h-0 flex-1' : 'flex flex-col min-h-0 flex-1'}>
          {/* Left column: form */}
          <div
            className={cn(
              'flex flex-col min-h-0 flex-1',
              isEditing && 'sm:min-w-0 sm:overflow-hidden',
              hasPreview && 'sm:pr-6'
            )}
          >
            <DialogHeader className="mb-3 shrink-0">
              <DialogTitle>
                {isEditing
                  ? isPayable
                    ? 'Editar Conta a Pagar'
                    : 'Editar Conta a Receber'
                  : isPayable
                    ? 'Nova Conta a Pagar'
                    : 'Nova Conta a Receber'}
              </DialogTitle>
            </DialogHeader>
            <FinancialTitleForm
              key={title?.id ?? 'new-title'}
              type={type}
              title={title}
              accounts={accounts}
              loading={loading}
              error={error}
              onCancel={handleClose}
              onCreate={onCreate}
              onUpdate={onUpdate}
              onPreviewChange={handlePreviewChange}
              activePreviewId={preview?.attachmentId ?? null}
            />
          </div>

          {/* Desktop side preview panel */}
          {isEditing && (
            <div
              className={cn(
                'hidden sm:flex shrink-0 border-l flex-col overflow-hidden transition-[width] duration-300 ease-in-out',
                hasPreview ? 'w-[420px]' : 'w-0 border-l-0'
              )}
            >
              {preview && (
                <>
                  <div className="flex-1 overflow-hidden">
                    {preview.contentType === 'application/pdf' ? (
                      <iframe
                        src={`${preview.url}#toolbar=0&navpanes=0`}
                        title={preview.filename}
                        className="w-full h-full border-0 bg-white"
                      />
                    ) : isImageType(preview.contentType) ? (
                      <div className="flex items-center justify-center h-full p-4 bg-muted/30">
                        <img
                          src={preview.url}
                          alt={preview.filename}
                          className="max-h-full max-w-full rounded object-contain"
                        />
                      </div>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2 px-4 py-3 border-t text-sm shrink-0">
                    <button
                      type="button"
                      className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground cursor-pointer"
                      onClick={() => handlePreviewChange(null)}
                      title="Fechar visualização"
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <span className="flex-1 truncate font-medium">{preview.filename}</span>
                    <button
                      type="button"
                      className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground cursor-pointer"
                      onClick={handleDownloadPreview}
                      title="Baixar"
                    >
                      <Download size={14} />
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Mobile full-screen attachment preview */}
        {hasPreview && preview && (
          <div className="sm:hidden fixed inset-0 z-[100] bg-background flex flex-col">
            <div className="flex-1 overflow-hidden">
              {preview.contentType === 'application/pdf' ? (
                <iframe
                  src={`${preview.url}#toolbar=0&navpanes=0`}
                  title={preview.filename}
                  className="w-full h-full border-0 bg-white"
                />
              ) : isImageType(preview.contentType) ? (
                <div className="flex items-center justify-center h-full p-4 bg-muted/30">
                  <img
                    src={preview.url}
                    alt={preview.filename}
                    className="max-h-full max-w-full rounded object-contain"
                  />
                </div>
              ) : null}
            </div>
            <div className="flex items-center gap-2 px-4 py-3 border-t text-sm shrink-0">
              <button
                type="button"
                className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground cursor-pointer"
                onClick={() => handlePreviewChange(null)}
                title="Fechar visualização"
              >
                <ChevronLeft size={18} />
              </button>
              <span className="flex-1 truncate font-medium">{preview.filename}</span>
              <button
                type="button"
                className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground cursor-pointer"
                onClick={handleDownloadPreview}
                title="Baixar"
              >
                <Download size={16} />
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function FinancialTitleForm({
  type,
  title,
  accounts,
  loading,
  error,
  onCancel,
  onCreate,
  onUpdate,
  onPreviewChange,
  activePreviewId,
}: {
  type: FinancialTitleType
  title: FinancialTitle | null
  accounts: Account[]
  loading: boolean
  error: string | null
  onCancel: () => void
  onCreate: (payload: FinancialTitleCreatePayload, pendingFiles?: File[]) => void
  onUpdate: (id: string, payload: FinancialTitleUpdatePayload, scope: 'single' | 'open_in_group') => void
  onPreviewChange: (preview: AttachmentPreview | null) => void
  activePreviewId: string | null
}) {
  const isPayable = type === 'payable'
  const isEditing = !!title
  const isPaid = title?.status === 'paid'
  const isOpenInstallment =
    isEditing &&
    !isPaid &&
    !!title?.installment_group_id &&
    (title?.total_installments ?? 1) > 1

  const todayIso = new Date().toISOString().split('T')[0]

  const { data: payeesList } = useQuery({
    queryKey: ['payees'],
    queryFn: payeesApi.list,
  })
  const { data: costCentersList } = useQuery({
    queryKey: ['cost-centers'],
    queryFn: () => costCentersApi.list(),
  })

  const [description, setDescription] = useState(title?.description ?? '')
  const [amount, setAmount] = useState(title?.amount != null ? String(title.amount) : '')
  const [dueDate, setDueDate] = useState(title?.due_date ?? todayIso)
  const [issueDate, setIssueDate] = useState(title?.issue_date ?? todayIso)
  const [payeeId, setPayeeId] = useState(title?.payee_id ?? '')
  const [chartAccountId, setChartAccountId] = useState(title?.chart_account_id ?? '')
  const [costCenterId, setCostCenterId] = useState(title?.cost_center_id ?? '')
  const [accountId, setAccountId] = useState(title?.account_id ?? '')
  const [documentNumber, setDocumentNumber] = useState(title?.document_number ?? '')
  const [paymentMethod, setPaymentMethod] = useState(title?.payment_method ?? '')
  const [notes, setNotes] = useState(title?.notes ?? '')
  const [pendingFiles, setPendingFiles] = useState<File[]>([])

  // Installment state (create only)
  const [isInstallment, setIsInstallment] = useState(false)
  const [totalInstallments, setTotalInstallments] = useState('2')
  const [amountMode, setAmountMode] = useState<'installment' | 'total'>('installment')

  // Scope state (edit open installment only)
  const [editScope, setEditScope] = useState<'single' | 'open_in_group'>('single')

  const installmentPreview = useMemo(() => {
    if (!isInstallment || isEditing) return null
    const count = Math.min(120, Math.max(2, parseInt(totalInstallments, 10) || 2))
    const numAmount = parseFloat(String(amount).replace(',', '.'))
    const startDate = parseLocalDate(dueDate)
    if (!numAmount || numAmount <= 0 || !startDate) return null

    const perInstallment = amountMode === 'total' ? numAmount / count : numAmount
    const totalAmount = amountMode === 'total' ? numAmount : numAmount * count
    const endDate = addMonths(startDate, count - 1)

    return {
      count,
      perInstallment,
      totalAmount,
      startFormatted: format(startDate, 'dd/MM/yyyy'),
      endFormatted: format(endDate, 'dd/MM/yyyy'),
    }
  }, [isInstallment, isEditing, totalInstallments, amount, amountMode, dueDate])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const parsedAmount = parseFloat(String(amount).replace(',', '.'))
    if (!description.trim() || !parsedAmount || parsedAmount <= 0 || !dueDate) return

    if (isEditing && title) {
      onUpdate(
        title.id,
        {
          description: description.trim(),
          amount: parsedAmount,
          due_date: dueDate,
          issue_date: issueDate || null,
          payee_id: payeeId || null,
          chart_account_id: chartAccountId || null,
          cost_center_id: costCenterId || null,
          account_id: accountId || null,
          document_number: documentNumber.trim() || null,
          payment_method: paymentMethod || null,
          notes: notes.trim() || null,
        },
        isOpenInstallment ? editScope : 'single'
      )
      return
    }

    const count = isInstallment
      ? Math.min(120, Math.max(2, parseInt(totalInstallments, 10) || 2))
      : 1

    onCreate(
      {
        type,
        description: description.trim(),
        amount: parsedAmount,
        due_date: dueDate,
        issue_date: issueDate || null,
        payee_id: payeeId || null,
        chart_account_id: chartAccountId || null,
        cost_center_id: costCenterId || null,
        account_id: accountId || null,
        document_number: documentNumber.trim() || null,
        payment_method: paymentMethod || null,
        notes: notes.trim() || null,
        total_installments: count,
        amount_mode: amountMode,
      },
      pendingFiles.length > 0 ? pendingFiles : undefined
    )
  }

  const selectClass =
    'w-full border border-border rounded-md px-3 py-2 text-sm bg-background disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-ring/30 focus-visible:ring-[2px]'

  return (
    <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
      <div className="space-y-4 overflow-y-auto flex-1 min-h-0 pr-1 pb-2">
        {error && (
          <div className="p-3 text-sm text-destructive bg-destructive/10 rounded-md">{error}</div>
        )}

        {isPaid && (
          <div className="p-3 text-xs bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-md text-emerald-700 dark:text-emerald-300">
            Este título já está {isPayable ? 'pago' : 'recebido'}. Você ainda pode ajustar a descrição,
            número do documento, observações e anexos. Para alterar o lançamento bancário, estorne a baixa primeiro.
          </div>
        )}

        <div className="space-y-2">
          <Label>Descrição *</Label>
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={
              isPayable
                ? 'Ex.: Aluguel da sala, Fornecedor XYZ...'
                : 'Ex.: Mensalidade Cliente ABC, NF 1042...'
            }
            required
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>{isPayable ? 'Fornecedor' : 'Cliente'}</Label>
            <select
              className={selectClass}
              value={payeeId}
              onChange={(e) => setPayeeId(e.target.value)}
            >
              <option value="">{isPayable ? 'Sem fornecedor' : 'Sem cliente'}</option>
              {(payeesList ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label>Nº Documento / NF</Label>
            <Input
              value={documentNumber}
              onChange={(e) => setDocumentNumber(e.target.value)}
              placeholder="Ex.: NF-001234, Boleto 01..."
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>
              {isInstallment && amountMode === 'total' ? 'Valor Total (R$) *' : 'Valor (R$) *'}
            </Label>
            <Input
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0,00"
              required
              disabled={isPaid}
            />
          </div>
          <div className="space-y-2">
            <Label>{isInstallment ? 'Vencimento da 1ª Parcela *' : 'Data de Vencimento *'}</Label>
            <DatePickerInput
              value={dueDate}
              onChange={setDueDate}
              disabled={isPaid}
              className="w-full justify-start"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>Emissão / Competência</Label>
            <DatePickerInput
              value={issueDate}
              onChange={setIssueDate}
              className="w-full justify-start"
            />
          </div>
          <div className="space-y-2">
            <Label>Categoria</Label>
            <ChartAccountSelect
              value={chartAccountId}
              onChange={(e) => setChartAccountId(e.target.value)}
              align="end"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>Centro de Custo</Label>
            <select
              className={selectClass}
              value={costCenterId}
              onChange={(e) => setCostCenterId(e.target.value)}
            >
              <option value="">Sem centro de custo</option>
              {(costCentersList ?? [])
                .filter((cc) => cc.is_active || cc.id === costCenterId)
                .map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label>Forma de Pagamento</Label>
            <select
              className={selectClass}
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
            >
              {PAYMENT_METHODS.map((pm) => (
                <option key={pm.value} value={pm.value}>
                  {pm.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-2">
          <Label>Conta Bancária Prevista (opcional)</Label>
          <select
            className={selectClass}
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            disabled={isPaid}
          >
            <option value="">Definir na hora da baixa</option>
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {getAccountName(acc)}
              </option>
            ))}
          </select>
        </div>

        {!isEditing && (
          <div className="space-y-3 border border-border rounded-lg p-3.5 bg-muted/20">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isInstallment}
                onChange={(e) => setIsInstallment(e.target.checked)}
                className="rounded border-border"
              />
              <span className="text-sm font-medium">Parcelar ou repetir mensalmente?</span>
            </label>

            {isInstallment && (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Número de parcelas</Label>
                    <Input
                      type="number"
                      min={2}
                      max={120}
                      value={totalInstallments}
                      onChange={(e) => setTotalInstallments(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Como considerar o valor informado?</Label>
                    <select
                      className={selectClass}
                      value={amountMode}
                      onChange={(e) => setAmountMode(e.target.value as 'installment' | 'total')}
                    >
                      <option value="installment">Valor de cada parcela</option>
                      <option value="total">Dividir valor total entre as parcelas</option>
                    </select>
                  </div>
                </div>

                {installmentPreview && (
                  <div className="rounded-md bg-background border border-border/80 px-3 py-2 text-xs text-muted-foreground space-y-0.5">
                    <p className="font-medium text-foreground">
                      Serão geradas {installmentPreview.count} parcelas de ~
                      {formatBRL(installmentPreview.perInstallment)}
                    </p>
                    <p>
                      Vencimentos de {installmentPreview.startFormatted} até{' '}
                      {installmentPreview.endFormatted} · Total:{' '}
                      <span className="font-medium text-foreground">
                        {formatBRL(installmentPreview.totalAmount)}
                      </span>
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {isOpenInstallment && (
          <div className="space-y-2 border border-border rounded-lg p-3.5 bg-muted/20">
            <p className="text-xs font-medium text-foreground">
              Este título faz parte de um parcelamento ({title?.installment_number}/
              {title?.total_installments}). Aplicar alterações em:
            </p>
            <div className="flex flex-col sm:flex-row gap-3 text-sm">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="edit-scope"
                  checked={editScope === 'single'}
                  onChange={() => setEditScope('single')}
                />
                <span>Apenas esta parcela</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="edit-scope"
                  checked={editScope === 'open_in_group'}
                  onChange={() => setEditScope('open_in_group')}
                />
                <span>Todas as parcelas em aberto desta série</span>
              </label>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <Label>Observações</Label>
          <textarea
            className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background resize-none focus:outline-none focus:ring-2 focus:ring-ring"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Detalhes adicionais, linha digitável, dados de cobrança..."
          />
        </div>

        {/* Attachments section */}
        {isEditing && title ? (
          <FinancialTitleAttachments
            titleId={title.id}
            onPreviewChange={onPreviewChange}
            activePreviewId={activePreviewId}
          />
        ) : (
          <PendingTitleAttachments
            files={pendingFiles}
            onAddFiles={(incoming) => setPendingFiles((prev) => [...prev, ...Array.from(incoming)])}
            onRemoveFile={(idx) => setPendingFiles((prev) => prev.filter((_, i) => i !== idx))}
            hint={
              isInstallment
                ? 'Os anexos enviados na criação serão vinculados à 1ª parcela (você pode anexar outros arquivos em cada parcela depois).'
                : undefined
            }
          />
        )}
      </div>

      <DialogFooter className="shrink-0 border-t pt-4 mt-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>
          Cancelar
        </Button>
        <Button
          type="submit"
          disabled={loading}
          className={cn(
            isPayable
              ? 'bg-rose-600 hover:bg-rose-700 text-white'
              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
          )}
        >
          {loading
            ? 'Salvando...'
            : isEditing
              ? 'Salvar alterações'
              : isInstallment
                ? `Gerar ${Math.min(120, Math.max(2, parseInt(totalInstallments, 10) || 2))} parcelas`
                : isPayable
                  ? 'Salvar Conta a Pagar'
                  : 'Salvar Conta a Receber'}
        </Button>
      </DialogFooter>
    </form>
  )
}
