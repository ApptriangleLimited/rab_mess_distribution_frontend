"""Mess checker: SRB ID check-in and guest meals for one branch."""

from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from auth import require_roles
from daily import project_cell
from database import get_db
from extra import checker_desk, envelope, new_id
from models import Assignment, GuestMeal, MealShift, Member, Staff, SuppressedCarry
from zk_gate import (
    DHAKA,
    STATUS_ACCEPTED,
    STATUS_NOT_ALLOWED,
    _load_shifts,
    _match_shift,
    _parse_punched_at,
    _seconds_until_shift_end,
    _to_min,
    append_checker_punch,
    device_pin,
    has_rfid,
    member_on_leave_join_day,
    mess_today,
    shift_is_dinner,
)

router = APIRouter()


def _branch(staff: Staff) -> str:
    return checker_desk(staff.role, getattr(staff, "desk", "") or "")


def _branch_label(branch: str) -> str:
    return "Haji Camp" if branch == "haji" else "SRB HQ"


def _find_member(db: Session, srb_id: str) -> Member | None:
    key = (srb_id or "").strip().lower()
    if not key:
        return None
    member = db.query(Member).filter(func.lower(Member.rab_id) == key).first()
    if member is not None:
        return member
    return db.query(Member).filter(func.lower(Member.personal_id) == key).first()


def _today_tag(db: Session, member: Member, day: date) -> str:
    stored = (
        db.query(Assignment)
        .filter(Assignment.user_id == member.id, Assignment.date == day)
        .first()
    )
    suppressed = {
        (row.user_id, row.date)
        for row in db.query(SuppressedCarry).filter(
            SuppressedCarry.user_id == member.id,
            SuppressedCarry.date == day,
        )
    }
    cell = project_cell(member, day, stored, suppressed)
    return str(cell.get("tag") or "").upper()


def _is_ms(member: Member, tag: str) -> bool:
    return (
        str(member.status) == "1"
        and (member.approval_status or "") == "approved"
        and tag == "MS"
    )


def _branch_rows(branch: str) -> list[dict]:
    if branch == "haji":
        from zk_hazz import hazz_snapshot

        return list(hazz_snapshot().get("rows") or [])
    from zk_gate import gate_snapshot

    return list(gate_snapshot().get("rows") or [])


def _same_person(row: dict, member: Member) -> bool:
    rab = str(row.get("rab_id") or "").strip().lower()
    pin = str(row.get("pin") or "").strip()
    if rab and rab == (member.rab_id or "").strip().lower():
        return True
    member_pin = device_pin(member.rab_id) or device_pin(getattr(member, "personal_id", ""))
    return bool(member_pin) and pin == member_pin


def _accepted_for_shift(rows: list[dict], member: Member, shift_id: str) -> bool:
    for row in rows:
        if str(row.get("status") or "") != STATUS_ACCEPTED:
            continue
        if str(row.get("shift_id") or "") != shift_id:
            continue
        if _same_person(row, member):
            return True
    return False


def _planned_ms(db: Session, day: date) -> int:
    members = db.query(Member).filter(Member.member_type != "civilian").all()
    if not members:
        return 0
    ids = [member.id for member in members]
    stored = {
        row.user_id: row
        for row in db.query(Assignment).filter(Assignment.user_id.in_(ids), Assignment.date == day)
    }
    suppressed = {
        (row.user_id, row.date)
        for row in db.query(SuppressedCarry).filter(
            SuppressedCarry.user_id.in_(ids),
            SuppressedCarry.date == day,
        )
    }
    total = 0
    for member in members:
        tag = str(project_cell(member, day, stored.get(member.id), suppressed).get("tag") or "").upper()
        if _is_ms(member, tag):
            total += 1
    return total


def _shift_names(db: Session) -> dict[str, str]:
    return {
        str(row.id): str(row.name or row.id)
        for row in db.query(MealShift).all()
    }


class CheckIn(BaseModel):
    srb_id: str = ""


class GuestIn(BaseModel):
    guest_name: str = ""
    guest_info: str = ""
    ref_info: str = ""


def _current_shift(db: Session):
    now = datetime.now(DHAKA)
    shifts = _load_shifts(db)
    return now, _match_shift(now, shifts)


def _holding_shift(now: datetime, shifts: list[dict]) -> dict | None:
    """Meal the dashboard filter should show.

    A meal stays selected from its start until the next meal starts, including
    the gap after its window ends. Before the first start of the day, the last
    meal still holds.
    """
    timed: list[tuple[int, dict]] = []
    for shift in shifts:
        start = _to_min(str(shift.get("start_time") or ""))
        if start is None:
            continue
        timed.append((start, shift))
    if not timed:
        return None
    timed.sort(key=lambda item: item[0])
    mins = now.hour * 60 + now.minute
    chosen = timed[-1][1]
    for start, shift in timed:
        if start <= mins:
            chosen = shift
    return chosen


