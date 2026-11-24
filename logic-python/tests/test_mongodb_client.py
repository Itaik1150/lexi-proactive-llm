"""
The shared database connection must survive jobs that run at the same moment.

Seen on the live server, 18-24 Nov 2026: the four daily planners start together at 00:01 in different
threads. Each opened the shared client and closed it when done, so the first to finish closed the
client the others were still using ("Cannot use MongoClient after close"); those planners found no
participants and that day's notifications were never planned.
"""
import os
import sys
import threading
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

from utils import mongodb_client as module


class FakeCollection:
    def __init__(self, client):
        self.client = client

    def find_one(self):
        if self.client.closed:
            raise RuntimeError("Cannot use MongoClient after close")
        return {"ok": True}


class FakeClient:
    """Behaves like pymongo's client in the one way that matters here: unusable after close()."""
    created = 0

    def __init__(self, *_args, **_kwargs):
        FakeClient.created += 1
        self.closed = False

    def __getitem__(self, _name):
        return {"users": FakeCollection(self)}

    def close(self):
        self.closed = True


class SharedConnection(unittest.TestCase):
    def setUp(self):
        FakeClient.created = 0
        patcher = patch.object(module, "MongoClient", FakeClient)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.client = module.MongoDBClient()
        self.client.mongo_url, self.client.db_name = "mongodb://example", "db"

    def test_one_client_for_the_whole_process(self):
        self.assertTrue(self.client.connect())
        first = self.client.client
        self.assertTrue(self.client.connect())
        self.assertIs(self.client.client, first)
        self.assertEqual(FakeClient.created, 1)

    def test_disconnect_does_not_close_what_others_may_be_using(self):
        self.client.connect()
        shared = self.client.client
        self.client.disconnect()
        self.assertFalse(shared.closed)
        self.assertEqual(self.client.db["users"].find_one(), {"ok": True})

    def test_jobs_running_at_the_same_moment_do_not_break_each_other(self):
        errors = []
        start = threading.Barrier(8)

        def job():
            start.wait()
            for _ in range(300):
                try:
                    self.client.connect()
                    self.client.db["users"].find_one()
                except Exception as error:  # the old behaviour: "Cannot use MongoClient after close"
                    errors.append(error)
                finally:
                    self.client.disconnect()

        threads = [threading.Thread(target=job) for _ in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(errors, [])
        self.assertEqual(FakeClient.created, 1)

    def test_close_really_closes_and_the_next_connect_reopens(self):
        self.client.connect()
        first = self.client.client
        self.client.close()
        self.assertTrue(first.closed)
        self.assertTrue(self.client.connect())
        self.assertIsNot(self.client.client, first)
        self.assertFalse(self.client.client.closed)

    def test_a_failed_connection_is_reported_and_retried_next_time(self):
        with patch.object(module, "MongoClient", side_effect=RuntimeError("no network")):
            self.assertFalse(self.client.connect())
        self.assertIsNone(self.client.client)
        self.assertTrue(self.client.connect())


if __name__ == "__main__":
    unittest.main()
