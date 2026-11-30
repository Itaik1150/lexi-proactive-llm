"""
Replay a participant's stored conversations through the memory document step (docs/REVIEW.md D34).

It reads the conversations in the order they happened, asks the model for the changes each one makes
(the same prompt, model and code as the live pipeline), and prints the document as it grows and which
item an Affective notification would have been about on every day. Nothing is written to the
database unless --write is given, which stores the final document for that one account.

Usage (from logic-python):
    python tools/replay_memory_document.py --username NAME --experiment EXPERIMENT_ID [--out FILE] [--limit N] [--write]
"""
from __future__ import annotations

import argparse
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".env"))

from pymongo import MongoClient

from services import memory_document as md
from services import memory_pipeline as mp


def conversations_in_order(db, user_id: str):
    """(date, conversation id, messages) for every conversation the participant wrote in, oldest first."""
    out = []
    for meta in db["metadata_conversations"].find({"userId": user_id, "messagesNumber": {"$gt": 0}}):
        conv_id = str(meta["_id"])
        messages = list(db["conversations"].find({"conversationId": conv_id}).sort("messageNumber", 1))
        if not mp.has_new_participant_text(messages, 0):
            continue
        out.append((mp.conversation_date(messages, datetime.now(timezone.utc)), conv_id, messages))
    out.sort(key=lambda c: c[0])
    return out


def describe_changes(before: dict, after: dict) -> list:
    old = {i["id"]: i for i in before["items"]}
    lines = []
    for item in after["items"]:
        was = old.get(item["id"])
        shape = f"{item['kind']}{' ' + item['date'] if item.get('date') else ''}, {item['status']}, importance {item['importance']}"
        if was is None:
            lines.append(f"  + [{item['id']}] ({shape}) {item['text']}")
        elif (was["text"], was.get("status"), was.get("date")) != (item["text"], item.get("status"), item.get("date")):
            lines.append(f"  ~ [{item['id']}] ({shape}) {item['text']}")
    known = {a["id"]: a["text"] for a in before["about"]}
    for fact in after["about"]:
        if known.get(fact["id"]) != fact["text"]:
            lines.append(f"  + about [{fact['id']}] {fact['text']}")
    return lines or ["  (no change)"]


def simulate(snapshots: list, per_day: int = 2, days_after: int = 3) -> list:
    """Which item a notification would be about, twice a day, if no notification was ever answered."""
    if not snapshots:
        return []
    asks, lines, quiet = [], [], 0
    day = snapshots[0][0].date() + timedelta(days=1)
    last = snapshots[-1][0].date() + timedelta(days=days_after)
    while day <= last:
        # the memory as it was at the end of the day before
        document = next((doc for when, doc in reversed(snapshots) if when.date() < day), md.empty())
        picks = []
        for _ in range(per_day):
            choice = md.choose_item(document, asks, day)
            if choice is None:
                picks.append("pool (nothing to ask)")
                continue
            item, phase = choice
            asks.append({"ask_id": f"sim{len(asks)}", "item_id": item["id"], "on": day.isoformat(), "phase": phase,
                         "for_date": item.get("date")})
            when = f", it is {md.timing(item['date'], day)}" if phase == "before" else (
                f", it was {md.timing(item['date'], day)}" if phase == "after" else "")
            picks.append(f"{phase}{when}: [{item['id']}] {item['text']}")
        if all(p.startswith("pool") for p in picks):
            quiet += 1
        else:
            if quiet:
                lines.append(f"   ... {quiet} day(s) with nothing to ask: warm messages from the pool")
                quiet = 0
            lines.append(f"{day:%a %d %b}")
            lines += [f"   {n}. {p}" for n, p in enumerate(picks, 1)]
        day += timedelta(days=1)
    if quiet:
        lines.append(f"   ... {quiet} day(s) with nothing to ask: warm messages from the pool")
    return lines


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--username", required=True)
    parser.add_argument("--experiment", required=True)
    parser.add_argument("--limit", type=int, default=0, help="only the first N conversations")
    parser.add_argument("--out", default="", help="also write the report to this file")
    parser.add_argument("--write", action="store_true", help="store the final document for this account")
    args = parser.parse_args()

    db = MongoClient(os.environ["MONGODB_URL"], serverSelectionTimeoutMS=15000)[os.environ["MONGODB_DB_NAME"]]
    user = db["users"].find_one({"username": args.username, "experimentId": args.experiment}, {"_id": 1})
    if not user:
        print("account not found")
        return 1
    conversations = conversations_in_order(db, str(user["_id"]))
    if args.limit:
        conversations = conversations[: args.limit]

    llm = mp._own_llm()
    document, snapshots, report, failed = md.empty(), [], [], 0
    report.append(f"# Memory document replay: {args.username}\n")
    report.append(f"{len(conversations)} conversations, model {llm.model}, replayed {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC. "
                  f"Nothing was written to the database.\n" if not args.write else "")
    report.append("## Conversation by conversation\n\n```")
    for date, conv_id, messages in conversations:
        said = sum(1 for m in messages if m.get("role") == "user")
        try:
            updated = mp.update_document(llm, document, date, mp.format_transcript(messages), False, conv_id,
                                         datetime.now(timezone.utc))
        except Exception as e:
            failed += 1
            report.append(f"{date:%a %d %b %H:%M}  ({said} messages)  FAILED: {e}")
            continue
        report.append(f"{date:%a %d %b %H:%M}  ({said} messages from the participant)")
        report += describe_changes(document, updated)
        document = updated
        snapshots.append((date, document))
        print(f"  {date:%d %b %H:%M}  v{document['version']}  items {len(document['items'])}", flush=True)
    report.append("```\n")

    today = datetime.now(timezone.utc).date()
    report.append(f"## The document at the end ({len(document['about'])} facts, {len(document['items'])} items, "
                  f"{sum(1 for i in document['items'] if i['status'] == 'open')} open)\n\n```")
    report.append(md.render_for_model(document))
    report.append("```\n")
    report.append("## What the notifications would have been about\n")
    report.append("Two a day, from the day after the first conversation, assuming no notification was answered. "
                  "The memory used is the one at the end of the day before.\n\n```")
    report += simulate(snapshots)
    report.append("```\n")
    if failed:
        report.append(f"{failed} conversation(s) failed and were skipped.\n")

    text = "\n".join(line for line in report if line is not None)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(text)
        print(f"report written to {args.out}")
    else:
        print(text)

    if args.write:
        db["users"].update_one({"_id": user["_id"]}, {"$set": {"proactiveMemory.document": document}})
        print("the final document was stored for this account")
    _ = today
    return 0


if __name__ == "__main__":
    sys.exit(main())
