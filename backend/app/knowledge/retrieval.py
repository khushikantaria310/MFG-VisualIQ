"""K3 scoped hybrid retrieval over approved, ready knowledge chunks."""

from collections import defaultdict

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.knowledge.embeddings import embed_text
from app.knowledge.schemas import KnowledgeCitation, resolve_document_scope
from app.models import Asset, DocChunk, Document, TypePart
from app.scope import visible_documents

RRF_K = 60
MAX_CANDIDATES = 2000
MAX_EXCERPT_CHARS = 500
MIN_LEXICAL_COVERAGE = 0.5
MIN_VECTOR_ONLY_SIMILARITY = 0.5
TOKEN_RE_CHARS = set("abcdefghijklmnopqrstuvwxyz0123456789")
STOPWORDS = frozenset(
    {
        "a", "an", "the", "and", "or", "of", "to", "in", "on", "for", "is", "are", "was",
        "were", "be", "by", "with", "at", "as", "it", "this", "that", "what", "how",
        "when", "where", "which", "who", "why", "should", "could", "would", "can", "do",
        "does", "did", "from", "after", "before", "if", "then", "than", "its", "their",
        "every", "each", "not", "no", "must", "may", "might", "about",
    }
)


def _tokens(text: str) -> list[str]:
    tokens: list[str] = []
    current: list[str] = []
    for char in text.lower():
        if char in TOKEN_RE_CHARS:
            current.append(char)
        elif current:
            tokens.append("".join(current))
            current = []
    if current:
        tokens.append("".join(current))
    return tokens


def _cosine(left: list[float] | None, right: list[float]) -> float:
    if not left or len(left) != len(right):
        return 0.0
    return float(sum(a * b for a, b in zip(left, right)))


def _content_tokens(text: str) -> set[str]:
    return {token for token in _tokens(text) if token not in STOPWORDS}


def _lexical_coverage(chunk_text: str, query_tokens: set[str]) -> float:
    if not query_tokens:
        return 0.0
    return len(query_tokens & _content_tokens(chunk_text)) / len(query_tokens)


def _lexical_scores_sqlite(rows, query: str) -> dict[int, float]:
    query_tokens = _content_tokens(query)
    if not query_tokens:
        return {}
    scores: dict[int, float] = {}
    for chunk, _ in rows:
        coverage = _lexical_coverage(chunk.chunk_text, query_tokens)
        if coverage >= MIN_LEXICAL_COVERAGE:
            scores[chunk.id] = coverage
    return scores


def _lexical_scores_postgres(db: Session, rows, query: str) -> dict[int, float]:
    query_tokens = _content_tokens(query)
    scores: dict[int, float] = {}
    if not query_tokens or not rows:
        return scores
    row_by_id = {chunk.id: chunk for chunk, _ in rows}
    chunk_ids = list(row_by_id)
    ts_query = func.plainto_tsquery("english", query)
    ranks: dict[int, float] = {}
    for start in range(0, len(chunk_ids), 500):
        batch = chunk_ids[start : start + 500]
        result = db.execute(
            select(
                DocChunk.id,
                func.ts_rank(DocChunk.search_tsv, ts_query).label("rank"),
            ).where(
                DocChunk.id.in_(batch),
                DocChunk.search_tsv.op("@@")(ts_query),
            )
        ).all()
        for chunk_id, rank in result:
            if rank is not None and float(rank) > 0:
                ranks[chunk_id] = float(rank)
    for chunk_id, chunk in row_by_id.items():
        coverage = _lexical_coverage(chunk.chunk_text, query_tokens)
        if coverage >= MIN_LEXICAL_COVERAGE:
            scores[chunk_id] = ranks.get(chunk_id, coverage)
    return scores


