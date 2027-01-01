"""add_financial_title_attachments

Revision ID: b9f2c8d41e07
Revises: a7c4e1b92f03
Create Date: 2027-01-01 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'b9f2c8d41e07'
down_revision: Union[str, Sequence[str], None] = 'a7c4e1b92f03'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create financial_title_attachments table."""
    op.create_table(
        'financial_title_attachments',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('financial_title_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column('filename', sa.String(length=255), nullable=False),
        sa.Column('storage_key', sa.String(length=500), nullable=False),
        sa.Column('content_type', sa.String(length=100), nullable=False),
        sa.Column('size', sa.BigInteger(), nullable=False),
        sa.Column('file_data', sa.LargeBinary(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
        sa.ForeignKeyConstraint(['financial_title_id'], ['financial_titles.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(
        'ix_financial_title_attachments_financial_title_id',
        'financial_title_attachments',
        ['financial_title_id'],
    )


def downgrade() -> None:
    """Drop financial_title_attachments table."""
    op.drop_index(
        'ix_financial_title_attachments_financial_title_id',
        table_name='financial_title_attachments',
    )
    op.drop_table('financial_title_attachments')