def _seconds_until_shift_start(now: datetime, shift: dict) -> int:
    start = _to_min(shift["start_time"])
    if start is None:
        return 0
    now_sec = now.hour * 3600 + now.minute * 60 + now.second
    start_sec = start * 60
    if start_sec > now_sec:
        return start_sec - now_sec
    return (24 * 3600 - now_sec) + start_sec


def _shift_brief(shift: dict | None) -> dict | None:
    if shift is None:
        return None
    return {
        "id": shift["id"],
        "name": shift["name"],
        "start_time": shift["start_time"],
        "end_time": shift["end_time"],
    }


def _next_shift_brief(now: datetime, shifts: list[dict], current: dict | None) -> dict | None:
    if current is not None:
        return None
    upcoming = _upcoming_shift(now, shifts)
    if upcoming is None:
        return None
    brief = _shift_brief(upcoming)
    if brief is None:
        return None
    brief["seconds_until"] = _seconds_until_shift_start(now, upcoming)
    return brief


def _upcoming_shift(now: datetime, shifts: list[dict]) -> dict | None:
    """Next window that has not started. After the last window, tomorrow's first."""
    mins = now.hour * 60 + now.minute
    later: list[tuple[int, dict]] = []
    for shift in shifts:
        start = _to_min(shift["start_time"])
        if start is None or start <= mins:
            continue
        later.append((start, shift))
    if later:
        later.sort(key=lambda item: item[0])
        return later[0][1]
    if not shifts:
        return None
    return min(shifts, key=lambda shift: _to_min(shift["start_time"]) or 24 * 60)


@router.get("/api/v1/mess/checker/board")
def checker_board(
    staff: Staff = Depends(require_roles("mess_checker")),
    db: Session = Depends(get_db),
):
    branch = _branch(staff)
    now = datetime.now(DHAKA)
    shifts = _load_shifts(db)
    shift = _match_shift(now, shifts)
    holding = _holding_shift(now, shifts)
    wanted = str(holding["id"]) if holding else ""
    day = now.date()
    _punches, _guest_rows, stats = _cards_for_shift(db, branch, day, shifts, wanted)
    return envelope(
        {
            "branch": branch,
            "branch_label": _branch_label(branch),
            "manager": staff.display_name,
            "online": True,
            "date": day.isoformat(),
            "now": now.isoformat(),
            "shift": None
            if shift is None
            else {
                "id": shift["id"],
                "name": shift["name"],
                "start_time": shift["start_time"],
                "end_time": shift["end_time"],
                "seconds_left": _seconds_until_shift_end(now, shift),
            },
            "next_shift": _next_shift_brief(now, shifts, shift),
            "count_shift": _shift_brief(holding),
            "stats": stats,
        }
    )


def _on_day(row: dict, day: str) -> bool:
    return str(row.get("punched_at") or "").startswith(day)


def _shift_for_stamp(raw: str, stored: str, shifts: list[dict]) -> str:
    """Shift this punch belongs to, from the clock, not a stale saved id.

    A meal during the running window stays on that shift. It is not added
    onto the shift that already finished.
    """
    stamped = _parse_punched_at(raw)
    if stamped is not None:
        match = _match_shift(stamped, shifts)
        if match is not None:
            return str(match["id"])
    return str(stored or "")


def _guest_shift_id(row: GuestMeal, shifts: list[dict]) -> str:
    clock = (row.check_in_time or "").strip()
    return _shift_for_stamp(f"{row.date.isoformat()} {clock}", str(row.shift_id or ""), shifts)


def _cards_for_shift(
    db: Session,
    branch: str,
    day: date,
    shifts: list[dict],
    wanted: str,
) -> tuple[list[dict], list[GuestMeal], dict]:
    """Today's card counts for one meal.

    `wanted` is the meal that holds from its start until the next meal starts.
    An empty value keeps every meal.
    """
    punches = [row for row in _branch_rows(branch) if _on_day(row, day.isoformat())]
    guest_rows = (
        db.query(GuestMeal)
        .filter(GuestMeal.date == day, GuestMeal.branch == branch)
        .all()
    )
    if wanted:
        punches = [
            row
            for row in punches
            if _shift_for_stamp(
                str(row.get("punched_at") or ""),
                str(row.get("shift_id") or ""),
                shifts,
            )
            == wanted
        ]
        guest_rows = [row for row in guest_rows if _guest_shift_id(row, shifts) == wanted]
    stats = {
        "planned": _planned_ms(db, day),
        "consumptions": sum(1 for row in punches if row.get("status") == STATUS_ACCEPTED),
        "duplicates": sum(1 for row in punches if row.get("status") == "already_accepted"),
        "guests": len(guest_rows),
    }
    return punches, guest_rows, stats


