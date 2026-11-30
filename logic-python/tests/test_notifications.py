"""
M4 / M5 (docs/REVIEW.md D18, D19, D25, D34): what an Affective notification is about (the rules over
the memory document), where each notification comes from (event / ongoing / pool), the fixed pools,
and what is logged.
"""
import os
import random
import sys
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

from bson import ObjectId

from heuristics import affective as aff
from heuristics.affective import AffectiveHeuristic
from heuristics.generic import GenericHeuristic
from services import log_schema, memory_document, message_pools
from services.memory_document import format_day

TODAY = datetime.now(timezone.utc).date()


def day(offset):
    return (TODAY + timedelta(days=offset)).isoformat()


def item(iid, kind="ongoing", importance=6, status="open", date=None, last_said=None, **extra):
    return {"id": iid, "kind": kind, "text": f"The user {iid}.", "date": date, "feeling": None,
            "importance": importance, "status": status, "first_said": last_said or day(-1),
            "last_said": last_said or day(-1), "conversations": ["c-" + iid], "history": [], **extra}


def doc(*items, about=()):
    return {"version": 1, "next_id": 50, "about": [{"id": f"a{i}", "text": a} for i, a in enumerate(about, 1)],
            "items": list(items)}


def ask(iid, on, phase="ongoing", **extra):
    return {"ask_id": f"k-{iid}-{on}", "item_id": iid, "on": on, "phase": phase, **extra}


def chosen(document, asks=()):
    choice = memory_document.choose_item(document, list(asks), TODAY)
    return (choice[0]["id"], choice[1]) if choice else None


# ── What a notification is about (the rules) ────────────────────────────────

