"""
The memory document (docs/REVIEW.md D34): ONE document per participant that is kept up to date.

After every conversation the shared pipeline (services/memory_pipeline.py) first writes the dated
summary and the events of that conversation, as before, and then asks the model which CHANGES the
conversation makes to this document. The changes are applied here, in code, so the model can never
delete or rewrite something it was not asked about.

  proactiveMemory.document = {
      version, updated_at, next_id,
      about: [{id, text, added, updated}],                       lasting facts about the person
      items: [{id, kind, text, date, feeling, importance, status,
               first_said, last_said, conversations, history}]   things Lexi could ask about later
  }
  proactiveMemory.document_asks = [{ask_id, item_id, on, phase, for_date}]  what Lexi asked in a notification

The document is the same for every condition. The chat of all three conditions reads it (Node:
services/chatMemoryPrompt.ts). Only the Affective notification uses the items and the asks, through
choose_item() below.

Dates are stored as calendar dates only. Words such as "yesterday" are worked out from today's date
at the moment the document is used (timing()), so they cannot go stale.

The prompt is the one printed in the protocol, appendix A. Change it there and here together.
"""
from __future__ import annotations

import copy
import json
import re
from datetime import date, datetime
from typing import Dict, List, Optional, Tuple

MAX_ITEMS_PER_CONVERSATION = 5
MAX_ABOUT_PER_CONVERSATION = 5
MAX_ITEMS = 60            # stored items; beyond this the oldest settled ones are dropped
MAX_ABOUT = 30
FOLLOW_UP_DAYS = 3        # an event that passed is followed up within this many days, once
REASK_DAYS = 3            # an ongoing topic is asked about again after this many days
MAX_ASKS_WITHOUT_NEWS = 2  # ... but not more often than this until the person mentions it again
MIN_IMPORTANCE = 4        # items rated lower (passing remarks) are never the subject of a notification
TEMPERATURE = 0
MAX_TOKENS = 1200

KINDS = ("event", "ongoing")
STATUSES = ("open", "settled")

DOCUMENT_PROMPT = (
    "You keep the memory of a warm companion app up to date. You get the memory as it is now, and one "
    "conversation between a person and Lexi that has just ended, with its date. Return only the changes "
    "this conversation makes to the memory.\n\n"
    "Use only what the person said in this conversation (Lexi's lines are context only). Never invent "
    "anything. Do not infer or speculate, and do not interpret (no \"seems to\", \"probably\", \"suggesting\"). "
    "If the conversation changes nothing, return empty lists.\n\n"
    "The memory has two parts.\n\n"
    "ABOUT: lasting facts about the person that will still be true in a month: the people and pets in "
    "their life (name and relation), what they do (work, studies), where they live, lasting interests "
    "and habits. One short sentence each, third person. Add a fact only if it is not already there. If "
    "the person corrected a fact, return the corrected sentence with the id of the old one.\n\n"
    "ITEMS: the things in the person's life that Lexi could ask about later. Two kinds:\n"
    "- event: something that happens or happened on a particular day (an exam, a trip, a date, an "
    "appointment, a party).\n"
    "- ongoing: something that continues with no particular day (a project, a job search, a "
    "relationship, an illness, a worry).\n\n"
    "For every item this conversation adds or changes, give:\n"
    "- id: the id of the existing item if the person talked about something that is already in the "
    "memory, even in other words; otherwise \"new\". Never create a second item for something that is "
    "already there. A new occurrence of the same kind of thing (another exam, another trip, another "
    "appointment) is a new item, not the old one: an event whose date has already passed cannot be the "
    "one the person says is still to come. If the person said anything about an existing item, "
    "also that nothing has changed or that it has not happened yet, return that item with its id and "
    "the updated sentence.\n"
    "- kind: \"event\" or \"ongoing\".\n"
    "- text: ONE sentence, third person (\"The user ...\"), that says where the matter stands now, after "
    "this conversation. For an existing item, rewrite the sentence so that it keeps what was known "
    "and adds what is new (\"The user had a job interview at a bank; they said it went well and they "
    "are waiting for an answer.\"). Do not say when it happens in the text: no \"today\", \"tomorrow\", "
    "\"yesterday\", \"next week\", weekday names or dates. The date field carries the time, also when "
    "an event is moved to another day.\n"
    "- date: for an event, the calendar date it happens or happened (YYYY-MM-DD), worked out from the "
    "conversation date. null if the person did not say when; never take a date from another line. "
    "For an ongoing item, null.\n"
    "- feeling: one or two words if the person said or clearly showed how they feel about it, else null.\n"
    "- importance (1-10): how meaningful it is for Lexi to remember and follow up on.\n"
    "  1-3: a passing remark, small talk\n"
    "  4-6: an ordinary event or a mild feeling\n"
    "  7-8: a significant personal event or a clearly felt emotion\n"
    "  9-10: a major life event or strong vulnerability (loss, fear, illness, a big decision)\n"
    "- status: \"open\" if Lexi does not yet know how it turned out or how the person feels about it "
    "now, so that asking about it later would be natural. \"settled\" if the person already told how "
    "it went or ended, or it was cancelled, and nothing natural is left to ask.\n\n"
    "Skip small talk, general opinions and questions the person asked Lexi. At most 5 items.\n\n"
    "Output JSON only, in English, in this form:\n"
    "{\"about\": [{\"id\": \"new\", \"text\": \"...\"}], "
    "\"items\": [{\"id\": \"new\", \"kind\": \"event\", \"text\": \"...\", \"date\": \"YYYY-MM-DD\", "
    "\"feeling\": \"...\", \"importance\": 0, \"status\": \"open\"}]}"
)