def _shift_tone(name: str) -> str:
    key = (name or "").strip().lower()
    if "breakfast" in key:
        return "breakfast"
    if "lunch" in key:
        return "lunch"
    if "dinner" in key:
        return "dinner"
    return "other"


@router.get("/api/v1/mess/checker/report")
def checker_report(
    shift_id: str = Query(""),
    staff: Staff = Depends(require_roles("mess_checker")),
    db: Session = Depends(get_db),
):
    """Today's meals for this branch: cards, per-shift counts, and the punch log."""
    branch = _branch(staff)
    now = datetime.now(DHAKA)
    day = now.date().isoformat()
    shifts = _load_shifts(db)
    names = {str(shift["id"]): str(shift["name"] or shift["id"]) for shift in shifts}
    holding = _holding_shift(now, shifts)
    raw = shift_id.strip()
    if not raw:
        raw = str(holding["id"]) if holding else "all"
    wanted = "" if raw == "all" else raw
    punches, guest_rows, card_stats = _cards_for_shift(
        db, branch, now.date(), shifts, wanted
    )

    def punch_shift(row: dict) -> str:
        return _shift_for_stamp(
            str(row.get("punched_at") or ""),
            str(row.get("shift_id") or ""),
            shifts,
        )

    chosen_punches = punches
    chosen_guests = guest_rows
    chart_shifts = [shift for shift in shifts if not wanted or str(shift["id"]) == wanted]
    meals_per_shift = []
    for shift in chart_shifts:
        sid = str(shift["id"])
        accepted = sum(
            1
            for row in punches
            if punch_shift(row) == sid and row.get("status") == STATUS_ACCEPTED
        )
        guests = sum(1 for row in guest_rows if _guest_shift_id(row, shifts) == sid)
        meals_per_shift.append(
            {
                "id": sid,
                "name": names.get(sid, sid),
                "tone": _shift_tone(names.get(sid, sid)),
                "meals": accepted + guests,
            }
        )

    activity = []
    for row in chosen_punches:
        if row.get("status") != STATUS_ACCEPTED:
            continue
        sid = punch_shift(row)
        label = names.get(sid, "") or str(row.get("shift_name") or "")
        activity.append(
            {
                "name": str(row.get("name") or row.get("rab_id") or "").strip() or "—",
                "at": str(row.get("punched_at") or ""),
                "shift_id": sid,
                "shift_name": label,
                "tone": _shift_tone(label),
            }
        )
    for row in chosen_guests:
        sid = _guest_shift_id(row, shifts)
        label = names.get(sid, "")
        stamp = f"{row.date.isoformat()} {row.check_in_time}".strip()
        activity.append(
            {
                "name": (row.guest_name or "").strip() or "—",
                "at": stamp,
                "shift_id": sid,
                "shift_name": label,
                "tone": _shift_tone(label),
            }
        )
    activity.sort(key=lambda item: item["at"], reverse=True)

    return envelope(
        {
            "date": day,
            "branch": branch,
            "shift_id": raw,
            "shifts": [
                {"id": str(shift["id"]), "name": names.get(str(shift["id"]), str(shift["id"]))}
                for shift in shifts
            ],
            "stats": card_stats,
            "meals_per_shift": meals_per_shift,
            "activity": activity[:40],
        }
    )


