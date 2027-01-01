import uuid
from datetime import date
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, status
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import current_active_user
from app.core.database import get_async_session
from app.core.tenant import get_current_company, require_role
from app.models.company import Company
from app.models.user import User
from app.schemas.attachment import AttachmentRename
from app.schemas.financial_title import (
    FinancialTitleAttachmentRead,
    FinancialTitleCreate,
    FinancialTitleRead,
    FinancialTitleReopenRequest,
    FinancialTitleSettleRequest,
    FinancialTitleType,
    FinancialTitleUpdate,
    MatchCandidateRead,
    PaginatedFinancialTitles,
)
from app.services import financial_title_service

router = APIRouter(prefix="/api/financial-titles", tags=["financial-titles"])


@router.get("", response_model=PaginatedFinancialTitles)
async def list_financial_titles(
    type: FinancialTitleType = Query(..., description="payable or receivable"),
    status_filter: Optional[str] = Query(None, alias="status"),
    from_date: Optional[date] = Query(None, alias="from"),
    to_date: Optional[date] = Query(None, alias="to"),
    date_field: Literal["due_date", "paid_at", "issue_date"] = Query("due_date"),
    payee_id: Optional[uuid.UUID] = Query(None),
    chart_account_id: Optional[uuid.UUID] = Query(None),
    cost_center_id: Optional[uuid.UUID] = Query(None),
    account_id: Optional[uuid.UUID] = Query(None),
    q: Optional[str] = Query(None),
    sort_by: Literal["due_date", "amount", "description", "status", "paid_at"] = Query("due_date"),
    sort_dir: Literal["asc", "desc"] = Query("asc"),
    reference_date: Optional[date] = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
    company: Company = Depends(get_current_company),
):
    rows, total, summary = await financial_title_service.list_titles(
        session,
        company.id,
        title_type=type,
        status_filter=status_filter,
        from_date=from_date,
        to_date=to_date,
        date_field=date_field,
        payee_id=payee_id,
        chart_account_id=chart_account_id,
        cost_center_id=cost_center_id,
        account_id=account_id,
        search=q,
        sort_by=sort_by,
        sort_dir=sort_dir,
        page=page,
        limit=limit,
        reference_date=reference_date,
    )
    items = [financial_title_service.serialize_title(row, today=reference_date) for row in rows]
    return PaginatedFinancialTitles(
        items=items,
        total=total,
        page=page,
        limit=limit,
        summary=summary,
    )


@router.post("", response_model=list[FinancialTitleRead], status_code=status.HTTP_201_CREATED)
async def create_financial_titles(
    data: FinancialTitleCreate,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
    company: Company = Depends(require_role("owner", "admin", "member")),
):
    try:
        created = await financial_title_service.create_titles(session, company.id, data)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return [financial_title_service.serialize_title(item) for item in created]


@router.get("/{title_id}", response_model=FinancialTitleRead)
async def get_financial_title(
    title_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
    company: Company = Depends(get_current_company),
):
    title = await financial_title_service.get_title(session, title_id, company.id)
    if not title:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Título não encontrado.")
    return financial_title_service.serialize_title(title)


@router.patch("/{title_id}", response_model=FinancialTitleRead)
async def update_financial_title(
    title_id: uuid.UUID,
    data: FinancialTitleUpdate,
    scope: Literal["single", "open_in_group"] = Query("single"),
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
    company: Company = Depends(require_role("owner", "admin", "member")),
):
    try:
        updated = await financial_title_service.update_title(
            session, title_id, company.id, data, scope=scope
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    if not updated:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Título não encontrado.")
    return financial_title_service.serialize_title(updated)


@router.delete("/{title_id}")
async def delete_financial_title(
    title_id: uuid.UUID,
    scope: Literal["single", "open_in_group"] = Query("single"),
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
    company: Company = Depends(require_role("owner", "admin", "member")),
):
    try:
        deleted_count = await financial_title_service.delete_title(
            session, title_id, company.id, scope=scope
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    if deleted_count == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Título não encontrado.")
    return {"deleted": deleted_count}


@router.get("/{title_id}/match-candidates", response_model=list[MatchCandidateRead])
async def get_match_candidates(
    title_id: uuid.UUID,
    q: Optional[str] = Query(None),
    account_id: Optional[uuid.UUID] = Query(None),
    limit: int = Query(25, ge=1, le=50),
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
    company: Company = Depends(get_current_company),
):
    try:
        return await financial_title_service.get_match_candidates(
            session, title_id, company.id, search=q, account_id=account_id, limit=limit
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))


@router.post("/{title_id}/settle", response_model=FinancialTitleRead)
async def settle_financial_title(
    title_id: uuid.UUID,
    data: FinancialTitleSettleRequest,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
    company: Company = Depends(require_role("owner", "admin", "member")),
):
    try:
        settled = await financial_title_service.settle_title(session, title_id, company.id, data)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return financial_title_service.serialize_title(settled)


@router.post("/{title_id}/reopen", response_model=FinancialTitleRead)
async def reopen_financial_title(
    title_id: uuid.UUID,
    data: FinancialTitleReopenRequest = FinancialTitleReopenRequest(),
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
    company: Company = Depends(require_role("owner", "admin", "member")),
):
    try:
        reopened = await financial_title_service.reopen_title(
            session,
            title_id,
            company.id,
            delete_created_transaction=data.delete_created_transaction,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return financial_title_service.serialize_title(reopened)


@router.get("/{title_id}/attachments", response_model=list[FinancialTitleAttachmentRead])
async def list_title_attachments(
    title_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
    company: Company = Depends(get_current_company),
):
    try:
        return await financial_title_service.list_title_attachments(session, company.id, title_id)
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))


@router.post(
    "/{title_id}/attachments",
    response_model=FinancialTitleAttachmentRead,
    status_code=status.HTTP_201_CREATED,
)
async def upload_title_attachment(
    title_id: uuid.UUID,
    file: UploadFile,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
    company: Company = Depends(require_role("owner", "admin", "member")),
):
    data = await file.read()
    try:
        return await financial_title_service.upload_title_attachment(
            session=session,
            company_id=company.id,
            title_id=title_id,
            filename=file.filename or "unnamed",
            content_type=file.content_type or "application/octet-stream",
            data=data,
            user_id=user.id,
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@router.get("/{title_id}/attachments/{attachment_id}")
async def download_title_attachment(
    title_id: uuid.UUID,
    attachment_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
    company: Company = Depends(get_current_company),
):
    try:
        att, data = await financial_title_service.download_title_attachment(
            session, title_id, attachment_id, company.id
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    return Response(
        content=data,
        media_type=att.content_type,
        headers={"Content-Disposition": f'inline; filename="{att.filename}"'},
    )


@router.patch(
    "/{title_id}/attachments/{attachment_id}",
    response_model=FinancialTitleAttachmentRead,
)
async def rename_title_attachment(
    title_id: uuid.UUID,
    attachment_id: uuid.UUID,
    body: AttachmentRename,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
    company: Company = Depends(require_role("owner", "admin", "member")),
):
    try:
        return await financial_title_service.rename_title_attachment(
            session, title_id, attachment_id, company.id, body.filename
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@router.delete("/{title_id}/attachments/{attachment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_title_attachment(
    title_id: uuid.UUID,
    attachment_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
    company: Company = Depends(require_role("owner", "admin", "member")),
):
    try:
        await financial_title_service.delete_title_attachment(
            session, title_id, attachment_id, company.id
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))