# ── Small helpers ────────────────────────────────────────────────────────────

def empty() -> dict:
    return {"version": 0, "next_id": 1, "about": [], "items": []}


def usable(doc) -> dict:
    """The stored document, or an empty one when nothing usable is stored yet."""
    if not isinstance(doc, dict):
        return empty()
    return {
        "version": int(doc.get("version") or 0),
        "next_id": int(doc.get("next_id") or 1),
        "about": [a for a in (doc.get("about") or []) if isinstance(a, dict) and a.get("id") and a.get("text")],
        "items": [i for i in (doc.get("items") or []) if isinstance(i, dict) and i.get("id") and i.get("text")],
        **({"updated_at": doc["updated_at"]} if doc.get("updated_at") else {}),
    }


def to_day(value) -> Optional[date]:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").date()
    except (TypeError, ValueError):
        return None


def _iso(value) -> Optional[str]:
    day = to_day(value)
    return day.isoformat() if day else None


def _normal(text) -> str:
    """Case, punctuation and spacing do not make two sentences different."""
    return re.sub(r"[^a-z0-9]+", " ", str(text or "").lower()).strip()


def _importance(value) -> int:
    try:
        return max(1, min(10, int(round(float(value)))))
    except (TypeError, ValueError):
        return 1


def format_day(value) -> str:
    """'Monday 26 October 2026' (the wording the chat prompt uses); '' if it is not a date."""
    day = to_day(value)
    return f"{day:%A} {day.day} {day:%B %Y}" if day else ""


def timing(day, today) -> str:
    """How a calendar date relates to today, in the words a person would use."""
    day, today = to_day(day), to_day(today)
    if not day or not today:
        return ""
    diff = (day - today).days
    if diff == 0:
        return "today"
    if diff == 1:
        return "tomorrow"
    if diff == -1:
        return "yesterday"
    return f"in {diff} days" if diff > 0 else f"{-diff} days ago"


# ── What the model sees, and reading its answer ──────────────────────────────

def render_for_model(doc: dict, on=None) -> str:
    """
    The memory as it is now, with the ids the model refers to. With `on` (the date of the conversation
    being read), every dated event also says how that date relates to it ("16 days ago"), so that an
    event that is over is not taken for one that is still to come.
    """
    doc = usable(doc)
    lines = ["ABOUT:"]
    lines += [f"[{a['id']}] {a['text']}" for a in doc["about"]] or ["(nothing yet)"]
    lines.append("ITEMS:")
    for item in doc["items"]:
        parts = [item.get("kind") or "ongoing"]
        if item.get("date"):
            when = timing(item["date"], on) if on else ""
            parts.append(f"{item['date']} ({when})" if when else str(item["date"]))
        parts += [item.get("status") or "open", str(item["text"])]
        if item.get("last_said"):
            parts.append(f"last mentioned {item['last_said']}")
        lines.append(f"[{item['id']}] " + " | ".join(parts))
    if not doc["items"]:
        lines.append("(nothing yet)")
    return "\n".join(lines)


