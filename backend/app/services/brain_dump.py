"""Lossless extraction of explicit bullet outlines before AI interpretation."""

import re
from datetime import datetime


def parse_outline(text: str) -> list[dict] | None:
    """Accept only complete bullet outlines, optionally headed by a context date.

    Return None for prose or ambiguous mixed input so the AI handles it instead.
    A standalone date is context, not an instruction to assign every deadline.
    """
    lines = [line.expandtabs(4) for line in text.splitlines() if line.strip()]
    if lines and re.fullmatch(r"\d{2}\.\d{2}\.\d{4}", lines[0].strip()):
        try:
            datetime.strptime(lines[0].strip(), "%d.%m.%Y")
        except ValueError:
            return None
        lines = lines[1:]
    items: list[dict] = []
    parents: list[tuple[int, int]] = []
    for line in lines:
        match = re.fullmatch(r"( *)(?:[-*+] |\d+[.)] )(.+)", line)
        if not match:
            return None
        indent = len(match[1])
        title = match[2].strip()
        if not title:
            return None
        while parents and parents[-1][0] >= indent:
            parents.pop()
        items.append({
            "type": "task", "title": title, "priority": 0,
            "parent_index": parents[-1][1] if parents else None,
        })
        parents.append((indent, len(items) - 1))
    return items or None
