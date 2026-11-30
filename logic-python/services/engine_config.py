"""
What the engine REALLY runs, published for the dashboard (docs/REVIEW.md D28, P9).

The prompts, pools and rules of the study are fixed in code so that the protocol prints exactly
what runs. To keep ONE source of truth, the engine writes them to MongoDB when it starts
(`system_config`, document "engine") and the dashboard shows that document read-only. Nothing here
is read back by the engine: changing the document changes nothing.
"""
from __future__ import annotations

from datetime import datetime, timezone

DOC_ID = "engine"


def build() -> dict:
    from heuristics import affective, registry
    from services import memory_document, memory_pipeline, message_pools, random_schedule, schedule_utils

    return {
        "_id": DOC_ID,
        "published_at": datetime.now(timezone.utc),
        "language": "English only",
        "heuristics": [
            {"name": info.name, "active": info.active, "note": info.note}
            for info in registry.REGISTRY.values()
        ],
        "memory": {
            "who": "every participant of every condition, identically",
            "when": f"after the Finish button or {memory_pipeline.INACTIVITY_MINUTES} minutes without a message; "
                    f"checked every 2 minutes",
            "model": memory_pipeline.DEFAULT_MEMORY_MODEL,
            "temperature": memory_pipeline.TEMPERATURE,
            "max_events_per_conversation": memory_pipeline.MAX_EVENTS,
            "prompt": memory_pipeline.MEMORY_PROMPT,
            "document": "one memory document per participant, the same for every condition: after the summary, a "
                        "second call returns the CHANGES the conversation makes to it (lasting facts, and items "
                        "that are events or ongoing topics, open or settled); the changes are applied in code. "
                        "The chat of every condition reads this document; dates are stored as calendar dates and "
                        "words like 'yesterday' are worked out when it is used.",
            "document_prompt": memory_document.DOCUMENT_PROMPT,
            "max_items_per_conversation": memory_document.MAX_ITEMS_PER_CONVERSATION,
        },
        "affective_notification": {
            "sources": "The item is chosen by fixed rules, the model only writes the sentence. "
                       "(1) event, before: an open event that is today or tomorrow, asked about once beforehand; "
                       f"(2) event, after: an open event that passed in the last {memory_document.FOLLOW_UP_DAYS} days, "
                       "followed up once; "
                       "(3) ongoing: an open ongoing topic that was never asked about, or that the participant "
                       f"mentioned again on a later day, or that was last asked about {memory_document.REASK_DAYS} or more "
                       f"days ago (at most {memory_document.MAX_ASKS_WITHOUT_NEWS} questions until it is mentioned again); "
                       "(4) pool: nothing qualifies, or the model failed. Within a level the more important item "
                       f"first; items rated below {memory_document.MIN_IMPORTANCE} of 10 and items the participant "
                       "already told the outcome of (settled) are never asked about; never the same item twice a day.",
            "before_prompt": affective.BEFORE_PROMPT,
            "after_prompt": affective.AFTER_PROMPT,
            "ongoing_prompt": affective.ONGOING_PROMPT,
            "max_words_before_retry": affective.MAX_WORDS,
            "follow_up_days": memory_document.FOLLOW_UP_DAYS,
            "reask_days": memory_document.REASK_DAYS,
            "min_importance": memory_document.MIN_IMPORTANCE,
            "temperature": affective.TEMPERATURE,
            "pool": list(message_pools.AFFECTIVE_POOL),
        },
        "standard_notification": {
            "sources": "fixed pool only: no model, no name, no memory",
            "pool": list(message_pools.STANDARD_POOL),
        },
        "pool_rule": "random; every message once before any repeats; never the same message twice in a row",
        "timing": {
            "rule": "Random window mode: each participant gets their own random times inside the window, "
                    f"at least {random_schedule.MIN_GAP_MINUTES} minutes apart, drawn daily at 00:01 "
                    "(and for the rest of the day after a restart). The same rule for every proactive condition.",
            "min_gap_minutes": random_schedule.MIN_GAP_MINUTES,
            "timezone": schedule_utils.STUDY_TIMEZONE,
            "study_window": dict(schedule_utils.STUDY_WINDOW),
        },
    }


def publish(mongodb_client) -> bool:
    """Store the current configuration. Best effort: the engine runs the same if this fails."""
    try:
        if not mongodb_client.connect():
            return False
        doc = build()
        mongodb_client.db["system_config"].replace_one({"_id": DOC_ID}, doc, upsert=True)
        print("📋 Engine configuration published for the dashboard")
        return True
    except Exception as e:
        print(f"⚠️  Could not publish the engine configuration: {e}")
        return False
    finally:
        try:
            mongodb_client.disconnect()
        except Exception:
            pass
