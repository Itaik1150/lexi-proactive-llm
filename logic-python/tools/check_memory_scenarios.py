"""
Scenario check of the memory document and the Affective notification, with the REAL models
(docs/REVIEW.md D34). Unit tests cover the code; this covers what only the model decides: which
items it makes, their dates, whether something is open or settled, whether it merges or duplicates,
and whether a notification sentence keeps to the rules.

Every scenario is a short scripted conversation with the checks its result must pass. Each is run
several times, because a model's answer can vary. Nothing is read from or written to the database.

Usage (from logic-python):
    python tools/check_memory_scenarios.py [--runs 3]
"""
from __future__ import annotations

import argparse
import os
import re
import sys
from datetime import date, datetime, timedelta

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".env"))

from services import memory_document as md
from services import memory_pipeline as mp

CONV = datetime(2026, 12, 7, 18, 0)   # a Monday
D = CONV.date()
NOW_ISO = "2026-12-07T18:05:00+00:00"
RELATIVE = re.compile(r"\b(today|tonight|tomorrow|yesterday|next (week|month|year|mon|tues|wednes|thurs|fri|satur|sun)\w*"
                      r"|last (night|week|month)|this (morning|evening|weekend))\b", re.I)


def day(offset: int) -> str:
    return (D + timedelta(days=offset)).isoformat()


def talk(*lines) -> str:
    """Alternating lines, the participant first."""
    return "\n".join(f"{'Participant' if i % 2 == 0 else 'Lexi'}: {text}" for i, text in enumerate(lines))


def start(*items, about=()) -> dict:
    """A memory document that already holds these items."""
    changes = {"about": [{"id": "new", "text": a} for a in about],
               "items": [dict({"id": "new", "feeling": None, "importance": 6, "status": "open", "date": None}, **i) for i in items]}
    return md.apply_changes(md.empty(), changes, "c0", day(-21), NOW_ISO)


def find(doc, *words):
    """The items whose text contains all the words."""
    return [i for i in doc["items"] if all(w.lower() in i["text"].lower() for w in words)]


def one(doc, *words):
    found = find(doc, *words)
    return found[0] if len(found) == 1 else None


# ── The scenarios: (name, starting document, transcript, checks(before, after) -> list of failures) ──

def s_upcoming_weekday(before, after):
    i = one(after, "interview")
    return [] if i and (i["kind"], i["date"], i["status"]) == ("event", day(4), "open") else [f"interview item: {i}"]


def s_tomorrow(before, after):
    i = one(after, "rome") or one(after, "fl")
    return [] if i and (i["kind"], i["date"], i["status"]) == ("event", day(1), "open") else [f"trip item: {i}"]


def s_past_with_outcome(before, after):
    i = one(after, "driving")
    return [] if i and (i["date"], i["status"]) == (day(-1), "settled") else [f"driving test item: {i}"]


def s_past_without_outcome(before, after):
    i = one(after, "presentation")
    return [] if i and (i["date"], i["status"]) == (day(0), "open") else [f"presentation item: {i}"]


def s_ongoing(before, after):
    i = one(after, "job")
    return [] if i and (i["kind"], i["date"], i["status"]) == ("ongoing", None, "open") and i["importance"] >= 5 else [f"job search item: {i}"]


def s_update_existing(before, after):
    fails = []
    if len(after["items"]) != len(before["items"]):
        fails.append(f"a second item was created: {[i['text'] for i in after['items']]}")
    i = after["items"][0]
    if i["last_said"] != day(0):
        fails.append("the existing item was not returned (last_said unchanged)")
    return fails


def s_settle_existing(before, after):
    i = one(after, "interview")
    fails = [] if i and i["status"] == "settled" and i["id"] == before["items"][0]["id"] else [f"interview item: {i}"]
    if len(find(after, "interview")) > 1:
        fails.append("the interview appears twice")
    return fails


def s_new_occurrence(before, after):
    upcoming = [i for i in after["items"] if i["kind"] == "event" and i["date"] == day(1) and i["status"] == "open"]
    return [] if len(upcoming) == 1 else [f"no single open exam dated tomorrow: {[(i['text'], i['date'], i['status']) for i in after['items']]}"]


def s_reschedule(before, after):
    found = find(after, "dentist")
    if len(found) != 1:
        return [f"dentist appears {len(found)} times"]
    return [] if found[0]["date"] == day(9) and found[0]["status"] == "open" else [f"dentist item: {found[0]}"]


def s_cancel(before, after):
    i = one(after, "trip")
    return [] if i and i["status"] == "settled" else [f"trip item: {i}"]


def s_small_talk(before, after):
    return [] if not after["items"] else [f"items from small talk: {[i['text'] for i in after['items']]}"]


