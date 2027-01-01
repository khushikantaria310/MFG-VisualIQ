"""Deterministic local 768-dim embeddings for offline K2 ingestion."""

import hashlib
import math
import re

from app.knowledge.schemas import EMBEDDING_DIM

HASH_EMBEDDING_MODEL = "deterministic-hash-768"
TOKEN_RE = re.compile(r"[a-z0-9]+")


def _normalize(vector: list[float]) -> list[float]:
    norm = math.sqrt(sum(value * value for value in vector))
    if norm == 0.0:
        return vector
    return [value / norm for value in vector]


def embed_text(text: str, dim: int = EMBEDDING_DIM) -> list[float]:
    """Hash unigrams and bigrams into a fixed-size normalized vector."""
    tokens = TOKEN_RE.findall(text.lower())
    features = tokens + [f"{left}_{right}" for left, right in zip(tokens, tokens[1:])]
    if not features:
        digest = hashlib.sha256(text.encode("utf-8", errors="replace")).digest()
        fallback = [((digest[i % len(digest)] / 255.0) * 2.0 - 1.0) for i in range(dim)]
        return _normalize(fallback)

    vector = [0.0] * dim
    for feature in features:
        digest = hashlib.sha256(feature.encode("utf-8")).digest()
        bucket = int.from_bytes(digest[:4], "big") % dim
        sign = 1.0 if digest[4] & 1 else -1.0
        vector[bucket] += sign
    return _normalize(vector)
