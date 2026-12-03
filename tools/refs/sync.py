"""Synchronize Vulund's pinned source and documentation library."""
import argparse
from contextlib import contextmanager
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import tomllib
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, build_opener

from pages import write_catalog

CATALOG = Path(__file__).with_name("catalog.toml")
REPOSITORY_ROOT = CATALOG.parents[2]
IDENTIFIER = re.compile(r"[a-z0-9][a-z0-9-]*")
COMMIT = re.compile(r"[0-9a-f]{40}")
DIGEST = re.compile(r"[0-9a-f]{64}")
REPOSITORY = re.compile(r"https://(?:github\.com|gitlab\.com)/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+")
GIT_TIMEOUT = 360
ARTIFACT_LIMIT = 512 * 1024 * 1024


class LibraryError(Exception):
    """An item could not be safely acquired or verified."""


def git(*args, timeout=GIT_TIMEOUT):
    env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
    env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1", GIT_TERMINAL_PROMPT="0",
               GIT_LFS_SKIP_SMUDGE="1", GIT_NO_REPLACE_OBJECTS="1", GIT_PROTOCOL_FROM_USER="0")
    command = ["git", "-c", f"core.hooksPath={os.devnull}", "-c", "credential.helper=",
               "-c", "protocol.https.allow=always", "-c", "protocol.file.allow=always",
               "-c", "core.fsmonitor=false", "-c", "fetch.fsckObjects=true",
               "-c", "submodule.recurse=false", "-c", "fetch.recurseSubmodules=false", *map(str, args)]
    with subprocess.Popen(command, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          text=True, start_new_session=True) as process:
        try:
            stdout, stderr = process.communicate(timeout=timeout)
        except (subprocess.TimeoutExpired, KeyboardInterrupt):
            # Stop upload-pack and index-pack too, before releasing the cache lock.
            try:
                os.killpg(process.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                process.communicate(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.communicate()
            raise
        if process.returncode:
            detail = stderr.strip().splitlines()
            raise LibraryError(detail[-1] if detail else f"git exited with status {process.returncode}")
        return stdout.strip()


def primary_checkout():
    git_dir = Path(git("-C", REPOSITORY_ROOT, "rev-parse", "--path-format=absolute", "--git-common-dir"))
    return git_dir.parent if git_dir.name == ".git" else REPOSITORY_ROOT


def relative_path(root, name):
    candidate = root / name
    if not candidate.resolve().is_relative_to(root.resolve()) or Path(name).is_absolute():
        raise ValueError(f"path is outside its source tree: {name}")
    return candidate


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def atomic_text(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=path.parent, encoding="utf-8", delete=False) as staged:
        pending = Path(staged.name)
        staged.write(content)
    pending.replace(path)


@contextmanager
def cache_lock(cache):
    cache.mkdir(parents=True, exist_ok=True)
    with (cache / "sync.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def load_catalog(path=CATALOG):
    with path.open("rb") as stream:
        catalog = tomllib.load(stream)
    if catalog.get("schema") != 1:
        raise LibraryError("unsupported catalog schema")

    ids = set()
    origins = {}
    for entry in catalog["snapshot"] + catalog.get("document", []):
        key = entry.get("project", entry["id"])
        if not IDENTIFIER.fullmatch(entry["id"]) or not IDENTIFIER.fullmatch(key) or entry["id"] in ids:
            raise LibraryError(f"invalid or duplicate item: {entry['id']}")
        ids.add(entry["id"])
        if not REPOSITORY.fullmatch(entry["origin"]) or not COMMIT.fullmatch(entry["commit"]):
            raise LibraryError(f"invalid Git pin: {entry['id']}")
        if origins.setdefault(key, entry["origin"]) != entry["origin"]:
            raise LibraryError(f"project has multiple Git origins: {key}")
        if "release_url" in entry and (
            urlsplit(entry["release_url"]).scheme != "https" or not DIGEST.fullmatch(entry["release_sha256"])
        ):
            raise LibraryError(f"invalid release pin: {entry['id']}")
    return catalog


def choose_snapshots(catalog, selector):
    entries = catalog["snapshot"]
    if selector is None:
        return entries
    contexts = {item["id"]: item["snapshots"] for item in catalog.get("consumer", []) + catalog.get("topic", [])}
    chosen = [entry for entry in entries if (
        selector in {entry["id"], entry["project"]} or entry["id"] in contexts.get(selector, [])
    )]
    if not chosen and selector not in contexts:
        raise LibraryError(f"unknown project, revision, consumer, or topic: {selector}")
    dependencies = {entry.get("submodule_snapshot") for entry in chosen}
    return chosen + [entry for entry in entries if entry["id"] in dependencies and entry not in chosen]


def seed_paths(archive, entry):
    if not archive or not entry.get("seed"):
        return None
    base = archive / "references" / "sources" / entry["seed"] / entry["version"]
    receipt_path = base / "receipt.json"
    if not receipt_path.is_file():
        return None
    try:
        receipt = json.loads(receipt_path.read_text(encoding="utf-8"))
        if (receipt.get("commit"), receipt.get("repository"), receipt.get("version")) != (
            entry["commit"], entry["origin"], entry["version"]
        ):
            raise ValueError("receipt does not match the catalog pin")
    except (OSError, ValueError) as error:
        print(f"{entry['id']}: ignoring archive seed ({error})", file=sys.stderr)
        return None
    return base


class HttpsRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if urlsplit(newurl).scheme != "https":
            raise LibraryError("asset redirected outside HTTPS")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def acquire_release(entry, cache, archive, offline):
    target = cache / "releases" / entry["id"] / Path(urlsplit(entry["release_url"]).path).name
    expected = entry["release_sha256"]
    if target.is_file() and sha256(target) == expected:
        return target
    if offline:
        raise LibraryError("verified release asset is unavailable offline")

    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".download-", dir=target.parent) as temporary:
        staged = Path(temporary) / target.name
        seed = seed_paths(archive, entry)
        archive_asset = seed / "source.tar.gz" if seed else None
        if archive_asset and archive_asset.is_file() and sha256(archive_asset) == expected:
            shutil.copyfile(archive_asset, staged)
        else:
            print(f"Downloading release asset for {entry['id']}", flush=True)
            with build_opener(HttpsRedirect).open(entry["release_url"], timeout=45) as response:
                with staged.open("wb") as output:
                    total = 0
                    while chunk := response.read(1024 * 1024):
                        total += len(chunk)
                        if total > ARTIFACT_LIMIT:
                            raise LibraryError("release exceeds the script's download limit")
                        output.write(chunk)
        if sha256(staged) != expected:
            raise LibraryError("release asset SHA-256 differs from the catalog")
        staged.replace(target)
    return target


class GitCache:
    def __init__(self, cache, archive=None, offline=False):
        self.root = cache
        self.archive = archive
        self.offline = offline

    def repository(self, entry):
        return self.root / "git" / f"{entry.get('project', entry['id'])}.git"

    def checkout(self, entry):
        return self.root / ("docs" if "scope" in entry else "trees") / entry["id"]

    def inspect(self, entry):
        """Return a usable checkout after checking its Git identity and contents."""
        tree = self.checkout(entry)
        repo = self.repository(entry)
        if not (repo / "HEAD").is_file() or not tree.is_dir():
            raise LibraryError("local checkout unavailable")
        try:
            common = git("-C", tree, "rev-parse", "--path-format=absolute", "--git-common-dir")
        except LibraryError:
            git("--git-dir", repo, "worktree", "repair", tree)
            common = git("-C", tree, "rev-parse", "--path-format=absolute", "--git-common-dir")
        if Path(common).resolve() != repo.resolve():
            raise LibraryError("checkout belongs to a different repository")
        self.verify_origin(repo, entry)
        ref = f"refs/catalog/{entry['id']}"
        commit = entry["commit"]
        if git("--git-dir", repo, "rev-parse", "--verify", ref) != commit:
            raise LibraryError("local catalog ref does not match the expected commit")
        if git("-C", tree, "rev-parse", "HEAD") != commit:
            raise LibraryError("checkout is at a different commit")
        if git("-C", tree, "status", "--porcelain", "--untracked-files=no"):
            raise LibraryError("checkout has local modifications")
        return tree

    def verify_origin(self, repo, entry):
        origin = git("--git-dir", repo, "config", "--local", "--get", "remote.origin.url")
        if origin != entry["origin"] + ".git":
            raise LibraryError("cache repository origin differs from the catalog")

    def fetch_pin(self, entry, repo):
        commit = entry["commit"]
        try:
            git("--git-dir", repo, "cat-file", "-e", f"{commit}^{{commit}}")
        except LibraryError:
            if self.offline:
                raise LibraryError("pinned Git commit is unavailable offline") from None
            seed = seed_paths(self.archive, entry)
            source = seed / "source" if seed else None
            if source and (source / ".git").is_dir():
                try:
                    if git("-C", source, "rev-parse", "HEAD") != commit:
                        raise LibraryError("archived Git checkout is at a different commit")
                    git("--git-dir", repo, "fetch", "--update-shallow", "--no-tags", source.as_uri(), commit)
                except LibraryError as error:
                    print(f"{entry['id']}: archive seed unavailable ({error}). Fetching upstream.", file=sys.stderr)
                    source = None
            else:
                source = None
            if source is None:
                print(f"Fetching {entry['id']} at {commit[:12]}", flush=True)
                git("--git-dir", repo, "fetch", "--depth=1", "--no-tags", "origin", commit)
            fetched = git("--git-dir", repo, "rev-parse", "FETCH_HEAD^{commit}")
            if fetched != commit:
                raise LibraryError("fetched Git commit differs from the catalog")
        git("--git-dir", repo, "update-ref", f"refs/catalog/{entry['id']}", commit)

    def acquire(self, entry):
        repo = self.repository(entry)
        tree = self.checkout(entry)
        if tree.exists():
            return self.inspect(entry)
        if not repo.is_dir():
            if self.offline:
                raise LibraryError("local Git repository is unavailable offline")
            repo.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(prefix=".git-", dir=repo.parent) as temporary:
                staging = Path(temporary) / "repository"
                git("init", "--bare", "--quiet", staging)
                git("--git-dir", staging, "remote", "add", "origin", entry["origin"] + ".git")
                staging.replace(repo)
        self.verify_origin(repo, entry)
        self.fetch_pin(entry, repo)
        tree.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix=".checkout-", dir=tree.parent) as temporary:
            stage = Path(temporary) / "tree"
            if "scope" in entry:
                git("--git-dir", repo, "worktree", "add", "--detach", "--no-checkout", "--quiet", stage, entry["commit"])
                paths = [*entry["license_paths"], *entry["scope"]]
                git("-C", stage, "sparse-checkout", "set", "--no-cone", "--", *[f"/{path}" for path in paths])
                git("-C", stage, "reset", "--hard", entry["commit"])
            else:
                git("--git-dir", repo, "worktree", "add", "--detach", "--quiet", stage, entry["commit"])
            try:
                git("--git-dir", repo, "worktree", "move", stage, tree)
            except LibraryError:
                git("--git-dir", repo, "worktree", "remove", "--force", stage)
                raise
        return self.inspect(entry)

    def verify_material(self, entry, tree, snapshots):
        paths = entry.get("license_paths", [])
        if not paths or any(not relative_path(tree, path).is_file() for path in paths):
            raise LibraryError("expected license evidence is missing")
        if submodule := entry.get("submodule_snapshot"):
            expected = snapshots[submodule]["commit"]
            path = entry["submodule_path"]
            actual = git("-C", tree, "ls-tree", "HEAD", "--", path)
            if actual != f"160000 commit {expected}\t{path}":
                raise LibraryError("submodule entry differs from the pinned dependency")


ACQUISITION_ERRORS = (LibraryError, OSError, ValueError, subprocess.TimeoutExpired)


def synchronize(catalog, cache, gelso, archive=None, selector=None, offline=False):
    snapshots = {entry["id"]: entry for entry in catalog["snapshot"]}
    chosen = choose_snapshots(catalog, selector)
    documents = {entry["id"]: entry for entry in catalog.get("document", [])}
    selected = {entry["id"] for entry in chosen}
    for entry in chosen:
        selected.update(entry.get("external_docs", []))
    results = {}
    errors = []
    library = GitCache(cache, archive, offline)
    with cache_lock(cache):
        for key, entry in (snapshots | documents).items():
            try:
                tree = library.acquire(entry) if key in selected else library.inspect(entry)
                library.verify_material(entry, tree, snapshots)
                results[key] = {"path": tree.relative_to(cache).as_posix(), "commit": entry["commit"],
                                "origin": entry["origin"], "status": "verified"}
                missing = [p for p in entry.get("docs", entry.get("scope", []))
                           if not relative_path(tree, p).exists()]
                if missing:
                    results[key]["docs_missing"] = missing
                    if key in selected:
                        errors.append(f"{key}: missing declared documentation paths: {', '.join(missing)}")
                if "release_url" in entry:
                    try:
                        release = acquire_release(entry, cache, archive, offline or key not in selected)
                        results[key]["release"] = release.relative_to(cache).as_posix()
                        results[key]["release_sha256"] = entry["release_sha256"]
                    except ACQUISITION_ERRORS as error:
                        results[key]["release_error"] = str(error)
                        if key in selected:
                            errors.append(f"{key} release: {error}")
            except ACQUISITION_ERRORS as error:
                results[key] = {"commit": entry["commit"], "origin": entry["origin"],
                                "status": "unavailable", "reason": str(error)}
                if key in selected:
                    errors.append(f"{key}: {error}")
            if key in selected and results[key]["status"] == "verified":
                print(f"Verified {key} at {entry['commit'][:12]}", flush=True)
        atomic_text(cache / "receipts.json", json.dumps(results, indent=2) + "\n")
        write_catalog(catalog, cache, gelso, results, atomic_text, relative_path, sha256)
    return errors


def absolute(value):
    return Path(value).expanduser().resolve()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("selector", nargs="?", help="project, snapshot, consumer, or topic (default: all)")
    parser.add_argument("--cache", help="override VULUND_REFS_CACHE")
    parser.add_argument("--archive", help="optional archived dev-harness checkout to seed the cache")
    parser.add_argument("--gelso", help="override VULUND_GELSO")
    parser.add_argument("--offline", action="store_true", help="verify or rebuild pages from local content")
    args = parser.parse_args()
    try:
        cache = absolute(args.cache or os.environ.get("VULUND_REFS_CACHE") or primary_checkout() / ".local/refs")
        archive_value = args.archive or os.environ.get("VULUND_REFS_ARCHIVE")
        archive = absolute(archive_value) if archive_value else None
        gelso_value = args.gelso or os.environ.get("VULUND_GELSO", "~/projects/Gelso")
        gelso = absolute(gelso_value) if gelso_value else None
        if gelso and (cache.is_relative_to(gelso) or gelso.is_relative_to(cache)):
            raise LibraryError("the cache and the read-only Gelso root must be separate")
        if archive and (cache.is_relative_to(archive) or archive.is_relative_to(cache)):
            raise LibraryError("the cache and the read-only archive root must be separate")
        errors = synchronize(load_catalog(), cache, gelso, archive, args.selector, args.offline)
    except ACQUISITION_ERRORS as error:
        print(f"Source library: {error}", file=sys.stderr)
        return 1
    print(cache / "INDEX.md", flush=True)
    for error in errors:
        print(error, file=sys.stderr)
    return bool(errors)


if __name__ == "__main__":
    sys.exit(main())
