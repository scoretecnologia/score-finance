import axios from 'axios'
import type {
  User,
  AdminUser,
  AdminUserList,
  AppSetting,
  Category,
  CategoryGroup,
  ChartAccount,
  BankConnection,
  ConnectionSettings,
  Account,
  AccountSummary,
  Transaction,
  Payee,
  PayeeSummary,
  RecurringTransaction,
  ProjectedTransaction,
  Budget,
  BudgetVsActual,
  Rule,
  ImportLog,
  Asset,
  AssetValue,
  Attachment,
  Goal,
  GoalSummary,
  DashboardSummary,
  SpendingByCategory,
  MonthlyTrend,
  BalanceHistory,
  PaginatedResponse,
  ReportResponse,
  DREResponse,
  DREDrilldownResponse,
  CostCenter,
  CreditCardInvoice,
  FinancialTitle,
  FinancialTitleAttachment,
  FinancialTitleType,
  FinancialTitleCreatePayload,
  FinancialTitleUpdatePayload,
  FinancialTitleSettlePayload,
  PaginatedFinancialTitles,
  MatchCandidate,
} from '@/types'

const api = axios.create({
  baseURL: import.meta.env.PROD ? '/_/backend/api' : '/api',
})

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  
  // Injeta o company_id em todas as rotas de negócio (evita 422 nas rotas do painel)
  const companyId = localStorage.getItem('score-finance.company-id')
  if (companyId && config.url && !config.url.startsWith('/auth') && !config.url.startsWith('/admin') && config.url !== '/companies/me' && config.url !== '/companies') {
    config.params = { ...config.params, company_id: companyId }
  }

  return config
})

// Handle auth errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('token')
      window.location.href = '/login'
    }
    return Promise.reject(error)
  }
)

// Setup
export const setup = {
  status: async (): Promise<{ has_users: boolean }> => {
    const { data } = await api.get('/setup/status')
    return data
  },
  createAdmin: async (email: string, password: string, currency = 'BRL', name = '', language = 'pt-BR'): Promise<{ access_token: string }> => {
    const { data } = await api.post('/setup/create-admin', { email, password, currency, name, language })
    return data
  },
}

// Auth
export const auth = {
  login: async (email: string, password: string) => {
    const formData = new URLSearchParams()
    formData.append('username', email)
    formData.append('password', password)
    const { data } = await api.post('/auth/login', formData, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    })
    return data
  },
  register: async (email: string, password: string, preferences?: Record<string, string>) => {
    const { data } = await api.post('/auth/register', { email, password, preferences })
    return data
  },
  me: async (): Promise<User> => {
    const { data } = await api.get('/users/me')
    return data
  },
  updateMe: async (updates: Partial<User>): Promise<User> => {
    const { data } = await api.patch('/users/me', updates)
    return data
  },
  changePassword: async (password: string): Promise<User> => {
    const { data } = await api.patch('/users/me', { password })
    return data
  },
  setup2fa: async (): Promise<{ secret: string; otpauth_uri: string }> => {
    const { data } = await api.post('/auth/2fa/setup')
    return data
  },
  enable2fa: async (code: string): Promise<void> => {
    await api.post('/auth/2fa/enable', { code })
  },
  disable2fa: async (password: string, code: string): Promise<void> => {
    await api.post('/auth/2fa/disable', { password, code })
  },
  verify2fa: async (tempToken: string, code: string): Promise<{ access_token: string; token_type: string }> => {
    const { data } = await api.post('/auth/2fa/verify', { temp_token: tempToken, code })
    return data
  },
}

// Categories
export const categories = {
  list: async (): Promise<Category[]> => {
    const { data } = await api.get('/categories')
    return data
  },
  create: async (category: Partial<Category>): Promise<Category> => {
    const { data } = await api.post('/categories', category)
    return data
  },
  update: async (id: string, category: Partial<Category>): Promise<Category> => {
    const { data } = await api.patch(`/categories/${id}`, category)
    return data
  },
  delete: async (id: string): Promise<void> => {
    await api.delete(`/categories/${id}`)
  },
}

// Category Groups
export const categoryGroups = {
  list: async (): Promise<CategoryGroup[]> => {
    const { data } = await api.get('/category-groups')
    return data
  },
  create: async (group: Partial<CategoryGroup>): Promise<CategoryGroup> => {
    const { data } = await api.post('/category-groups', group)
    return data
  },
  update: async (id: string, group: Partial<CategoryGroup>): Promise<CategoryGroup> => {
    const { data } = await api.patch(`/category-groups/${id}`, group)
    return data
  },
  delete: async (id: string): Promise<void> => {
    await api.delete(`/category-groups/${id}`)
  },
}

