"""Isolated additive experience tests: no account credentials or model calls."""
from pathlib import Path
import sys
import tempfile
import unittest
from datetime import datetime
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from integrations.deeptutor.yijing_store import ExperienceStore, union_intervals, classify


class ExperienceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.store = ExperienceStore(Path(self.temp.name) / "experience.sqlite3")

    def tearDown(self):
        self.temp.cleanup()

    def interval(self, key="one", start=1000, end=1030, device="a"):
        return dict(source_key=key, activity_id="activity", device_id=device, session_id="", course_id="course",
                    kind="reading", document_id="", knowledge_ids=[], started_at=start, ended_at=end)

    def test_union_multi_tab_device(self):
        self.assertEqual(union_intervals([(1,30),(10,40),(40,50),(60,70)]), [(1,50),(60,70)])
        self.store.heartbeat(self.interval(), now=1030)
        self.store.heartbeat(self.interval("two", 1010, 1040, "b"), now=1040)
        self.assertEqual(self.store.activity("course", 7, "UTC", now=1040)["seconds"], 40)

    def test_idempotent_conflict_and_bounds(self):
        value = self.interval()
        self.assertFalse(self.store.heartbeat(value, now=1030)["duplicate"])
        self.assertTrue(self.store.heartbeat(value, now=1030)["duplicate"])
        with self.assertRaisesRegex(ValueError, "conflict"):
            self.store.heartbeat({**value, "ended_at":1031}, now=1031)
        for bad in [self.interval(end=1090), self.interval(start=900)]:
            with self.assertRaisesRegex(ValueError, "invalid_interval"):
                self.store.heartbeat(bad, now=1100)

    def test_timezone_midnight(self):
        midnight = datetime(2026,11,26,tzinfo=ZoneInfo("Asia/Shanghai")).timestamp()
        self.store.heartbeat(self.interval(start=midnight-15, end=midnight+15), now=midnight+15)
        activity = self.store.activity("course", 7, "Asia/Shanghai", now=midnight+20)
        self.assertEqual([r["seconds"] for r in activity["days"][-2:]], [15,15])

    def test_new_user_empty_and_isolation(self):
        self.assertFalse(self.store.activity("course")["has_data"])
        self.store.heartbeat(self.interval(), now=1030)
        other = ExperienceStore(Path(self.temp.name) / "other.sqlite3")
        self.assertFalse(other.activity("course", now=1030)["has_data"])
        self.assertFalse(self.store.activity("other-course", now=1030)["has_data"])

    def test_preferences_revision_and_preservation(self):
        saved = self.store.save_profile({"nickname":"同学", "preferences":{"answer_length":0.0}}, 0)
        self.assertEqual(saved["revision"], 1)
        self.assertEqual(self.store.save_profile({"bio":"学习", "preferences":{"learning_pace":1.0}},1)["preferences"], {"answer_length":0.0,"learning_pace":1.0})
        with self.assertRaisesRegex(ValueError, "conflict"):
            self.store.save_profile({"nickname":"过期"}, 0)

    def test_manual_many_to_many_not_overwritten(self):
        message={"id":10,"content":"自变量和因变量"}
        self.store.save_links("s",message,"course",["a","b"],"v",manual=True)
        self.store.save_links("s",message,"course",["a"],"v2")
        with self.store.connect() as db:
            row=db.execute("SELECT * FROM question_links").fetchone()
        self.assertEqual(row["knowledge_ids"], '["a", "b"]')
        self.assertTrue(row["manual"])
        self.store.retire("s")
        with self.store.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM question_links").fetchone()[0],0)

    def test_ambiguous_alias_and_unclassified(self):
        points=[{"id":"a","name":"自变量","aliases":["变量"]},{"id":"b","name":"因变量","aliases":["变量"]}]
        self.assertEqual(classify("变量是什么", points), [])
        self.assertEqual(classify("自变量和因变量有什么区别", points), ["a","b"])
        self.assertEqual(classify("你好", points), [])


if __name__ == "__main__":
    unittest.main()
