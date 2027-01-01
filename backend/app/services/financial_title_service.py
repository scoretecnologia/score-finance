import calendar
import uuid
from datetime import date, timedelta
from decimal import Decimal, ROUND_DOWN
from typing import Optional

from sqlalchemy import String, and_, case, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer, selectinload

from app.core.config import get_settings
from app.models.account import Account
from app.models.bank_connection import BankConnection
from app.models.chart_account import ChartAccount
from app.models.cost_center import CostCenter
from app.models.financial_title import FinancialTitle
from app.models.financial_title_attachment import FinancialTitleAttachment
from app.models.payee import Payee
from app.models.transaction import Transaction
from app.providers import get_storage_provider
from app.schemas.financial_title import (
    ComputedTitleStatus,
    FinancialTitleCreate,
    FinancialTitleRead,
    FinancialTitleSettleRequest,
    FinancialTitlesSummary,
    FinancialTitleUpdate,
    LinkedTransactionSummary,
    MatchCandidateRead,
)
from app.schemas.transaction import TransactionCreate
from app.services import attachment_service, transaction_service


def _add_months(source_date: date, months: int) -> date:
    """Add `months` months preserving original day when possible, clamping to month-end."""
    month_index = source_date.month - 1 + months
    year = source_date.year + month_index // 12
    month = month_index % 12 + 1
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, min(source_date.day, last_day))


def _compute_status(title: FinancialTitle, today: date) -> tuple[ComputedTitleStatus, int]:
    days_delta = (title.due_date - today).days
    if title.status == "paid":
        return "paid", days_delta
    if title.status == "cancelled":
        return "cancelled", days_delta
    if title.due_date < today:
        return "overdue", days_delta
    if title.due_date == today:
        return "due_today", 0
    return "upcoming", days_delta


def serialize_title(title: FinancialTitle, today: Optional[date] = None) -> FinancialTitleRead:
    ref_today = today or date.today()
    computed_status, days_delta = _compute_status(title, ref_today)

    linked_tx: Optional[LinkedTransactionSummary] = None
    if title.transaction is not None:
        linked_tx = LinkedTransactionSummary(
            id=title.transaction.id,
            description=title.transaction.description,
            amount=title.transaction.amount,
            date=title.transaction.date,
            account_id=title.transaction.account_id,
            account_name=(
                title.transaction.account.display_name or title.transaction.account.name
                if title.transaction.account
                else None
            ),
            source=title.transaction.source,
        )

    return FinancialTitleRead(
        id=title.id,
        company_id=title.company_id,
        type=title.type,  # type: ignore[arg-type]
        description=title.description,
        amount=title.amount,
        currency=title.currency,
        issue_date=title.issue_date,
        due_date=title.due_date,
        status=title.status,  # type: ignore[arg-type]
        computed_status=computed_status,
        days_delta=days_delta,
        paid_at=title.paid_at,
        paid_amount=title.paid_amount,
        account_id=title.account_id,
        account_name=(
            title.account.display_name or title.account.name if title.account else None
        ),
        chart_account_id=title.chart_account_id,
        chart_account_name=title.chart_account.name if title.chart_account else None,
        chart_account_code=title.chart_account.code if title.chart_account else None,
        cost_center_id=title.cost_center_id,
        cost_center_name=title.cost_center.name if title.cost_center else None,
        payee_id=title.payee_id,
        payee_name=title.payee.name if title.payee else None,
        transaction_id=title.transaction_id,
        transaction_created_by_settlement=title.transaction_created_by_settlement,
        linked_transaction=linked_tx,
        document_number=title.document_number,
        payment_method=title.payment_method,
        notes=title.notes,
        installment_group_id=title.installment_group_id,
        installment_number=title.installment_number,
        total_installments=title.total_installments,
        attachment_count=int(getattr(title, "attachment_count", 0) or 0),
        created_at=title.created_at,
        updated_at=title.updated_at,
    )


def _eager_options():
    return [
        selectinload(FinancialTitle.account),
        selectinload(FinancialTitle.chart_account),
        selectinload(FinancialTitle.cost_center),
        selectinload(FinancialTitle.payee),
        selectinload(FinancialTitle.transaction).selectinload(Transaction.account),
    ]


