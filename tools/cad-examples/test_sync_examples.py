"""Acquisition regression tests with disposable inputs and no external requests."""
from collections import Counter
from contextlib import redirect_stderr, redirect_stdout
import hashlib
from io import StringIO
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

import sync_examples as library


def pin(data):
    return {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


class SyncTests(unittest.TestCase):
    def setUp(self):
        scratch = library.ROOT / ".local/tests"
        scratch.mkdir(parents=True, exist_ok=True)
        folder = tempfile.TemporaryDirectory(dir=scratch)
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.cache = self.root / "cache"
        self.name = "files/demo/part.step"
        self.metadata = "files/demo/part.json"
        self.payloads = {self.name: b"locked part", self.metadata: b"locked companion"}
        self.catalog = {
            "schema": 1,
            "sources": {"demo": {"origin": "test", "notice": "fixture", "notice_url": ""}},
            "archives": {},
            "assets": {name: {"source": "demo", "url": f"https://cad.invalid/{name}", **pin(data)}
                       for name, data in self.payloads.items()},
            "examples": [{"id": "demo:part.step", "path": self.name, "source": "demo", "format": "step",
                          "group": "part", "tags": ["milling"], "evidence": [], "smoke": True,
                          "companions": [self.metadata]}],
        }
        patchers = (patch.object(library, "EXPECTED", {"step": 1}), patch.object(library, "SMOKE", {"step": 1}))
        for replacement in patchers:
            replacement.start()
            self.addCleanup(replacement.stop)

    def sync(self, **options):
        with redirect_stdout(StringIO()), redirect_stderr(StringIO()):
            return library.synchronize(self.catalog, self.cache, **options)

    def mock_download(self, url, target, spec):
        data = self.payloads[url.removeprefix("https://cad.invalid/")]
        from io import BytesIO
        library.install_stream(BytesIO(data), target, spec)

    def test_corruption_offline_retry_and_missing_companion(self):
        with patch.object(library, "download", side_effect=self.mock_download) as download:
            self.assertEqual(self.sync(), Counter(download=2))
            download.reset_mock()
            payload = self.cache / self.name
            companion = self.cache / self.metadata
            old_index = (self.cache / "index.jsonl").read_bytes()
            payload.write_bytes(b"broken")
            companion.unlink()
            with self.assertRaisesRegex(library.LibraryError, "2 asset"):
                self.sync(offline=True)
            download.assert_not_called()
            self.assertEqual((self.cache / "index.jsonl").read_bytes(), old_index)
            receipts = list(map(json.loads, (self.cache / "receipts.jsonl").read_text().splitlines()))
            self.assertIn("demo:part.step", [r["id"] for r in receipts if r["result"] == "failed"])
            self.assertEqual(self.sync(), Counter(download=2))
            companion.unlink()
            download.reset_mock()
            self.assertEqual(self.sync(), Counter(download=1, reuse=1))
            self.assertEqual(download.call_args.args[1], companion)
            download.reset_mock()
            self.assertEqual(self.sync(offline=True), Counter(reuse=2))
            download.assert_not_called()

    def test_seed_and_private_inventory_are_separate(self):
        seed = self.root / "archive"
        for name, data in self.payloads.items():
            target = seed / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        with patch.object(library, "download", side_effect=AssertionError("unexpected network")):
            self.assertEqual(self.sync(seed=seed, offline=True), Counter(seed=2))
            before = {name: (self.cache / name).read_bytes() for name in ("INDEX.md", "index.jsonl")}
            gelso = self.root / "private"
            gelso.mkdir()
            private = gelso / "part.step"
            private.write_bytes(b"private part with colliding name")
            self.sync(offline=True, gelso=gelso)
        for name, content in before.items():
            self.assertEqual((self.cache / name).read_bytes(), content)
            self.assertNotIn(str(private).encode(), content)
        self.assertEqual(private.read_bytes(), b"private part with colliding name")
        self.assertEqual((seed / self.name).read_bytes(), self.payloads[self.name])
        self.assertIn(str(private), (self.cache / "private-gelso.jsonl").read_text())

    def test_rejects_unsafe_archive_member(self):
        archive = self.root / "fixture.zip"
        with ZipFile(archive, "w") as zipped:
            zipped.writestr("../escape.step", b"example")
        target = self.cache / "escape.step"
        with self.assertRaisesRegex(library.LibraryError, "unsafe relative path"):
            library.archive_member(archive, "../escape.step", target, pin(b"example"))
        self.assertFalse(target.exists())
        self.assertFalse((self.root / "escape.step").exists())


if __name__ == "__main__":
    unittest.main()
