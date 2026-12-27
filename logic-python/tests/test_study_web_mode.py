"""Switching the study's experiments to questionnaires on the study site (tools/study_web_mode.py)."""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

from tools import study_web_mode as wm
from tools.setup_study import CONDITIONS


class FakeExperiments:
    def __init__(self, docs):
        self.docs = docs
        self.updates = []

    def find_one(self, flt):
        return next((d for d in self.docs if all(d.get(k) == v for k, v in flt.items())), None)

    def update_one(self, flt, update):
        self.updates.append((flt, update))
        doc = self.find_one(flt)
        for path, value in update["$set"].items():
            target = doc
            keys = path.split(".")
            for key in keys[:-1]:
                target = target.setdefault(key, {})
            target[keys[-1]] = value


def study_db():
    docs = [{"_id": i, "title": title, "isActive": True,
             "studySettings": {"durationDays": 14, "endSurveyForm": "f", "onboardingCompletionCode": ""},
             "experimentFeatures": {"keep": "me"}}
            for i, (title, _d, _w) in enumerate(CONDITIONS)]
    docs.append({"_id": 99, "title": "Some other experiment", "studySettings": {"durationDays": 14}})
    return {"experiments": FakeExperiments(docs)}


class WebModeTests(unittest.TestCase):
    def setUp(self):
        self.waves = wm.wave_ids()

    def test_the_schedule_file_is_the_one_the_site_uses(self):
        self.assertEqual(self.waves[0], "baseline")
        self.assertEqual(self.waves[-1], "end")
        self.assertEqual(len(self.waves), 7)  # baseline, five check-ins, end

    def test_codes_must_name_a_questionnaire_of_the_study(self):
        self.assertEqual(wm.parse_codes(["baseline=ABC123", " end = XYZ "], self.waves),
                         {"baseline": "ABC123", "end": "XYZ"})
        for bad in (["week9=ABC"], ["baseline"], ["baseline="], ["=ABC"]):
            with self.assertRaises(ValueError):
                wm.parse_codes(bad, self.waves)

    def test_on_sets_web_mode_and_three_weeks_and_nothing_else(self):
        exp = {"studySettings": {"durationDays": 14, "endSurveyForm": "f"}}
        self.assertEqual(wm.changes(exp, "on", {}),
                         {"studySettings.questionnaireMode": "web", "studySettings.durationDays": 21})
        done = {"studySettings": {"durationDays": 21, "questionnaireMode": "web"}}
        self.assertEqual(wm.changes(done, "on", {}), {})
        self.assertEqual(wm.changes(done, "off", {}), {"studySettings.questionnaireMode": "app"})
        self.assertEqual(wm.changes(exp, "off", {}), {})
        self.assertEqual(wm.changes(exp, None, {}), {})

    def test_days_alone_set_the_study_length_and_leave_the_mode(self):
        exp = {"studySettings": {"durationDays": 14, "endSurveyForm": "f"}}
        self.assertEqual(wm.changes(exp, None, {}, set_days=21), {"studySettings.durationDays": 21})
        self.assertEqual(wm.changes({"studySettings": {"durationDays": 21}}, None, {}, set_days=21), {})
        db = study_db()
        wm.run(db, None, {}, apply=True, waves=self.waves, set_days=21)
        for doc in db["experiments"].docs[:3]:
            self.assertEqual(doc["studySettings"]["durationDays"], 21)
            self.assertNotIn("questionnaireMode", doc["studySettings"])
        self.assertEqual(db["experiments"].docs[3]["studySettings"], {"durationDays": 14})

    def test_codes_are_set_per_questionnaire(self):
        exp = {"studySettings": {"completionCodes": {"baseline": "OLD", "end": "SAME"}}}
        self.assertEqual(wm.changes(exp, None, {"baseline": "NEW", "end": "SAME", "checkin1": "C1"}),
                         {"studySettings.completionCodes.baseline": "NEW",
                          "studySettings.completionCodes.checkin1": "C1"})

    def test_a_dry_run_changes_nothing_and_never_prints_a_code(self):
        db = study_db()
        lines = wm.run(db, "on", {"baseline": "SECRET-CODE"}, apply=False, waves=self.waves)
        self.assertEqual(db["experiments"].updates, [])
        text = "\n".join(lines)
        self.assertNotIn("SECRET-CODE", text)
        self.assertIn("would set studySettings.questionnaireMode = web", text)
        self.assertIn("would set studySettings.completionCodes.baseline = <code>", text)

    def test_apply_changes_the_three_study_experiments_only_and_identically(self):
        db = study_db()
        wm.run(db, "on", {"baseline": "B1", "end": "E1"}, apply=True, waves=self.waves)
        docs = db["experiments"].docs
        study, other = docs[:3], docs[3]
        for doc in study:
            self.assertEqual(doc["studySettings"]["questionnaireMode"], "web")
            self.assertEqual(doc["studySettings"]["durationDays"], 21)
            self.assertEqual(doc["studySettings"]["completionCodes"], {"baseline": "B1", "end": "E1"})
            self.assertEqual(doc["studySettings"]["endSurveyForm"], "f")       # untouched
            self.assertEqual(doc["experimentFeatures"], {"keep": "me"})        # untouched
        self.assertEqual(other["studySettings"], {"durationDays": 14})
        # a second run has nothing left to do
        before = len(db["experiments"].updates)
        wm.run(db, "on", {"baseline": "B1", "end": "E1"}, apply=True, waves=self.waves)
        self.assertEqual(len(db["experiments"].updates), before)

    def test_a_missing_experiment_is_reported(self):
        lines = wm.run({"experiments": FakeExperiments([])}, "on", {}, apply=True, waves=self.waves)
        self.assertEqual(len(lines), 3)
        self.assertTrue(all("NOT FOUND" in line for line in lines))


if __name__ == "__main__":
    unittest.main()
