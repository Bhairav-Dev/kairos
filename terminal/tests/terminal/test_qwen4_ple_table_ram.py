"""Kairos, 2026-12-18: on a PC that cannot hold the word (PLE) table and the experts in RAM together, the engine is told not to
lock the table in RAM (serve/qwen4_kind.with_ple_table_env)."""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from serve import qwen4_kind as K  # noqa: E402
from tests.terminal.test_qwen4_windows_memory_guard import gguf_cfg  # noqa: E402

NAME = "STRATA_PLE_AUTO_RAM"
ARGS = ["--native", "model.gguf", "--ple-gguf", "table.gguf"]
SIZES = {"model.gguf": 12.0, "table.gguf": 20.3}        # GiB, as measured


class WordTableInRam(unittest.TestCase):
    def start(self, ram, given=None, args=None, **kw):
        kw = {"windows": True, "discrete": True, **kw}
        with mock.patch.object(K, "_file_gib", side_effect=lambda p: SIZES.get(str(p))):
            return K.with_ple_table_env(gguf_cfg(), ARGS if args is None else args, dict(given or {}), ram_gib=ram, announce=False, **kw)

    def test_a_64_gb_pc_leaves_the_table_on_the_drive(self):
        self.assertEqual(self.start(63.4).get(NAME), "0")
        self.assertEqual(self.start(31.8).get(NAME), "0")

    def test_a_pc_with_room_for_both_lets_the_engine_decide(self):
        self.assertNotIn(NAME, self.start(95.7))
        self.assertNotIn(NAME, self.start(127.8))

    def test_the_persons_own_choice_stays(self):
        self.assertEqual(self.start(63.4, given={NAME: "1"})[NAME], "1")
        self.assertNotIn(NAME, self.start(63.4, args=ARGS + ["--ple-io", "ram"]))

    def test_nothing_off_windows_or_without_the_files(self):
        self.assertNotIn(NAME, self.start(63.4, windows=False))
        self.assertNotIn(NAME, self.start(63.4, args=["--native", "gone.gguf", "--ple-gguf", "gone2.gguf"]))
        self.assertNotIn(NAME, self.start(63.4, args=[]))


if __name__ == "__main__":
    unittest.main()
