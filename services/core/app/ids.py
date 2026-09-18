from ulid import ULID

ALLOWED_PREFIXES = frozenset({"hh", "pol", "doc", "ev", "rec", "cand", "apr", "pay", "aud", "job", "ver"})

def new_id(prefix: str) -> str:
    if prefix not in ALLOWED_PREFIXES:
        raise ValueError(f"unknown id prefix: {prefix}")
    return f"{prefix}_{ULID()}"
