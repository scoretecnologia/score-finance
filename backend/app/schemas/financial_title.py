import uuid
from datetime import date as _Date, datetime
from decimal import Decimal
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


FinancialTitleType = Literal["payable", "receivable"]
FinancialTitleStatus = Literal["open", "paid", "cancelled"]
ComputedTitleStatus = Literal["overdue", "due_today", "upcoming", "paid", "cancelled"]
AmountMode = Literal["installment", "total"]
SettleMode = Literal["create_transaction", "link_transaction"]


class FinancialTitleCreate(BaseModel):
    type: FinancialTitleType
    description: str = Field(..., min_length=1, max_length=500)
    amount: Decimal = Field(..., gt=0)
    currency: str = Field(default="BRL", max_length=3)
    issue_date: Optional[_Date] = None
    due_date: _Date
    account_id: Optional[uuid.UUID] = None
    chart_account_id: Optional[uuid.UUID] = None
    cost_center_id: Optional[uuid.UUID] = None
    payee_id: Optional[uuid.UUID] = None
    document_number: Optional[str] = Field(default=None, max_length=100)
    payment_method: Optional[str] = Field(default=None, max_length=40)
    notes: Optional[str] = Field(default=None, max_length=1000)
    total_installments: int = Field(default=1, ge=1, le=120)
    amount_mode: AmountMode = "installment"


class FinancialTitleUpdate(BaseModel):
    description: Optional[str] = Field(default=None, min_length=1, max_length=500)
    amount: Optional[Decimal] = Field(default=None, gt=0)
    issue_date: Optional[_Date] = None
    due_date: Optional[_Date] = None
    account_id: Optional[uuid.UUID] = None
    chart_account_id: Optional[uuid.UUID] = None
    cost_center_id: Optional[uuid.UUID] = None
    payee_id: Optional[uuid.UUID] = None
    document_number: Optional[str] = Field(default=None, max_length=100)
    payment_method: Optional[str] = Field(default=None, max_length=40)
    notes: Optional[str] = Field(default=None, max_length=1000)


class FinancialTitleSettleRequest(BaseModel):
    mode: SettleMode = "create_transaction"
    # Mode: create_transaction
    account_id: Optional[uuid.UUID] = None
    paid_at: Optional[_Date] = None
    paid_amount: Optional[Decimal] = Field(default=None, gt=0)
    # Mode: link_transaction
    transaction_id: Optional[uuid.UUID] = None
    sync_metadata: bool = True


class FinancialTitleReopenRequest(BaseModel):
    delete_created_transaction: bool = True


class LinkedTransactionSummary(BaseModel):
    id: uuid.UUID
    description: str
    amount: Decimal
    date: _Date
    account_id: Optional[uuid.UUID] = None
    account_name: Optional[str] = None
    source: str


class FinancialTitleRead(BaseModel):
    id: uuid.UUID
    company_id: uuid.UUID
    type: FinancialTitleType
    description: str
    amount: Decimal
    currency: str
    issue_date: Optional[_Date] = None
    due_date: _Date
    status: FinancialTitleStatus
    computed_status: ComputedTitleStatus
    days_delta: int  # negative = overdue days, 0 = due today, positive = days until due
    paid_at: Optional[_Date] = None
    paid_amount: Optional[Decimal] = None
    account_id: Optional[uuid.UUID] = None
    account_name: Optional[str] = None
    chart_account_id: Optional[uuid.UUID] = None
    chart_account_name: Optional[str] = None
    chart_account_code: Optional[str] = None
    cost_center_id: Optional[uuid.UUID] = None
    cost_center_name: Optional[str] = None
    payee_id: Optional[uuid.UUID] = None
    payee_name: Optional[str] = None
    transaction_id: Optional[uuid.UUID] = None
    transaction_created_by_settlement: bool = False
    linked_transaction: Optional[LinkedTransactionSummary] = None
    document_number: Optional[str] = None
    payment_method: Optional[str] = None
    notes: Optional[str] = None
    installment_group_id: Optional[uuid.UUID] = None
    installment_number: Optional[int] = None
    total_installments: Optional[int] = None
    attachment_count: int = 0
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class FinancialTitlesSummary(BaseModel):
    overdue_amount: Decimal = Decimal("0")
    overdue_count: int = 0
    due_today_amount: Decimal = Decimal("0")
    due_today_count: int = 0
    upcoming_amount: Decimal = Decimal("0")
    upcoming_count: int = 0
    open_amount: Decimal = Decimal("0")
    open_count: int = 0
    paid_amount: Decimal = Decimal("0")
    paid_count: int = 0


class PaginatedFinancialTitles(BaseModel):
    items: list[FinancialTitleRead]
    total: int
    page: int
    limit: int
    summary: FinancialTitlesSummary


class MatchCandidateRead(BaseModel):
    id: uuid.UUID
    description: str
    amount: Decimal
    date: _Date
    type: str
    source: str
    account_id: Optional[uuid.UUID] = None
    account_name: Optional[str] = None
    payee_name: Optional[str] = None
    chart_account_name: Optional[str] = None
    is_exact_amount: bool = False
    days_diff: int = 0


class FinancialTitleAttachmentRead(BaseModel):
    id: uuid.UUID
    financial_title_id: uuid.UUID
    filename: str
    content_type: str
    size: int
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)

