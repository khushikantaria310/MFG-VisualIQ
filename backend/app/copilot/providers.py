"""Provider boundary and deterministic local grounded provider for K5."""

from dataclasses import dataclass
from typing import Protocol
import re

from app.knowledge.schemas import KnowledgeCitation

SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+|\n+")
ACTION_RE = re.compile(
    r"\b(inspect|replace|check|verify|measure|isolate|lock out|clean|tighten|grease|lubricate|"
    r"monitor|record|follow|apply|remove|install|align|test)\b",
    re.IGNORECASE,
)
HYPOTHESIS_RE = re.compile(
    r"\b(may|might|could|possible|possibly|likely|indicate|indicates|suggest|suggests)\b",
    re.IGNORECASE,
)
MAX_FACT_CHARS = 280


@dataclass
class GeneratedAnswer:
    grounded: bool
    abstained: bool
    answer: str
    facts: list[str]
    hypotheses: list[str]
    actions: list[str]
    follow_ups: list[str]


class CopilotProvider(Protocol):
    name: str
    mode: str

    def generate(self, question: str, citations: list[KnowledgeCitation]) -> GeneratedAnswer: ...


def _sentences(text: str) -> list[str]:
    parts = [segment.strip() for segment in SENTENCE_SPLIT_RE.split(text) if segment.strip()]
    return parts or [text.strip()]


def _clean_sentence(text: str) -> str:
    cleaned = " ".join(text.split())
    if len(cleaned) <= MAX_FACT_CHARS:
        return cleaned
    return cleaned[: MAX_FACT_CHARS - 1].rstrip() + "…"


class LocalDeterministicProvider:
    name = "local-deterministic"
    mode = "local_deterministic"

    def generate(self, question: str, citations: list[KnowledgeCitation]) -> GeneratedAnswer:
        if not citations:
            return GeneratedAnswer(
                grounded=False,
                abstained=True,
                answer=(
                    "I do not have approved evidence for that question in this workspace, so I cannot "
                    "answer or provide citations. Upload or approve a relevant manual or SOP, or ask "
                    "about a documented component."
                ),
                facts=[],
                hypotheses=[],
                actions=[],
                follow_ups=[],
            )

        facts: list[str] = []
        actions: list[str] = []
        hypotheses: list[str] = []
        for index, citation in enumerate(citations, start=1):
            marker = f"[{index}]"
            sentences = _sentences(citation.excerpt)
            first = _clean_sentence(sentences[0])
            facts.append(f"{first} {marker}")
            for sentence in sentences:
                cleaned = _clean_sentence(sentence)
                if ACTION_RE.search(cleaned) and len(actions) < 4:
                    entry = f"{cleaned} {marker}"
                    if entry not in actions:
                        actions.append(entry)
                if HYPOTHESIS_RE.search(cleaned) and len(hypotheses) < 4:
                    entry = f"{cleaned} {marker}"
                    if entry not in hypotheses:
                        hypotheses.append(entry)

        if not actions:
            actions.append("Review the cited approved procedure before acting [1].")
        if not hypotheses:
            hypotheses.append(
                "The retrieved excerpts do not confirm a root cause; any cause not stated in the "
                "cited documents remains unverified."
            )

        answer = "Based on approved local documents: " + " ".join(facts[:3])
        follow_ups = [
            "What safety precautions apply?",
            "What is the inspection interval?",
            "Which component should I check first?",
        ]
        return GeneratedAnswer(
            grounded=True,
            abstained=False,
            answer=answer,
            facts=facts,
            hypotheses=hypotheses,
            actions=actions,
            follow_ups=follow_ups,
        )


def get_provider() -> CopilotProvider:
    """Local deterministic grounded mode is always available without cloud keys."""
    return LocalDeterministicProvider()
