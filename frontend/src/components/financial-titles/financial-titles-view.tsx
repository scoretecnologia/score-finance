import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  addDays,
  addMonths,
  endOfMonth,
  format,
  startOfMonth,
  subMonths,
} from 'date-fns'
import { ptBR } from 'date-fns/locale'
import {
  AlertCircle,
  ArrowDownUp,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Filter,
  Link2,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

import {
  accounts as accountsApi,
  costCenters as costCentersApi,
  financialTitles as titlesApi,
  payees as payeesApi,
} from '@/lib/api'
import { getAccountName } from '@/lib/account-utils'
import { invalidateFinancialQueries } from '@/lib/invalidate-queries'
import { useCompany } from '@/contexts/company-context'
import { usePrivacyMode } from '@/hooks/use-privacy-mode'
import { cn } from '@/lib/utils'
import { PageHeader } from '@/components/page-header'
import { ChartAccountSelect } from '@/components/chart-account-select'
import { extractApiError } from '@/components/transaction-dialog'
import { FinancialTitleDialog } from '@/components/financial-titles/financial-title-dialog'
import { SettleTitleDialog } from '@/components/financial-titles/settle-title-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type {
  ComputedTitleStatus,
  FinancialTitle,
  FinancialTitleCreatePayload,
  FinancialTitleSettlePayload,
  FinancialTitleType,
  FinancialTitleUpdatePayload,
} from '@/types'

type PeriodMode = 'month' | 'next30' | 'all_open' | 'all'
type StatusFilter = 'all' | 'open' | 'overdue' | 'due_today' | 'upcoming' | 'paid'
type SortField = 'due_date' | 'amount' | 'description' | 'status'

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  pix: 'PIX',
  boleto: 'Boleto',
  transfer: 'Transferência',
  credit_card: 'Cartão Crédito',
  debit_card: 'Cartão Débito',
  cash: 'Dinheiro',
  other: 'Outro',
}

function formatBRL(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value)
}

