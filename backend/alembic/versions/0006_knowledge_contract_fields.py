"""Add knowledge contract fields and deterministic chunk ordering."""

import sqlalchemy as sa
from alembic import op

revision = "0006_knowledge_contract_fields"
down_revision = "s6_work_order_drafts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("documents") as batch_op:
        batch_op.add_column(sa.Column("approved_by", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column("indexed_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.create_foreign_key(
            "fk_documents_approved_by_users",
            "users",
            ["approved_by"],
            ["id"],
            ondelete="SET NULL",
        )
    op.create_index(
        "uq_doc_chunks_document_id_chunk_index",
        "doc_chunks",
        ["document_id", "chunk_index"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index("uq_doc_chunks_document_id_chunk_index", table_name="doc_chunks")
    with op.batch_alter_table("documents") as batch_op:
        batch_op.drop_constraint("fk_documents_approved_by_users", type_="foreignkey")
        batch_op.drop_column("indexed_at")
        batch_op.drop_column("approved_at")
        batch_op.drop_column("approved_by")