@router.post("/api/v1/mess/checker/check-in")
def checker_check_in(
    body: CheckIn,
    staff: Staff = Depends(require_roles("mess_checker")),
    db: Session = Depends(get_db),
):
    branch = _branch(staff)
    member = _find_member(db, body.srb_id)
    if member is None:
        return envelope({"ok": False, "code": "not_found"})
    if has_rfid(member):
        return envelope({"ok": False, "code": "has_rfid", "name": member.name})
    day = mess_today()
    civilian_ms = (
        member.member_type == "civilian"
        and str(member.status) == "1"
        and (member.approval_status or "") == "approved"
        and (member.default_tag or "").upper() == "MS"
    )
    now, shift = _current_shift(db)
    leave_dinner = shift_is_dinner(shift) and member_on_leave_join_day(db, member, day)
    if not civilian_ms and not _is_ms(member, _today_tag(db, member, day)) and not leave_dinner:
        punched = now.astimezone(DHAKA).replace(tzinfo=None)
        append_checker_punch(
            punched.date().isoformat(),
            branch,
            {
                "name": member.name,
                "pin": device_pin(member.rab_id) or device_pin(getattr(member, "personal_id", "")),
                "rab_id": member.rab_id or getattr(member, "personal_id", "") or "",
                "rfid": "",
                "punched_at": punched.strftime("%Y-%m-%d %H:%M:%S"),
                "allowed": False,
                "status": STATUS_NOT_ALLOWED,
                "shift_id": shift["id"] if shift else "",
                "shift_name": shift["name"] if shift else "",
                "source": "checker",
            },
        )
        return envelope({"ok": False, "code": "not_ms", "name": member.name})
    if shift is None:
        return envelope({"ok": False, "code": "no_shift", "name": member.name})
    if _accepted_for_shift(_branch_rows(branch), member, str(shift["id"])):
        return envelope(
            {"ok": False, "code": "duplicate", "name": member.name, "shift_name": shift["name"]}
        )
    punched = now.replace(tzinfo=None)
    row = {
        "name": member.name,
        "pin": device_pin(member.rab_id) or device_pin(getattr(member, "personal_id", "")),
        "rab_id": member.rab_id or getattr(member, "personal_id", "") or "",
        "rfid": "",
        "punched_at": punched.strftime("%Y-%m-%d %H:%M:%S"),
        "allowed": True,
        "status": STATUS_ACCEPTED,
        "shift_id": shift["id"],
        "shift_name": shift["name"],
        "source": "checker",
    }
    append_checker_punch(day.isoformat(), branch, row)
    return envelope(
        {
            "ok": True,
            "code": "accepted",
            "name": member.name,
            "shift_name": shift["name"],
            "branch_label": _branch_label(branch),
        }
    )


@router.post("/api/v1/mess/checker/guests")
def checker_guest(
    body: GuestIn,
    staff: Staff = Depends(require_roles("mess_checker")),
    db: Session = Depends(get_db),
):
    name = body.guest_name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Guest name is required")
    now, shift = _current_shift(db)
    if shift is None:
        return envelope({"ok": False, "code": "no_shift"})
    branch = _branch(staff)
    row = GuestMeal(
        id=new_id("gm"),
        shift_id=str(shift["id"]),
        date=now.date(),
        check_in_time=now.strftime("%H:%M:%S"),
        guest_name=name,
        guest_info=body.guest_info.strip(),
        ref_info=body.ref_info.strip(),
        branch=branch,
    )
    db.add(row)
    db.commit()
    return envelope(
        {
            "ok": True,
            "code": "accepted",
            "id": row.id,
            "guest_name": row.guest_name,
            "shift_name": shift["name"],
            "branch": branch,
        },
        "Guest checked in",
        201,
    )


@router.get("/api/v1/mess/guest-list")
def guest_list(
    day: str = Query(""),
    to: str = Query(""),
    branch: str = Query(""),
    staff: Staff = Depends(require_roles("mess", "mess_checker", "admin")),
    db: Session = Depends(get_db),
):
    try:
        start = date.fromisoformat(day) if day else mess_today()
        end = date.fromisoformat(to) if to else start
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid date") from exc
    if end < start:
        start, end = end, start
    query = db.query(GuestMeal).filter(GuestMeal.date >= start, GuestMeal.date <= end)
    locked = ""
    if staff.role == "mess_checker":
        locked = _branch(staff)
        query = query.filter(GuestMeal.branch == locked)
    else:
        wanted = branch.strip().lower()
        if wanted == "hq":
            query = query.filter(GuestMeal.branch.in_(["hq", ""]))
        elif wanted == "haji":
            query = query.filter(GuestMeal.branch == "haji")
    names = _shift_names(db)
    items = []
    for row in query.order_by(
        GuestMeal.date.asc(), GuestMeal.check_in_time.asc(), GuestMeal.guest_name.asc()
    ).all():
        saved = (getattr(row, "branch", "") or "") or "hq"
        items.append(
            {
                "id": row.id,
                "date": row.date.isoformat(),
                "check_in_time": row.check_in_time,
                "shift_id": row.shift_id,
                "shift_name": names.get(row.shift_id, row.shift_id),
                "guest_name": row.guest_name,
                "guest_info": row.guest_info,
                "ref_info": row.ref_info,
                "branch": saved,
                "branch_label": _branch_label(saved),
            }
        )
    return envelope(
        {
            "date": start.isoformat(),
            "date_to": end.isoformat(),
            "branch": locked,
            "items": items,
        }
    )