export const chartAccounts = {
  list: async (): Promise<ChartAccount[]> => {
    const { data } = await api.get('/chart-accounts')
    return data
  },
  create: async (account: Partial<ChartAccount>): Promise<ChartAccount> => {
    const { data } = await api.post('/chart-accounts', account)
    return data
  },
  update: async (id: string, account: Partial<ChartAccount>): Promise<ChartAccount> => {
    const { data } = await api.patch(`/chart-accounts/${id}`, account)
    return data
  },
  delete: async (id: string): Promise<void> => {
    await api.delete(`/chart-accounts/${id}`)
  },
  bulkDelete: async (ids: string[]): Promise<{ deleted: string[]; blocked: { id: string; name: string; reason: string }[] }> => {
    const { data } = await api.post('/chart-accounts/bulk-delete', { ids })
    return data
  },
  bulkUpdate: async (ids: string[], data: { icon?: string; color?: string }): Promise<{ updated: number }> => {
    const { data: res } = await api.patch('/chart-accounts/bulk-update', { ids, ...data })
    return res
  },
}

export const costCenters = {
  list: async (params?: { is_active?: boolean }): Promise<CostCenter[]> => {
    const { data } = await api.get('/cost-centers', { params })
    return data
  },
  create: async (costCenter: Partial<CostCenter>): Promise<CostCenter> => {
    const { data } = await api.post('/cost-centers', costCenter)
    return data
  },
  update: async (id: string, costCenter: Partial<CostCenter>): Promise<CostCenter> => {
    const { data } = await api.patch(`/cost-centers/${id}`, costCenter)
    return data
  },
  delete: async (id: string): Promise<void> => {
    await api.delete(`/cost-centers/${id}`)
  },
}

export const chartOfAccounts = {
  import: async (
    rows: {
      group_name?: string
      group_icon?: string
      group_color?: string
      category_name: string
      category_icon?: string
      category_color?: string
      account_name: string
      account_icon?: string
      account_color?: string
    }[],
    options?: { skip_duplicates?: boolean }
  ): Promise<{ imported_groups: number; imported_categories: number; imported_accounts: number; skipped_accounts: number }> => {
    const { data } = await api.post('/chart-of-accounts/import', {
      rows,
      skip_duplicates: options?.skip_duplicates ?? true,
    })
    return data
  },
  copyFrom: async (
    sourceCompanyId: string,
    options?: { skip_duplicates?: boolean }
  ): Promise<{ imported_groups: number; imported_categories: number; imported_accounts: number; skipped_accounts: number }> => {
    const { data } = await api.post('/chart-of-accounts/copy', {
      source_company_id: sourceCompanyId,
      skip_duplicates: options?.skip_duplicates ?? true,
    })
    return data
  },
}

// Bank Connections
export const connections = {
  list: async (): Promise<BankConnection[]> => {
    const { data } = await api.get('/connections')
    return data
  },
  getProviders: async (): Promise<{ name: string; display_name: string; description: string; flow_type: string; configured: boolean }[]> => {
    const { data } = await api.get('/connections/providers')
    return data.providers
  },
  getConnectToken: async (provider = 'pluggy'): Promise<string> => {
    const { data } = await api.post('/connections/connect-token', { provider })
    return data.access_token
  },
  getOAuthUrl: async (provider: string): Promise<string> => {
    const { data } = await api.post('/connections/oauth/url', { provider })
    return data.url
  },
  handleCallback: async (code: string, provider: string): Promise<BankConnection> => {
    const { data } = await api.post('/connections/oauth/callback', { code, provider })
    return data
  },
  sync: async (id: string): Promise<BankConnection> => {
    const { data } = await api.post(`/connections/${id}/sync`)
    return data
  },
  getReconnectToken: async (connectionId: string): Promise<string> => {
    const { data } = await api.post(`/connections/${connectionId}/reconnect-token`)
    return data.access_token
  },
  updateSettings: async (id: string, settings: Partial<ConnectionSettings>): Promise<BankConnection> => {
    const { data } = await api.patch(`/connections/${id}/settings`, settings)
    return data
  },
  delete: async (id: string): Promise<void> => {
    await api.delete(`/connections/${id}`)
  },
}