function formatDateBR(iso: string | null | undefined) {
  if (!iso) return '—'
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

function toISODate(d: Date) {
  return format(d, 'yyyy-MM-dd')
}

function getDueHint(title: FinancialTitle, isPayable: boolean): { text: string; className: string } {
  if (title.computed_status === 'paid') {
    return {
      text: `${isPayable ? 'Pago' : 'Recebido'} em ${formatDateBR(title.paid_at)}`,
      className: 'text-emerald-600 dark:text-emerald-400',
    }
  }
  if (title.computed_status === 'overdue') {
    const days = Math.abs(title.days_delta)
    return {
      text: days === 1 ? '1 dia em atraso' : `${days} dias em atraso`,
      className: 'text-rose-600 dark:text-rose-400 font-medium',
    }
  }
  if (title.computed_status === 'due_today') {
    return {
      text: 'Vence hoje',
      className: 'text-amber-600 dark:text-amber-400 font-medium',
    }
  }
  if (title.days_delta === 1) {
    return { text: 'Vence amanhã', className: 'text-blue-600 dark:text-blue-400' }
  }
  if (title.days_delta <= 7) {
    return { text: `Em ${title.days_delta} dias`, className: 'text-blue-600 dark:text-blue-400' }
  }
  return { text: `Em ${title.days_delta} dias`, className: 'text-muted-foreground' }
}

function StatusBadge({ status, isPayable }: { status: ComputedTitleStatus; isPayable: boolean }) {
  if (status === 'overdue') {
    return (
      <Badge className="bg-rose-100 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/70 dark:text-rose-300 border-rose-200 dark:border-rose-800">
        Atrasado
      </Badge>
    )
  }
  if (status === 'due_today') {
    return (
      <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/70 dark:text-amber-300 border-amber-200 dark:border-amber-800">
        Vence hoje
      </Badge>
    )
  }
  if (status === 'upcoming') {
    return (
      <Badge className="bg-sky-100 text-sky-700 hover:bg-sky-100 dark:bg-sky-950/70 dark:text-sky-300 border-sky-200 dark:border-sky-800">
        A vencer
      </Badge>
    )
  }
  if (status === 'paid') {
    return (
      <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800">
        {isPayable ? 'Pago' : 'Recebido'}
      </Badge>
    )
  }
  return <Badge variant="secondary">Cancelado</Badge>
}

export function FinancialTitlesView({ type }: { type: FinancialTitleType }) {
  const isPayable = type === 'payable'
  const queryClient = useQueryClient()
  const { currentCompany } = useCompany()
  const { mask } = usePrivacyMode()
  const [searchParams, setSearchParams] = useSearchParams()

  const canManage = ['owner', 'admin', 'member'].includes(currentCompany?.role || '')
  const todayIso = toISODate(new Date())

  // Period & Filters
  const [periodMode, setPeriodMode] = useState<PeriodMode>('month')
  const [monthCursor, setMonthCursor] = useState<Date>(() => startOfMonth(new Date()))
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [searchInput, setSearchInput] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [showFilters, setShowFilters] = useState(false)
  const [payeeFilter, setPayeeFilter] = useState('')
  const [chartAccountFilter, setChartAccountFilter] = useState('')
  const [costCenterFilter, setCostCenterFilter] = useState('')
  const [accountFilter, setAccountFilter] = useState('')
  const [sortBy, setSortBy] = useState<SortField>('due_date')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [page, setPage] = useState(1)
  const limit = 50

  // Modals
  const [formOpen, setFormOpen] = useState(
    () => searchParams.get('new') === '1' && canManage
  )
  const [editingTitle, setEditingTitle] = useState<FinancialTitle | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const [settlingTitle, setSettlingTitle] = useState<FinancialTitle | null>(null)
  const [settleError, setSettleError] = useState<string | null>(null)

  const [reopeningTitle, setReopeningTitle] = useState<FinancialTitle | null>(null)
  const [deletingTitle, setDeletingTitle] = useState<FinancialTitle | null>(null)
  const [deleteScope, setDeleteScope] = useState<'single' | 'open_in_group'>('single')

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim())
      setPage(1)
    }, 250)
    return () => clearTimeout(timer)
  }, [searchInput])

  // Clear ?new=1 param after initial open
  useEffect(() => {
    if (searchParams.get('new') === '1') {
      const next = new URLSearchParams(searchParams)
      next.delete('new')
      setSearchParams(next, { replace: true })
    }
  }, [searchParams, setSearchParams])

  // Compute date range from period mode
  const dateRange = useMemo(() => {
    const now = new Date()
    if (periodMode === 'month') {
      return {
        from: toISODate(startOfMonth(monthCursor)),
        to: toISODate(endOfMonth(monthCursor)),
      }
    }
    if (periodMode === 'next30') {
      return {
        from: toISODate(now),
        to: toISODate(addDays(now, 30)),
      }
    }
    return { from: undefined, to: undefined }
  }, [periodMode, monthCursor])

  const effectiveStatus =
    periodMode === 'all_open' && statusFilter === 'all' ? 'open' : statusFilter

  const { data: accountsList } = useQuery({
    queryKey: ['accounts', currentCompany?.id],
    queryFn: () => accountsApi.list(),
    enabled: !!currentCompany,
  })
  const { data: payeesList } = useQuery({
    queryKey: ['payees'],
    queryFn: payeesApi.list,
    enabled: !!currentCompany,
  })
  const { data: costCentersList } = useQuery({
    queryKey: ['cost-centers'],
    queryFn: () => costCentersApi.list(),
    enabled: !!currentCompany,
  })

  const { data, isLoading, isFetching } = useQuery({
    queryKey: [
      'financial-titles',
      currentCompany?.id,
      type,
      periodMode,
      dateRange.from,
      dateRange.to,
      effectiveStatus,
      debouncedSearch,
      payeeFilter,
      chartAccountFilter,
      costCenterFilter,
      accountFilter,
      sortBy,
      sortDir,
      page,
    ],
    queryFn: () =>
      titlesApi.list({
        type,
        status: effectiveStatus === 'all' ? undefined : effectiveStatus,
        from: dateRange.from,
        to: dateRange.to,
        payee_id: payeeFilter || undefined,
        chart_account_id: chartAccountFilter || undefined,
        cost_center_id: costCenterFilter || undefined,
        account_id: accountFilter || undefined,
        q: debouncedSearch || undefined,
        sort_by: sortBy,
        sort_dir: sortDir,
        reference_date: todayIso,
        page,
        limit,
      }),
    enabled: !!currentCompany,
  })

  const createMutation = useMutation({
    mutationFn: async ({
      payload,
      pendingFiles,
    }: {
      payload: FinancialTitleCreatePayload
      pendingFiles?: File[]
    }) => {
      const created = await titlesApi.create(payload)
      if (pendingFiles && pendingFiles.length > 0 && created[0]) {
        let failed = 0
        for (const file of pendingFiles) {
          try {
            await titlesApi.attachments.upload(created[0].id, file)
          } catch {
            failed++
          }
        }
        if (failed > 0) {
          toast.warning(`Título salvo, mas ${failed} anexo(s) não puderam ser enviados.`)
        }
      }
      return created
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['financial-titles'] })
      setFormOpen(false)
      setFormError(null)
      toast.success(
        created.length > 1
          ? `${created.length} parcelas criadas com sucesso.`
          : isPayable
            ? 'Conta a pagar criada com sucesso.'
            : 'Conta a receber criada com sucesso.'
      )
    },
    onError: (err) => setFormError(extractApiError(err)),
  })

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      payload,
      scope,
    }: {
      id: string
      payload: FinancialTitleUpdatePayload
      scope: 'single' | 'open_in_group'
    }) => titlesApi.update(id, payload, scope),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['financial-titles'] })
      setFormOpen(false)
      setEditingTitle(null)
      setFormError(null)
      toast.success('Título atualizado com sucesso.')
    },
    onError: (err) => setFormError(extractApiError(err)),
  })

  const settleMutation = useMutation({
    mutationFn: async ({
      id,
      payload,
      receiptFiles,
    }: {
      id: string
      payload: FinancialTitleSettlePayload
      receiptFiles?: File[]
    }) => {
      const settled = await titlesApi.settle(id, payload)
      if (receiptFiles && receiptFiles.length > 0) {
        let failed = 0
        for (const file of receiptFiles) {
          try {
            await titlesApi.attachments.upload(settled.id, file)
          } catch {
            failed++
          }
        }
        if (failed > 0) {
          toast.warning(`Baixa concluída, mas ${failed} comprovante(s) não puderam ser enviados.`)
        }
      }
      return settled
    },
    onSuccess: () => {
      invalidateFinancialQueries(queryClient)
      setSettlingTitle(null)
      setSettleError(null)
      toast.success(
        isPayable ? 'Pagamento registrado com sucesso.' : 'Recebimento registrado com sucesso.'
      )
    },
    onError: (err) => setSettleError(extractApiError(err)),
  })

  const reopenMutation = useMutation({
    mutationFn: (id: string) => titlesApi.reopen(id, true),
    onSuccess: () => {
      invalidateFinancialQueries(queryClient)
      setReopeningTitle(null)
      toast.success('Baixa estornada. O título voltou para em aberto.')
    },
    onError: (err) => toast.error(extractApiError(err)),
  })

  const deleteMutation = useMutation({
    mutationFn: ({ id, scope }: { id: string; scope: 'single' | 'open_in_group' }) =>
      titlesApi.delete(id, scope),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['financial-titles'] })
      setDeletingTitle(null)
      toast.success(
        res.deleted > 1 ? `${res.deleted} parcelas excluídas.` : 'Título excluído com sucesso.'
      )
    },
    onError: (err) => toast.error(extractApiError(err)),
  })

  const items = data?.items ?? []
  const total = data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / limit))
  const summary = data?.summary ?? {
    overdue_amount: 0,
    overdue_count: 0,
    due_today_amount: 0,
    due_today_count: 0,
    upcoming_amount: 0,
    upcoming_count: 0,
    open_amount: 0,
    open_count: 0,
    paid_amount: 0,
    paid_count: 0,
  }

  const activeFilterCount = [
    payeeFilter,
    chartAccountFilter,
    costCenterFilter,
    accountFilter,
  ].filter(Boolean).length

  const toggleSort = (field: SortField) => {
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortBy(field)
      setSortDir('asc')
    }
    setPage(1)
  }

  const handleCardClick = (target: StatusFilter) => {
    setStatusFilter((prev) => (prev === target ? 'all' : target))
    if (periodMode === 'all_open' && target === 'paid') {
      setPeriodMode('all')
    }
    setPage(1)
  }

  const clearAllFilters = () => {
    setSearchInput('')
    setDebouncedSearch('')
    setStatusFilter('all')
    setPayeeFilter('')
    setChartAccountFilter('')
    setCostCenterFilter('')
    setAccountFilter('')
    setPage(1)
  }

  const monthLabel = format(monthCursor, "MMMM 'de' yyyy", { locale: ptBR })
  const capitalizedMonthLabel = monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1)

  const selectClass =
    'w-full border border-border rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus-visible:ring-ring/30 focus-visible:ring-[2px]'

  return (
    <div className="space-y-6">
      <PageHeader
        section="Financeiro"
        title={isPayable ? 'Contas a Pagar' : 'Contas a Receber'}
        action={
          canManage ? (
            <Button
              onClick={() => {
                setEditingTitle(null)
                setFormError(null)
                setFormOpen(true)
              }}
              className={cn(
                isPayable
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              )}
            >
              <Plus className="size-4 mr-1.5" />
              {isPayable ? 'Nova Conta a Pagar' : 'Nova Conta a Receber'}
            </Button>
          ) : undefined
        }
      />

      {/* Period selector bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 bg-muted/50 p-1 rounded-lg border border-border/60">
          {(
            [
              { id: 'month', label: 'Por mês' },
              { id: 'next30', label: 'Próximos 30 dias' },
              { id: 'all_open', label: 'Todos em aberto' },
              { id: 'all', label: 'Todo período' },
            ] as { id: PeriodMode; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setPeriodMode(opt.id)
                if (opt.id === 'all_open' && statusFilter === 'paid') {
                  setStatusFilter('all')
                }
                setPage(1)
              }}
              className={cn(
                'px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors cursor-pointer',
                periodMode === opt.id
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {periodMode === 'month' && (
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8"
              onClick={() => {
                setMonthCursor((d) => subMonths(d, 1))
                setPage(1)
              }}
              aria-label="Mês anterior"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <div className="min-w-[165px] text-center text-sm font-medium px-2">
              {capitalizedMonthLabel}
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8"
              onClick={() => {
                setMonthCursor((d) => addMonths(d, 1))
                setPage(1)
              }}
              aria-label="Próximo mês"
            >
              <ChevronRight className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-xs ml-1"
              onClick={() => {
                setMonthCursor(startOfMonth(new Date()))
                setPage(1)
              }}
            >
              Mês atual
            </Button>
          </div>
        )}
      </div>

      {/* 4 Omie-style clickable KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => handleCardClick('overdue')}
          className={cn(
            'text-left rounded-xl border bg-card p-4 transition-all cursor-pointer hover:shadow-sm',
            statusFilter === 'overdue'
              ? 'border-rose-500 ring-2 ring-rose-500/20'
              : 'border-border hover:border-rose-300 dark:hover:border-rose-800'
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Atrasadas</span>
            <AlertCircle className="size-4 text-rose-500" />
          </div>
          <p className="text-xl font-bold tabular-nums text-rose-600 dark:text-rose-400 mt-1.5">
            {mask(formatBRL(Number(summary.overdue_amount)))}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {summary.overdue_count} {summary.overdue_count === 1 ? 'título' : 'títulos'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleCardClick('due_today')}
          className={cn(
            'text-left rounded-xl border bg-card p-4 transition-all cursor-pointer hover:shadow-sm',
            statusFilter === 'due_today'
              ? 'border-amber-500 ring-2 ring-amber-500/20'
              : 'border-border hover:border-amber-300 dark:hover:border-amber-800'
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Vencem hoje</span>
            <Clock className="size-4 text-amber-500" />
          </div>
          <p className="text-xl font-bold tabular-nums text-amber-600 dark:text-amber-400 mt-1.5">
            {mask(formatBRL(Number(summary.due_today_amount)))}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {summary.due_today_count} {summary.due_today_count === 1 ? 'título' : 'títulos'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleCardClick('upcoming')}
          className={cn(
            'text-left rounded-xl border bg-card p-4 transition-all cursor-pointer hover:shadow-sm',
            statusFilter === 'upcoming'
              ? 'border-sky-500 ring-2 ring-sky-500/20'
              : 'border-border hover:border-sky-300 dark:hover:border-sky-800'
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">A vencer</span>
            <CalendarClock className="size-4 text-sky-500" />
          </div>
          <p className="text-xl font-bold tabular-nums text-foreground mt-1.5">
            {mask(formatBRL(Number(summary.upcoming_amount)))}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {summary.upcoming_count} {summary.upcoming_count === 1 ? 'título' : 'títulos'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleCardClick('paid')}
          className={cn(
            'text-left rounded-xl border bg-card p-4 transition-all cursor-pointer hover:shadow-sm',
            statusFilter === 'paid'
              ? 'border-emerald-500 ring-2 ring-emerald-500/20'
              : 'border-border hover:border-emerald-300 dark:hover:border-emerald-800'
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              {isPayable ? 'Pagas' : 'Recebidas'}
            </span>
            <CheckCircle2 className="size-4 text-emerald-500" />
          </div>
          <p className="text-xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400 mt-1.5">
            {mask(formatBRL(Number(summary.paid_amount)))}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {summary.paid_count} {summary.paid_count === 1 ? 'título' : 'títulos'}
          </p>
        </button>
      </div>

      {/* Search + Status pills + Advanced filters */}
      <div className="space-y-3">
        <div className="flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={`Buscar descrição, nº doc, ${isPayable ? 'fornecedor' : 'cliente'} ou valor...`}
              className="pl-9 pr-8"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: 'Todas' },
                  { id: 'open', label: 'Em aberto' },
                  { id: 'overdue', label: 'Atrasadas' },
                  { id: 'due_today', label: 'Hoje' },
                  { id: 'upcoming', label: 'A vencer' },
                  { id: 'paid', label: isPayable ? 'Pagas' : 'Recebidas' },
                ] as { id: StatusFilter; label: string }[]
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => {
                    setStatusFilter(pill.id)
                    if (periodMode === 'all_open' && pill.id === 'paid') {
                      setPeriodMode('all')
                    }
                    setPage(1)
                  }}
                  className={cn(
                    'px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer',
                    statusFilter === pill.id
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-background text-muted-foreground border-border hover:text-foreground hover:bg-muted/50'
                  )}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowFilters((v) => !v)}
              className={cn(activeFilterCount > 0 && 'border-primary text-primary')}
            >
              <Filter className="size-3.5 mr-1.5" />
              Filtros
              {activeFilterCount > 0 && (
                <span className="ml-1.5 rounded-full bg-primary text-primary-foreground text-[10px] px-1.5 py-0.2">
                  {activeFilterCount}
                </span>
              )}
            </Button>

            {(activeFilterCount > 0 || statusFilter !== 'all' || searchInput) && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearAllFilters}
                className="text-xs text-muted-foreground"
              >
                Limpar
              </Button>
            )}
          </div>
        </div>

        {showFilters && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3.5 rounded-xl border border-border bg-card">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">
                {isPayable ? 'Fornecedor' : 'Cliente'}
              </label>
              <select
                className={selectClass}
                value={payeeFilter}
                onChange={(e) => {
                  setPayeeFilter(e.target.value)
                  setPage(1)
                }}
              >
                <option value="">Todos</option>
                {(payeesList ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Categoria</label>
              <ChartAccountSelect
                value={chartAccountFilter}
                onChange={(e) => {
                  setChartAccountFilter(e.target.value)
                  setPage(1)
                }}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Centro de Custo</label>
              <select
                className={selectClass}
                value={costCenterFilter}
                onChange={(e) => {
                  setCostCenterFilter(e.target.value)
                  setPage(1)
                }}
              >
                <option value="">Todos</option>
                {(costCentersList ?? []).map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Conta Bancária</label>
              <select
                className={selectClass}
                value={accountFilter}
                onChange={(e) => {
                  setAccountFilter(e.target.value)
                  setPage(1)
                }}
              >
                <option value="">Todas</option>
                {(accountsList ?? []).map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {getAccountName(acc)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Main Table */}
      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/30 hover:bg-muted/30">
                <TableHead className="w-[140px]">
                  <button
                    type="button"
                    onClick={() => toggleSort('due_date')}
                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                  >
                    Vencimento
                    <ArrowDownUp className="size-3 opacity-60" />
                  </button>
                </TableHead>
                <TableHead>
                  <button
                    type="button"
                    onClick={() => toggleSort('description')}
                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                  >
                    Descrição
                    <ArrowDownUp className="size-3 opacity-60" />
                  </button>
                </TableHead>
                <TableHead className="hidden md:table-cell">
                  {isPayable ? 'Fornecedor' : 'Cliente'}
                </TableHead>
                <TableHead className="hidden lg:table-cell">Categoria</TableHead>
                <TableHead className="w-[125px]">
                  <button
                    type="button"
                    onClick={() => toggleSort('status')}
                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                  >
                    Status
                    <ArrowDownUp className="size-3 opacity-60" />
                  </button>
                </TableHead>
                <TableHead className="text-right w-[135px]">
                  <button
                    type="button"
                    onClick={() => toggleSort('amount')}
                    className="inline-flex items-center gap-1 ml-auto hover:text-foreground cursor-pointer"
                  >
                    Valor
                    <ArrowDownUp className="size-3 opacity-60" />
                  </button>
                </TableHead>
                {canManage && <TableHead className="text-right w-[165px]">Ações</TableHead>}
              </TableRow>
            </TableHeader>

            <TableBody>
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={canManage ? 7 : 6}>
                      <Skeleton className="h-10 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={canManage ? 7 : 6} className="py-14 text-center">
                    <div className="space-y-2 max-w-sm mx-auto">
                      <p className="text-sm font-medium text-foreground">
                        Nenhum título encontrado neste filtro
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {isPayable
                          ? 'Cadastre suas contas a pagar para acompanhar vencimentos, evitar atrasos e dar baixa direto no caixa.'
                          : 'Cadastre suas contas a receber para controlar cobranças, parcelas e entradas previstas.'}
                      </p>
                      {canManage && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="mt-2"
                          onClick={() => {
                            setEditingTitle(null)
                            setFormError(null)
                            setFormOpen(true)
                          }}
                        >
                          <Plus className="size-3.5 mr-1" />
                          {isPayable ? 'Adicionar conta a pagar' : 'Adicionar conta a receber'}
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                items.map((title) => {
                  const dueHint = getDueHint(title, isPayable)
                  const isPaid = title.status === 'paid'
                  const showPaidDiff =
                    isPaid &&
                    title.paid_amount != null &&
                    Math.abs(Number(title.paid_amount) - Number(title.amount)) >= 0.01

                  return (
                    <TableRow
                      key={title.id}
                      className={cn(
                        isFetching && 'opacity-70',
                        title.computed_status === 'overdue' && 'bg-rose-50/40 dark:bg-rose-950/15'
                      )}
                    >
                      <TableCell className="align-top py-3">
                        <div className="font-medium tabular-nums text-sm">
                          {formatDateBR(title.due_date)}
                        </div>
                        <div className={cn('text-[11px] mt-0.5', dueHint.className)}>
                          {dueHint.text}
                        </div>
                      </TableCell>

                      <TableCell className="align-top py-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-medium text-sm text-foreground">
                            {title.description}
                          </span>
                          {title.total_installments && title.total_installments > 1 && (
                            <Badge variant="secondary" className="text-[10px] font-mono px-1.5 py-0">
                              {title.installment_number}/{title.total_installments}
                            </Badge>
                          )}
                          {title.attachment_count > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setFormError(null)
                                setEditingTitle(title)
                                setFormOpen(true)
                              }}
                              className="inline-flex items-center gap-0.5 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                              title={`${title.attachment_count} anexo(s) — clique para visualizar`}
                            >
                              <Paperclip className="size-2.5" />
                              <span>{title.attachment_count}</span>
                            </button>
                          )}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap text-xs text-muted-foreground mt-0.5">
                          {title.document_number && <span>Doc: {title.document_number}</span>}
                          {title.payment_method && (
                            <span>
                              {PAYMENT_METHOD_LABELS[title.payment_method] ?? title.payment_method}
                            </span>
                          )}
                          {title.account_name && <span>· {title.account_name}</span>}
                          {isPaid && title.transaction_id && !title.transaction_created_by_settlement && (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                              <Link2 className="size-3" />
                              Conciliado
                            </span>
                          )}
                        </div>
                        {/* Mobile payee/category */}
                        <div className="md:hidden text-xs text-muted-foreground mt-1">
                          {title.payee_name && <span>{title.payee_name}</span>}
                          {title.payee_name && title.chart_account_name && <span> · </span>}
                          {title.chart_account_name && <span>{title.chart_account_name}</span>}
                        </div>
                      </TableCell>

                      <TableCell className="hidden md:table-cell align-top py-3 text-sm text-muted-foreground">
                        {title.payee_name || '—'}
                      </TableCell>

                      <TableCell className="hidden lg:table-cell align-top py-3">
                        {title.chart_account_name ? (
                          <div className="text-xs leading-snug max-w-[220px]">
                            {title.chart_account_code && (
                              <span className="font-mono text-muted-foreground mr-1">
                                {title.chart_account_code}
                              </span>
                            )}
                            <span className="text-foreground">{title.chart_account_name}</span>
                            {title.cost_center_name && (
                              <div className="text-[11px] text-muted-foreground mt-0.5">
                                {title.cost_center_name}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">Sem categoria</span>
                        )}
                      </TableCell>

                      <TableCell className="align-top py-3">
                        <StatusBadge status={title.computed_status} isPayable={isPayable} />
                      </TableCell>

                      <TableCell className="align-top py-3 text-right">
                        <div
                          className={cn(
                            'font-semibold tabular-nums text-sm',
                            isPaid
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : isPayable
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-foreground'
                          )}
                        >
                          {mask(formatBRL(Number(isPaid && title.paid_amount != null ? title.paid_amount : title.amount)))}
                        </div>
                        {showPaidDiff && (
                          <div className="text-[11px] text-muted-foreground tabular-nums">
                            Previsto: {mask(formatBRL(Number(title.amount)))}
                          </div>
                        )}
                      </TableCell>

                      {canManage && (
                        <TableCell className="align-top py-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            {!isPaid ? (
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 px-2.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                                onClick={() => {
                                  setSettleError(null)
                                  setSettlingTitle(title)
                                }}
                              >
                                {isPayable ? 'Pagar' : 'Receber'}
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 px-2 text-xs"
                                onClick={() => setReopeningTitle(title)}
                                title="Estornar baixa"
                              >
                                <RotateCcw className="size-3 mr-1" />
                                Estornar
                              </Button>
                            )}

                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="size-7 text-muted-foreground hover:text-foreground"
                              onClick={() => {
                                setFormError(null)
                                setEditingTitle(title)
                                setFormOpen(true)
                              }}
                              title="Editar"
                            >
                              <Pencil className="size-3.5" />
                            </Button>

                            {!isPaid && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-7 text-muted-foreground hover:text-destructive"
                                onClick={() => {
                                  setDeleteScope('single')
                                  setDeletingTitle(title)
                                }}
                                title="Excluir"
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Pagination */}
        {total > limit && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-border text-xs text-muted-foreground">
            <span>
              Mostrando {(page - 1) * limit + 1}–{Math.min(page * limit, total)} de {total} títulos
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Anterior
              </Button>
              <span className="px-2">
                {page} / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Próxima
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      <FinancialTitleDialog
        open={formOpen}
        onClose={() => {
          setFormOpen(false)
          setEditingTitle(null)
          setFormError(null)
        }}
        type={type}
        title={editingTitle}
        accounts={accountsList ?? []}
        loading={createMutation.isPending || updateMutation.isPending}
        error={formError}
        onCreate={(payload, pendingFiles) => createMutation.mutate({ payload, pendingFiles })}
        onUpdate={(id, payload, scope) => updateMutation.mutate({ id, payload, scope })}
      />

      {/* Settle (Baixa) Modal */}
      <SettleTitleDialog
        open={!!settlingTitle}
        onClose={() => {
          setSettlingTitle(null)
          setSettleError(null)
        }}
        title={settlingTitle}
        accounts={accountsList ?? []}
        loading={settleMutation.isPending}
        error={settleError}
        onConfirm={(id, payload, receiptFiles) =>
          settleMutation.mutate({ id, payload, receiptFiles })
        }
      />

      {/* Reopen (Estornar baixa) Confirmation Modal */}
      <Dialog open={!!reopeningTitle} onOpenChange={(next) => !next && setReopeningTitle(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Estornar baixa do título?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            O título <strong className="text-foreground">{reopeningTitle?.description}</strong> voltará para o status{' '}
            <strong className="text-foreground">Em aberto</strong>.
          </p>
          {reopeningTitle?.transaction_created_by_settlement ? (
            <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-md p-3">
              O lançamento bancário criado automaticamente nesta baixa também será removido para manter o saldo e a DRE consistentes.
            </p>
          ) : (
            <p className="text-xs text-muted-foreground bg-muted/40 border border-border rounded-md p-3">
              Como este título foi conciliado com um lançamento existente do extrato, o lançamento bancário será mantido intacto — apenas o vínculo será desfeito.
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setReopeningTitle(null)} disabled={reopenMutation.isPending}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={reopenMutation.isPending}
              onClick={() => reopeningTitle && reopenMutation.mutate(reopeningTitle.id)}
            >
              {reopenMutation.isPending ? 'Estornando...' : 'Confirmar estorno'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Modal (with installment scope support) */}
      <Dialog open={!!deletingTitle} onOpenChange={(next) => !next && setDeletingTitle(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Excluir título?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Tem certeza que deseja excluir <strong className="text-foreground">{deletingTitle?.description}</strong>?
          </p>

          {deletingTitle?.installment_group_id && (deletingTitle?.total_installments ?? 1) > 1 && (
            <div className="space-y-2 border border-border rounded-lg p-3 bg-muted/20 text-sm">
              <p className="text-xs font-medium text-muted-foreground">
                Este título faz parte de um parcelamento ({deletingTitle.installment_number}/{deletingTitle.total_installments}):
              </p>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="delete-scope"
                  checked={deleteScope === 'single'}
                  onChange={() => setDeleteScope('single')}
                />
                <span>Excluir apenas esta parcela</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="delete-scope"
                  checked={deleteScope === 'open_in_group'}
                  onChange={() => setDeleteScope('open_in_group')}
                />
                <span>Excluir todas as parcelas em aberto desta série</span>
              </label>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingTitle(null)} disabled={deleteMutation.isPending}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() =>
                deletingTitle &&
                deleteMutation.mutate({
                  id: deletingTitle.id,
                  scope:
                    deletingTitle.installment_group_id && (deletingTitle.total_installments ?? 1) > 1
                      ? deleteScope
                      : 'single',
                })
              }
            >
              {deleteMutation.isPending ? 'Excluindo...' : 'Excluir'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
