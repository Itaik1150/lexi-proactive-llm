"""
The memory document (docs/REVIEW.md D34): one document per participant, kept up to date by CHANGES
that the model returns and the code applies; and how the shared pipeline stores it.
"""
import json
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

from services import memory_document as md
from services import memory_pipeline as mp
from tests.test_memory_pipeline import CONV_ID, GOOD, NOW, make_db, msg, scan_updates

DAY = "2026-11-23"
NOW_ISO = "2026-11-23T18:00:00+00:00"


def change(text, id="new", kind="ongoing", date=None, feeling=None, importance=6, status="open"):
    return {"id": id, "kind": kind, "text": text, "date": date, "feeling": feeling, "importance": importance, "status": status}


def applied(doc, items=(), about=(), conv="c1", day=DAY):
    changes = md.parse_changes(json.dumps({"about": list(about), "items": list(items)}))
    return md.apply_changes(doc, changes, conv, day, NOW_ISO)


class ThePrompt(unittest.TestCase):
    def test_it_asks_for_changes_only_and_forbids_inventing(self):
        p = md.DOCUMENT_PROMPT
        for part in ("Return only the changes", "Use only what the person said", "Never invent",
                     "Do not infer or speculate", "Never create a second item",
                     "Do not say when it happens in the text", "also when an event is moved to another day",
                     "A new occurrence of the same kind of thing", "also that nothing has changed",
                     "an event whose date has already passed cannot be the one the person says is still to come",
                     "never take a date from another line", "\"settled\"", "At most 5 items"):
            self.assertIn(part, p)

    def test_the_model_sees_the_memory_with_ids_and_the_conversation_date(self):
        doc = applied(md.empty(), [change("The user is writing a thesis."),
                                   change("The user has an exam.", kind="event", date="2026-11-26")],
                      [{"id": "new", "text": "Has a dog called Rex."}])
        content = md.build_user_content(datetime(2026, 11, 24, 10, 0), doc, "Participant: hi")
        self.assertIn("Conversation date: 2026-11-24 (Tuesday)", content)
        self.assertIn("[a1] Has a dog called Rex.", content)
        self.assertIn("ongoing | open | The user is writing a thesis. | last mentioned 2026-11-23", content)
        self.assertIn("event | 2026-11-26 (in 2 days) | open | The user has an exam.", content)
        self.assertIn("Transcript:\nParticipant: hi", content)

    def test_an_empty_memory_is_shown_as_empty(self):
        self.assertIn("(nothing yet)", md.render_for_model(None))

    def test_a_continued_conversation_says_so(self):
        content = md.build_user_content(datetime(2026, 11, 24), md.empty(), "x", continued=True)
        self.assertIn("return changes only for the new messages", content)


class ReadingTheModelsAnswer(unittest.TestCase):
    def test_empty_lists_are_a_valid_answer(self):
        self.assertEqual(md.parse_changes('{"about": [], "items": []}'), {"about": [], "items": []})

    def test_an_answer_in_another_shape_changes_nothing(self):
        self.assertEqual(md.parse_changes(json.dumps(GOOD)), {"about": [], "items": []})

    def test_unusable_answers_raise_so_that_the_run_is_retried(self):
        for bad in ("sorry", "[1, 2]", None):
            with self.assertRaises(ValueError):
                md.parse_changes(bad)

    def test_fields_are_cleaned(self):
        out = md.parse_changes(json.dumps({"items": [
            {"id": "t3", "kind": "EVENT", "text": "  The user   has an exam. ", "date": "2026-11-26", "feeling": "nervous",
             "importance": 14, "status": "done"},
            {"text": "The user is looking for a job.", "date": "2026-11-26", "kind": "ongoing", "importance": "x"},
            {"text": "", "kind": "event"}, "not an object",
        ]}))["items"]
        self.assertEqual(len(out), 2)
        exam, job = out
        self.assertEqual((exam["id"], exam["kind"], exam["text"], exam["date"], exam["importance"], exam["status"]),
                         ("t3", "event", "The user has an exam.", "2026-11-26", 10, "open"))
        self.assertEqual((job["id"], job["date"], job["importance"]), ("new", None, 1), "an ongoing item has no date")

    def test_at_most_five_items_the_most_important_ones(self):
        items = [change(f"The user did thing {i}.", importance=i) for i in range(1, 9)]
        out = md.parse_changes(json.dumps({"items": items}))["items"]
        self.assertEqual([i["importance"] for i in out], [8, 7, 6, 5, 4])