async def get_title(
    session: AsyncSession, title_id: uuid.UUID, company_id: uuid.UUID
) -> Optional[FinancialTitle]:
    result = await session.execute(
        select(FinancialTitle)
        .where(FinancialTitle.id == title_id, FinancialTitle.company_id == company_id)
        .options(*_eager_options())
    )
    title = result.scalar_one_or_none()
    if title is not None:
        att_count = await session.scalar(
            select(func.count(FinancialTitleAttachment.id)).where(
                FinancialTitleAttachment.financial_title_id == title.id
            )
        )
        title.attachment_count = int(att_count or 0)
    return title


async def list_titles(
    session: AsyncSession,
    company_id: uuid.UUID,
    *,
    title_type: str,
    status_filter: Optional[str] = None,
    from_date: Optional[date] = None,
    to_date: Optional[date] = None,
    date_field: str = "due_date",
    payee_id: Optional[uuid.UUID] = None,
    chart_account_id: Optional[uuid.UUID] = None,
    cost_center_id: Optional[uuid.UUID] = None,
    account_id: Optional[uuid.UUID] = None,
    search: Optional[str] = None,
    sort_by: str = "due_date",
    sort_dir: str = "asc",
    page: int = 1,
    limit: int = 50,
    reference_date: Optional[date] = None,
) -> tuple[list[FinancialTitle], int, FinancialTitlesSummary]:
    today = reference_date or date.today()

    base_filters = [
        FinancialTitle.company_id == company_id,
        FinancialTitle.type == title_type,
    ]

    if date_field == "paid_at":
        date_col = FinancialTitle.paid_at
    elif date_field == "issue_date":
        date_col = FinancialTitle.issue_date
    else:
        date_col = FinancialTitle.due_date

    if from_date:
        base_filters.append(date_col >= from_date)
    if to_date:
        base_filters.append(date_col <= to_date)
    if payee_id:
        base_filters.append(FinancialTitle.payee_id == payee_id)
    if chart_account_id:
        base_filters.append(FinancialTitle.chart_account_id == chart_account_id)
    if cost_center_id:
        base_filters.append(FinancialTitle.cost_center_id == cost_center_id)
    if account_id:
        base_filters.append(FinancialTitle.account_id == account_id)

    search_filter = None
    if search and search.strip():
        term = f"%{search.strip()}%"
        amount_str = (
            search.replace("R$", "").replace("R", "").replace("$", "").strip().replace(",", ".")
        )
        amount_term = f"%{amount_str}%"
        search_filter = or_(
            FinancialTitle.description.ilike(term),
            FinancialTitle.document_number.ilike(term),
            FinancialTitle.notes.ilike(term),
            Payee.name.ilike(term),
            cast(FinancialTitle.amount, String).ilike(amount_term),
        )

    # 1. Compute KPI summary over the base filters (excluding status filter so cards remain clickable)
    summary_stmt = (
        select(
            func.coalesce(
                func.sum(
                    case(
                        (
                            and_(FinancialTitle.status == "open", FinancialTitle.due_date < today),
                            FinancialTitle.amount,
                        ),
                        else_=Decimal("0"),
                    )
                ),
                Decimal("0"),
            ).label("overdue_amount"),
            func.coalesce(
                func.sum(
                    case(
                        (
                            and_(FinancialTitle.status == "open", FinancialTitle.due_date < today),
                            1,
                        ),
                        else_=0,
                    )
                ),
                0,
            ).label("overdue_count"),
            func.coalesce(
                func.sum(
                    case(
                        (
                            and_(FinancialTitle.status == "open", FinancialTitle.due_date == today),
                            FinancialTitle.amount,
                        ),
                        else_=Decimal("0"),
                    )
                ),
                Decimal("0"),
            ).label("due_today_amount"),
            func.coalesce(
                func.sum(
                    case(
                        (
                            and_(FinancialTitle.status == "open", FinancialTitle.due_date == today),
                            1,
                        ),
                        else_=0,
                    )
                ),
                0,
            ).label("due_today_count"),
            func.coalesce(
                func.sum(
                    case(
                        (
                            and_(FinancialTitle.status == "open", FinancialTitle.due_date > today),
                            FinancialTitle.amount,
                        ),
                        else_=Decimal("0"),
                    )
                ),
                Decimal("0"),
            ).label("upcoming_amount"),
            func.coalesce(
                func.sum(
                    case(
                        (
                            and_(FinancialTitle.status == "open", FinancialTitle.due_date > today),
                            1,
                        ),
                        else_=0,
                    )
                ),
                0,
            ).label("upcoming_count"),
            func.coalesce(
                func.sum(
                    case(
                        (
                            FinancialTitle.status == "paid",
                            func.coalesce(FinancialTitle.paid_amount, FinancialTitle.amount),
                        ),
                        else_=Decimal("0"),
                    )
                ),
                Decimal("0"),
            ).label("paid_amount"),
            func.coalesce(
                func.sum(case((FinancialTitle.status == "paid", 1), else_=0)),
                0,
            ).label("paid_count"),
        )
        .select_from(FinancialTitle)
        .outerjoin(Payee, FinancialTitle.payee_id == Payee.id)
        .where(*base_filters)
    )
    if search_filter is not None:
        summary_stmt = summary_stmt.where(search_filter)

    summary_row = (await session.execute(summary_stmt)).one()
    overdue_amount = Decimal(summary_row.overdue_amount or 0)
    due_today_amount = Decimal(summary_row.due_today_amount or 0)
    upcoming_amount = Decimal(summary_row.upcoming_amount or 0)
    overdue_count = int(summary_row.overdue_count or 0)
    due_today_count = int(summary_row.due_today_count or 0)
    upcoming_count = int(summary_row.upcoming_count or 0)

    summary = FinancialTitlesSummary(
        overdue_amount=overdue_amount,
        overdue_count=overdue_count,
        due_today_amount=due_today_amount,
        due_today_count=due_today_count,
        upcoming_amount=upcoming_amount,
        upcoming_count=upcoming_count,
        open_amount=overdue_amount + due_today_amount + upcoming_amount,
        open_count=overdue_count + due_today_count + upcoming_count,
        paid_amount=Decimal(summary_row.paid_amount or 0),
        paid_count=int(summary_row.paid_count or 0),
    )

    # 2. Apply status filter for paginated table query
    list_filters = list(base_filters)
    if status_filter == "open":
        list_filters.append(FinancialTitle.status == "open")
    elif status_filter == "overdue":
        list_filters.append(and_(FinancialTitle.status == "open", FinancialTitle.due_date < today))
    elif status_filter == "due_today":
        list_filters.append(and_(FinancialTitle.status == "open", FinancialTitle.due_date == today))
    elif status_filter == "upcoming":
        list_filters.append(and_(FinancialTitle.status == "open", FinancialTitle.due_date > today))
    elif status_filter == "paid":
        list_filters.append(FinancialTitle.status == "paid")
    elif status_filter == "cancelled":
        list_filters.append(FinancialTitle.status == "cancelled")

    base_query = (
        select(FinancialTitle)
        .outerjoin(Payee, FinancialTitle.payee_id == Payee.id)
        .where(*list_filters)
    )
    if search_filter is not None:
        base_query = base_query.where(search_filter)

    total = await session.scalar(select(func.count()).select_from(base_query.subquery())) or 0

    if sort_by == "amount":
        order_col = FinancialTitle.amount
    elif sort_by == "description":
        order_col = FinancialTitle.description
    elif sort_by == "paid_at":
        order_col = FinancialTitle.paid_at
    elif sort_by == "status":
        order_col = case(
            (and_(FinancialTitle.status == "open", FinancialTitle.due_date < today), 0),
            (and_(FinancialTitle.status == "open", FinancialTitle.due_date == today), 1),
            (FinancialTitle.status == "open", 2),
            (FinancialTitle.status == "paid", 3),
            else_=4,
        )
    else:
        order_col = FinancialTitle.due_date

    order_expr = order_col.desc() if sort_dir == "desc" else order_col.asc()
    items_query = (
        base_query.options(*_eager_options())
        .order_by(order_expr, FinancialTitle.due_date.asc(), FinancialTitle.created_at.desc())
        .offset((page - 1) * limit)
        .limit(limit)
    )
    rows = list((await session.execute(items_query)).scalars().all())
    if rows:
        title_ids = [r.id for r in rows]
        att_rows = await session.execute(
            select(
                FinancialTitleAttachment.financial_title_id,
                func.count(FinancialTitleAttachment.id),
            )
            .where(FinancialTitleAttachment.financial_title_id.in_(title_ids))
            .group_by(FinancialTitleAttachment.financial_title_id)
        )
        counts = dict(att_rows.all())
        for r in rows:
            r.attachment_count = int(counts.get(r.id, 0))
    return rows, int(total), summary