class ChoosingTheItem(unittest.TestCase):
    def test_an_event_tomorrow_or_today_is_asked_about_beforehand(self):
        self.assertEqual(chosen(doc(item("exam", "event", date=day(1)))), ("exam", "before"))
        self.assertEqual(chosen(doc(item("exam", "event", date=day(0)))), ("exam", "before"))

    def test_an_event_further_ahead_waits(self):
        self.assertIsNone(chosen(doc(item("exam", "event", date=day(2)))))

    def test_an_event_that_passed_is_followed_up_within_three_days(self):
        for back in (1, 2, 3):
            self.assertEqual(chosen(doc(item("exam", "event", date=day(-back)))), ("exam", "after"))
        self.assertIsNone(chosen(doc(item("exam", "event", date=day(-4)))), "too long ago to ask how it went")

    def test_each_event_is_asked_about_once_before_and_once_after(self):
        before = [ask("exam", day(-1), "before")]
        self.assertEqual(chosen(doc(item("exam", "event", date=day(0))), before), None)
        self.assertEqual(chosen(doc(item("exam", "event", date=day(-1))), [ask("exam", day(-2), "before")]),
                         ("exam", "after"))
        self.assertIsNone(chosen(doc(item("exam", "event", date=day(-2))), [ask("exam", day(-1), "after")]))

    def test_an_event_that_got_a_new_date_can_be_asked_about_again(self):
        # the exam of 20 days ago was asked about before and after; the item now carries a new exam, tomorrow
        old = day(-20)
        asks = [ask("exam", day(-21), "before", for_date=old), ask("exam", day(-19), "after", for_date=old)]
        self.assertEqual(chosen(doc(item("exam", "event", date=day(1))), asks), ("exam", "before"))
        asks.append(ask("exam", day(0), "before", for_date=day(1)))
        self.assertIsNone(chosen(doc(item("exam", "event", date=day(1))), asks), "but not twice for the new date")

    def test_what_the_person_already_told_about_is_never_asked(self):
        self.assertIsNone(chosen(doc(item("bbq", "event", date=day(-1), status="settled"))))
        self.assertIsNone(chosen(doc(item("project", status="settled"))))

    def test_passing_remarks_are_never_asked_about(self):
        self.assertIsNone(chosen(doc(item("coffee", importance=memory_document.MIN_IMPORTANCE - 1))))
        self.assertEqual(chosen(doc(item("thesis", importance=memory_document.MIN_IMPORTANCE))), ("thesis", "ongoing"))

    def test_an_ongoing_topic_is_asked_about_once_and_again_only_after_three_days(self):
        thesis = item("thesis", last_said=day(-10))
        self.assertEqual(chosen(doc(thesis)), ("thesis", "ongoing"))
        self.assertIsNone(chosen(doc(thesis), [ask("thesis", day(-1))]))
        self.assertIsNone(chosen(doc(thesis), [ask("thesis", day(-2))]))
        self.assertEqual(chosen(doc(thesis), [ask("thesis", day(-3))]), ("thesis", "ongoing"))

    def test_an_ongoing_topic_the_person_mentioned_again_can_be_asked_about_sooner(self):
        thesis = item("thesis", last_said=day(-1))
        self.assertEqual(chosen(doc(thesis), [ask("thesis", day(-2))]), ("thesis", "ongoing"))

    def test_without_news_an_ongoing_topic_is_asked_about_at_most_twice(self):
        thesis = item("thesis", last_said=day(-12))
        asks = [ask("thesis", day(-9)), ask("thesis", day(-5))]
        self.assertIsNone(chosen(doc(thesis), asks), "two unanswered questions are enough")

    def test_never_the_same_item_twice_on_one_day(self):
        thesis = item("thesis", last_said=day(-1))
        self.assertIsNone(chosen(doc(thesis), [ask("thesis", day(0))]))

    def test_something_coming_up_goes_before_a_follow_up_and_that_before_an_ongoing_topic(self):
        d = doc(item("thesis", importance=9), item("party", "event", importance=5, date=day(-1)),
                item("exam", "event", importance=4, date=day(1)))
        self.assertEqual(chosen(d), ("exam", "before"))
        self.assertEqual(chosen(d, [ask("exam", day(-1), "before")]), ("party", "after"))
        self.assertEqual(chosen(d, [ask("exam", day(-1), "before"), ask("party", day(-1), "after")]), ("thesis", "ongoing"))

    def test_within_a_level_importance_decides_then_the_most_recent(self):
        self.assertEqual(chosen(doc(item("a", importance=5), item("b", importance=8)))[0], "b")
        self.assertEqual(chosen(doc(item("a", last_said=day(-5)), item("b", last_said=day(-1))))[0], "b")

    def test_an_event_without_a_date_gets_one_question_while_it_is_fresh(self):
        concert = item("concert", "event", last_said=day(-1))
        self.assertEqual(chosen(doc(concert)), ("concert", "ongoing"))
        self.assertIsNone(chosen(doc(concert), [ask("concert", day(-1))]))
        self.assertIsNone(chosen(doc(item("concert", "event", last_said=day(-6)))))

    def test_nothing_stored_means_nothing_to_ask(self):
        self.assertIsNone(chosen({}))
        self.assertIsNone(chosen(None))


class Timing(unittest.TestCase):
    def test_the_words_come_from_the_dates(self):
        t = memory_document.timing
        self.assertEqual([t(day(0), TODAY), t(day(1), TODAY), t(day(-1), TODAY), t(day(3), TODAY), t(day(-2), TODAY)],
                         ["today", "tomorrow", "yesterday", "in 3 days", "2 days ago"])
        self.assertEqual(t(None, TODAY), "")


# ── Pools ───────────────────────────────────────────────────────────────────

