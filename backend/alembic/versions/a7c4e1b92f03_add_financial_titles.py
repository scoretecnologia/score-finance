"""add_financial_titles

Revision ID: a7c4e1b92f03
Revises: 9cc22ebc012d
Create Date: 2027-01-01 09:45:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'a7c4e1b92f03'
down_revision: Union[str, Sequence[str], None] = '9cc22ebc012d'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create financial_titles table for accounts payable and receivable."""
    op.create_table(
        'financial_titles',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('company_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('type', sa.String(length=20), nullable=False),
        sa.Column('description', sa.String(length=500), nullable=False),
        sa.Column('amount', sa.Numeric(precision=15, scale=2), nullable=False),
        sa.Column('currency', sa.String(length=3), nullable=False, server_default='BRL'),
        sa.Column('issue_date', sa.Date(), nullable=True),
        sa.Column('due_date', sa.Date(), nullable=False),
        sa.Column('status', sa.String(length=20), nullable=False, server_default='open'),
        sa.Column('paid_at', sa.Date(), nullable=True),
        sa.Column('paid_amount', sa.Numeric(precision=15, scale=2), nullable=True),
        sa.Column('account_id', postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column('chart_account_id', postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column('cost_center_id', postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column('payee_id', postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column('transaction_id', postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column('transaction_created_by_settlement', sa.Boolean(), nullable=False, server_default=sa.text('false')),
        sa.Column('document_number', sa.String(length=100), nullable=True),
        sa.Column('payment_method', sa.String(length=40), nullable=True),
        sa.Column('notes', sa.String(length=1000), nullable=True),
        sa.Column('installment_group_id', postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column('installment_number', sa.SmallInteger(), nullable=True),
        sa.Column('total_installments', sa.SmallInteger(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
        sa.ForeignKeyConstraint(['account_id'], ['accounts.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['chart_account_id'], ['chart_accounts.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['cost_center_id'], ['cost_centers.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['payee_id'], ['payees.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['transaction_id'], ['transactions.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('transaction_id', name='uq_financial_titles_transaction_id'),
    )
    op.create_index('ix_financial_titles_company_id', 'financial_titles', ['company_id'])
    op.create_index('ix_financial_titles_due_date', 'financial_titles', ['due_date'])
    op.create_index('ix_financial_titles_installment_group_id', 'financial_titles', ['installment_group_id'])
    op.create_index('ix_financial_titles_company_type_due', 'financial_titles', ['company_id', 'type', 'due_date'])
    op.create_index('ix_financial_titles_company_type_status', 'financial_titles', ['company_id', 'type', 'status'])


def downgrade() -> None:
    """Drop financial_titles table."""
    op.drop_index('ix_financial_titles_company_type_status', table_name='financial_titles')
    op.drop_index('ix_financial_titles_company_type_due', table_name='financial_titles')
    op.drop_index('ix_financial_titles_installment_group_id', table_name='financial_titles')
    op.drop_index('ix_financial_titles_due_date', table_name='financial_titles')
    op.drop_index('ix_financial_titles_company_id', table_name='financial_titles')
    op.drop_table('financial_titles')