def build_user_content(conversation_date: datetime, doc: dict, transcript: str, continued: bool = False) -> str:
    parts = [
        f"Conversation date: {conversation_date.strftime('%Y-%m-%d (%A)')}",
        "Memory now:\n" + render_for_model(doc, conversation_date),
    ]
    if continued:
        parts.append("This conversation continued after it was first read. The lines before the marker were "
                     "already used; return changes only for the new messages.")
    parts.append("Transcript:\n" + transcript)
    return "\n\n".join(parts)


def parse_changes(raw_text: str) -> dict:
    """Validate the model's JSON. Raises ValueError when it is not usable (so the run is retried)."""
    try:
        data = json.loads(raw_text)
    except (TypeError, ValueError) as e:
        raise ValueError(f"not JSON: {e}")
    if not isinstance(data, dict):
        raise ValueError("JSON is not an object")

    about = []
    for entry in (data.get("about") or []):
        if isinstance(entry, str):
            entry = {"id": "new", "text": entry}
        if not isinstance(entry, dict):
            continue
        text = " ".join(str(entry.get("text") or "").split())
        if text:
            about.append({"id": str(entry.get("id") or "new").strip() or "new", "text": text})

    items = []
    for entry in (data.get("items") or []):
        if not isinstance(entry, dict):
            continue
        text = " ".join(str(entry.get("text") or "").split())
        if not text:
            continue
        day = _iso(entry.get("date"))
        kind = str(entry.get("kind") or "").strip().lower()
        if kind not in KINDS:
            kind = "event" if day else "ongoing"
        status = str(entry.get("status") or "").strip().lower()
        feeling = entry.get("feeling")
        items.append({
            "id": str(entry.get("id") or "new").strip() or "new",
            "kind": kind,
            "text": text,
            "date": day if kind == "event" else None,
            "feeling": " ".join(str(feeling).split()) if feeling else None,
            "importance": _importance(entry.get("importance")),
            "status": status if status in STATUSES else "open",
        })
    items.sort(key=lambda i: -i["importance"])
    return {"about": about[:MAX_ABOUT_PER_CONVERSATION], "items": items[:MAX_ITEMS_PER_CONVERSATION]}


# ── Applying the changes (pure) ──────────────────────────────────────────────

def apply_changes(doc: dict, changes: dict, conversation_id: str, conversation_day, now_iso: str) -> dict:
    """
    A NEW document with the changes applied; the one passed in is not touched. Nothing is ever removed
    by the model: an existing item can only be rewritten (its earlier wording is kept in `history`).
    """
    new = copy.deepcopy(usable(doc))
    day = _iso(conversation_day)
    next_id = new["next_id"]

    about_by_id = {a["id"]: a for a in new["about"]}
    known_facts = {_normal(a["text"]) for a in new["about"]}
    for entry in changes.get("about") or []:
        if _normal(entry["text"]) in known_facts:
            continue
        existing = about_by_id.get(entry["id"])
        if existing is not None:
            known_facts.discard(_normal(existing["text"]))
            existing["text"], existing["updated"] = entry["text"], day
        else:
            fact = {"id": f"a{next_id}", "text": entry["text"], "added": day, "updated": day}
            next_id += 1
            new["about"].append(fact)
            about_by_id[fact["id"]] = fact
        known_facts.add(_normal(entry["text"]))

    items_by_id = {i["id"]: i for i in new["items"]}
    by_text = {_normal(i["text"]): i for i in new["items"]}
    for entry in changes.get("items") or []:
        existing = items_by_id.get(entry["id"]) or by_text.get(_normal(entry["text"]))
        if existing is None:
            item = {
                "id": f"t{next_id}", "kind": entry["kind"], "text": entry["text"], "date": entry["date"],
                "feeling": entry["feeling"], "importance": entry["importance"], "status": entry["status"],
                "first_said": day, "last_said": day, "conversations": [conversation_id], "history": [],
            }
            next_id += 1
            new["items"].append(item)
            items_by_id[item["id"]] = item
            by_text[_normal(item["text"])] = item
            continue
        # a date once known is not lost because the model left it out this time
        new_date = entry["date"] or (existing.get("date") if entry["kind"] == "event" else None)
        if _normal(existing["text"]) != _normal(entry["text"]) or new_date != existing.get("date"):
            existing.setdefault("history", []).append(
                {"on": existing.get("last_said"), "text": existing["text"], "date": existing.get("date")})
            existing["text"] = entry["text"]
        existing["kind"] = entry["kind"]
        existing["date"] = new_date
        existing["feeling"] = entry["feeling"] or existing.get("feeling")
        existing["importance"] = entry["importance"]
        existing["status"] = entry["status"]
        if day and (not existing.get("last_said") or day > existing["last_said"]):
            existing["last_said"] = day
        existing.setdefault("first_said", day)
        if conversation_id not in existing.setdefault("conversations", []):
            existing["conversations"].append(conversation_id)

    if len(new["items"]) > MAX_ITEMS:
        # keep the open ones and the most recently mentioned
        keep = sorted(new["items"], key=lambda i: (i.get("status") == "open", i.get("last_said") or ""), reverse=True)
        kept_ids = {i["id"] for i in keep[:MAX_ITEMS]}
        new["items"] = [i for i in new["items"] if i["id"] in kept_ids]
    new["about"] = new["about"][-MAX_ABOUT:]

    new["next_id"] = next_id
    new["version"] = new["version"] + 1
    new["updated_at"] = now_iso
    return new