class Pools(unittest.TestCase):
    def test_sizes_agreed_with_the_owner(self):
        self.assertEqual(len(message_pools.STANDARD_POOL), 20)
        self.assertEqual(len(message_pools.AFFECTIVE_POOL), 8)
        self.assertEqual(len(set(message_pools.STANDARD_POOL)), 20, "no duplicates")

    def test_pools_match_the_documented_lists(self):
        path = os.path.join(os.path.dirname(__file__), "..", "..", "docs", "MESSAGE_POOLS.md")
        with open(path, encoding="utf-8") as f:
            doc = f.read()
        for m in message_pools.STANDARD_POOL + message_pools.AFFECTIVE_POOL:
            self.assertIn(m, doc)

    def test_every_message_is_used_once_before_any_repeats(self):
        rng, state, seen = random.Random(1), None, []
        for _ in range(20):
            i, state = message_pools.pick(20, state, rng)
            seen.append(i)
        self.assertEqual(sorted(seen), list(range(20)))

    def test_never_the_same_message_twice_in_a_row_even_across_rounds(self):
        rng, state, last = random.Random(7), None, None
        for _ in range(500):
            i, state = message_pools.pick(8, state, rng)
            self.assertNotEqual(i, last)
            last = i

    def test_a_broken_state_does_not_break_the_draw(self):
        i, state = message_pools.pick(5, {"used": ["x", 99, -1], "last": "?"}, random.Random(0))
        self.assertIn(i, range(5))
        self.assertEqual(state["used"], [i])


# ── M5: the Affective notification ──────────────────────────────────────────

def affective(memory, replies=None, error=None):
    h = object.__new__(AffectiveHeuristic)
    h.user_id, h.username, h.name = str(ObjectId()), "dana", "Dana"
    h.user = {"proactiveMemory": memory}
    h.mongodb_client = MagicMock()
    h.mongodb_client.connect.return_value = True
    h.mongodb_client.users_collection = "users"
    h.llm_service = MagicMock()
    if error:
        h.llm_service.call_with_prompt.side_effect = error
    else:
        h.llm_service.call_with_prompt.side_effect = list(replies or [])
    h.used_fallback, h.memory_content = False, ""
    h.linked_memory_id = h.linked_conversation_id = None
    h.message_source, h.memory_age_days, h.llm_attempts = None, None, 0
    h._ask_id, h._pool_previous, h._pool_taken = None, None, False
    h.create_memory = MagicMock()
    h._reload_user = MagicMock()
    return h


def user_writes(h):
    return [c.args[1] for c in h.mongodb_client.db.__getitem__.return_value.update_one.call_args_list]


SHORT = "How did your exam go yesterday, Dana?"
LONG = " ".join(["word"] * 25)
EXAM = item("exam", "event", importance=8, date=day(-1), last_said=day(-2), feeling="nervous")
MEMORY = {"document": doc(EXAM, item("dog", importance=5), about=["Has a dog called Rex."])}


