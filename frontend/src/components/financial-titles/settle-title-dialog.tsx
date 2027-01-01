import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Link2, PlusCircle, Search } from 'lucide-react'
import { financialTitles as titlesApi } from '@/lib/api'
import { getAccountName } from '@/lib/account-utils'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { DatePickerInput } from '@/components/ui/date-picker-input'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { PendingTitleAttachments } from '@/components/financial-titles/financial-title-attachments'
import type { Account, FinancialTitle, FinancialTitleSettlePayload } from '@/types'

function formatBRL(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value)
}

function formatDateBR(iso: string) {
  if (!iso) return ''
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

interface SettleTitleDialogProps {
  open: boolean
  onClose: () => void
  title: FinancialTitle | null
  accounts: Account[]
  loading: boolean
  error: string | null
  onConfirm: (titleId: string, payload: FinancialTitleSettlePayload, receiptFiles?: File[]) => void
}

export function SettleTitleDialog({
  open,
  onClose,
  title,
  accounts,
  loading,
  error,
  onConfirm,
}: SettleTitleDialogProps) {
  if (!title) return null

  const isPayable = title.type === 'payable'

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-xl max-w-xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>
            {isPayable ? 'Confirmar Pagamento (Baixa)' : 'Confirmar Recebimento (Baixa)'}
          </DialogTitle>
        </DialogHeader>
        <SettleTitleForm
          key={title.id}
          title={title}
          accounts={accounts}
          loading={loading}
          error={error}
          onCancel={onClose}
          onConfirm={onConfirm}
        />
      </DialogContent>
    </Dialog>
  )
}

