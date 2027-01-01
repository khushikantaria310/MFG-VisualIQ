"""K2 structure-aware chunking for extracted markdown/plain-text pages."""

import re

from app.knowledge.schemas import CHUNK_MAX_CHARS, ChunkDraft, ExtractedPage

HEADING_RE = re.compile(r"^(#{1,4})\s+(.*\S)\s*$")
TABLE_SEPARATOR_RE = re.compile(r"^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$")
DEFAULT_SECTION = "Overview"


def _is_table_row(line: str) -> bool:
    return line.lstrip().startswith("|")


def _is_table_separator(line: str) -> bool:
    return bool(TABLE_SEPARATOR_RE.match(line)) and ("|" in line or "-" in line)


def _buffer_only_headings(buffer: list[str]) -> bool:
    content = [line for line in buffer if line.strip()]
    return bool(content) and all(HEADING_RE.match(line) for line in content)


def _split_long_line(line: str, max_chars: int) -> list[str]:
    if len(line) <= max_chars:
        return [line]
    pieces: list[str] = []
    remaining = line
    while len(remaining) > max_chars:
        cut = remaining.rfind(" ", 0, max_chars)
        if cut <= 0:
            cut = max_chars
        pieces.append(remaining[:cut].rstrip())
        remaining = remaining[cut:].lstrip()
    if remaining:
        pieces.append(remaining)
    return [piece for piece in pieces if piece]


def chunk_pages(pages: list[ExtractedPage], max_chars: int = CHUNK_MAX_CHARS) -> list[ChunkDraft]:
    """Produce deterministic ordered chunks preserving headings, tables, and pages."""
    drafts: list[ChunkDraft] = []
    current_section = DEFAULT_SECTION

    def emit(text: str, page: int | None, section: str) -> None:
        cleaned = text.strip()
        if not cleaned:
            return
        drafts.append(
            ChunkDraft(
                chunk_index=len(drafts),
                chunk_text=cleaned,
                page=page,
                section=section[:255] if section else None,
            )
        )

    for page in pages:
        lines = page.text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
        buffer: list[str] = []
        buffer_len = 0
        buffer_section = current_section

        def flush() -> None:
            nonlocal buffer, buffer_len, buffer_section
            if buffer:
                emit("\n".join(buffer), page.page, buffer_section)
            buffer = []
            buffer_len = 0
            buffer_section = current_section

        def append_line(line: str) -> None:
            nonlocal buffer_len
            cost = len(line) + (1 if buffer else 0)
            if buffer and buffer_len + cost > max_chars:
                flush()
                cost = len(line)
            buffer.append(line)
            buffer_len = cost

        index = 0
        while index < len(lines):
            line = lines[index]

            heading = HEADING_RE.match(line)
            if heading:
                if buffer and not _buffer_only_headings(buffer):
                    flush()
                current_section = heading.group(2).strip()[:255] or DEFAULT_SECTION
                buffer_section = current_section
                append_line(line)
                index += 1
                continue

            if line.strip() == "":
                if buffer and buffer[-1] != "":
                    append_line("")
                index += 1
                continue

            if _is_table_row(line):
                block: list[str] = []
                while index < len(lines) and _is_table_row(lines[index]):
                    block.append(lines[index])
                    index += 1
                flush()
                header = block[0]
                body = block[1:]
                if len(block) > 1 and _is_table_separator(block[1]):
                    header = block[0] + "\n" + block[1]
                    body = block[2:]
                if body:
                    current_chunk = header
                    for row in body:
                        candidate = current_chunk + "\n" + row
                        if len(candidate) > max_chars and current_chunk != header:
                            emit(current_chunk, page.page, current_section)
                            current_chunk = header + "\n" + row
                        elif len(candidate) > max_chars and len(header) + 1 + len(row) > max_chars:
                            if current_chunk != header:
                                emit(current_chunk, page.page, current_section)
                            for piece in _split_long_line(header + "\n" + row, max_chars):
                                emit(piece, page.page, current_section)
                            current_chunk = header
                        else:
                            current_chunk = candidate
                    if current_chunk != header:
                        emit(current_chunk, page.page, current_section)
                else:
                    for piece in _split_long_line(header, max_chars):
                        emit(piece, page.page, current_section)
                buffer_section = current_section
                continue

            if len(line) > max_chars:
                flush()
                for piece in _split_long_line(line, max_chars):
                    emit(piece, page.page, current_section)
                buffer_section = current_section
                index += 1
                continue

            append_line(line)
            index += 1

        flush()

    return drafts