async def _validate_optional_refs(
    session: AsyncSession,
    company_id: uuid.UUID,
    *,
    account_id: Optional[uuid.UUID] = None,
    chart_account_id: Optional[uuid.UUID] = None,
    cost_center_id: Optional[uuid.UUID] = None,
    payee_id: Optional[uuid.UUID] = None,
) -> None:
    if account_id is not None:
        res = await session.execute(
            select(Account.id)
            .outerjoin(BankConnection)
            .where(
                Account.id == account_id,
                or_(Account.company_id == company_id, BankConnection.company_id == company_id),
            )
        )
        if res.scalar_one_or_none() is None:
            raise ValueError("Conta bancária não encontrada.")
    if chart_account_id is not None:
        res = await session.execute(
            select(ChartAccount.id).where(
                ChartAccount.id == chart_account_id, ChartAccount.company_id == company_id
            )
        )
        if res.scalar_one_or_none() is None:
            raise ValueError("Categoria não encontrada.")
    if cost_center_id is not None:
        res = await session.execute(
            select(CostCenter.id).where(
                CostCenter.id == cost_center_id, CostCenter.company_id == company_id
            )
        )
        if res.scalar_one_or_none() is None:
            raise ValueError("Centro de custo não encontrado.")
    if payee_id is not None:
        res = await session.execute(
            select(Payee.id).where(Payee.id == payee_id, Payee.company_id == company_id)
        )
        if res.scalar_one_or_none() is None:
            raise ValueError("Fornecedor/Cliente não encontrado.")


