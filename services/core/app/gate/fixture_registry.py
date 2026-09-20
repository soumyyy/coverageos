"""Corpus registry backed by app.contracts.builders. Used by tests, vectors and the demo CLI until S02 has verified terms."""
from app.contracts import builders
from app.contracts.corpus import ProductVersion, QuoteSnapshot

_PREMIUM_RUPEES = {("legacy", 5): 36_500, ("legacy", 10): 48_000, ("flagship", 5): 39_000,
                   ("flagship", 10): 52_000, ("other", 5): 33_000, ("other", 10): 45_000}

class FixtureRegistry:
    def __init__(self) -> None:
        self._products = {p.product_id: p for p in (builders.product(k) for k in ("legacy", "flagship", "other"))}
        self._quotes = {}
        for (kind, si), rupees in _PREMIUM_RUPEES.items():
            q = builders.quote(kind, si, rupees)
            self._quotes[q.quote_id] = q

    def product(self, product_id: str) -> ProductVersion:
        return self._products[product_id]

    def quote(self, quote_id: str) -> QuoteSnapshot:
        return self._quotes[quote_id]
