"""diff_terms (S06 section 4). Pure: no clock, no network, no LLM."""
from app.contracts.gate import ComparableTerms, Direction, Severity, TermChange, TermDiff
from app.contracts.terms import RoomRentKind, RoomRentRule, RestorationRule

MAT, INFO = Severity.material, Severity.informational
WORSE, BETTER, NEUTRAL = Direction.worse, Direction.better, Direction.neutral

def format_rupees(paise: int) -> str:
    """Indian grouping: 4183000 -> '₹41,830'; a non-zero paise part is shown: '₹41,830.50'."""
    rupees, rem = divmod(paise, 100)
    s = str(rupees)
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        s = ",".join([head] + groups + [tail]) if head else ",".join(groups + [tail])
    return f"₹{s}" + (f".{rem:02d}" if rem else "")

def _pct(x: float | None) -> str:
    return "n/a" if x is None else f"{x:g}%"

_ROOM_LABEL = {
    RoomRentKind.no_limit: "No room-rent limit", RoomRentKind.any_room: "Any room",
    RoomRentKind.single_private_ac: "Single private A/C room", RoomRentKind.twin_sharing: "Twin-sharing room",
    RoomRentKind.general_ward: "General ward",
}

def _band(rule: RoomRentRule):
    return rule.bands[0]

def _room_label(rule: RoomRentRule) -> str:
    b = _band(rule)
    if b.kind == RoomRentKind.per_day_amount:
        return f"Up to {format_rupees(b.per_day_limit_paise or 0)}/day"
    if b.kind == RoomRentKind.percent_of_si:
        return f"{_pct(b.percent_of_si)} of sum insured per day"
    return _ROOM_LABEL[b.kind]

def _room_key(rule: RoomRentRule, si_paise: int) -> tuple[int, float]:
    """Higher is better (S05 5.2): no_limit = any_room > single_private_ac > twin_sharing > numeric > general_ward."""
    b = _band(rule)
    tier = {RoomRentKind.no_limit: 5, RoomRentKind.any_room: 5, RoomRentKind.single_private_ac: 4, RoomRentKind.twin_sharing: 3,
            RoomRentKind.per_day_amount: 2, RoomRentKind.percent_of_si: 2, RoomRentKind.general_ward: 1}[b.kind]
    if b.kind == RoomRentKind.per_day_amount:
        return tier, float(b.per_day_limit_paise or 0)
    if b.kind == RoomRentKind.percent_of_si:
        return tier, (b.percent_of_si or 0.0) / 100.0 * si_paise
    return tier, 0.0

def _room_shape(rule: RoomRentRule) -> tuple:
    """What the cover means at this SI; the band's own SI boundaries and the any_room / no_limit wording do not count."""
    b = _band(rule)
    kind = RoomRentKind.any_room if b.kind == RoomRentKind.no_limit else b.kind
    return kind, b.per_day_limit_paise, b.percent_of_si, b.icu_percent_of_si

_BIG = 10**6

def _restoration_rank(r: RestorationRule) -> float:
    """unavailable < times=1 < times=n < unlimited; from_second_claim ranks one step below the same count."""
    if not r.available:
        return 0.0
    base = float(_BIG if r.times is None else r.times)
    return base - 0.5 if r.trigger is not None and r.trigger.value == "from_second_claim" else base

def _restoration_label(r: RestorationRule) -> str:
    if not r.available:
        return "Not available"
    return ("Unlimited" if r.times is None else f"{r.times} time(s)") + f", {r.percent_of_base_si:g}% of base sum insured"

def _keyed(items, keyfn) -> dict:
    out: dict = {}
    for it in items:
        k = keyfn(it)
        n = 0
        while (k, n) in out:
            n += 1
        out[(k, n)] = it
    return out

def _kpath(name: str, key: tuple[tuple, int]) -> str:
    (k, n) = key
    label = "/".join(str(x) for x in k if x is not None)
    return f"{name}[{label}{'#' + str(n) if n else ''}]"