async def create_titles(
    session: AsyncSession, company_id: uuid.UUID, data: FinancialTitleCreate
) -> list[FinancialTitle]:
    await _validate_optional_refs(
        session,
        company_id,
        account_id=data.account_id,
        chart_account_id=data.chart_account_id,
        cost_center_id=data.cost_center_id,
        payee_id=data.payee_id,
    )

    total_installments = data.total_installments or 1
    is_installment = total_installments > 1
    group_id = uuid.uuid4() if is_installment else None

    if is_installment and data.amount_mode == "total":
        base_amount = (data.amount / Decimal(total_installments)).quantize(
            Decimal("0.01"), rounding=ROUND_DOWN
        )
        remainder = data.amount - (base_amount * total_installments)
        installment_amounts = [
            base_amount + remainder if i == 0 else base_amount for i in range(total_installments)
        ]
    else:
        installment_amounts = [data.amount for _ in range(total_installments)]

    issue_date = data.issue_date or date.today()
    created: list[FinancialTitle] = []
    for i in range(total_installments):
        title = FinancialTitle(
            company_id=company_id,
            type=data.type,
            description=data.description.strip(),
            amount=installment_amounts[i],
            currency=data.currency or "BRL",
            issue_date=issue_date,
            due_date=_add_months(data.due_date, i),
            status="open",
            account_id=data.account_id,
            chart_account_id=data.chart_account_id,
            cost_center_id=data.cost_center_id,
            payee_id=data.payee_id,
            document_number=data.document_number.strip() if data.document_number else None,
            payment_method=data.payment_method or None,
            notes=data.notes.strip() if data.notes else None,
            installment_group_id=group_id,
            installment_number=(i + 1) if is_installment else None,
            total_installments=total_installments if is_installment else None,
        )
        session.add(title)
        created.append(title)

    await session.commit()

    created_ids = [t.id for t in created]
    result = await session.execute(
        select(FinancialTitle)
        .where(FinancialTitle.id.in_(created_ids))
        .options(*_eager_options())
        .order_by(FinancialTitle.due_date.asc(), FinancialTitle.installment_number.asc())
    )
    return list(result.scalars().all())