class ApplyingChanges(unittest.TestCase):
    def test_new_items_and_facts_get_ids_and_the_dates_of_the_conversation(self):
        doc = applied(md.empty(), [change("The user is writing a thesis.")], [{"id": "new", "text": "Has a dog called Rex."}])
        self.assertEqual(doc["version"], 1)
        self.assertEqual(doc["updated_at"], NOW_ISO)
        self.assertEqual([a["id"] for a in doc["about"]], ["a1"])
        item = doc["items"][0]
        self.assertEqual((item["id"], item["first_said"], item["last_said"], item["conversations"]), ("t2", DAY, DAY, ["c1"]))

    def test_the_document_passed_in_is_not_touched(self):
        before = md.empty()
        applied(before, [change("The user is writing a thesis.")])
        self.assertEqual(before, md.empty())

    def test_an_existing_item_is_rewritten_and_its_earlier_wording_is_kept(self):
        doc = applied(md.empty(), [change("The user started talking to someone new.")])
        tid = doc["items"][0]["id"]
        doc = applied(doc, [change("The user started talking to someone new; they have not talked again yet.", id=tid)],
                      conv="c2", day="2026-11-25")
        item = doc["items"][0]
        self.assertEqual(len(doc["items"]), 1)
        self.assertTrue(item["text"].endswith("not talked again yet."))
        self.assertEqual(item["history"], [{"on": DAY, "text": "The user started talking to someone new.", "date": None}])
        self.assertEqual((item["first_said"], item["last_said"], item["conversations"]), (DAY, "2026-11-25", ["c1", "c2"]))
        self.assertEqual(doc["version"], 2)

    def test_the_same_sentence_as_new_does_not_make_a_second_item(self):
        doc = applied(md.empty(), [change("The user is writing a thesis.")])
        doc = applied(doc, [change("the user is writing a thesis")], conv="c2")
        self.assertEqual(len(doc["items"]), 1)

    def test_an_unknown_id_is_treated_as_new(self):
        doc = applied(md.empty(), [change("The user is writing a thesis.", id="t99")])
        self.assertEqual(doc["items"][0]["id"], "t1")

    def test_a_known_date_is_not_lost_when_the_model_leaves_it_out(self):
        doc = applied(md.empty(), [change("The user has an exam.", kind="event", date="2026-11-26")])
        tid = doc["items"][0]["id"]
        doc = applied(doc, [change("The user has an exam and feels ready.", id=tid, kind="event", date=None)], conv="c2")
        self.assertEqual(doc["items"][0]["date"], "2026-11-26")

    def test_an_event_that_is_moved_keeps_its_earlier_date_in_the_history(self):
        doc = applied(md.empty(), [change("The user has an exam.", kind="event", date="2026-10-27")])
        tid = doc["items"][0]["id"]
        doc = applied(doc, [change("The user has an exam.", id=tid, kind="event", date="2026-11-13")], conv="c2")
        item = doc["items"][0]
        self.assertEqual(item["date"], "2026-11-13")
        self.assertEqual(item["history"][-1]["date"], "2026-10-27")

    def test_an_item_can_be_settled_and_nothing_is_ever_removed(self):
        doc = applied(md.empty(), [change("The user has an exam.", kind="event", date="2026-11-22"),
                                   change("The user is writing a thesis.")])
        exam = next(i for i in doc["items"] if "exam" in i["text"])
        doc = applied(doc, [change("The user had an exam and said it went well.", id=exam["id"], kind="event",
                                   date="2026-11-22", status="settled")], conv="c2")
        self.assertEqual(len(doc["items"]), 2)
        self.assertEqual(next(i for i in doc["items"] if i["id"] == exam["id"])["status"], "settled")

    def test_an_earlier_conversation_processed_late_does_not_move_last_said_back(self):
        doc = applied(md.empty(), [change("The user is writing a thesis.")], day="2026-11-25")
        tid = doc["items"][0]["id"]
        doc = applied(doc, [change("The user is writing a thesis and is behind.", id=tid)], conv="c0", day="2026-11-20")
        self.assertEqual(doc["items"][0]["last_said"], "2026-11-25")

    def test_a_fact_is_added_once_and_can_be_corrected(self):
        doc = applied(md.empty(), about=[{"id": "new", "text": "Has a dog called Rex."}])
        doc = applied(doc, about=[{"id": "new", "text": "has a dog called rex"}], conv="c2")
        self.assertEqual(len(doc["about"]), 1)
        doc = applied(doc, about=[{"id": "a1", "text": "Has a dog called Max."}], conv="c3")
        self.assertEqual([a["text"] for a in doc["about"]], ["Has a dog called Max."])

    def test_a_broken_stored_document_starts_empty_instead_of_failing(self):
        doc = applied("not a document", [change("The user is writing a thesis.")])
        self.assertEqual(len(doc["items"]), 1)