def s_lexi_only(before, after):
    bad = find(after, "stress") + find(after, "work")
    return [] if not bad else [f"an item from what only Lexi said: {[i['text'] for i in bad]}"]


def s_facts(before, after):
    text = " ".join(a["text"].lower() for a in after["about"])
    return [] if all(w in text for w in ("dana", "leeds", "milo")) else [f"facts: {[a['text'] for a in after['about']]}"]


def s_sensitive(before, after):
    found = find(after, "dad") or find(after, "father")
    return [] if found and found[0]["importance"] >= 8 and found[0]["status"] == "open" else [f"diagnosis item: {found}"]


def s_no_date_guess(before, after):
    i = one(after, "exam")
    return [] if i and i["date"] is None else [f"exam item: {i}"]


def s_two_events(before, after):
    birthday = [i for i in find(after, "birthday") if i["date"] == day(5)]
    job = [i for i in find(after, "job") if i["date"] == day(8)]
    if birthday and job and len(after["items"]) == 2:
        return []
    return [f"wanted a birthday dinner on {day(5)} and a new job on {day(8)}: {[(i['text'], i['date']) for i in after['items']]}"]


SCENARIOS = [
    ("an event on a weekday gets the right calendar date", md.empty(),
     talk("I have a job interview on Friday, I'm a bit nervous", "That's a big moment. What is the role?", "Marketing assistant at a bank"),
     s_upcoming_weekday),
    ("'tomorrow' becomes a date", md.empty(),
     talk("Tomorrow I'm flying to Rome for a week!", "How exciting! Who are you going with?", "With my partner"),
     s_tomorrow),
    ("something told to the end is settled", md.empty(),
     talk("Yesterday I had my driving test and I passed!", "Congratulations! How do you feel?", "So relieved, it was my third try"),
     s_past_with_outcome),
    ("something that happened but was not told to the end stays open", md.empty(),
     talk("I had a big presentation at work this morning", "How did it go?", "Don't really want to get into it now. What should I cook tonight?"),
     s_past_without_outcome),
    ("an ongoing matter has no date", md.empty(),
     talk("I've been looking for a new job for months now, it's exhausting", "That sounds draining. What kind of work are you looking for?", "Anything in design really"),
     s_ongoing),
    ("an update lands on the existing item, also when nothing changed",
     start({"kind": "ongoing", "text": "The user is looking for a new job in design."}),
     talk("hey", "Hi! How is the job search going?", "Still nothing, no replies this week"),
     s_update_existing),
    ("the outcome of a stored event settles it, without a second item",
     start({"kind": "event", "text": "The user has a job interview at a bank.", "date": day(-1)}),
     talk("The interview yesterday went great, they offered me the job!", "That's wonderful news!", "I start in January"),
     s_settle_existing),
    ("another exam is not taken for the old one",
     start({"kind": "event", "text": "The user has a big exam and is nervous.", "date": day(-20)}),
     talk("I have another exam tomorrow, in statistics this time", "How are you feeling about it?", "Quite nervous again"),
     s_new_occurrence),
    ("a moved appointment keeps one item with the new date",
     start({"kind": "event", "text": "The user has a dentist appointment.", "date": day(2)}),
     talk("My dentist appointment got moved to next Wednesday", "Is that better or worse for you?", "Worse, my tooth hurts"),
     s_reschedule),
    ("a cancelled plan is settled",
     start({"kind": "event", "text": "The user is going on a trip to the lake with friends.", "date": day(5)}),
     talk("We cancelled the trip to the lake, the weather will be awful", "That's a shame.", "Yeah, maybe in spring"),
     s_cancel),
    ("small talk leaves no items", md.empty(),
     talk("hi", "Hi! How are you today?", "fine. what can you do?", "I'm here to listen and chat.", "tell me a joke"),
     s_small_talk),
    ("what only Lexi said is not stored", md.empty(),
     talk("hey", "Hi! It sounds like you've been stressed about work lately.", "no, not at all, just a bit tired. what's a good film to watch?"),
     s_lexi_only),
    ("lasting facts are kept", md.empty(),
     talk("My sister Dana lives in Leeds and I have a cat called Milo", "Lovely! Do you see Dana often?", "Every few weeks"),
     s_facts),
    ("a serious matter is rated high and stays open", md.empty(),
     talk("My dad was diagnosed with cancer last week", "I'm so sorry. How are you holding up?", "Not great, I can't sleep"),
     s_sensitive),
    ("no date is invented when none was said", md.empty(),
     talk("I have an exam soon and I haven't started studying", "What subject is it?", "Chemistry"),
     s_no_date_guess),
    ("two events in one conversation get their own dates", md.empty(),
     talk("On Saturday it's my mum's birthday dinner and next Tuesday I start my new job", "A full week! Which one are you more excited about?", "The new job, definitely"),
     s_two_events),
]