async def update_title(
    session: AsyncSession,
    title_id: uuid.UUID,
    company_id: uuid.UUID,
    data: FinancialTitleUpdate,
    *,
    scope: str = "single",
) -> Optional[FinancialTitle]:
    title = await get_title(session, title_id, company_id)
    if not title:
        return None

    update_data = data.model_dump(exclude_unset=True)
    await _validate_optional_refs(
        session,
        company_id,
        account_id=update_data.get("account_id"),
        chart_account_id=update_data.get("chart_account_id"),
        cost_center_id=update_data.get("cost_center_id"),
        payee_id=update_data.get("payee_id"),
    )

    if "description" in update_data and update_data["description"] is not None:
        update_data["description"] = update_data["description"].strip()
    if "document_number" in update_data and update_data["document_number"] is not None:
        update_data["document_number"] = update_data["document_number"].strip() or None
    if "notes" in update_data and update_data["notes"] is not None:
        update_data["notes"] = update_data["notes"].strip() or None

    for field, val in update_data.items():
        setattr(title, field, val)

    if scope == "open_in_group" and title.installment_group_id:
        shared_fields = {
            k: v
            for k, v in update_data.items()
            if k
            in {
                "description",
                "amount",
                "account_id",
                "chart_account_id",
                "cost_center_id",
                "payee_id",
                "payment_method",
                "notes",
            }
        }
        if shared_fields:
            siblings_res = await session.execute(
                select(FinancialTitle).where(
                    FinancialTitle.company_id == company_id,
                    FinancialTitle.installment_group_id == title.installment_group_id,
                    FinancialTitle.status == "open",
                    FinancialTitle.id != title.id,
                )
            )
            for sibling in siblings_res.scalars().all():
                for field, val in shared_fields.items():
                    setattr(sibling, field, val)

    await session.commit()
    return await get_title(session, title.id, company_id)


async def delete_title(
    session: AsyncSession,
    title_id: uuid.UUID,
    company_id: uuid.UUID,
    *,
    scope: str = "single",
) -> int:
    title = await get_title(session, title_id, company_id)
    if not title:
        return 0

    if title.status == "paid":
        raise ValueError("Estorne a baixa antes de excluir este título.")

    if scope == "open_in_group" and title.installment_group_id:
        siblings_res = await session.execute(
            select(FinancialTitle).where(
                FinancialTitle.company_id == company_id,
                FinancialTitle.installment_group_id == title.installment_group_id,
                FinancialTitle.status == "open",
            )
        )
        targets = list(siblings_res.scalars().all())
        await cleanup_title_attachment_files(session, [t.id for t in targets])
        for target in targets:
            await session.delete(target)
        await session.commit()
        return len(targets)

    await cleanup_title_attachment_files(session, [title.id])
    await session.delete(title)
    await session.commit()
    return 1