// Accounts
export const accounts = {
  list: async (includeClosed = false): Promise<Account[]> => {
    const { data } = await api.get('/accounts', { params: { include_closed: includeClosed } })
    return data
  },
  get: async (id: string): Promise<Account> => {
    const { data } = await api.get(`/accounts/${id}`)
    return data
  },
  create: async (account: {
    name: string
    type: string
    balance?: number
    balance_date?: string
    currency?: string
    credit_limit?: number | null
    statement_close_day?: number | null
    payment_due_day?: number | null
  }): Promise<Account> => {
    const { data } = await api.post('/accounts', account)
    return data
  },
  update: async (id: string, account: Partial<Account>): Promise<Account> => {
    const { data } = await api.patch(`/accounts/${id}`, account)
    return data
  },
  delete: async (id: string): Promise<void> => {
    await api.delete(`/accounts/${id}`)
  },
  summary: async (id: string, from?: string, to?: string): Promise<AccountSummary> => {
    const { data } = await api.get(`/accounts/${id}/summary`, { params: { from, to } })
    return data
  },
  balanceHistory: async (id: string, from?: string, to?: string): Promise<{ date: string; balance: number; balance_primary?: number }[]> => {
    const { data } = await api.get(`/accounts/${id}/balance-history`, { params: { from, to } })
    return data
  },
  close: async (id: string): Promise<Account> => {
    const { data } = await api.post(`/accounts/${id}/close`)
    return data
  },
  reopen: async (id: string): Promise<Account> => {
    const { data } = await api.post(`/accounts/${id}/reopen`)
    return data
  },
}

