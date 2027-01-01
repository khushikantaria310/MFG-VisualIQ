"""K2 document extraction for PDF, TXT, and Markdown uploads."""

from pathlib import Path

from app.knowledge.schemas import SUPPORTED_INGESTION_EXTENSIONS, ExtractedPage

UNSUPPORTED_MESSAGE = "Extraction supports PDF, TXT, and Markdown files."
PDF_DEPENDENCY_MESSAGE = "PDF extraction support is not installed on this server."


class ExtractionError(Exception):
    """Raised when a stored document cannot be turned into source text."""


def _extract_plain_text(path: Path) -> list[ExtractedPage]:
    try:
        raw = path.read_bytes()
    except OSError as exc:
        raise ExtractionError("The stored file could not be read for ingestion.") from exc
    text = raw.decode("utf-8", errors="replace").strip()
    if not text:
        return []
    return [ExtractedPage(page=1, text=text)]


def _extract_pdf(path: Path) -> list[ExtractedPage]:
    try:
        import pymupdf4llm
    except ModuleNotFoundError as exc:
        raise ExtractionError(PDF_DEPENDENCY_MESSAGE) from exc
    try:
        page_chunks = pymupdf4llm.to_markdown(str(path), page_chunks=True)
    except Exception as exc:
        raise ExtractionError("The PDF file could not be read or appears to be corrupt.") from exc
    if not isinstance(page_chunks, list):
        raise ExtractionError("The PDF file could not be read or appears to be corrupt.")
    pages: list[ExtractedPage] = []
    for index, chunk in enumerate(page_chunks, start=1):
        text = ""
        if isinstance(chunk, dict):
            text = str(chunk.get("text") or "")
        text = text.strip()
        if text:
            pages.append(ExtractedPage(page=index, text=text))
    return pages


def extract_pages(stored_path: Path, original_name: str) -> list[ExtractedPage]:
    """Extract ordered pages from a stored file, or raise ExtractionError."""
    ext = Path(original_name).suffix.lower()
    if ext not in SUPPORTED_INGESTION_EXTENSIONS:
        raise ExtractionError(UNSUPPORTED_MESSAGE)
    if not stored_path.exists() or not stored_path.is_file():
        raise ExtractionError("The stored file could not be found for ingestion.")
    if ext == ".pdf":
        pages = _extract_pdf(stored_path)
    else:
        pages = _extract_plain_text(stored_path)
    if not pages:
        raise ExtractionError("No extractable text was found in the document.")
    return pages