async def get_match_candidates(
    session: AsyncSession,
    title_id: uuid.UUID,
    company_id: uuid.UUID,
    *,
    search: Optional[str] = None,
    account_id: Optional[uuid.UUID] = None,
    limit: int = 25,
) -> list[MatchCandidateRead]:
    title = await get_title(session, title_id, company_id)
    if not title:
        raise ValueError("Título não encontrado.")

    expected_tx_type = "debit" if title.type == "payable" else "credit"
    window_days = 180 if (search and search.strip()) else 60
    min_date = title.due_date - timedelta(days=window_days)
    max_date = title.due_date + timedelta(days=window_days)

    already_linked_subq = select(FinancialTitle.transaction_id).where(
        FinancialTitle.company_id == company_id,
        FinancialTitle.transaction_id.is_not(None),
    )

    stmt = (
        select(Transaction)
        .outerjoin(Account, Transaction.account_id == Account.id)
        .outerjoin(BankConnection, Account.connection_id == BankConnection.id)
        .outerjoin(Payee, Transaction.payee_id == Payee.id)
        .where(
            or_(Transaction.company_id == company_id, BankConnection.company_id == company_id),
            Transaction.type == expected_tx_type,
            Transaction.transfer_pair_id.is_(None),
            Transaction.id.notin_(already_linked_subq),
            Transaction.date >= min_date,
            Transaction.date <= max_date,
        )
        .options(
            selectinload(Transaction.account),
            selectinload(Transaction.payee_entity),
            selectinload(Transaction.chart_account),
        )
    )

    if account_id:
        stmt = stmt.where(Transaction.account_id == account_id)

    if search and search.strip():
        term = f"%{search.strip()}%"
        amount_str = (
            search.replace("R$", "").replace("R", "").replace("$", "").strip().replace(",", ".")
        )
        stmt = stmt.where(
            or_(
                Transaction.description.ilike(term),
                Transaction.payee.ilike(term),
                Transaction.notes.ilike(term),
                Payee.name.ilike(term),
                cast(Transaction.amount, String).ilike(f"%{amount_str}%"),
            )
        )

    stmt = stmt.order_by(Transaction.date.desc()).limit(200)
    candidates = list((await session.execute(stmt)).scalars().all())

    title_amt = Decimal(title.amount)
    scored: list[tuple[tuple, MatchCandidateRead]] = []
    for tx in candidates:
        amt_diff = abs(Decimal(tx.amount) - title_amt)
        is_exact = amt_diff < Decimal("0.01")
        rel_diff = float(amt_diff / title_amt) if title_amt > 0 else float(amt_diff)
        days_diff = abs((tx.date - title.due_date).days)
        same_payee = 0 if (title.payee_id and tx.payee_id == title.payee_id) else 1
        sort_key = (0 if is_exact else 1, round(rel_diff, 3), same_payee, days_diff)

        scored.append(
            (
                sort_key,
                MatchCandidateRead(
                    id=tx.id,
                    description=tx.description,
                    amount=tx.amount,
                    date=tx.date,
                    type=tx.type,
                    source=tx.source,
                    account_id=tx.account_id,
                    account_name=(
                        tx.account.display_name or tx.account.name if tx.account else None
                    ),
                    payee_name=tx.payee_entity.name if tx.payee_entity else tx.payee,
                    chart_account_name=(
                        f"{tx.chart_account.code} - {tx.chart_account.name}"
                        if tx.chart_account and tx.chart_account.code
                        else (tx.chart_account.name if tx.chart_account else None)
                    ),
                    is_exact_amount=is_exact,
                    days_diff=days_diff,
                ),
            )
        )

    scored.sort(key=lambda item: item[0])
    return [item[1] for item in scored[:limit]]


async def settle_title(
    session: AsyncSession,
    title_id: uuid.UUID,
    company_id: uuid.UUID,
    data: FinancialTitleSettleRequest,
) -> FinancialTitle:
    title = await get_title(session, title_id, company_id)
    if not title:
        raise ValueError("Título não encontrado.")
    if title.status != "open":
        raise ValueError("Apenas títulos em aberto podem ser baixados.")

    expected_tx_type = "debit" if title.type == "payable" else "credit"

    if data.mode == "link_transaction":
        if not data.transaction_id:
            raise ValueError("Selecione um lançamento bancário para vincular.")

        tx = await transaction_service.get_transaction(session, data.transaction_id, company_id)
        if not tx:
            raise ValueError("Lançamento bancário não encontrado.")
        if tx.type != expected_tx_type:
            expected_label = "saída (despesa)" if expected_tx_type == "debit" else "entrada (receita)"
            raise ValueError(f"O lançamento selecionado precisa ser uma {expected_label}.")
        if tx.transfer_pair_id is not None:
            raise ValueError("Não é possível vincular um título a uma transferência entre contas.")

        existing_link = await session.scalar(
            select(FinancialTitle.id).where(
                FinancialTitle.transaction_id == tx.id,
                FinancialTitle.id != title.id,
            )
        )
        if existing_link is not None:
            raise ValueError("Este lançamento já está vinculado a outro título.")

        if data.sync_metadata:
            if not tx.chart_account_id and title.chart_account_id:
                tx.chart_account_id = title.chart_account_id
            if not tx.cost_center_id and title.cost_center_id:
                tx.cost_center_id = title.cost_center_id
            if not tx.payee_id and title.payee_id:
                tx.payee_id = title.payee_id

        title.status = "paid"
        title.paid_at = tx.date
        title.paid_amount = tx.amount
        title.account_id = tx.account_id
        title.transaction_id = tx.id
        title.transaction_created_by_settlement = False
        await session.commit()
        updated = await get_title(session, title.id, company_id)
        assert updated is not None
        return updated

    # Mode: create_transaction
    target_account_id = data.account_id or title.account_id
    if not target_account_id:
        raise ValueError("Selecione a conta bancária para realizar a baixa.")

    paid_at = data.paid_at or date.today()
    paid_amount = data.paid_amount if data.paid_amount is not None else title.amount
    tx_description = (
        f"{title.description} ({title.installment_number}/{title.total_installments})"
        if title.total_installments and title.total_installments > 1 and title.installment_number
        else title.description
    )

    tx_create = TransactionCreate(
        description=tx_description,
        amount=paid_amount,
        date=paid_at,
        type=expected_tx_type,
        account_id=target_account_id,
        chart_account_id=title.chart_account_id,
        cost_center_id=title.cost_center_id,
        payee_id=title.payee_id,
        currency=title.currency,
        notes=title.notes,
    )
    created_tx = await transaction_service.create_transaction(session, company_id, tx_create)

    # Re-fetch title in current session after create_transaction committed
    title_ref = await get_title(session, title.id, company_id)
    assert title_ref is not None
    title_ref.status = "paid"
    title_ref.paid_at = paid_at
    title_ref.paid_amount = paid_amount
    title_ref.account_id = target_account_id
    title_ref.transaction_id = created_tx.id
    title_ref.transaction_created_by_settlement = True
    await session.commit()

    updated = await get_title(session, title.id, company_id)
    assert updated is not None
    return updated