class AffectiveSources(unittest.TestCase):
    def test_a_follow_up_uses_the_agreed_prompt_and_is_logged_as_an_event(self):
        h = affective(MEMORY, [SHORT])
        self.assertEqual(h.get_proactive_message(), SHORT)
        self.assertEqual(h.message_source, "event")
        self.assertFalse(h.used_fallback)
        self.assertEqual(h.linked_memory_id, "exam")
        self.assertEqual(h.linked_conversation_id, "c-exam")
        self.assertEqual(h.memory_age_days, 2)
        self.assertEqual(h.llm_attempts, 1)
        kwargs = h.llm_service.call_with_prompt.call_args.kwargs
        self.assertEqual(kwargs["system"], aff.AFTER_PROMPT)
        self.assertEqual(kwargs["temperature"], 0.7)
        content = kwargs["user_content"]
        for part in (f"Today: {format_day(TODAY)}", "First name: Dana", "About: The user exam.",
                     "Feeling they showed: nervous", "Timing: it was yesterday", "They last talked about it: 2 days ago",
                     "Has a dog called Rex."):
            self.assertIn(part, content)
        self.assertNotIn("importance", content.lower(), "the rating is not shown to the model")

    def test_the_question_is_recorded_the_moment_the_item_is_chosen(self):
        h = affective(MEMORY, [SHORT])
        h.get_proactive_message()
        pushed = [w["$push"]["proactiveMemory.document_asks"] for w in user_writes(h) if "$push" in w]
        self.assertEqual(len(pushed), 1)
        self.assertEqual((pushed[0]["item_id"], pushed[0]["on"], pushed[0]["phase"], pushed[0]["for_date"]),
                         ("exam", TODAY.isoformat(), "after", day(-1)))

    def test_something_coming_up_uses_the_before_prompt(self):
        h = affective({"document": doc(item("trip", "event", date=day(1)))}, ["Have a great trip tomorrow, Dana!"])
        h.get_proactive_message()
        self.assertEqual(h.message_source, "event")
        kwargs = h.llm_service.call_with_prompt.call_args.kwargs
        self.assertEqual(kwargs["system"], aff.BEFORE_PROMPT)
        self.assertIn("Timing: it is tomorrow", kwargs["user_content"])

    def test_an_ongoing_topic_uses_its_prompt_and_is_logged_as_ongoing(self):
        h = affective({"document": doc(item("thesis"))}, ["How is the thesis coming along, Dana?"])
        h.get_proactive_message()
        self.assertEqual(h.message_source, "ongoing")
        self.assertEqual(h.linked_memory_id, "thesis")
        kwargs = h.llm_service.call_with_prompt.call_args.kwargs
        self.assertEqual(kwargs["system"], aff.ONGOING_PROMPT)
        self.assertNotIn("Timing:", kwargs["user_content"])

    def test_an_earlier_question_is_mentioned_so_that_it_is_not_repeated_word_for_word(self):
        memory = {"document": doc(item("thesis", last_said=day(-9))), "document_asks": [ask("thesis", day(-4))]}
        h = affective(memory, ["Any progress with the thesis, Dana?"])
        h.get_proactive_message()
        self.assertIn("You already asked about it 4 days ago", h.llm_service.call_with_prompt.call_args.kwargs["user_content"])

    def test_nothing_to_ask_gives_a_pool_message_without_a_model_call(self):
        for memory in ({}, {"document": doc(item("bbq", "event", date=day(-1), status="settled"))},
                       {"conversation_notes": {"c1": {"summary": "The user said hi."}}}):
            h = affective(memory)
            with patch.object(message_pools, "take", return_value=("Just checking in. How are you doing today?", None)) as take:
                text = h.get_proactive_message()
            self.assertEqual(text, "Just checking in. How are you doing today?")
            self.assertEqual(h.message_source, "pool")
            self.assertIsNone(h.linked_memory_id)
            self.assertEqual(take.call_args.args[3], "affective")
            h.llm_service.call_with_prompt.assert_not_called()

    def test_too_long_is_asked_once_more(self):
        h = affective(MEMORY, [LONG, SHORT])
        self.assertEqual(h.get_proactive_message(), SHORT)
        self.assertEqual(h.llm_attempts, 2)
        self.assertEqual(h.message_source, "event")

    def test_too_long_twice_gives_the_pool_and_takes_the_question_back(self):
        h = affective(MEMORY, [LONG, LONG])
        with patch.object(message_pools, "take", return_value=("pool text", None)):
            self.assertEqual(h.get_proactive_message(), "pool text")
        self.assertEqual(h.message_source, "pool")
        self.assertIsNone(h.linked_memory_id)
        pushed = [w["$push"]["proactiveMemory.document_asks"]["ask_id"] for w in user_writes(h) if "$push" in w]
        pulled = [w["$pull"]["proactiveMemory.document_asks"]["ask_id"] for w in user_writes(h) if "$pull" in w]
        self.assertEqual(pulled, pushed, "exactly the question that was recorded is taken back")

    def test_a_failed_send_takes_the_question_back(self):
        h = affective(MEMORY, [SHORT])
        h.get_proactive_message()
        self.assertTrue(h.undo_selection())
        self.assertEqual(len([w for w in user_writes(h) if "$pull" in w]), 1)
        self.assertFalse(h.undo_selection(), "only once")

    def test_a_failing_model_gives_the_pool(self):
        h = affective(MEMORY, error=RuntimeError("timeout"))
        with patch.object(message_pools, "take", return_value=("pool text", None)):
            self.assertEqual(h.get_proactive_message(), "pool text")
        self.assertEqual(h.message_source, "pool")

    def test_quotes_around_the_answer_are_removed(self):
        h = affective(MEMORY, [f'"{SHORT}"'])
        self.assertEqual(h.get_proactive_message(), SHORT)


