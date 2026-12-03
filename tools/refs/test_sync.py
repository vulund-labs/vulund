"""Exercise cache behavior without depending on live hosting services."""
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from sync import REPOSITORY_ROOT, acquire_release, git, primary_checkout, synchronize


class SyncTest(unittest.TestCase):
    def setUp(self):
        scratch = REPOSITORY_ROOT / ".local/tests"
        scratch.mkdir(parents=True, exist_ok=True)
        directory = tempfile.TemporaryDirectory(prefix="source-library-", dir=scratch)
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.cache = self.root / "cache"
        self.gelso = self.root / "Gelso"
        self.gelso.mkdir()
        (self.gelso / "processor.py").write_text("historical_call()\n")
        upstream = self.root / "public"
        git("init", "--quiet", upstream)
        pins = []
        (upstream / "LICENSE").write_text("Test data\n")
        for version in ("old", "current"):
            (upstream / "README.md").write_text(version + "\n")
            git("-C", upstream, "add", ".")
            git("-C", upstream, "-c", "user.name=Vulund Test", "-c", "user.email=test@example.invalid",
                "commit", "--quiet", "-m", version)
            pins.append(git("-C", upstream, "rev-parse", "HEAD"))
        git("clone", "--bare", "--quiet", upstream.as_uri(), self.root / "public.git")
        origin = upstream.as_uri()
        self.entries = [
            {"id": version, "project": "public", "version": version, "origin": origin,
             "commit": commit, "purpose": "Test source", "docs": ["README.md"], "license_paths": ["LICENSE"]}
            for version, commit in zip(("old", "current"), pins)
        ]
        self.catalog = {
            "snapshot": self.entries,
            "consumer": [{"id": "gelso-step", "title": "Gelso STEP", "summary": "Synthetic case",
                          "snapshots": ["old"], "evidence": [
                              {"path": "processor.py", "line": 1, "label": "Call site"}]}],
        }

    def receipts(self):
        return json.loads((self.cache / "receipts.json").read_text())

    def test_offline_refs_survive_relocation(self):
        self.assertEqual(synchronize(self.catalog, self.cache, self.gelso), [])
        self.assertEqual(len(list((self.cache / "git").glob("*.git"))), 1)
        for entry in self.entries:
            self.assertEqual(git("-C", self.cache / "trees" / entry["id"], "rev-parse", "HEAD"),
                             entry["commit"])
        (self.root / "public.git").rename(self.root / "disconnected.git")
        self.cache.rename(self.root / "moved-cache")
        self.cache = self.root / "moved-cache"
        self.assertEqual(synchronize(self.catalog, self.cache, self.gelso, offline=True), [])
        self.assertIn("../../Gelso/processor.py",
                      (self.cache / "consumers/gelso-step.md").read_text())

    def test_missing_and_changed_gelso_remain_visible(self):
        self.assertEqual(synchronize(self.catalog, self.cache, self.gelso), [])
        (self.gelso / "processor.py").write_text("changed_call()\n")
        self.assertEqual(synchronize(self.catalog, self.cache, self.gelso, offline=True), [])
        self.assertIn("changed since first observation",
                      (self.cache / "consumers/gelso-step.md").read_text())
        self.assertEqual(synchronize(self.catalog, self.cache, None, offline=True), [])
        self.assertIn("unavailable", (self.cache / "consumers/gelso-step.md").read_text())
        self.assertEqual(self.receipts()["old"]["status"], "verified")

    def test_interrupted_fetch_preserves_previous_snapshot(self):
        self.assertEqual(synchronize(self.catalog, self.cache, None, selector="old"), [])

        def interrupt_fetch(*args, **kwargs):
            if "fetch" in args:
                raise subprocess.TimeoutExpired("git fetch", 1)
            return git(*args, **kwargs)

        with patch("sync.git", side_effect=interrupt_fetch):
            errors = synchronize(self.catalog, self.cache, None)
        self.assertEqual(len(errors), 1)
        self.assertIn("current", errors[0])
        self.assertEqual(self.receipts()["old"]["status"], "verified")
        self.assertFalse((self.cache / "trees/current").exists())
        self.assertEqual(synchronize(self.catalog, self.cache, None), [])
        with patch("sync.git", side_effect=interrupt_fetch):
            self.assertEqual(synchronize(self.catalog, self.cache, None), [])

    def test_corrupt_release_is_never_published(self):
        good = b"pinned release asset"
        entry = self.entries[0] | {
            "release_url": "https://example.invalid/release.txt",
            "release_sha256": hashlib.sha256(good).hexdigest(),
        }
        self.catalog["snapshot"][0] = entry
        with patch("sync.build_opener") as opener:
            opener.return_value.open.return_value = io.BytesIO(b"incorrect bytes")
            errors = synchronize(self.catalog, self.cache, None)
        self.assertIn("SHA-256", errors[0])
        self.assertFalse((self.cache / "releases/old/release.txt").exists())
        self.assertEqual(self.receipts()["current"]["status"], "verified")
        with patch("sync.build_opener") as opener:
            opener.return_value.open.return_value = io.BytesIO(good)
            self.assertEqual(synchronize(self.catalog, self.cache, None), [])
        with patch("sync.build_opener", side_effect=AssertionError("warm sync must not download")):
            self.assertEqual(acquire_release(entry, self.cache, None, False).read_bytes(), good)

    def test_external_docs_are_pinned_and_readable_offline(self):
        old = self.entries[0]
        old["external_docs"] = ["manual"]
        self.catalog["document"] = [
            old | {"id": "manual", "scope": ["README.md"], "edition": "Archived manual",
                   "relationship": "Version unverified"}
        ]
        self.assertEqual(synchronize(self.catalog, self.cache, None), [])
        self.assertTrue((self.cache / "docs/manual/README.md").is_file())
        self.assertEqual(synchronize(self.catalog, self.cache, None, offline=True), [])
        page = (self.cache / "projects/public.md").read_text()
        self.assertIn("Version unverified", page)
        self.assertIn("offline documentation", page)

    def test_linked_worktree_uses_primary_checkout_for_cache(self):
        primary = self.root / "public"
        linked = self.root / "linked-worktree"
        git("-C", primary, "worktree", "add", "--detach", "--quiet", linked, "HEAD")
        with patch("sync.REPOSITORY_ROOT", linked):
            self.assertEqual(primary_checkout(), primary.resolve())

    def test_modified_checkout_is_not_reported_as_verified(self):
        self.assertEqual(synchronize(self.catalog, self.cache, None), [])
        (self.cache / "trees/old/README.md").write_text("unexpected local changes")
        errors = synchronize(self.catalog, self.cache, None, offline=True)
        self.assertTrue(any("old: checkout has local modifications" in error for error in errors))
        self.assertEqual(self.receipts()["old"]["status"], "unavailable")
        self.assertEqual(self.receipts()["current"]["status"], "verified")

    def test_two_sync_processes_share_one_cache(self):
        script = (
            "from pathlib import Path; import json, sys; sys.path.insert(0, 'tools/refs'); "
            "from sync import synchronize; "
            "sys.exit(bool(synchronize(json.loads(sys.argv[1]), Path(sys.argv[2]), None)))"
        )
        command = [sys.executable, "-c", script, json.dumps(self.catalog), str(self.cache)]
        first = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        second = subprocess.run(command, capture_output=True, text=True, timeout=60)
        stdout, stderr = first.communicate(timeout=60)
        self.assertEqual(first.returncode, 0, stdout + stderr)
        self.assertEqual(second.returncode, 0, second.stdout + second.stderr)
        self.assertEqual(len(list((self.cache / "git").glob("*.git"))), 1)
        self.assertTrue(all(item["status"] == "verified" for item in self.receipts().values()))


if __name__ == "__main__":
    unittest.main()
