"""Install and verify Vulund's pinned STEP and DXF example library."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import fcntl
import hashlib
from http.client import HTTPException
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from zipfile import BadZipFile, ZipFile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
FORMATS = {".step": "step", ".stp": "step", ".dxf": "dxf"}
EXPECTED = {"step": 250, "dxf": 120}
SMOKE = {"step": 12, "dxf": 12}
MAX_BYTES = 512 * 1024 * 1024


class LibraryError(ValueError):
    """An asset did not satisfy its locked identity."""


def relative_name(name):
    path = PurePosixPath(name)
    if (not path.parts or path.is_absolute() or ".." in path.parts or
            path.as_posix() != name or "\\" in name or ":" in name):
        raise LibraryError(f"unsafe relative path: {name!r}")
    return path


def inside(root, name):
    candidate = root / relative_name(name)
    if not candidate.resolve().is_relative_to(root.resolve()):
        raise LibraryError(f"path escapes its directory: {name}")
    return candidate


def valid_pin(record):
    return (type(record["bytes"]) is int and 0 < record["bytes"] <= MAX_BYTES
            and re.fullmatch(r"[a-f0-9]{64}", record["sha256"]))


def https(url):
    parts = urlsplit(url)
    return parts.scheme == "https" and bool(parts.hostname) and parts.username is None


class HTTPSRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not https(newurl):
            raise LibraryError("download redirected away from HTTPS")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def validate(catalog):
    if catalog["schema"] != 1:
        raise LibraryError("unsupported example catalog schema")
    assets, archives = catalog["assets"], catalog["archives"]
    for key, archive in archives.items():
        relative_name(key)
        if "/" in key or not valid_pin(archive) or not https(archive["url"]):
            raise LibraryError(f"invalid archive pin: {key}")
    for name, asset in assets.items():
        relative_name(name)
        source = asset["source"]
        if source not in catalog["sources"] or not name.startswith(f"files/{source}/") or not valid_pin(asset):
            raise LibraryError(f"invalid asset pin: {name}")
        if sum(key in asset for key in ("local", "archive", "url")) != 1:
            raise LibraryError(f"asset must have exactly one origin: {name}")
        if "local" in asset:
            relative_name(asset["local"])
        if "archive" in asset:
            relative_name(asset["member"])
            if asset["archive"] not in archives:
                raise LibraryError(f"unknown archive: {name}")
        if "url" in asset and not https(asset["url"]):
            raise LibraryError(f"asset URL must use HTTPS: {name}")
    ids = set()
    digests = set()
    for item in catalog["examples"]:
        asset = assets[item["path"]]
        key = (item["format"], asset["sha256"])
        if item["id"] in ids or key in digests:
            raise LibraryError(f"duplicate example identity: {item['id']}")
        ids.add(item["id"])
        digests.add(key)
        if FORMATS.get(Path(item["path"]).suffix.lower()) != item["format"] or asset["source"] != item["source"]:
            raise LibraryError(f"invalid collection entry: {item['id']}")
        if any(path not in assets for path in item["companions"]) or not all(map(https, item.get("aliases", []))):
            raise LibraryError(f"invalid companion or alias: {item['id']}")
    for subset, counts in [(catalog["examples"], EXPECTED), ([x for x in catalog["examples"] if x["smoke"]], SMOKE)]:
        if Counter(item["format"] for item in subset) != counts:
            raise LibraryError(f"unexpected example totals, expected {counts}")


def cache_root():
    git_dir = subprocess.check_output(
        ["git", "-C", ROOT, "rev-parse", "--path-format=absolute", "--git-common-dir"], text=True
    ).strip()
    primary = Path(git_dir).parent if Path(git_dir).name == ".git" else ROOT
    return Path(os.environ.get("VULUND_CAD_EXAMPLES_CACHE", primary / ".local/cad-examples")).expanduser().resolve()


def matches(path, pin):
    if not path.is_file() or path.stat().st_size != pin["bytes"]:
        return False
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest() == pin["sha256"]


@contextmanager
def staged(target):
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".stage-", dir=target.parent) as folder:
        yield Path(folder) / target.name


def publish_text(path, content):
    with staged(path) as pending:
        pending.write_text(content, encoding="utf-8")
        pending.replace(path)


def install_stream(reader, target, pin):
    with staged(target) as pending:
        remaining = pin["bytes"]
        with pending.open("wb") as stream:
            while chunk := reader.read(min(1024 * 1024, remaining + 1)):
                if len(chunk) > remaining:
                    raise LibraryError("larger than locked size")
                stream.write(chunk)
                remaining -= len(chunk)
        if not matches(pending, pin):
            raise LibraryError("size or SHA-256 differs from the lock")
        pending.replace(target)


def download(url, target, pin):
    for attempt in range(3):
        try:
            request = Request(url, headers={"User-Agent": "Vulund-CAD-examples/1", "Accept-Encoding": "identity"})
            with build_opener(HTTPSRedirect).open(request, timeout=45) as response:
                install_stream(response, target, pin)
            return
        except (OSError, HTTPException, LibraryError) as exc:
            if attempt == 2:
                raise LibraryError(f"{url}: {exc}") from exc
            time.sleep(1 + attempt)


def archive_member(archive, name, target, pin):
    relative_name(name)
    with ZipFile(archive) as zipped:
        # Only extract the one locked regular member. Archive names never choose disk paths.
        members = [entry for entry in zipped.infolist() if entry.filename == name]
        if len(members) != 1:
            raise LibraryError(f"missing or ambiguous archive member: {name}")
        entry = members[0]
        mode = stat.S_IFMT(entry.external_attr >> 16)
        if entry.is_dir() or mode not in (0, stat.S_IFREG) or entry.file_size != pin["bytes"]:
            raise LibraryError(f"invalid archive member: {name}")
        with zipped.open(entry) as stream:
            install_stream(stream, target, pin)


def archived_seeds(archive):
    candidates = defaultdict(list)
    index = inside(archive, "corpus/local/index.jsonl")
    if not index.is_file():
        return candidates
    with index.open(encoding="utf-8") as stream:
        for line in stream:
            item = json.loads(line)
            for locator in item["locators"]:
                parts = Path(locator["path"]).parts
                for marker in ("corpus", "references"):
                    if marker in parts:
                        relative = Path(*parts[parts.index(marker):]).as_posix()
                        candidates[item["sha256"]].append(relative)
                        break
    return candidates


def available_seed(path, pin, seed, seeds):
    if seed is None:
        return None
    source_tree = path.removeprefix("files/")
    names = [path, f"trees/{source_tree}", *seeds.get(pin["sha256"], [])]
    for name in names:
        try:
            candidate = inside(seed, name)
        except LibraryError:
            continue
        if matches(candidate, pin):
            return candidate
    return None


def acquire(path, asset, target, cache, archives, seed, seeds, offline, archive_status):
    if matches(target, asset):
        return "reuse"
    source = inside(HERE, asset["local"]) if "local" in asset else available_seed(path, asset, seed, seeds)
    if source is not None:
        with source.open("rb") as stream:
            install_stream(stream, target, asset)
        return "local" if "local" in asset else "seed"
    if "archive" in asset:
        archive_id = asset["archive"]
        pin = archives[archive_id]
        archive_path = inside(cache, f"archives/{archive_id}.zip")
        if archive_id not in archive_status:
            try:
                if not matches(archive_path, pin):
                    if offline:
                        raise LibraryError("missing or corrupt; retry online")
                    print(f"Downloading {archive_id} archive ({pin['bytes']:,} bytes)", flush=True)
                    download(pin["url"], archive_path, pin)
            except (OSError, LibraryError) as exc:
                archive_status[archive_id] = str(exc)
            else:
                archive_status[archive_id] = None
        if archive_status[archive_id] is not None:
            raise LibraryError(archive_status[archive_id])
        archive_member(archive_path, asset["member"], target, asset)
        return "archive"
    if offline:
        raise LibraryError("missing or corrupt; retry online")
    download(asset["url"], target, asset)
    return "download"


def asset_link(name):
    return f"[{Path(name).name}]({quote(name)})"


def write_indexes(cache, catalog):
    lines = ["# Vulund CAD example library", "",
             "Each row is one distinct CAD payload. Assertions describe their source and evidence status.", ""]
    records = []
    groups = defaultdict(list)
    tags = defaultdict(list)
    for item in catalog["examples"]:
        groups[item["group"]].append(item["path"])
    for item in catalog["examples"]:
        asset = catalog["assets"][item["path"]]
        record = {**item, "collection": "step-machining" if item["format"] == "step" else "dxf-fabrication",
                  "related": [p for p in groups[item["group"]] if p != item["path"]],
                  "origin": {**catalog["sources"][item["source"]],
                             "asset": asset.get("url") or asset.get("member") or asset["local"]},
                  "sha256": asset["sha256"], "bytes": asset["bytes"]}
        records.append(record)
        for tag in item["tags"]:
            tags[tag].append(item["path"])
    lines.extend(["## Find by operation or coverage", ""])
    for tag, paths in sorted(tags.items()):
        lines.append(f"- **{tag}** · {len(paths)} · " + ", ".join(map(asset_link, paths)))
    for collection in ("step-machining", "dxf-fabrication"):
        lines.extend(["", f"## {collection}", ""])
        for item in (r for r in records if r["collection"] == collection):
            smoke = " · smoke" if item["smoke"] else ""
            lines.append(f"- {asset_link(item['path'])}{smoke} · `{item['id']}` · {', '.join(item['tags'])}")
            if item["related"]:
                lines.append("  - Related · " + ", ".join(map(asset_link, item["related"])))
            if item["companions"]:
                lines.append("  - Companions · " + ", ".join(map(asset_link, item["companions"])))
            for evidence in item["evidence"]:
                detail = {key: value for key, value in evidence.items() if key != "status"}
                lines.append(f"  - {evidence['status']} · {json.dumps(detail, ensure_ascii=False, sort_keys=True)}")
    publish_text(cache / "INDEX.md", "\n".join(lines) + "\n")
    publish_text(cache / "index.jsonl", jsonl(records))


def jsonl(records):
    return "".join(json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n" for record in records)


def inventory_private(cache, folder):
    records = []
    for path in sorted(folder.rglob("*")):
        kind = FORMATS.get(path.suffix.lower())
        if kind and not path.is_symlink() and path.is_file() and path.resolve().is_relative_to(folder):
            records.append({"format": kind, "path": str(path), "bytes": path.stat().st_size})
    publish_text(cache / "private-gelso.jsonl", jsonl(records))


def synchronize(catalog, cache, *, offline=False, seed=None, gelso=None):
    validate(catalog)
    cache.mkdir(parents=True, exist_ok=True)
    seeds = archived_seeds(seed) if seed else {}
    asset_examples = {entry["path"]: entry["id"] for entry in catalog["examples"]}
    stats = Counter()
    failures = []
    archive_status = {}
    receipts = []

    def fetch(entry):
        path, item = entry
        item_id = asset_examples.get(path, path)
        try:
            method = acquire(path, item, inside(cache, path), cache, catalog["archives"], seed, seeds,
                             offline, archive_status)
            return {"id": item_id, "path": path, "sha256": item["sha256"], "result": method}
        except (OSError, ValueError, RuntimeError, EOFError, BadZipFile) as exc:
            return {"id": item_id, "path": path, "result": "failed", "error": str(exc)}

    with inside(cache, "sync.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        entries = sorted(catalog["assets"].items())
        if offline:
            receipts = list(map(fetch, entries))
        else:
            # Pin and download each archive once. Only independent direct assets run concurrently.
            with ThreadPoolExecutor(max_workers=6) as pool:
                direct = pool.map(fetch, [entry for entry in entries if "archive" not in entry[1]])
                receipts = [fetch(entry) for entry in entries if "archive" in entry[1]]
                receipts.extend(direct)
        receipts.sort(key=lambda receipt: receipt["path"])
        for receipt in receipts:
            stats[receipt["result"]] += 1
            if receipt["result"] == "failed":
                failures.append(receipt["id"])
                print(f"{receipt['id']}: {receipt['error']}", file=sys.stderr)
        publish_text(cache / "receipts.jsonl", jsonl(receipts))
        if failures:
            raise LibraryError(f"{len(failures)} asset(s) failed. Retry with ./dev setup --with-cad-examples")
        write_indexes(cache, catalog)
        if gelso is not None:
            inventory_private(cache, gelso)
    print("Verified assets · " + ", ".join(f"{method} {count}" for method, count in sorted(stats.items())))
    print(cache / "INDEX.md")
    return stats


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="verify using local bytes only")
    parser.add_argument("--cache", type=Path, help="override the shared example cache")
    parser.add_argument("--archive", type=Path, help="read-only seed from an old harness, source library or example cache")
    parser.add_argument("--gelso", type=Path, help="opt in to a private inventory of this Gelso directory")
    args = parser.parse_args()
    try:
        seed = args.archive.expanduser().resolve(strict=True) if args.archive else None
        gelso = args.gelso.expanduser().resolve(strict=True) if args.gelso else None
        if any(path is not None and not path.is_dir() for path in (seed, gelso)):
            raise LibraryError("--archive and --gelso require directories")
        catalog = json.loads(HERE.joinpath("catalog.lock.json").read_text(encoding="utf-8"))
        cache = args.cache.expanduser().resolve() if args.cache else cache_root()
        if any(cache.is_relative_to(path) or path.is_relative_to(cache)
               for path in (seed, gelso) if path is not None):
            raise LibraryError("the cache must be separate from read-only inputs")
        synchronize(catalog, cache, offline=args.offline, seed=seed, gelso=gelso)
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as exc:
        print(f"CAD examples: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