# ── Choosing what a notification is about (pure) ─────────────────────────────

def asks_for(asks, item_id: str) -> List[dict]:
    return sorted(
        (a for a in (asks or []) if isinstance(a, dict) and a.get("item_id") == item_id and to_day(a.get("on"))),
        key=lambda a: str(a.get("on")),
    )


def choose_item(doc: dict, asks, today) -> Optional[Tuple[dict, str]]:
    """
    The item an Affective notification is about, and how it is asked ("before", "after" or "ongoing"):

      1. an open event that is today or tomorrow, not yet asked about beforehand
      2. an open event that passed in the last FOLLOW_UP_DAYS days, not yet asked about afterwards
      3. an open ongoing topic that was never asked about, or that the person mentioned again on a later
         day than Lexi's last question, or that Lexi last asked about REASK_DAYS or more days ago
         (at most MAX_ASKS_WITHOUT_NEWS questions until the person mentions it again)

    Within a level: higher importance first, then the most recently mentioned. None when nothing
    qualifies; the caller then uses the fixed pool. Never the same item twice on one day.
    """
    today = to_day(today)
    candidates = []
    for item in usable(doc)["items"]:
        if item.get("status") != "open" or _importance(item.get("importance")) < MIN_IMPORTANCE:
            continue
        asked = asks_for(asks, item["id"])
        if any(to_day(a["on"]) == today for a in asked):
            continue
        day = to_day(item.get("date"))
        last_said = to_day(item.get("last_said"))
        level = phase = None
        if item.get("kind") == "event" and day:
            # A question belongs to the date the event had when it was asked: an event that was moved, or
            # that the model re-used for a new occurrence, can be asked about again for its new date.
            phases = {a.get("phase") for a in asked if a.get("for_date", item["date"]) == item["date"]}
            ahead = (day - today).days
            if 0 <= ahead <= 1 and "before" not in phases:
                level, phase = 1, "before"
            elif 1 <= -ahead <= FOLLOW_UP_DAYS and "after" not in phases:
                level, phase = 2, "after"
        elif item.get("kind") == "event":
            # an event without a date: one question, while it is still fresh
            first = to_day(item.get("first_said")) or last_said
            if not asked and first and 0 <= (today - first).days <= FOLLOW_UP_DAYS:
                level, phase = 3, "ongoing"
        else:
            last_ask = to_day(asked[-1]["on"]) if asked else None
            since_news = [a for a in asked if not last_said or to_day(a["on"]) >= last_said]
            if not asked:
                level, phase = 3, "ongoing"
            elif last_said and last_said > last_ask:
                level, phase = 3, "ongoing"
            elif (today - last_ask).days >= REASK_DAYS and len(since_news) < MAX_ASKS_WITHOUT_NEWS:
                level, phase = 3, "ongoing"
        if level:
            candidates.append((level, -_importance(item.get("importance")), -(last_said or date.min).toordinal(), item, phase))
    if not candidates:
        return None
    candidates.sort(key=lambda c: c[:3])
    return candidates[0][3], candidates[0][4]


def background_lines(doc: dict, today, except_id: Optional[str] = None, limit: int = 8) -> List[str]:
    """A few lines of what else is known, for the model that writes the notification."""
    doc = usable(doc)
    lines = [f"- {a['text']}" for a in doc["about"][-4:]]
    others = [i for i in doc["items"] if i["id"] != except_id]
    others.sort(key=lambda i: str(i.get("last_said") or ""), reverse=True)
    for item in others[: max(0, limit - len(lines))]:
        when = timing(item.get("date"), today) if item.get("date") else ""
        lines.append(f"- {item['text']}" + (f" ({when})" if when else ""))
    return lines