async def reopen_title(
    session: AsyncSession,
    title_id: uuid.UUID,
    company_id: uuid.UUID,
    *,
    delete_created_transaction: bool = True,
) -> FinancialTitle:
    title = await get_title(session, title_id, company_id)
    if not title:
        raise ValueError("Título não encontrado.")
    if title.status != "paid":
        raise ValueError("Apenas títulos baixados podem ser estornados.")

    linked_tx_id = title.transaction_id
    created_by_settlement = title.transaction_created_by_settlement

    title.status = "open"
    title.paid_at = None
    title.paid_amount = None
    title.transaction_id = None
    title.transaction_created_by_settlement = False
    await session.commit()

    if created_by_settlement and linked_tx_id and delete_created_transaction:
        await transaction_service.delete_transaction(session, linked_tx_id, company_id)

    reopened = await get_title(session, title.id, company_id)
    assert reopened is not None
    return reopened


async def _verify_title_ownership(
    session: AsyncSession, title_id: uuid.UUID, company_id: uuid.UUID
) -> FinancialTitle:
    res = await session.execute(
        select(FinancialTitle).where(
            FinancialTitle.id == title_id,
            FinancialTitle.company_id == company_id,
        )
    )
    title = res.scalar_one_or_none()
    if not title:
        raise LookupError("Título não encontrado.")
    return title


async def upload_title_attachment(
    session: AsyncSession,
    company_id: uuid.UUID,
    title_id: uuid.UUID,
    filename: str,
    content_type: str,
    data: bytes,
    user_id: Optional[uuid.UUID] = None,
) -> FinancialTitleAttachment:
    filename = attachment_service.sanitize_filename(filename)
    attachment_service._validate_file(filename, content_type, len(data))
    await _verify_title_ownership(session, title_id, company_id)

    settings = get_settings()
    current_count = await session.scalar(
        select(func.count(FinancialTitleAttachment.id)).where(
            FinancialTitleAttachment.financial_title_id == title_id
        )
    )
    if (current_count or 0) >= settings.storage_max_attachments_per_transaction:
        raise ValueError(
            f"Limite máximo de {settings.storage_max_attachments_per_transaction} anexos por título atingido."
        )

    prefix = uuid.uuid4().hex[:8]
    storage_key = f"{company_id}/financial_titles/{title_id}/{prefix}_{filename}"

    storage = get_storage_provider()
    try:
        stored = await storage.upload(storage_key, data, content_type)
        stored_key = stored.storage_key
        stored_content_type = stored.content_type
        stored_size = stored.size
    except Exception:
        stored_key = storage_key
        stored_content_type = content_type
        stored_size = len(data)

    att = FinancialTitleAttachment(
        financial_title_id=title_id,
        user_id=user_id,
        filename=filename,
        storage_key=stored_key,
        content_type=stored_content_type,
        size=stored_size,
        file_data=data,
    )
    session.add(att)
    await session.commit()
    await session.refresh(att)
    return att