def diff_terms(approved: ComparableTerms, final: ComparableTerms) -> TermDiff:
    changes: list[TermChange] = []

    def add(path, a, f, sev, direction, message):
        changes.append(TermChange(path=path, approved=a, final=f, severity=sev, direction=direction, message=message))

    def ranked(path, a, f, message):
        """Numeric field where higher is better: any decrease is material and worse; an increase is informational and better."""
        if f < a:
            add(path, a, f, MAT, WORSE, message)
        elif f > a:
            add(path, a, f, INFO, BETTER, message)

    # identity fields: any change is material and worse
    for path, label in (("action", "Action"), ("insurer_id", "Insurer"), ("product_id", "Product"), ("policy_type", "Policy type")):
        a, f = getattr(approved, path), getattr(final, path)
        if a != f:
            a, f = getattr(a, "value", a), getattr(f, "value", f)
            add(path, a, f, MAT, WORSE, f"{label} changed: {a} → {f}")
    if approved.member_tokens != final.member_tokens:
        add("member_tokens", approved.member_tokens, final.member_tokens, MAT, WORSE,
            f"Members covered changed: {', '.join(approved.member_tokens)} → {', '.join(final.member_tokens)}")

    # money
    a, f = approved.sum_insured_paise, final.sum_insured_paise
    if a != f:
        d = format_rupees(abs(f - a))
        ranked("sum_insured_paise", a, f,
               f"Sum insured: {format_rupees(a)} → {format_rupees(f)} ({d} {'lower' if f < a else 'higher'})")
    a, f = approved.cumulative_bonus_paise, final.cumulative_bonus_paise
    if a != f:
        d = format_rupees(abs(f - a))
        ranked("cumulative_bonus_paise", a, f,
               f"Cumulative bonus: {format_rupees(a)} → {format_rupees(f)} ({d} {'lower' if f < a else 'higher'})")
    a, f = approved.premium_paise, final.premium_paise
    gst_differs = approved.gst_included != final.gst_included
    if a != f:
        d = format_rupees(abs(f - a))
        msg = f"Premium: {format_rupees(a)} → {format_rupees(f)} ({d} {'higher' if f > a else 'lower'})"
        if gst_differs:
            msg += "; GST treatment differs, compared on the stated totals"
        add("premium_paise", a, f, MAT if f > a else INFO, WORSE if f > a else BETTER, msg)
    if gst_differs:
        w = lambda flag: "including GST" if flag else "excluding GST"
        add("gst_included", approved.gst_included, final.gst_included, INFO, NEUTRAL,
            f"Premium basis changed: {w(approved.gst_included)} → {w(final.gst_included)}; premiums compared on the stated totals")

    # room rent
    ka, kf = _room_key(approved.room_rent, approved.sum_insured_paise), _room_key(final.room_rent, final.sum_insured_paise)
    if kf != ka:
        worse = kf < ka
        add("room_rent", _band(approved.room_rent).kind.value, _band(final.room_rent).kind.value, MAT if worse else INFO,
            WORSE if worse else BETTER, f"Room eligibility changed: {_room_label(approved.room_rent)} → {_room_label(final.room_rent)}")
    elif _room_shape(approved.room_rent) != _room_shape(final.room_rent):
        add("room_rent", _band(approved.room_rent).kind.value, _band(final.room_rent).kind.value, MAT, NEUTRAL,
            "Room rent details changed; review before paying")
    elif _band(approved.room_rent).kind != _band(final.room_rent).kind:  # no_limit <-> any_room are the same cover
        add("room_rent", _band(approved.room_rent).kind.value, _band(final.room_rent).kind.value, INFO, NEUTRAL,
            f"Room rent wording changed: {_room_label(approved.room_rent)} → {_room_label(final.room_rent)}")
    pa, pf = approved.room_rent.proportionate_deduction, final.room_rent.proportionate_deduction
    if pa != pf:
        add("room_rent.proportionate_deduction", pa, pf, MAT if pf else INFO, WORSE if pf else BETTER,
            "Proportionate deduction on room rent now applies" if pf else "Proportionate deduction on room rent no longer applies")

    # co-pays
    ca = _keyed(approved.copays, lambda c: (c.trigger.value, c.threshold_age))
    cf = _keyed(final.copays, lambda c: (c.trigger.value, c.threshold_age))
    for key in list(ca) + [k for k in cf if k not in ca]:
        path = _kpath("copays", key)
        a, f = ca.get(key), cf.get(key)
        if a is None:
            add(path, None, f.percent, MAT, WORSE, f"Co-pay added: {_pct(f.percent)} ({f.description})")
        elif f is None:
            add(path, a.percent, None, INFO, BETTER, f"Co-pay removed: {_pct(a.percent)} ({a.description})")
        elif f.percent != a.percent:
            up = f.percent > a.percent
            add(path, a.percent, f.percent, MAT if up else INFO, WORSE if up else BETTER,
                f"Co-pay ({a.description}): {_pct(a.percent)} → {_pct(f.percent)}")
        elif f.mandatory != a.mandatory:
            add(path, a.mandatory, f.mandatory, MAT, NEUTRAL, f"Co-pay ({a.description}) mandatory flag changed; review before paying")

    # deductible
    a, f = approved.deductible_paise, final.deductible_paise
    if a != f:
        up = f > a
        add("deductible_paise", a, f, MAT if up else INFO, WORSE if up else BETTER,
            f"Deductible: {format_rupees(a)} → {format_rupees(f)}")

    # restoration
    ra, rf = approved.restoration, final.restoration
    if ra != rf:
        qa, qf = _restoration_rank(ra), _restoration_rank(rf)
        msg = f"Restoration changed: {_restoration_label(ra)} → {_restoration_label(rf)}"
        if qf < qa:
            add("restoration", ra.model_dump(mode="json"), rf.model_dump(mode="json"), MAT, WORSE, msg)
        elif qf > qa:
            add("restoration", ra.model_dump(mode="json"), rf.model_dump(mode="json"), INFO, BETTER, msg)
        else:
            add("restoration", ra.model_dump(mode="json"), rf.model_dump(mode="json"), MAT, NEUTRAL, msg + "; review before paying")

    # bonus
    ba, bf = approved.bonus, final.bonus
    if ba != bf:
        worse = ((bf.percent_per_year or 0) < (ba.percent_per_year or 0) or (bf.cap_percent or 0) < (ba.cap_percent or 0)
                 or (ba.regardless_of_claims and not bf.regardless_of_claims))
        better = ((bf.percent_per_year or 0) > (ba.percent_per_year or 0) or (bf.cap_percent or 0) > (ba.cap_percent or 0)
                  or (bf.regardless_of_claims and not ba.regardless_of_claims))
        msg = (f"Bonus changed: {_pct(ba.percent_per_year)} per year, cap {_pct(ba.cap_percent)}"
               f"{'' if ba.regardless_of_claims else ', reduced by claims'} → {_pct(bf.percent_per_year)} per year, "
               f"cap {_pct(bf.cap_percent)}{'' if bf.regardless_of_claims else ', reduced by claims'}")
        args = ("bonus", ba.model_dump(mode="json"), bf.model_dump(mode="json"))
        if worse:
            add(*args, MAT, WORSE, msg)
        elif better:
            add(*args, INFO, BETTER, msg)
        else:
            add(*args, MAT, NEUTRAL, msg + "; review before paying")

    # sublimits
    sa = _keyed(approved.sublimits, lambda s: (s.category.value, s.basis))
    sf = _keyed(final.sublimits, lambda s: (s.category.value, s.basis))
    for key in list(sa) + [k for k in sf if k not in sa]:
        path = _kpath("sublimits", key)
        a, f = sa.get(key), sf.get(key)
        if a is None:
            add(path, None, f.model_dump(mode="json"), MAT, WORSE, f"Sub-limit added: {f.description}")
        elif f is None:
            add(path, a.model_dump(mode="json"), None, INFO, BETTER, f"Sub-limit removed: {a.description}")
        elif (a.limit_paise, a.percent_of_si) != (f.limit_paise, f.percent_of_si):
            lower = ((f.limit_paise is not None and a.limit_paise is not None and f.limit_paise < a.limit_paise)
                     or (f.percent_of_si is not None and a.percent_of_si is not None and f.percent_of_si < a.percent_of_si))
            higher = ((f.limit_paise is not None and a.limit_paise is not None and f.limit_paise > a.limit_paise)
                      or (f.percent_of_si is not None and a.percent_of_si is not None and f.percent_of_si > a.percent_of_si))
            sev, d = (MAT, WORSE) if lower else (INFO, BETTER) if higher else (MAT, NEUTRAL)
            add(path, a.model_dump(mode="json"), f.model_dump(mode="json"), sev, d, f"Sub-limit changed: {a.description}")

    # members
    ma = {m.member_token: m for m in approved.members}
    mf = {m.member_token: m for m in final.members}
    for tok in sorted(set(ma) & set(mf)):
        for field, label in (("copay_percent_effective", "Co-pay"), ("ped_waiting_remaining_months", "Pre-existing waiting period remaining"),
                             ("specific_waiting_remaining_months", "Specific waiting period remaining")):
            a, f = getattr(ma[tok], field), getattr(mf[tok], field)
            if a != f:
                fmt = _pct if field == "copay_percent_effective" else (lambda v: f"{v} months")
                add(f"members[{tok}].{field}", a, f, MAT if f > a else INFO, WORSE if f > a else BETTER,
                    f"{label} for {tok}: {fmt(a)} → {fmt(f)}")

    # continuity credits
    lost = sorted(set(c.value for c in approved.credits_carried) - set(c.value for c in final.credits_carried))
    gained = sorted(set(c.value for c in final.credits_carried) - set(c.value for c in approved.credits_carried))
    if lost:
        add("credits_carried", [c.value for c in approved.credits_carried], [c.value for c in final.credits_carried], MAT, WORSE,
            "Continuity credits no longer carried: " + ", ".join(lost))
    elif gained:
        add("credits_carried", [c.value for c in approved.credits_carried], [c.value for c in final.credits_carried], INFO, BETTER,
            "Additional continuity credits carried: " + ", ".join(gained))

    if approved.period_start != final.period_start:
        add("period_start", approved.period_start, final.period_start, MAT, WORSE,
            f"Policy start date changed: {approved.period_start} → {final.period_start}")

    # uin: material only if something else is material (a bare version revision is informational)
    if approved.uin != final.uin:
        other_material = any(c.severity == MAT for c in changes)
        add("uin", approved.uin, final.uin, MAT if other_material else INFO, NEUTRAL,
            f"Policy version (UIN) changed: {approved.uin} → {final.uin}")

    changes.sort(key=lambda c: c.severity != MAT)  # material first; stable within each group
    return TermDiff(matched=not any(c.severity == MAT for c in changes), changes=changes)
