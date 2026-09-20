"""The four insurer-sim scenarios (S10 section 4) as pure mutations of the approved ComparableTerms.
Used by the in-process fake insurer and by tests; the real service applies the same mutations in TypeScript."""
from app.contracts.gate import ComparableTerms
from app.contracts.terms import RoomRentBand, RoomRentKind, RoomRentRule

SCENARIOS = ("match", "room_rent_modified", "port_underwriting_loading", "version_revised")

def apply_scenario(name: str, terms: ComparableTerms) -> ComparableTerms:
    if name == "match":
        return terms
    if name == "room_rent_modified":
        rule = RoomRentRule(proportionate_deduction=terms.room_rent.proportionate_deduction,
                            bands=[RoomRentBand(si_min_paise=0, kind=RoomRentKind.single_private_ac)])
        return terms.model_copy(update={"room_rent": rule, "premium_paise": terms.premium_paise * 93 // 100})
    if name == "port_underwriting_loading":
        return terms.model_copy(update={"premium_paise": terms.premium_paise * 118 // 100})
    if name == "version_revised":
        return terms.model_copy(update={"uin": terms.uin.replace("V012526", "V022526")})
    raise ValueError(f"unknown scenario {name}")
