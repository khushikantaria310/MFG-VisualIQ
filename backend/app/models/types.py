import json
from datetime import datetime, timezone

from sqlalchemy import (
    JSON,
    Text,
    TypeDecorator,
)
from sqlalchemy.types import UserDefinedType

from app.database import is_pgvector_active


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class EmbeddingVector(TypeDecorator):
    """Stores 768-dim embeddings as pgvector Vector(768) when active, else JSON."""

    impl = JSON
    cache_ok = True

    def __init__(self, dim: int = 768) -> None:
        super().__init__()
        self.dim = dim

    def load_dialect_impl(self, dialect):
        if dialect.name == "postgresql" and is_pgvector_active():
            return dialect.type_descriptor(vector_type(self.dim))
        return dialect.type_descriptor(JSON())

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        return [float(x) for x in value]

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        return [float(x) for x in value]


class SearchTSVector(TypeDecorator):
    """Stores full-text search vectors as PostgreSQL TSVECTOR and Text on SQLite."""

    impl = Text
    cache_ok = True

    def load_dialect_impl(self, dialect):
        if dialect.name == "postgresql":
            from sqlalchemy.dialects.postgresql import TSVECTOR

            return dialect.type_descriptor(TSVECTOR())
        return dialect.type_descriptor(Text())


class _NativeVector(UserDefinedType):
    """Keep the server's vector type when the optional Python adapter is absent."""

    cache_ok = True

    def __init__(self, dim: int):
        self.dim = dim

    def get_col_spec(self, **kw):
        return f"VECTOR({self.dim})"

    def bind_processor(self, dialect):
        return lambda value: None if value is None else json.dumps(value, allow_nan=False)

    def result_processor(self, dialect, coltype):
        return lambda value: json.loads(value) if isinstance(value, (bytes, str)) else value


def vector_type(dim: int):
    try:
        from pgvector.sqlalchemy import Vector
    except ModuleNotFoundError as exc:
        if exc.name != "pgvector":
            raise
        return _NativeVector(dim)
    return Vector(dim)
