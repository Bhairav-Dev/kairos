"""Kairos: engine folders are the owner's (2027-01-01).

A model install or a model start must never fetch a newer engine when one is installed, and nothing may ever delete an engine folder.
Only the explicit Update changes engines. These tests need no feed, network or engine build."""
import os
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from strata_control import engine_component as ec  # noqa: E402
from strata_control import shape_engine  # noqa: E402
from strata_control import updater  # noqa: E402


class NothingIsEverDeleted(unittest.TestCase):
    def test_prune_removes_no_folder_even_with_many_versions(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            names = ["0.1.77-x", "0.1.83-x", "0.1.83.1-x", "0.1.83.2-x", "0.1.101-x"]
            items = []
            for n in names:
                (root / n).mkdir()
                (root / n / "strata.exe").write_bytes(b"x")
                items.append(SimpleNamespace(root=root / n, version=n.split("-")[0]))
            with mock.patch.object(ec, "scan", return_value=(items, [])):
                removed = shape_engine._prune(root, "q4_lite", "0.1.101-x")
            self.assertEqual(removed, [])
            self.assertEqual(sorted(p.name for p in root.iterdir()), sorted(names))


class InstallsAndStartsDoNotUpdate(unittest.TestCase):
    def ensure(self):
        return shape_engine.ensure("q4_lite", "https://feed.invalid/strata-feed.json", components=Path(tempfile.gettempdir()), hardware={}, emit=lambda m: None)

    def test_an_installed_engine_is_used_and_the_feed_is_never_read(self):
        found = SimpleNamespace(exe=Path("C:/engines/0.1.83.2/strata.exe"))
        with mock.patch.dict(os.environ, {}, clear=False), mock.patch.object(shape_engine, "newest_version", return_value="0.1.83.2"), \
                mock.patch.object(shape_engine, "find", return_value=found), \
                mock.patch.object(updater, "open_feed", side_effect=AssertionError("the feed must not be read")), \
                mock.patch.object(shape_engine, "update_one", side_effect=AssertionError("no update may run")):
            os.environ.pop(shape_engine.AUTO_UPDATE_ENV, None)
            self.assertEqual(self.ensure(), found.exe)

    def test_the_switch_puts_strata_behaviour_back(self):
        found = SimpleNamespace(exe=Path("C:/engines/0.1.83.2/strata.exe"))
        opened = []

        def feed(ctx, state):
            opened.append(True)
            raise shape_engine.__dict__.get("feedmod", __import__("strata_control.feed", fromlist=["FeedError"])).FeedError("offline in this test")

        with mock.patch.dict(os.environ, {shape_engine.AUTO_UPDATE_ENV: "1"}), mock.patch.object(shape_engine, "newest_version", return_value="0.1.83.2"), \
                mock.patch.object(shape_engine, "find", return_value=found), mock.patch.object(updater, "open_feed", side_effect=feed):
            self.assertEqual(self.ensure(), found.exe)          # offline: the installed engine keeps running
        self.assertEqual(opened, [True], "with the switch on, the feed is read as Strata does")

    def test_with_no_engine_installed_one_is_still_fetched(self):
        opened = []

        def feed(ctx, state):
            opened.append(True)
            raise __import__("strata_control.feed", fromlist=["FeedError"]).FeedError("offline in this test")

        with mock.patch.object(shape_engine, "newest_version", return_value=None), mock.patch.object(updater, "open_feed", side_effect=feed):
            os.environ.pop(shape_engine.AUTO_UPDATE_ENV, None)
            self.assertIsNone(self.ensure())
        self.assertEqual(opened, [True], "a PC with no engine still gets one")

    def test_a_damaged_installed_engine_falls_back_to_fetching_one(self):
        opened = []

        def feed(ctx, state):
            opened.append(True)
            raise __import__("strata_control.feed", fromlist=["FeedError"]).FeedError("offline in this test")

        with mock.patch.object(shape_engine, "newest_version", return_value="0.1.83.2"), \
                mock.patch.object(shape_engine, "find", side_effect=ec.EngineIntegrityError("a file is wrong")), \
                mock.patch.object(updater, "open_feed", side_effect=feed):
            os.environ.pop(shape_engine.AUTO_UPDATE_ENV, None)
            self.ensure()
        self.assertEqual(opened, [True])


if __name__ == "__main__":
    unittest.main()