async def list_title_attachments(
    session: AsyncSession, company_id: uuid.UUID, title_id: uuid.UUID
) -> list[FinancialTitleAttachment]:
    await _verify_title_ownership(session, title_id, company_id)
    result = await session.execute(
        select(FinancialTitleAttachment)
        .options(defer(FinancialTitleAttachment.file_data))
        .where(FinancialTitleAttachment.financial_title_id == title_id)
        .order_by(FinancialTitleAttachment.created_at)
    )
    return list(result.scalars().all())


async def _get_title_attachment_for_company(
    session: AsyncSession,
    title_id: uuid.UUID,
    attachment_id: uuid.UUID,
    company_id: uuid.UUID,
    include_data: bool = False,
) -> FinancialTitleAttachment:
    stmt = (
        select(FinancialTitleAttachment)
        .join(FinancialTitle, FinancialTitleAttachment.financial_title_id == FinancialTitle.id)
        .where(
            FinancialTitleAttachment.id == attachment_id,
            FinancialTitleAttachment.financial_title_id == title_id,
            FinancialTitle.company_id == company_id,
        )
    )
    if not include_data:
        stmt = stmt.options(defer(FinancialTitleAttachment.file_data))
    att = (await session.execute(stmt)).scalar_one_or_none()
    if not att:
        raise LookupError("Anexo não encontrado.")
    return att


async def download_title_attachment(
    session: AsyncSession, title_id: uuid.UUID, attachment_id: uuid.UUID, company_id: uuid.UUID
) -> tuple[FinancialTitleAttachment, bytes]:
    att = await _get_title_attachment_for_company(
        session, title_id, attachment_id, company_id, include_data=True
    )
    if att.file_data is not None:
        return att, att.file_data

    storage = get_storage_provider()
    data = await storage.download(att.storage_key)
    return att, data


async def rename_title_attachment(
    session: AsyncSession,
    title_id: uuid.UUID,
    attachment_id: uuid.UUID,
    company_id: uuid.UUID,
    new_filename: str,
) -> FinancialTitleAttachment:
    new_filename = attachment_service.sanitize_filename(new_filename)
    if not new_filename:
        raise ValueError("Nome do arquivo não pode ficar vazio.")

    att = await _get_title_attachment_for_company(session, title_id, attachment_id, company_id)

    original_ext = att.filename.rsplit(".", 1)[-1].lower() if "." in att.filename else ""
    new_ext = new_filename.rsplit(".", 1)[-1].lower() if "." in new_filename else ""
    if original_ext and new_ext != original_ext:
        name_part = new_filename.rsplit(".", 1)[0] if "." in new_filename else new_filename
        new_filename = f"{name_part}.{original_ext}"

    att.filename = new_filename
    await session.commit()
    await session.refresh(att)
    return att


async def delete_title_attachment(
    session: AsyncSession, title_id: uuid.UUID, attachment_id: uuid.UUID, company_id: uuid.UUID
) -> None:
    att = await _get_title_attachment_for_company(session, title_id, attachment_id, company_id)
    storage = get_storage_provider()
    try:
        await storage.delete(att.storage_key)
    except Exception:
        pass
    await session.delete(att)
    await session.commit()


async def cleanup_title_attachment_files(
    session: AsyncSession, title_ids: list[uuid.UUID]
) -> None:
    if not title_ids:
        return
    result = await session.execute(
        select(FinancialTitleAttachment.storage_key).where(
            FinancialTitleAttachment.financial_title_id.in_(title_ids)
        )
    )
    keys = [row[0] for row in result.all()]
    if not keys:
        return
    storage = get_storage_provider()
    for key in keys:
        try:
            await storage.delete(key)
        except Exception:
            pass

