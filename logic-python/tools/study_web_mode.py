"""
Switch the study's three experiments between questionnaires inside the app and questionnaires on the
study site ("web mode", docs/QUESTIONNAIRE_SITE_PLAN.md), and set the Prolific completion codes.

    python tools/study_web_mode.py                         # shows the current settings, changes nothing
    python tools/study_web_mode.py --on                    # shows what --on would change, changes nothing
    python tools/study_web_mode.py --on --apply            # web mode on, study length 21 days
    python tools/study_web_mode.py --off --apply           # back to questionnaires inside the app
    python tools/study_web_mode.py --days 21 --apply       # study length only, the mode stays as it is
    python tools/study_web_mode.py --code baseline=ABC123 --code end=XYZ789 --apply

In web mode participants enter through <web app>/study?PROLIFIC_PID=..., answer every questionnaire
there, and the app is signed in with a one-time code (no sign-up, login or welcome page in the app).
A completion code belongs to one questionnaire ("wave") of Lexi/server/src/study/waveSchedule.json;
the same codes are written to all three experiments, so a code never tells the condition.

Only the three experiments named in tools/setup_study.py are touched, and only the fields listed
by the dry run. Nothing else in an experiment is read into the output.
"""
from __future__ import annotations

import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

from tools.setup_study import CONDITIONS

WEB_MODE = "web"
STUDY_DAYS = 21
SCHEDULE_FILE = os.path.join(os.path.dirname(__file__), "..", "..", "Lexi", "server", "src", "study", "waveSchedule.json")


def wave_ids(path: str = SCHEDULE_FILE) -> list:
    with open(path, encoding="utf-8") as handle:
        return [wave["id"] for wave in json.load(handle)]


def parse_codes(pairs: list, waves: list) -> dict:
    """["baseline=ABC", "end=XYZ"] -> {"baseline": "ABC", "end": "XYZ"}; refuses unknown questionnaires."""
    codes = {}
    for pair in pairs:
        wave, sep, code = pair.partition("=")
        wave, code = wave.strip(), code.strip()
        if not sep or not code:
            raise ValueError(f"'{pair}': write a code as <questionnaire>=<code>, for example baseline=ABC123")
        if wave not in waves:
            raise ValueError(f"'{wave}' is not a questionnaire of the study; use one of: {', '.join(waves)}")
        codes[wave] = code
    return codes


def changes(experiment: dict, mode: str | None, codes: dict, days: int = STUDY_DAYS, set_days: int | None = None) -> dict:
    """The fields to set on one experiment (empty when it already is as asked). mode: 'on', 'off' or None.
    set_days sets the study length on its own, whatever the mode."""
    settings = experiment.get("studySettings") or {}
    out = {}
    if mode == "on":
        if settings.get("questionnaireMode") != WEB_MODE:
            out["studySettings.questionnaireMode"] = WEB_MODE
        if settings.get("durationDays") != days:
            out["studySettings.durationDays"] = days
    elif mode == "off":
        if settings.get("questionnaireMode") == WEB_MODE:
            out["studySettings.questionnaireMode"] = "app"
    if set_days is not None and settings.get("durationDays") != set_days:
        out["studySettings.durationDays"] = set_days
    current = settings.get("completionCodes") or {}
    for wave, code in codes.items():
        if current.get(wave) != code:
            out[f"studySettings.completionCodes.{wave}"] = code
    return out


def describe(experiment: dict, waves: list) -> str:
    settings = experiment.get("studySettings") or {}
    codes = settings.get("completionCodes") or {}
    have = [w for w in waves if codes.get(w)]
    if settings.get("onboardingCompletionCode") and waves and waves[0] not in have:
        have.append(f"{waves[0]} (old onboarding code)")
    if settings.get("finalCompletionCode") and waves and waves[-1] not in have:
        have.append(f"{waves[-1]} (old final code)")
    mode = "study site (web)" if settings.get("questionnaireMode") == WEB_MODE else "inside the app"
    return (f"questionnaires: {mode} | days: {settings.get('durationDays', 21)} | "
            f"active: {bool(experiment.get('isActive'))} | codes set for: {', '.join(have) if have else 'none'}")


def run(db, mode: str | None, codes: dict, apply: bool, waves: list, set_days: int | None = None) -> list:
    """Returns one line per experiment. Completion codes are never printed, only which ones are set."""
    lines = []
    for title, _description, _weights in CONDITIONS:
        experiment = db["experiments"].find_one({"title": title})
        if experiment is None:
            lines.append(f"{title}: NOT FOUND (run tools/setup_study.py first)")
            continue
        todo = changes(experiment, mode, codes, set_days=set_days)
        lines.append(f"{title}: {describe(experiment, waves)}")
        for field in sorted(todo):
            shown = "<code>" if ".completionCodes." in field else todo[field]
            lines.append(f"    {'set' if apply else 'would set'} {field} = {shown}")
        if apply and todo:
            db["experiments"].update_one({"_id": experiment["_id"]}, {"$set": todo})
    return lines


def main() -> None:
    from dotenv import load_dotenv
    from pymongo import MongoClient

    args = sys.argv[1:]
    if "--on" in args and "--off" in args:
        sys.exit("Use --on or --off, not both.")
    mode = "on" if "--on" in args else "off" if "--off" in args else None
    waves = wave_ids()
    try:
        codes = parse_codes([args[i + 1] for i, a in enumerate(args) if a == "--code" and i + 1 < len(args)], waves)
    except ValueError as error:
        sys.exit(str(error))
    apply = "--apply" in args
    set_days = None
    if "--days" in args:
        value = args[args.index("--days") + 1] if args.index("--days") + 1 < len(args) else ""
        if not value.isdigit() or not 1 <= int(value) <= 60:
            sys.exit("--days needs a number of days between 1 and 60, for example --days 21")
        set_days = int(value)

    load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
    db = MongoClient(os.environ["MONGODB_URL"])[os.environ["MONGODB_DB_NAME"]]
    print("APPLIED" if apply else "DRY RUN (nothing changed; add --apply to change)")
    for line in run(db, mode, codes, apply, waves, set_days):
        print(line)
    if mode == "on":
        print("\nstudy link for Prolific:  <web app>/study?PROLIFIC_PID={{%PROLIFIC_PID%}}"
              "&STUDY_ID={{%STUDY_ID%}}&SESSION_ID={{%SESSION_ID%}}")
        print("later questionnaires:     <web app>/study/checkin1 ... /study/checkin5, /study/end")


if __name__ == "__main__":
    main()