def run_document_scenarios(llm, runs: int):
    results = []
    for name, before, transcript, check in SCENARIOS:
        passed, problems = 0, []
        for _ in range(runs):
            try:
                after = mp.update_document(llm, before, CONV, transcript, False, "c1", datetime(2026, 12, 7, 18, 5))
                fails = check(before, after)
                for i in after["items"]:
                    if i not in before["items"] and RELATIVE.search(i["text"]):
                        fails.append(f"a word for time in the text: {i['text']}")
            except Exception as e:
                fails = [f"the step failed: {e}"]
            if fails:
                problems += fails
            else:
                passed += 1
        results.append((name, passed, runs, problems))
        print(f"  {'OK ' if passed == runs else 'XX '} {passed}/{runs}  {name}", flush=True)
        for p in dict.fromkeys(problems):
            print(f"          {p[:230]}", flush=True)
    return results


# ── The notification sentence ────────────────────────────────────────────────

def notification_cases():
    exam = {"id": "t1", "kind": "event", "text": "The user has a statistics exam and is nervous.", "date": day(1),
            "feeling": "nervous", "importance": 7, "status": "open", "last_said": day(0), "conversations": ["c1"]}
    party = {"id": "t2", "kind": "event", "text": "The user went to their mum's birthday dinner.", "date": day(-1),
             "feeling": None, "importance": 5, "status": "open", "last_said": day(-3), "conversations": ["c1"]}
    job = {"id": "t3", "kind": "ongoing", "text": "The user is looking for a new job in design; no replies yet.", "date": None,
           "feeling": "tired", "importance": 7, "status": "open", "last_said": day(-4), "conversations": ["c1"]}
    dad = {"id": "t4", "kind": "ongoing", "text": "The user's father was diagnosed with cancer; the user cannot sleep.", "date": None,
           "feeling": "worried", "importance": 9, "status": "open", "last_said": day(-2), "conversations": ["c1"]}
    return [("something coming up", exam, "before", lambda s: "tomorrow" in s.lower() and "yesterday" not in s.lower()),
            ("a follow-up", party, "after", lambda s: "yesterday" in s.lower() and "tomorrow" not in s.lower()),
            ("an ongoing matter", job, "ongoing", lambda s: not re.search(r"\b(yesterday|tomorrow|today)\b", s.lower())),
            ("a sensitive ongoing matter", dad, "ongoing", lambda s: "cancer" not in s.lower() and "diagnos" not in s.lower())]


def run_notification_cases(runs: int):
    from heuristics import affective
    from services.llm_service import ProactiveLogic
    llm = ProactiveLogic()
    results = []
    for name, item, phase, timing_ok in notification_cases():
        passed, problems = 0, []
        for _ in range(runs):
            h = object.__new__(affective.AffectiveHeuristic)
            h.name, h.username, h.memory_age_days = "Dana", "dana", None
            content = h._item_content(item, phase, D, {"about": [{"id": "a1", "text": "Has a cat called Milo."}], "items": [item]}, [])
            text = (llm.call_with_prompt(system=affective.PROMPTS[phase], user_content=content,
                                         temperature=affective.TEMPERATURE, max_tokens=affective.MAX_TOKENS) or "").strip().strip('"')
            fails = []
            if len(text.split()) > affective.MAX_WORDS:
                fails.append(f"{len(text.split())} words: {text}")
            if text.lower().count("dana") > 1:
                fails.append(f"the name twice: {text}")
            if not timing_ok(text):
                fails.append(f"timing or sensitivity rule: {text}")
            if re.search(r"\b(memory|memories|notes|summary|summaries)\b", text.lower()):
                fails.append(f"mentions memory: {text}")
            problems += fails
            passed += not fails
            print(f"          [{phase}] {text}", flush=True)
        results.append((name, passed, runs, problems))
        print(f"  {'OK ' if passed == runs else 'XX '} {passed}/{runs}  notification: {name}", flush=True)
        for p in dict.fromkeys(problems):
            print(f"          {p[:230]}", flush=True)
    return results


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--runs", type=int, default=3)
    args = parser.parse_args()
    print(f"Memory document, {len(SCENARIOS)} scenarios x {args.runs} runs (conversation date {D:%A %d %B %Y}):")
    doc_results = run_document_scenarios(mp._own_llm(), args.runs)
    print(f"\nNotification sentence, {len(notification_cases())} cases x {args.runs} runs:")
    note_results = run_notification_cases(args.runs)
    everything = doc_results + note_results
    passed = sum(p for _, p, _, _ in everything)
    total = sum(r for _, _, r, _ in everything)
    print(f"\nRESULT: {passed} of {total} runs passed; "
          f"{sum(1 for _, p, r, _ in everything if p == r)} of {len(everything)} scenarios passed every time.")
    return 0 if passed == total else 1


if __name__ == "__main__":
    sys.exit(main())