def _context_filter(
    *,
    org_id: int,
    plant_id: int | None,
    asset: Asset | None,
    part: TypePart | None,
):
    conditions = [
        Document.org_id == org_id,
        Document.status == "ready",
        Document.approval_status == "approved",
        visible_documents(org_id, plant_id),
    ]
    asset_type_id = asset.asset_type_id if asset is not None else (part.asset_type_id if part else None)
    if asset is not None:
        catalog = and_(Document.plant_id.is_(None), Document.asset_id.is_(None))
        local = or_(
            and_(Document.plant_id == asset.plant_id, Document.asset_id.is_(None)),
            and_(Document.asset_id == asset.id, Document.plant_id.is_(None)),
        )
        conditions.append(or_(catalog, local))
    elif part is not None:
        conditions.append(and_(Document.plant_id.is_(None), Document.asset_id.is_(None)))
    if asset_type_id is not None:
        conditions.append(or_(Document.asset_type_id.is_(None), Document.asset_type_id == asset_type_id))
    if part is not None:
        conditions.append(or_(Document.type_part_id.is_(None), Document.type_part_id == part.id))
    return and_(*conditions)


def _citation(chunk: DocChunk, document: Document, score: float) -> KnowledgeCitation:
    return KnowledgeCitation(
        chunk_id=chunk.id,
        document_id=document.id,
        chunk_index=chunk.chunk_index,
        document_title=document.title,
        scope=resolve_document_scope(
            plant_id=document.plant_id,
            asset_id=document.asset_id,
            type_part_id=document.type_part_id,
        ),
        revision=document.revision,
        provenance=document.provenance,
        approval_status="approved",
        page=chunk.page,
        section=chunk.section,
        excerpt=chunk.chunk_text[:MAX_EXCERPT_CHARS],
        score=round(score, 6),
    )


def search_knowledge(
    db: Session,
    *,
    org_id: int,
    plant_id: int | None,
    query: str,
    limit: int = 5,
    asset: Asset | None = None,
    part: TypePart | None = None,
) -> list[KnowledgeCitation]:
    """Return RRF-ranked citations from approved, ready chunks within scope."""
    query_tokens = _content_tokens(query)
    if not query_tokens:
        return []

    stmt = (
        select(DocChunk, Document)
        .join(Document, DocChunk.document_id == Document.id)
        .where(_context_filter(org_id=org_id, plant_id=plant_id, asset=asset, part=part))
        .order_by(DocChunk.id.asc())
        .limit(MAX_CANDIDATES)
    )
    rows = db.execute(stmt).all()
    if not rows:
        return []

    dialect = db.get_bind().dialect.name
    if dialect == "postgresql":
        lexical_scores = _lexical_scores_postgres(db, rows, query)
    else:
        lexical_scores = _lexical_scores_sqlite(rows, query)

    query_vector = embed_text(query)
    vector_scores = {
        chunk.id: _cosine(chunk.embedding, query_vector) for chunk, _ in rows
    }
    # With deterministic hash embeddings, unrelated queries can produce small
    # collision similarities. Require meaningful lexical coverage or a strong
    # vector match so insufficient evidence abstains instead of citing noise.
    eligible_ids = set(lexical_scores) | {
        chunk_id
        for chunk_id, score in vector_scores.items()
        if score >= MIN_VECTOR_ONLY_SIMILARITY
    }
    vector_ranked = [
        (chunk, document, vector_scores[chunk.id])
        for chunk, document in rows
        if chunk.id in eligible_ids and vector_scores[chunk.id] > 0
    ]
    vector_ranked.sort(key=lambda item: (-item[2], item[0].id))
    row_by_id = {chunk.id: (chunk, document) for chunk, document in rows}
    lexical_ranked = sorted(
        ((row_by_id[chunk_id][0], row_by_id[chunk_id][1], score) for chunk_id, score in lexical_scores.items()),
        key=lambda item: (-item[2], item[0].id),
    )

    rrf: dict[int, float] = defaultdict(float)
    for rank, (chunk, _document, _score) in enumerate(vector_ranked, start=1):
        rrf[chunk.id] += 1.0 / (RRF_K + rank)
    for rank, (chunk, _document, _score) in enumerate(lexical_ranked, start=1):
        rrf[chunk.id] += 1.0 / (RRF_K + rank)
    if not rrf:
        return []

    ranked_ids = sorted(rrf, key=lambda chunk_id: (-rrf[chunk_id], chunk_id))[:limit]
    return [_citation(row_by_id[chunk_id][0], row_by_id[chunk_id][1], rrf[chunk_id]) for chunk_id in ranked_ids]