class TheAgreedPromptText(unittest.TestCase):
    def test_one_limit_15_words_and_the_rules(self):
        for p in (aff.BEFORE_PROMPT, aff.AFTER_PROMPT, aff.ONGOING_PROMPT):
            self.assertIn("at most 15 words", p)
            self.assertNotIn("20 words", p)
            self.assertIn("first name at most once", p)
            self.assertIn("Never mention memories, notes or summaries.", p)
            self.assertIn("never work out a date yourself", p)
        self.assertIn("Name the specific event", aff.AFTER_PROMPT)
        self.assertIn("something coming up", aff.BEFORE_PROMPT)
        self.assertIn("something going on in their life", aff.ONGOING_PROMPT)


# ── Standard: the fixed pool ────────────────────────────────────────────────

class StandardPool(unittest.TestCase):
    def make(self):
        h = object.__new__(GenericHeuristic)
        h.user_id, h.username, h.name = str(ObjectId()), "dana", "Dana"
        h.user = {"proactiveMemory": {}}
        h.mongodb_client = MagicMock()
        h._pool_previous, h._pool_taken = None, False
        h.used_fallback, h.memory_content, h.message_source = False, "", None
        h.llm_service = MagicMock()
        return h

    def test_a_standard_message_comes_from_the_pool_without_a_model_or_a_name(self):
        h = self.make()
        text = h.get_proactive_message()
        self.assertIn(text, message_pools.STANDARD_POOL)
        self.assertNotIn("Dana", text)
        self.assertEqual(h.message_source, "pool")
        self.assertFalse(h.used_fallback)
        h.llm_service.call_with_prompt.assert_not_called()

    def test_a_failed_send_gives_the_pool_message_back(self):
        h = self.make()
        h.get_proactive_message()
        with patch.object(message_pools, "restore", return_value=True) as restore:
            self.assertTrue(h.undo_selection())
        self.assertEqual(restore.call_args.args[2], "standard")
        self.assertFalse(h.undo_selection(), "only once")


# ── Logging ─────────────────────────────────────────────────────────────────

class Logged(unittest.TestCase):
    def test_source_event_and_age_are_logged(self):
        entry = log_schema.build_log_entry(cycle_id="c", user_id="u", status="sent", message={
            "generated_message": "x", "message_source": "event", "memory_id": "e1",
            "memory_age_days": 3, "llm_attempts": 2})
        self.assertEqual((entry["message_source"], entry["memory_id"], entry["memory_age_days"], entry["llm_attempts"]),
                         ("event", "e1", 3, 2))

    def test_no_message_means_none_not_a_default(self):
        entry = log_schema.build_log_entry(cycle_id="c", user_id="u", status="reactive")
        self.assertIsNone(entry["message_source"])
        self.assertIsNone(entry["memory_id"])


class InjectionLinkage(unittest.TestCase):
    """A notification with no memory behind it must remove the link left by an earlier one."""

    def inject(self, **links):
        from services import research_service as rs
        svc = object.__new__(rs.ResearchService)
        mc = MagicMock()
        mc.connect.return_value = True
        mc.users_collection = "users"
        col = MagicMock()
        col.find_one.return_value = {"agent": {"firstChatSentence": "Hi"}}
        mc.db.__getitem__.return_value = col
        with patch.object(rs, "mongodb_client", mc):
            self.assertTrue(svc.inject_prompt(str(ObjectId()), "Feel like chatting?", **links))
        return col.update_one.call_args.args[1]

    def test_a_message_without_a_memory_removes_the_old_link(self):
        update = self.inject()
        self.assertEqual(update["$unset"], {"proactiveMemory.linked_memory_id": "",
                                            "proactiveMemory.linked_conversation_id": ""})

    def test_an_event_message_sets_the_link(self):
        update = self.inject(linked_memory_id="e1", linked_conversation_id="c1")
        self.assertEqual(update["$set"]["proactiveMemory.linked_memory_id"], "e1")
        self.assertNotIn("$unset", update)


if __name__ == "__main__":
    unittest.main()
