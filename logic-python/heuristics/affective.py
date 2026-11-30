"""
Affective Heuristic: the Affective Proactive condition (docs/REVIEW.md D14, D16, D19, D25, D34).

Memory is built by the shared pipeline (services/memory_pipeline.py), the same for every
condition. This class only READS the participant's memory document (services/memory_document.py)
and writes one notification. What the notification is about is decided by fixed rules in code
(memory_document.choose_item); the model only writes the sentence. Logged per send as
`message_source`:

  event    an open event of the participant: something coming up today or tomorrow (asked about
           beforehand, once) or something that passed in the last few days (followed up, once)
  ongoing  an open ongoing topic that was never asked about, that the participant mentioned again,
           or that was last asked about some days ago
  pool     nothing qualifies (the first days, or nothing new), or the model failed, or its answer
           was too long twice -> a message from the fixed warm pool

Every question is recorded (proactiveMemory.document_asks), so the same thing is not asked twice.
The prompts are fixed here so that the protocol prints exactly what runs; the dashboard's message
prompt for this heuristic is ignored (docs/REVIEW.md P9).
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Optional

from bson import ObjectId as _ObjectId

from heuristics.base_heuristic import BaseHeuristic
from zoneinfo import ZoneInfo

from services import memory_document, message_pools
from services.memory_document import format_day
from services.schedule_utils import STUDY_TIMEZONE

# ── Protocol appendix A (notification prompts). Change it there and here together. ──
_PROMPT_HEAD = "You write one push notification from Lexi, an AI companion, to a participant in a research study.\n\n"

_TASKS = {
    "before": (
        "The participant has something coming up. Write ONE sentence of at most 15 words, in English. "
        "Name it in their own terms (for example \"your presentation\") and wish them well or gently ask "
        "how they feel about it.\n\n"
    ),
    "after": (
        "Write ONE sentence of at most 15 words, in English. Name the specific event the participant shared, "
        "in their own terms (for example \"your presentation\"), and gently ask how it went or how "
        "they feel about it.\n\n"
    ),
    "ongoing": (
        "The participant has something going on in their life. Write ONE sentence of at most 15 words, in "
        "English. Name it in their own terms (for example \"your job search\") and gently ask how it is going.\n\n"
    ),
}

_PROMPT_RULES = (
    "Rules:\n"
    "- Mild feeling wording is fine (\"you seemed stressed\"). Never claim to know how they feel. "
    "Never be dramatic or clinical.\n"
    "- If the topic is sensitive (health, family conflict, money), refer to it softly without details, "
    "for example \"what you shared the other day\".\n"
    "- The timing is given to you (\"yesterday\", \"tomorrow\", \"3 days ago\"). Use it as given and never "
    "work out a date yourself. If no timing is given, do not mention when.\n"
    "- Use the participant's first name at most once, and only if it feels natural.\n"
    "- No advice, no emojis. Never mention memories, notes or summaries.\n\n"
    "Return only the message text, no quotes and no label."
)

PROMPTS = {phase: _PROMPT_HEAD + task + _PROMPT_RULES for phase, task in _TASKS.items()}
BEFORE_PROMPT, AFTER_PROMPT, ONGOING_PROMPT = PROMPTS["before"], PROMPTS["after"], PROMPTS["ongoing"]

MAX_WORDS = 20        # an answer longer than this is asked for once more, then the pool is used
TEMPERATURE = 0.7
MAX_TOKENS = 80


class AffectiveHeuristic(BaseHeuristic):

    POOL = "affective"

    # The question recorded by the current get_proactive_message() call (None until then).
    _ask_id: Optional[str] = None
    _pool_previous: Optional[dict] = None
    _pool_taken: bool = False

    def create_memory(self) -> None:
        """
        Memory is NOT built here (docs/REVIEW.md M1, D2): one shared pipeline
        (services/memory_pipeline.py) builds it for every participant of every condition, after a
        conversation has finished. This only makes sure that anything that finished since its last
        scheduled run is analysed before the notification is written.
        """
        from services import memory_pipeline
        try:
            memory_pipeline.run_job(only_user_id=self.user_id)
        except Exception as e:
            print(f"⚠️  AffectiveHeuristic memory catch-up ({self.username}): {e}")

    # ── Writing ──────────────────────────────────────────────────────────────

    def _write(self, system: str, user_content: str) -> Optional[str]:
        """Ask the model, at most twice; None if it failed or stayed over MAX_WORDS."""
        for _ in range(2):
            self.llm_attempts += 1
            try:
                text = (self.llm_service.call_with_prompt(
                    system=system, user_content=user_content, temperature=TEMPERATURE, max_tokens=MAX_TOKENS,
                ) or "").strip()
            except Exception as e:
                print(f"⚠️  AffectiveHeuristic model call ({self.username}): {e}")
                return None
            if len(text) >= 2 and text[0] in ('"', "'") and text[0] == text[-1]:
                text = text[1:-1].strip()
            if text and len(text.split()) <= MAX_WORDS:
                return text
            print(f"⚠️  AffectiveHeuristic ({self.username}): answer of {len(text.split())} words, "
                  f"over {MAX_WORDS}{', asking once more' if self.llm_attempts < 2 else ''}")
        return None

    def _item_content(self, item: dict, phase: str, today: date, document: dict, asks) -> str:
        """What the model is told: the one item, its timing in plain words, and a little background."""
        last_said = memory_document.to_day(item.get("last_said"))
        self.memory_age_days = (today - last_said).days if last_said else None
        lines = [
            f"Today: {format_day(today)}",
            f"First name: {self.name}",
            f"About: {item.get('text')}",
        ]
        if item.get("feeling"):
            lines.append(f"Feeling they showed: {item['feeling']}")
        if phase in ("before", "after") and item.get("date"):
            lines.append(f"Timing: it is {memory_document.timing(item['date'], today)} ({format_day(item['date'])})"
                         if phase == "before" else
                         f"Timing: it was {memory_document.timing(item['date'], today)} ({format_day(item['date'])})")
        if last_said:
            lines.append(f"They last talked about it: {memory_document.timing(last_said, today)}")
        earlier = memory_document.asks_for(asks, item["id"])
        if earlier:
            lines.append(f"You already asked about it {memory_document.timing(earlier[-1]['on'], today)}; "
                         f"do not repeat that question in the same words.")
        background = memory_document.background_lines(document, today, except_id=item["id"])
        if background:
            lines.append("Background, what else you know (do not ask about these):\n" + "\n".join(background))
        return "\n".join(lines)

    # ── Main ─────────────────────────────────────────────────────────────────

    def get_proactive_message(self) -> Optional[str]:
        self.create_memory()
        self._reload_user()

        memory = self._memory
        document = memory.get("document") or {}
        asks = memory.get("document_asks") or []
        today = datetime.now(ZoneInfo(STUDY_TIMEZONE)).date()
        self.llm_attempts = 0

        choice = memory_document.choose_item(document, asks, today)
        if choice is not None:
            item, phase = choice
            self._record_ask(item, today, phase)
            text = self._write(PROMPTS[phase], self._item_content(item, phase, today, document, asks))
            if text:
                self.message_source = "ongoing" if phase == "ongoing" else "event"
                self.used_fallback = False
                self.memory_content = str(item.get("text") or "")[:120]
                self.linked_memory_id = item["id"]
                self.linked_conversation_id = (item.get("conversations") or [None])[-1]
                return text
            # The model did not deliver: take the question back, so the item can be asked about later.
            self.undo_selection()
            self.memory_age_days = None

        self.message_source = "pool"
        self.used_fallback = True
        self.memory_content = ""
        text, self._pool_previous = message_pools.take(self.mongodb_client, self.user_id, self.user, self.POOL)
        self._pool_taken = True
        return text

    # ── State ────────────────────────────────────────────────────────────────

    def _record_ask(self, item: dict, today: date, phase: str) -> None:
        """Record the question the moment the item is chosen, so a parallel run cannot choose it too."""
        ask_id = str(_ObjectId())
        try:
            if self.mongodb_client.connect():
                self.mongodb_client.db[self.mongodb_client.users_collection].update_one(
                    {"_id": _ObjectId(self.user_id)},
                    {"$push": {"proactiveMemory.document_asks": {
                        "ask_id": ask_id, "item_id": item["id"], "on": today.isoformat(), "phase": phase,
                        "for_date": item.get("date"),   # the date the event had when Lexi asked
                    }}},
                )
                self._ask_id = ask_id
        except Exception as e:
            print(f"⚠️  AffectiveHeuristic record-ask ({self.username}): {e}")
        finally:
            self.mongodb_client.disconnect()

    def undo_selection(self) -> bool:
        """
        After a failed send (or a failed model call), give back what was taken: the recorded question,
        so the participant can still be asked about that item, and the pool message.
        """
        undone = False
        if self._pool_taken:
            self._pool_taken = False
            undone = message_pools.restore(self.mongodb_client, self.user_id, self.POOL, self._pool_previous) or undone
        ask_id = self._ask_id
        if not ask_id:
            return undone
        try:
            if not self.mongodb_client.connect():
                return undone
            self.mongodb_client.db[self.mongodb_client.users_collection].update_one(
                {"_id": _ObjectId(self.user_id)},
                {"$pull": {"proactiveMemory.document_asks": {"ask_id": ask_id}}},
            )
            self._ask_id = None
            print(f"↩️  [{self.username}] The recorded question {ask_id[:8]} was taken back")
            return True
        except Exception as e:
            print(f"⚠️  AffectiveHeuristic.undo_selection ({self.username}): {e}")
            return undone
        finally:
            self.mongodb_client.disconnect()
