"""Text preprocessing utilities: pronunciation glossary, pause markers, and Khmer-aware chunking."""

from __future__ import annotations

import re
from dataclasses import dataclass

PAUSE_PATTERN = re.compile(r"\[pause:(\d+(?:\.\d+)?)s?\]", re.IGNORECASE)
# Split after Khmer full stop (។), Khmer double stop (៕), Latin sentence punctuation, or newline
SENTENCE_SPLIT_RE = re.compile(r"(?<=[។៕.!?;\n])\s*")


@dataclass
class ScriptSegment:
    kind: str  # "text" | "pause"
    text: str = ""
    pause_seconds: float = 0.0


def apply_glossary(text: str, glossary: list[dict[str, str]] | None) -> str:
    """Replace glossary terms with their configured pronunciation text (longest term first)."""
    if not glossary:
        return text
    ordered = sorted(
        (g for g in glossary if g.get("term", "").strip() and g.get("replacement", "").strip()),
        key=lambda item: len(item["term"]),
        reverse=True,
    )
    out = text
    for entry in ordered:
        term = entry["term"].strip()
        replacement = entry["replacement"].strip()
        # Use literal replacement; ASCII word boundaries only when term is purely ASCII alnum
        if term.isascii() and re.match(r"^[A-Za-z0-9_]+$", term):
            out = re.sub(rf"\b{re.escape(term)}\b", replacement, out)
        else:
            out = out.replace(term, replacement)
    return out


def chunk_text_multilingual(text: str, max_chars: int = 220) -> list[str]:
    """Split long Khmer/English scripts along natural sentence boundaries."""
    cleaned = text.strip()
    if not cleaned:
        return []
    if len(cleaned) <= max_chars:
        return [cleaned]

    raw_parts = [p.strip() for p in SENTENCE_SPLIT_RE.split(cleaned) if p.strip()]
    chunks: list[str] = []
    current = ""

    for part in raw_parts:
        if not current:
            current = part
        elif len(current) + 1 + len(part) <= max_chars:
            current = f"{current} {part}"
        else:
            chunks.append(current)
            current = part

        while len(current) > max_chars:
            # Prefer breaking on comma, space, or Khmer zero-width break
            cut = max(
                current.rfind(" ", 0, max_chars),
                current.rfind(",", 0, max_chars),
                current.rfind("៖", 0, max_chars),
                current.rfind("\u200b", 0, max_chars),
            )
            if cut < max_chars // 3:
                cut = max_chars
            chunks.append(current[:cut].strip())
            current = current[cut:].strip()

    if current:
        chunks.append(current)
    return [c for c in chunks if c]


def parse_script_segments(
    text: str,
    *,
    glossary: list[dict[str, str]] | None = None,
    max_chunk_chars: int = 220,
) -> list[ScriptSegment]:
    """Apply glossary, extract [pause:Xs] markers, and chunk long text segments."""
    processed = apply_glossary(text, glossary)
    segments: list[ScriptSegment] = []
    cursor = 0

    for match in PAUSE_PATTERN.finditer(processed):
        before = processed[cursor : match.start()].strip()
        if before:
            for chunk in chunk_text_multilingual(before, max_chars=max_chunk_chars):
                segments.append(ScriptSegment(kind="text", text=chunk))
        try:
            pause_sec = max(0.1, min(10.0, float(match.group(1))))
        except ValueError:
            pause_sec = 0.5
        segments.append(ScriptSegment(kind="pause", pause_seconds=pause_sec))
        cursor = match.end()

    tail = processed[cursor:].strip()
    if tail:
        for chunk in chunk_text_multilingual(tail, max_chars=max_chunk_chars):
            segments.append(ScriptSegment(kind="text", text=chunk))

    return segments