// Transactions
export const transactions = {
  list: async (params?: {
    account_id?: string
    account_ids?: string[]
    category_id?: string
    category_ids?: string[]
    chart_account_id?: string
    chart_account_ids?: string[]
    payee_id?: string
    uncategorized?: boolean
    type?: string
    account_type?: string
    cardholder_name?: string
    from?: string
    to?: string
    q?: string
    page?: number
    limit?: number
    include_opening_balance?: boolean
    exclude_transfers?: boolean
    sort_by?: string
    sort_dir?: string
  }): Promise<PaginatedResponse<Transaction>> => {
    const { data } = await api.get('/transactions', {
      params,
      paramsSerializer: { indexes: null },
    })
    return data
  },
  get: async (id: string): Promise<Transaction> => {
    const { data } = await api.get(`/transactions/${id}`)
    return data
  },
  create: async (transaction: Partial<Transaction>): Promise<Transaction> => {
    const { data } = await api.post('/transactions', transaction)
    return data
  },
  update: async (id: string, transaction: Partial<Transaction>): Promise<Transaction> => {
    const { data } = await api.patch(`/transactions/${id}`, transaction)
    return data
  },
  delete: async (id: string): Promise<void> => {
    await api.delete(`/transactions/${id}`)
  },
  createTransfer: async (transfer: {
    from_account_id: string
    to_account_id: string
    amount: number
    date: string
    description: string
    notes?: string
    fx_rate?: number
  }): Promise<{ debit: Transaction; credit: Transaction; transfer_pair_id: string }> => {
    const { data } = await api.post('/transactions/transfer', transfer)
    return data
  },
  bulkCategorize: async (transactionIds: string[], categoryId: string | null, chartAccountId: string | null = null): Promise<{ updated: number }> => {
    const { data } = await api.patch('/transactions/bulk-categorize', {
      transaction_ids: transactionIds,
      category_id: categoryId,
      chart_account_id: chartAccountId,
    })
    return data
  },
  linkTransfer: async (transactionIds: string[]): Promise<{ debit: Transaction; credit: Transaction; transfer_pair_id: string }> => {
    const { data } = await api.post('/transactions/link-transfer', {
      transaction_ids: transactionIds,
    })
    return data
  },
  transferCandidates: async (transactionId: string, params?: { limit?: number; window_days?: number }): Promise<Transaction[]> => {
    const { data } = await api.get(`/transactions/${transactionId}/transfer-candidates`, { params })
    return data
  },
  unlinkTransfer: async (pairId: string): Promise<void> => {
    await api.delete(`/connections/transfers/${pairId}`)
  },
  previewImport: async (file: File, options?: {
    date_format?: string
    flip_amount?: boolean
    inflow_column?: string
    outflow_column?: string
    column_mapping?: Record<string, string>
  }): Promise<{ transactions: Transaction[]; detected_format: string }> => {
    const formData = new FormData()
    formData.append('file', file)
    if (options?.date_format) formData.append('date_format', options.date_format)
    if (options?.flip_amount) formData.append('flip_amount', 'true')
    if (options?.inflow_column) formData.append('inflow_column', options.inflow_column)
    if (options?.outflow_column) formData.append('outflow_column', options.outflow_column)
    if (options?.column_mapping) formData.append('column_mapping', JSON.stringify(options.column_mapping))
    const { data } = await api.post('/transactions/import/preview', formData)
    return data
  },
  extractHeaders: async (file: File): Promise<{ headers: string[] }> => {
    const formData = new FormData()
    formData.append('file', file)
    const { data } = await api.post('/transactions/import/extract-headers', formData)
    return data
  },
  parsePdf: async (file: File): Promise<Transaction[]> => {
    const formData = new FormData()
    formData.append('file', file)
    const { data } = await api.post('/transactions/import/parse-pdf', formData)
    return data
  },
  import: async (account_id: string, transactions: Transaction[], filename: string, detected_format: string): Promise<{ imported: number; skipped: number; import_log_id: string }> => {
    const { data } = await api.post('/transactions/import', { account_id, transactions, filename, detected_format })
    return data
  },
  importStream: (
    account_id: string,
    transactions: Transaction[],
    filename: string,
    detected_format: string,
    onProgress: (data: { phase: string; current: number; total: number; imported: number; skipped: number; import_log_id?: string; message?: string }) => void,
    ignore_duplicates: boolean = true,
  ): { promise: Promise<void>; abort: () => void } => {
    const controller = new AbortController()
    const token = localStorage.getItem('token')
    const companyId = localStorage.getItem('score-finance.company-id')
    const baseUrl = import.meta.env.PROD ? '/_/backend/api' : '/api'
    const url = new URL(`${baseUrl}/transactions/import/stream`, window.location.origin)
    if (companyId) url.searchParams.set('company_id', companyId)

    const promise = (async () => {
      const response = await fetch(url.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ account_id, transactions, filename, detected_format, ignore_duplicates }),
        signal: controller.signal,
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}))
        throw new Error(errorData.detail || 'Import failed')
      }

      const reader = response.body?.getReader()
      if (!reader) throw new Error('No response body')

      const decoder = new TextDecoder()
      let buffer = ''

      // eslint-disable-next-line no-constant-condition
      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const data = JSON.parse(line.slice(6))
              onProgress(data)
            } catch {
              // Skip malformed SSE lines
            }
          }
        }
      }
    })()

    return { promise, abort: () => controller.abort() }
  },
  checkDuplicates: async (account_id: string, transactions: Transaction[]): Promise<boolean[]> => {
    const { data } = await api.post('/transactions/import/check-duplicates', { account_id, transactions })
    return data
  },
  export: async (params?: {
    account_id?: string
    account_ids?: string[]
    category_id?: string
    category_ids?: string[]
    chart_account_id?: string
    chart_account_ids?: string[]
    uncategorized?: boolean
    payee_id?: string
    cardholder_name?: string
    type?: string
    account_type?: string
    from?: string
    to?: string
    q?: string
  }): Promise<void> => {
    const { data } = await api.get('/transactions/export', {
      params,
      responseType: 'blob',
      paramsSerializer: { indexes: null },
    })
    const blob = new Blob([data], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `transactions-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  },
  attachments: {
    list: async (transactionId: string): Promise<Attachment[]> => {
      const { data } = await api.get(`/transactions/${transactionId}/attachments`)
      return data
    },
    upload: async (transactionId: string, file: File): Promise<Attachment> => {
      const formData = new FormData()
      formData.append('file', file)
      const { data } = await api.post(`/transactions/${transactionId}/attachments`, formData)
      return data
    },
    downloadUrl: async (transactionId: string, attachmentId: string): Promise<string> => {
      const { data } = await api.get(`/transactions/${transactionId}/attachments/${attachmentId}`, {
        responseType: 'blob',
      })
      return URL.createObjectURL(data)
    },
    rename: async (transactionId: string, attachmentId: string, filename: string): Promise<Attachment> => {
      const { data } = await api.patch(`/transactions/${transactionId}/attachments/${attachmentId}`, { filename })
      return data
    },
    delete: async (transactionId: string, attachmentId: string): Promise<void> => {
      await api.delete(`/transactions/${transactionId}/attachments/${attachmentId}`)
    },
  },
}

// Payees
export const payees = {
  list: async (): Promise<Payee[]> => {
    const { data } = await api.get('/payees')
    return data
  },
  get: async (id: string): Promise<Payee> => {
    const { data } = await api.get(`/payees/${id}`)
    return data
  },
  summary: async (id: string, from?: string, to?: string): Promise<PayeeSummary> => {
    const { data } = await api.get(`/payees/${id}/summary`, { params: { from, to } })
    return data
  },
  create: async (payee: { name: string; type?: string; notes?: string }): Promise<Payee> => {
    const { data } = await api.post('/payees', payee)
    return data
  },
  bulkImport: async (
    payees: { name: string; type?: string; notes?: string; is_favorite?: boolean }[],
    options?: { skip_duplicates?: boolean }
  ): Promise<{ imported: number; skipped: number }> => {
    const { data } = await api.post('/payees/import', {
      payees,
      skip_duplicates: options?.skip_duplicates ?? true,
    })
    return data
  },
  update: async (id: string, payee: Partial<Payee>): Promise<Payee> => {
    const { data } = await api.patch(`/payees/${id}`, payee)
    return data
  },
  delete: async (id: string): Promise<void> => {
    await api.delete(`/payees/${id}`)
  },
  merge: async (targetId: string, sourceIds: string[]): Promise<{ merged: number; transactions_reassigned: number }> => {
    const { data } = await api.post('/payees/merge', { target_id: targetId, source_ids: sourceIds })
    return data
  },
}

// Categorization Rules
export const rules = {
  list: async (params?: { page?: number; limit?: number; search?: string; sort_by?: string; sort_dir?: string }): Promise<PaginatedResponse<Rule>> => {
    const { data } = await api.get('/rules', { params })
    return data
  },
  create: async (rule: Omit<Rule, 'id' | 'user_id'>): Promise<Rule> => {
    const { data } = await api.post('/rules', rule)
    return data
  },
  bulkImport: async (
    rules: Omit<Rule, 'id' | 'user_id'>[],
    options?: { skip_duplicates?: boolean }
  ): Promise<{ imported: number; skipped: number }> => {
    const { data } = await api.post('/rules/import', {
      rules,
      skip_duplicates: options?.skip_duplicates ?? true,
    })
    return data
  },
  update: async (id: string, rule: Partial<Rule>): Promise<Rule> => {
    const { data } = await api.patch(`/rules/${id}`, rule)
    return data
  },
  delete: async (id: string): Promise<void> => {
    await api.delete(`/rules/${id}`)
  },
  applyAll: async (): Promise<{ applied: number }> => {
    const { data } = await api.post('/rules/apply-all')
    return data
  },
  packs: async (): Promise<{ code: string; name: string; flag: string; rule_count: number; installed: boolean }[]> => {
    const { data } = await api.get('/rules/packs')
    return data
  },
  installPack: async (packCode: string): Promise<{ installed: number }> => {
    const { data } = await api.post(`/rules/packs/${packCode}/install`)
    return data
  },
}

// Recurring Transactions
export const recurring = {
  list: async (): Promise<RecurringTransaction[]> => {
    const { data } = await api.get('/recurring-transactions')
    return data
  },
  create: async (rt: Partial<RecurringTransaction>): Promise<RecurringTransaction> => {
    const { data } = await api.post('/recurring-transactions', rt)
    return data
  },
  update: async (id: string, rt: Partial<RecurringTransaction>): Promise<RecurringTransaction> => {
    const { data } = await api.patch(`/recurring-transactions/${id}`, rt)
    return data
  },
  delete: async (id: string): Promise<void> => {
    await api.delete(`/recurring-transactions/${id}`)
  },
  generate: async (): Promise<{ generated: number }> => {
    const { data } = await api.post('/recurring-transactions/generate')
    return data
  },
}

// Budgets
export const budgets = {
  list: async (month?: string): Promise<Budget[]> => {
    const { data } = await api.get('/budgets', { params: { month } })
    return data
  },
  create: async (budget: { category_id?: string; chart_account_id?: string; amount: number; month: string; is_recurring?: boolean; recurrence_end?: string }): Promise<Budget> => {
    const { data } = await api.post('/budgets', budget)
    return data
  },
  update: async (id: string, budget: { amount?: number; recurrence_end?: string }): Promise<Budget> => {
    const { data } = await api.patch(`/budgets/${id}`, budget)
    return data
  },
  delete: async (id: string, month?: string): Promise<void> => {
    await api.delete(`/budgets/${id}`, { params: { month } })
  },
  comparison: async (month?: string): Promise<BudgetVsActual[]> => {
    const { data } = await api.get('/budgets/comparison', { params: { month } })
    return data
  },
}

// Goals
export const goals = {
  list: async (status?: string): Promise<Goal[]> => {
    const { data } = await api.get('/goals', { params: { status } })
    return data
  },
  get: async (id: string): Promise<Goal> => {
    const { data } = await api.get(`/goals/${id}`)
    return data
  },
  create: async (goal: Partial<Goal>): Promise<Goal> => {
    const { data } = await api.post('/goals', goal)
    return data
  },
  update: async (id: string, goal: Partial<Goal>): Promise<Goal> => {
    const { data } = await api.patch(`/goals/${id}`, goal)
    return data
  },
  delete: async (id: string): Promise<void> => {
    await api.delete(`/goals/${id}`)
  },
  summary: async (limit = 3): Promise<GoalSummary[]> => {
    const { data } = await api.get('/goals/summary', { params: { limit } })
    return data
  },
}

// Dashboard
export const dashboard = {
  summary: async (month?: string, balanceDate?: string): Promise<DashboardSummary> => {
    const { data } = await api.get('/dashboard/summary', { params: { month, balance_date: balanceDate } })
    return data
  },
  spendingByCategory: async (month?: string, type: 'debit' | 'credit' = 'debit'): Promise<SpendingByCategory[]> => {
    const { data } = await api.get('/dashboard/spending-by-category', { params: { month, type } })
    return data
  },
  monthlyTrend: async (months = 6): Promise<MonthlyTrend[]> => {
    const { data } = await api.get('/dashboard/monthly-trend', { params: { months } })
    return data
  },
  projectedTransactions: async (month?: string): Promise<ProjectedTransaction[]> => {
    const { data } = await api.get('/dashboard/projected-transactions', { params: { month } })
    return data
  },
  balanceHistory: async (month?: string): Promise<BalanceHistory> => {
    const { data } = await api.get('/dashboard/balance-history', { params: { month } })
    return data
  },
}

// Assets
export const assets = {
  list: async (includeArchived = false): Promise<Asset[]> => {
    const { data } = await api.get('/assets', { params: { include_archived: includeArchived } })
    return data
  },
  get: async (id: string): Promise<Asset> => {
    const { data } = await api.get(`/assets/${id}`)
    return data
  },
  create: async (asset: Partial<Asset> & { name: string; type: string; current_value?: number }): Promise<Asset> => {
    const { data } = await api.post('/assets', asset)
    return data
  },
  update: async (id: string, asset: Partial<Asset>, opts?: { regenerateGrowth?: boolean }): Promise<Asset> => {
    const { data } = await api.patch(`/assets/${id}`, asset, {
      params: opts?.regenerateGrowth ? { regenerate_growth: true } : undefined,
    })
    return data
  },
  delete: async (id: string): Promise<void> => {
    await api.delete(`/assets/${id}`)
  },
  values: async (id: string): Promise<AssetValue[]> => {
    const { data } = await api.get(`/assets/${id}/values`)
    return data
  },
  valueTrend: async (id: string, months = 12): Promise<{ date: string; amount: number }[]> => {
    const { data } = await api.get(`/assets/${id}/value-trend`, { params: { months } })
    return data
  },
  addValue: async (id: string, value: { amount: number; date: string }): Promise<AssetValue> => {
    const { data } = await api.post(`/assets/${id}/values`, value)
    return data
  },
  deleteValue: async (valueId: string): Promise<void> => {
    await api.delete(`/assets/values/${valueId}`)
  },
  portfolioTrend: async (): Promise<{ assets: { id: string; name: string; type: string }[]; trend: Record<string, unknown>[]; total: number }> => {
    const { data } = await api.get('/assets/portfolio-trend')
    return data
  },
}

// Reports
// O seletor de centro de custo usa 'all' como sentinela de "sem filtro". O backend valida
// cost_center_id como UUID, entao esse valor precisa virar undefined antes de sair daqui.
const stripCostCenterSentinel = <T extends { cost_center_id?: string }>(params: T): T =>
  params.cost_center_id === 'all' || params.cost_center_id === ''
    ? { ...params, cost_center_id: undefined }
    : params

export const reports = {
  netWorth: async (months = 12, interval = 'monthly'): Promise<ReportResponse> => {
    const { data } = await api.get('/reports/net-worth', { params: { months, interval } })
    return data
  },
  incomeExpenses: async (months = 12, interval = 'monthly'): Promise<ReportResponse> => {
    const { data } = await api.get('/reports/income-expenses', { params: { months, interval } })
    return data
  },
  dre: async (params?: { year?: number; regime?: 'competencia' | 'caixa'; cost_center_id?: string }): Promise<DREResponse> => {
    const { data } = await api.get('/reports/dre', { params: params && stripCostCenterSentinel(params) })
    return data
  },
  dreDrilldown: async (params: {
    row_key: string
    year: number
    month?: number
    regime?: 'competencia' | 'caixa'
    cost_center_id?: string
  }): Promise<DREDrilldownResponse> => {
    const { data } = await api.get('/reports/dre/drilldown', { params: stripCostCenterSentinel(params) })
    return data
  },
}

// Currencies
export const currencies = {
  list: async (): Promise<{ code: string; symbol: string; name: string; flag: string }[]> => {
    const { data } = await api.get('/currencies')
    return data
  },
}

// FX Rates
export const fxRates = {
  refresh: async (): Promise<{ synced: boolean; rates_count: number; date: string }> => {
    const { data } = await api.post('/fx-rates/refresh')
    return data
  },
  status: async (): Promise<{ last_sync_date: string | null; total_rates: number }> => {
    const { data } = await api.get('/fx-rates/status')
    return data
  },
}

// Import Logs
export const importLogs = {
  list: async (params?: { account_type?: string }): Promise<ImportLog[]> => {
    const { data } = await api.get('/import-logs', { params })
    return data
  },
  delete: async (id: string): Promise<void> => {
    await api.delete(`/import-logs/${id}`)
  },
}

// Settings
export const settings = {
  attachments: async (): Promise<{ allowed_extensions: string[]; max_file_size_mb: number; max_attachments_per_transaction: number }> => {
    const { data } = await api.get('/settings/attachments')
    return data
  },
  getAIConfig: async (): Promise<{ value: string | null }> => {
    const { data } = await api.get('/settings/ai')
    return data
  },
  updateAIConfig: async (value: string): Promise<{ value: string }> => {
    const { data } = await api.post('/settings/ai', { value, key: 'gemini_api_key' })
    return data
  },
}

// Backup
export const backup = {
  download: async (): Promise<void> => {
    const { data } = await api.get('/export/backup', { responseType: 'blob' })
    const blob = new Blob([data], { type: 'application/zip' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `score-finance-backup-${new Date().toISOString().slice(0, 10)}.zip`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  },
}

// Admin
export const admin = {
  listUsers: async (params?: { search?: string; page?: number; limit?: number }): Promise<AdminUserList> => {
    const { data } = await api.get('/admin/users', { params })
    return data
  },
  getUser: async (id: string): Promise<AdminUser> => {
    const { data } = await api.get(`/admin/users/${id}`)
    return data
  },
  createUser: async (user: {
    email: string
    password: string
    name?: string
    is_superuser?: boolean
    preferences?: Record<string, unknown>
    company_ids?: string[]
    company_roles?: Record<string, string>
  }): Promise<AdminUser> => {
    const { data } = await api.post('/admin/users', user)
    return data
  },
  updateUser: async (
    id: string,
    user: Partial<{
      email: string
      name: string
      password: string
      is_active: boolean
      is_superuser: boolean
      preferences: Record<string, unknown>
      company_ids: string[]
      company_roles: Record<string, string>
    }>
  ): Promise<AdminUser> => {
    const { data } = await api.patch(`/admin/users/${id}`, user)
    return data
  },
  deleteUser: async (id: string): Promise<void> => {
    await api.delete(`/admin/users/${id}`)
  },
  getSetting: async (key: string): Promise<AppSetting> => {
    const { data } = await api.get(`/admin/settings/${key}`)
    return data
  },
  updateSetting: async (key: string, value: string): Promise<AppSetting> => {
    const { data } = await api.patch(`/admin/settings/${key}`, { value })
    return data
  },
  registrationStatus: async (): Promise<{ enabled: boolean }> => {
    const { data } = await api.get('/admin/registration-status')
    return data
  },
  accountingMode: async (): Promise<{ mode: 'cash' | 'accrual' }> => {
    const { data } = await api.get('/admin/accounting-mode')
    return data
  },
  listCompanies: async (): Promise<any[]> => {
    const { data } = await api.get('/admin/companies')
    return data
  },
  updateCompany: async (id: string, data: { name?: string; cnpj?: string; is_active?: boolean }): Promise<any> => {
    const { data: responseData } = await api.patch(`/admin/companies/${id}`, data)
    return responseData
  },
}

// Global search (powers the command palette)
export type SearchHitType =
  | 'transaction'
  | 'account'
  | 'payee'
  | 'category'
  | 'asset'

export interface SearchHit {
  type: SearchHitType
  id: string
  label: string
  subtitle: string | null
  amount: number | null
  currency: string | null
  date: string | null
  icon: string | null
  color: string | null
  meta: Record<string, unknown>
}

export const search = {
  query: async (q: string, limit = 5): Promise<SearchHit[]> => {
    if (!q.trim()) return []
    const { data } = await api.get('/search', { params: { q, limit } })
    return data.results as SearchHit[]
  },
}

// Companies
export const companies = {
  list: async (): Promise<import('@/types').Company[]> => {
    const { data } = await api.get('/companies/me')
    return data
  },
  get: async (id: string): Promise<import('@/types').Company> => {
    const { data } = await api.get(`/companies/${id}`)
    return data
  },
  create: async (body: { name: string; cnpj?: string }): Promise<import('@/types').Company> => {
    const { data } = await api.post('/companies', body)
    return data
  },
  update: async (id: string, body: { name?: string; cnpj?: string }): Promise<import('@/types').Company> => {
    const { data } = await api.patch(`/companies/${id}`, body)
    return data
  },
  members: {
    list: async (companyId: string): Promise<import('@/types').CompanyMember[]> => {
      const { data } = await api.get(`/companies/${companyId}/members`)
      return data
    },
    invite: async (companyId: string, email: string, role = 'member', name?: string, password?: string): Promise<import('@/types').CompanyMember> => {
      const { data } = await api.post(`/companies/${companyId}/members`, { email, role, name, password })
      return data
    },
    updateRole: async (companyId: string, memberId: string, role: string): Promise<import('@/types').CompanyMember> => {
      const { data } = await api.patch(`/companies/${companyId}/members/${memberId}`, { role })
      return data
    },
    remove: async (companyId: string, memberId: string): Promise<void> => {
      await api.delete(`/companies/${companyId}/members/${memberId}`)
    },
  },
  acceptInvite: async (companyId: string): Promise<import('@/types').CompanyMember> => {
    const { data } = await api.post('/companies/invites/accept', null, { params: { company_id: companyId } })
    return data
  },
}

export const invoicesApi = {
  getInvoices: async (params?: { account_id?: string; status?: string }): Promise<CreditCardInvoice[]> => {
    const { data } = await api.get('/invoices', { params })
    return data
  },
  getInvoiceTransactions: async (invoiceId: string): Promise<Transaction[]> => {
    const { data } = await api.get(`/invoices/${invoiceId}/transactions`)
    return data
  },
}

// Financial Titles (Contas a Pagar / Contas a Receber)
export const financialTitles = {
  list: async (params: {
    type: FinancialTitleType
    status?: string
    from?: string
    to?: string
    date_field?: 'due_date' | 'paid_at' | 'issue_date'
    payee_id?: string
    chart_account_id?: string
    cost_center_id?: string
    account_id?: string
    q?: string
    sort_by?: 'due_date' | 'amount' | 'description' | 'status' | 'paid_at'
    sort_dir?: 'asc' | 'desc'
    reference_date?: string
    page?: number
    limit?: number
  }): Promise<PaginatedFinancialTitles> => {
    const { data } = await api.get('/financial-titles', { params })
    return data
  },
  get: async (id: string): Promise<FinancialTitle> => {
    const { data } = await api.get(`/financial-titles/${id}`)
    return data
  },
  create: async (payload: FinancialTitleCreatePayload): Promise<FinancialTitle[]> => {
    const { data } = await api.post('/financial-titles', payload)
    return data
  },
  update: async (
    id: string,
    payload: FinancialTitleUpdatePayload,
    scope: 'single' | 'open_in_group' = 'single'
  ): Promise<FinancialTitle> => {
    const { data } = await api.patch(`/financial-titles/${id}`, payload, {
      params: { scope },
    })
    return data
  },
  delete: async (
    id: string,
    scope: 'single' | 'open_in_group' = 'single'
  ): Promise<{ deleted: number }> => {
    const { data } = await api.delete(`/financial-titles/${id}`, {
      params: { scope },
    })
    return data
  },
  matchCandidates: async (
    id: string,
    params?: { q?: string; account_id?: string; limit?: number }
  ): Promise<MatchCandidate[]> => {
    const { data } = await api.get(`/financial-titles/${id}/match-candidates`, { params })
    return data
  },
  settle: async (id: string, payload: FinancialTitleSettlePayload): Promise<FinancialTitle> => {
    const { data } = await api.post(`/financial-titles/${id}/settle`, payload)
    return data
  },
  reopen: async (id: string, deleteCreatedTransaction = true): Promise<FinancialTitle> => {
    const { data } = await api.post(`/financial-titles/${id}/reopen`, {
      delete_created_transaction: deleteCreatedTransaction,
    })
    return data
  },
  attachments: {
    list: async (titleId: string): Promise<FinancialTitleAttachment[]> => {
      const { data } = await api.get(`/financial-titles/${titleId}/attachments`)
      return data
    },
    upload: async (titleId: string, file: File): Promise<FinancialTitleAttachment> => {
      const formData = new FormData()
      formData.append('file', file)
      const { data } = await api.post(`/financial-titles/${titleId}/attachments`, formData)
      return data
    },
    downloadUrl: async (titleId: string, attachmentId: string): Promise<string> => {
      const { data } = await api.get(`/financial-titles/${titleId}/attachments/${attachmentId}`, {
        responseType: 'blob',
      })
      return URL.createObjectURL(data)
    },
    rename: async (
      titleId: string,
      attachmentId: string,
      filename: string
    ): Promise<FinancialTitleAttachment> => {
      const { data } = await api.patch(
        `/financial-titles/${titleId}/attachments/${attachmentId}`,
        { filename }
      )
      return data
    },
    delete: async (titleId: string, attachmentId: string): Promise<void> => {
      await api.delete(`/financial-titles/${titleId}/attachments/${attachmentId}`)
    },
  },
}

export default api