class InThePipeline(unittest.TestCase):
    """The document is stored with the summary, in the same transaction, and only if nobody changed it meanwhile."""

    CHANGES = {"about": [{"id": "new", "text": "Has a dog called Rex."}],
               "items": [change("The user has a presentation.", kind="event", date="2026-10-30", feeling="nervous", importance=7)]}

    def llm(self, second=None, second_error=None):
        llm = MagicMock()
        if second_error:
            llm.call_with_prompt.side_effect = [json.dumps(GOOD), second_error]
        else:
            llm.call_with_prompt.side_effect = [json.dumps(GOOD), json.dumps(second if second is not None else self.CHANGES)]
        return llm

    def test_the_second_call_uses_the_agreed_prompt_and_sees_the_memory_and_the_transcript(self):
        existing = applied(md.empty(), [change("The user is writing a thesis.")])
        db, meta = make_db([msg(1, "I'm nervous about Friday")], document=existing)
        llm = self.llm()
        self.assertEqual(mp.process_conversation(db, llm, meta, NOW), "analysed")
        self.assertEqual(llm.call_with_prompt.call_count, 2)
        kwargs = llm.call_with_prompt.call_args_list[1].kwargs
        self.assertEqual(kwargs["system"], md.DOCUMENT_PROMPT)
        self.assertEqual(kwargs["temperature"], 0)
        self.assertTrue(kwargs["json_mode"])
        self.assertIn("The user is writing a thesis.", kwargs["user_content"])
        self.assertIn("Participant: I'm nervous about Friday", kwargs["user_content"])

    def test_document_summary_and_events_are_stored_in_one_write(self):
        db, meta = make_db([msg(1, "I'm nervous about Friday")])
        mp.process_conversation(db, self.llm(), meta, NOW)
        self.assertEqual(db["users"].update_one.call_count, 1)
        update = db["users"].update_one.call_args.args[1]
        self.assertIn(f"proactiveMemory.conversation_notes.{CONV_ID}", update["$set"])
        document = update["$set"]["proactiveMemory.document"]
        self.assertEqual(document["version"], 1)
        self.assertEqual(document["items"][0]["conversations"], [str(CONV_ID)])
        self.assertEqual(document["items"][0]["date"], "2026-10-30")
        self.assertEqual(db.session.transactions, 1)

    def test_the_write_only_succeeds_on_the_version_that_was_read(self):
        db, meta = make_db([msg(1, "hi")])
        mp.process_conversation(db, self.llm(), meta, NOW)
        self.assertIn("$or", db["users"].update_one.call_args.args[0], "first document: none stored yet")

        existing = dict(applied(md.empty(), [change("The user is writing a thesis.")]), version=7)
        db, meta = make_db([msg(1, "hi")], document=existing)
        mp.process_conversation(db, self.llm(), meta, NOW)
        self.assertEqual(db["users"].update_one.call_args.args[0]["proactiveMemory.document.version"], 7)
        self.assertEqual(db["users"].update_one.call_args.args[1]["$set"]["proactiveMemory.document"]["version"], 8)

    def test_a_document_changed_by_another_run_stores_nothing_and_is_read_again(self):
        db, meta = make_db([msg(1, "hi")])
        db["users"].update_one.return_value = MagicMock(matched_count=0)   # the version guard did not match
        self.assertEqual(mp.process_conversation(db, self.llm(), meta, NOW), "locked")
        self.assertEqual(db.session.aborted, 1)
        writes = scan_updates(db)
        self.assertFalse(any("memory_scan.last_message_number" in w for w in writes), "progress is not advanced")
        self.assertEqual(writes[-1], {"memory_scan.lock_until": NOW}, "released at once, without a back-off")
        self.assertNotIn("$inc", db["metadata_conversations"].update_one.call_args.args[1], "not counted as a failure")

    def test_a_failing_document_step_stores_nothing_and_is_retried(self):
        for error in (RuntimeError("rate limit"), "not json"):
            db, meta = make_db([msg(1, "hi")])
            self.assertEqual(mp.process_conversation(db, self.llm(second_error=error), meta, NOW), "failed")
            db["users"].update_one.assert_not_called()

    def test_after_repeated_failures_the_conversation_is_stored_without_the_document_and_marked(self):
        db, meta = make_db([msg(1, "hi")], meta_scan={"failures": mp.DOCUMENT_GIVE_UP_AFTER})
        self.assertEqual(mp.process_conversation(db, self.llm(second_error=RuntimeError("down")), meta, NOW), "analysed")
        update = db["users"].update_one.call_args.args[1]
        self.assertIn(f"proactiveMemory.conversation_notes.{CONV_ID}", update["$set"])
        self.assertNotIn("proactiveMemory.document", update["$set"])
        self.assertTrue(scan_updates(db)[-1]["memory_scan.document_skipped"])

    def test_a_conversation_that_changes_nothing_still_counts_as_read(self):
        db, meta = make_db([msg(1, "hi")])
        mp.process_conversation(db, self.llm(second={"about": [], "items": []}), meta, NOW)
        document = db["users"].update_one.call_args.args[1]["$set"]["proactiveMemory.document"]
        self.assertEqual((document["version"], document["items"]), (1, []))

    def test_a_continued_conversation_tells_the_model_so(self):
        msgs = [msg(1, "hi"), msg(2, "hello", "assistant"), msg(3, "my exam went badly", minutes_ago=5)]
        db, meta = make_db(msgs, meta_scan={"last_message_number": 2})
        llm = self.llm()
        mp.process_conversation(db, llm, meta, NOW)
        content = llm.call_with_prompt.call_args_list[1].kwargs["user_content"]
        self.assertIn("return changes only for the new messages", content)
        self.assertIn("--- new messages start here ---", content)


if __name__ == "__main__":
    unittest.main()