function SettleTitleForm({
  title,
  accounts,
  loading,
  error,
  onCancel,
  onConfirm,
}: {
  title: FinancialTitle
  accounts: Account[]
  loading: boolean
  error: string | null
  onCancel: () => void
  onConfirm: (titleId: string, payload: FinancialTitleSettlePayload, receiptFiles?: File[]) => void
}) {
  const isPayable = title.type === 'payable'
  const todayIso = new Date().toISOString().split('T')[0]

  const [mode, setMode] = useState<'create_transaction' | 'link_transaction'>('create_transaction')
  const [accountId, setAccountId] = useState(title.account_id || accounts[0]?.id || '')
  const [paidAt, setPaidAt] = useState(todayIso)
  const [paidAmount, setPaidAmount] = useState(String(title.amount))
  const [receiptFiles, setReceiptFiles] = useState<File[]>([])

  // Link mode state
  const [candidateSearch, setCandidateSearch] = useState('')
  const [candidateAccountId, setCandidateAccountId] = useState('')
  const [selectedTxId, setSelectedTxId] = useState<string | null>(null)
  const [syncMetadata, setSyncMetadata] = useState(true)

  const { data: candidates, isLoading: loadingCandidates } = useQuery({
    queryKey: ['financial-titles', 'match-candidates', title.id, candidateSearch, candidateAccountId],
    queryFn: () =>
      titlesApi.matchCandidates(title.id, {
        q: candidateSearch.trim() || undefined,
        account_id: candidateAccountId || undefined,
      }),
    enabled: mode === 'link_transaction',
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (mode === 'link_transaction') {
      if (!selectedTxId) return
      onConfirm(
        title.id,
        {
          mode: 'link_transaction',
          transaction_id: selectedTxId,
          sync_metadata: syncMetadata,
        },
        receiptFiles.length > 0 ? receiptFiles : undefined
      )
      return
    }

    const numAmount = parseFloat(String(paidAmount).replace(',', '.'))
    if (!accountId || !numAmount || numAmount <= 0) return

    onConfirm(
      title.id,
      {
        mode: 'create_transaction',
        account_id: accountId,
        paid_at: paidAt || todayIso,
        paid_amount: numAmount,
      },
      receiptFiles.length > 0 ? receiptFiles : undefined
    )
  }

  const selectClass =
    'w-full border border-border rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus-visible:ring-ring/30 focus-visible:ring-[2px]'

  const canSubmit =
    mode === 'create_transaction'
      ? !!accountId && parseFloat(String(paidAmount).replace(',', '.')) > 0
      : !!selectedTxId

  return (
    <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1 space-y-4">
      {/* Title summary banner */}
      <div className="rounded-lg border border-border bg-muted/30 p-3.5 flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-sm text-foreground break-words">
              {title.description}
            </span>
            {title.total_installments && title.total_installments > 1 && (
              <Badge variant="secondary" className="text-[11px] font-mono">
                {title.installment_number}/{title.total_installments}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {title.payee_name ? `${title.payee_name} · ` : ''}
            Vencimento: {formatDateBR(title.due_date)}
          </p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Previsto</p>
          <p
            className={cn(
              'text-base font-semibold tabular-nums',
              isPayable ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
            )}
          >
            {formatBRL(Number(title.amount))}
          </p>
        </div>
      </div>

      {/* Mode switcher */}
      <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-muted/60 border border-border/60">
        <button
          type="button"
          onClick={() => setMode('create_transaction')}
          className={cn(
            'flex items-center justify-center gap-2 rounded-md px-3 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer',
            mode === 'create_transaction'
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <PlusCircle className="size-4 shrink-0" />
          <span>Criar lançamento</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('link_transaction')}
          className={cn(
            'flex items-center justify-center gap-2 rounded-md px-3 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer',
            mode === 'link_transaction'
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <Link2 className="size-4 shrink-0" />
          <span>Vincular do extrato</span>
        </button>
      </div>

      {error && (
        <div className="p-3 text-sm text-destructive bg-destructive/10 rounded-md">{error}</div>
      )}

      <div className="overflow-y-auto flex-1 min-h-0 space-y-4 pr-1">
        {mode === 'create_transaction' ? (
          <>
            <div className="space-y-2">
              <Label>Conta Bancária *</Label>
              <select
                className={selectClass}
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                required
              >
                <option value="" disabled>
                  Selecione a conta
                </option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {getAccountName(acc)}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>{isPayable ? 'Data do Pagamento *' : 'Data do Recebimento *'}</Label>
                <DatePickerInput
                  value={paidAt}
                  onChange={setPaidAt}
                  className="w-full justify-start"
                />
              </div>
              <div className="space-y-2">
                <Label>{isPayable ? 'Valor Pago (R$) *' : 'Valor Recebido (R$) *'}</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                  required
                />
              </div>
            </div>

            <p className="text-xs text-muted-foreground bg-muted/30 border border-border/60 rounded-md px-3 py-2">
              Ao confirmar, um lançamento de {isPayable ? 'saída' : 'entrada'} será criado automaticamente na conta selecionada, mantendo o saldo bancário e a DRE atualizados.
            </p>
          </>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Escolha um lançamento já importado ou registrado no extrato bancário para dar baixa neste título sem duplicar movimentações.
            </p>

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="size-4 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                <Input
                  value={candidateSearch}
                  onChange={(e) => setCandidateSearch(e.target.value)}
                  placeholder="Buscar por descrição, fornecedor ou valor..."
                  className="pl-8"
                />
              </div>
              <select
                className={cn(selectClass, 'sm:w-48')}
                value={candidateAccountId}
                onChange={(e) => setCandidateAccountId(e.target.value)}
              >
                <option value="">Todas as contas</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {getAccountName(acc)}
                  </option>
                ))}
              </select>
            </div>

            <div className="border border-border rounded-lg divide-y divide-border max-h-60 overflow-y-auto">
              {loadingCandidates ? (
                <div className="p-6 text-center text-sm text-muted-foreground">
                  Buscando lançamentos compatíveis...
                </div>
              ) : !candidates || candidates.length === 0 ? (
                <div className="p-6 text-center text-sm text-muted-foreground">
                  Nenhum lançamento de {isPayable ? 'saída' : 'entrada'} disponível encontrado próximo a este vencimento.
                </div>
              ) : (
                candidates.map((cand) => {
                  const selected = selectedTxId === cand.id
                  return (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() => setSelectedTxId(cand.id)}
                      className={cn(
                        'w-full text-left px-3 py-2.5 flex items-start gap-2.5 transition-colors cursor-pointer hover:bg-muted/50',
                        selected && 'bg-primary/5'
                      )}
                    >
                      <div
                        className={cn(
                          'mt-0.5 size-4 rounded-full border flex items-center justify-center shrink-0',
                          selected
                            ? 'bg-primary border-primary text-primary-foreground'
                            : 'border-muted-foreground/40'
                        )}
                      >
                        {selected && <Check className="size-3" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-medium text-foreground break-words">
                            {cand.description}
                          </span>
                          {cand.is_exact_amount && (
                            <Badge
                              variant="secondary"
                              className="text-[10px] bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300"
                            >
                              Valor exato
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {formatDateBR(cand.date)}
                          {cand.account_name ? ` · ${cand.account_name}` : ''}
                          {cand.payee_name ? ` · ${cand.payee_name}` : ''}
                        </p>
                      </div>
                      <span
                        className={cn(
                          'text-sm font-semibold tabular-nums shrink-0',
                          isPayable ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                        )}
                      >
                        {formatBRL(Number(cand.amount))}
                      </span>
                    </button>
                  )
                })
              )}
            </div>

            <label className="flex items-center gap-2 cursor-pointer text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={syncMetadata}
                onChange={(e) => setSyncMetadata(e.target.checked)}
                className="rounded border-border"
              />
              <span>
                Preencher categoria, centro de custo e {isPayable ? 'fornecedor' : 'cliente'} no lançamento se estiverem vazios
              </span>
            </label>
          </div>
        )}

        <div className="pt-1 border-t border-border/60">
          <PendingTitleAttachments
            files={receiptFiles}
            onAddFiles={(incoming) => setReceiptFiles((prev) => [...prev, ...Array.from(incoming)])}
            onRemoveFile={(idx) => setReceiptFiles((prev) => prev.filter((_, i) => i !== idx))}
            hint="Opcional: anexe o comprovante de pagamento/recebimento agora."
          />
        </div>
      </div>

      <DialogFooter className="shrink-0 border-t pt-4">
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>
          Cancelar
        </Button>
        <Button
          type="submit"
          disabled={loading || !canSubmit}
          className="bg-emerald-600 hover:bg-emerald-700 text-white"
        >
          {loading
            ? 'Processando...'
            : mode === 'link_transaction'
              ? 'Vincular e baixar'
              : isPayable
                ? 'Confirmar pagamento'
                : 'Confirmar recebimento'}
        </Button>
      </DialogFooter>
    </form>
  )
}
