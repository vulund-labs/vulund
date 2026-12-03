"""Render local reading pages from verified library results."""
from collections import defaultdict
import hashlib
import json
import os
from pathlib import Path
from urllib.parse import quote


def link(label, target, page):
    relative = Path(os.path.relpath(target, page.parent)).as_posix()
    if target.is_dir():
        relative += "/"
    return f"[{label}]({quote(relative, safe='/')})"


def permalink(entry, path="", line=None, directory=False):
    route = "/-/" if "gitlab.com" in entry["origin"] else "/"
    segment = "blob" if path and not directory else "tree"
    suffix = f"/{quote(path, safe='/')}" if path else ""
    anchor = f"#L{line}" if line else ""
    return f"{entry['origin']}{route}{segment}/{entry['commit']}{suffix}{anchor}"


def snapshot_title(entry):
    return f"{entry['project']} {entry['version']}"


def public_reference(entry, result, reference, page, cache):
    path = reference["path"]
    line = reference.get("line")
    label = reference["label"] + (f" (line {line})" if line else "")
    if result["status"] == "verified":
        target = cache / result["path"] / path
        if target.exists() and target.resolve().is_relative_to((cache / result["path"]).resolve()):
            label = link(label, target, page)
        else:
            label += " (local path unavailable)"
    else:
        label += " (local checkout unavailable)"
    return f"- {label} · [pinned upstream]({permalink(entry, path, line, reference.get('directory', False))})"


def folder_digest(root, sha256):
    digest = hashlib.sha256()
    for path in sorted(root.rglob("*")):
        if path.is_symlink():
            continue
        if path.is_file() and path.name != ".DS_Store" and "__pycache__" not in path.parts:
            digest.update(path.relative_to(root).as_posix().encode() + b"\0")
            digest.update(bytes.fromhex(sha256(path)))
    return digest.hexdigest()


def private_references(page, consumer, gelso, recorded, relative_path, sha256):
    lines = ["## Gelso evidence", ""]
    for evidence in consumer.get("evidence", []):
        path = evidence["path"]
        line = evidence.get("line")
        label = evidence["label"] + (f" (line {line})" if line else "")
        try:
            target = relative_path(gelso, path) if gelso else None
            observed = None
            if target and target.is_file():
                observed = sha256(target)
            elif target and evidence.get("directory") and target.is_dir():
                observed = folder_digest(target, sha256)
        except (OSError, ValueError, RuntimeError):
            observed = None
        if observed is None:
            lines.append(f"- {label} · unavailable · `{path}`")
            continue
        expected = recorded.setdefault(path, observed)
        if expected != observed:
            lines.append(f"- {label} · changed since first observation · `{path}`")
        else:
            lines.append(f"- {link(label, target, page)} · `{path}` · SHA-256 `{observed}`")
    return lines


def write_catalog(catalog, cache, gelso, receipts, write, relative_path, sha256):
    snapshots = {entry["id"]: entry for entry in catalog["snapshot"]}
    docs = {entry["id"]: entry for entry in catalog.get("document", [])}
    consumers = {entry["id"]: entry for entry in catalog.get("consumer", [])}
    projects = defaultdict(list)
    for entry in snapshots.values():
        projects[entry["project"]].append(entry)

    index = cache / "INDEX.md"
    index_lines = ["# Vulund source library", "", "## Start with a question", ""]
    topics = catalog.get("topic", [])
    for topic in topics:
        index_lines.append(f"- [{topic['title']}](topics/{topic['id']}.md)")
    index_lines.extend(["", "## Gelso contexts", ""])
    for consumer in consumers.values():
        index_lines.append(f"- [{consumer['title']}](consumers/{consumer['id']}.md)")
    index_lines.extend(["", "## Upstream repositories", ""])
    for project, entries in sorted(projects.items()):
        ready = [entry["version"] for entry in entries if receipts[entry["id"]]["status"] == "verified"]
        available = ", ".join(ready) if ready else "awaiting sync"
        index_lines.append(f"- [{project}](projects/{project}.md) · {available}")

    def snapshot_line(sid, page):
        entry = snapshots[sid]
        target = cache / "projects" / f"{entry['project']}.md"
        mark = "locally verified" if receipts[sid]["status"] == "verified" else "not available locally"
        return f"- {link(snapshot_title(entry), target, page)} · {mark} · `{entry['commit']}`"

    for project, entries in sorted(projects.items()):
        page = cache / "projects" / f"{project}.md"
        lines = [f"# {project}", ""]
        for entry in entries:
            key = entry["id"]
            result = receipts[key]
            lines.extend([f"## {entry['version']}", "", entry["purpose"], "",
                          f"- Git commit `{entry['commit']}` · [upstream]({permalink(entry)})"])
            if result["status"] == "verified":
                tree = cache / result["path"]
                lines.append(f"- {link('Verified local source', tree, page)}")
                for path in entry.get("docs", []):
                    if path in result.get("docs_missing", []):
                        lines.append(f"- Bundled documentation `{path}` is unavailable.")
                    else:
                        lines.append(f"- {link(path, tree / path, page)} · bundled at this commit")
                for path in entry.get("license_paths", []):
                    lines.append(f"- {link(path, tree / path, page)} · license evidence")
            else:
                lines.append("- Local source unavailable. See `receipts.json` for details.")
            if note := entry.get("license_note"):
                lines.append(f"- License note. {note}")
            if release := result.get("release"):
                lines.append(f"- {link('Publisher release archive', cache / release, page)} · SHA-256 `{result['release_sha256']}`")
            if result.get("release_error"):
                lines.append("- Publisher release archive unavailable. See `receipts.json` for details.")
            if submodule := entry.get("submodule_snapshot"):
                lines.append(snapshot_line(submodule, page) + f" · dependency at `{entry['submodule_path']}`")
            for doc_id in entry.get("external_docs", []):
                doc = docs[doc_id]
                doc_result = receipts[doc_id]
                lines.append(f"- {doc['edition']} · [pinned upstream]({permalink(doc)}) · {doc['relationship']}")
                if doc_result["status"] == "verified":
                    doc_tree = cache / doc_result["path"]
                    for scope in doc["scope"]:
                        if scope not in doc_result.get("docs_missing", []):
                            lines.append(f"  - {link(scope, doc_tree / scope, page)} · offline documentation")
                        else:
                            lines.append(f"  - `{scope}` · unavailable")
                    for path in doc.get("license_paths", []):
                        lines.append(f"  - {link(path, doc_tree / path, page)} · documentation license evidence")
                else:
                    lines.append("  - Documentation checkout unavailable.")
            for url in entry.get("docs_candidates", []):
                lines.append(f"- [Published documentation]({url}) · online reference, edition correspondence unverified")
            for consumer in consumers.values():
                if key in consumer["snapshots"]:
                    target = cache / "consumers" / f"{consumer['id']}.md"
                    lines.append(f"- {link(consumer['title'], target, page)} · consumer context")
            lines.append("")
        write(page, "\n".join(lines))

    gelso_receipt = cache / "gelso-receipt.json"
    recorded = json.loads(gelso_receipt.read_text(encoding="utf-8")) if gelso_receipt.is_file() else {}
    for section, entries in (("consumers", consumers.values()), ("topics", topics)):
        for entry in entries:
            page = cache / section / f"{entry['id']}.md"
            lines = [f"# {entry['title']}", "", entry["summary"], ""]
            if section == "consumers":
                lines.extend(private_references(page, entry, gelso, recorded, relative_path, sha256))
                lines.append("")
            if entry.get("consumers"):
                for key in entry["consumers"]:
                    lines.append(f"- {link(consumers[key]['title'], cache / 'consumers' / (key + '.md'), page)}")
                lines.append("")
            if entry["snapshots"]:
                lines += ["## Source revisions", ""] + [snapshot_line(sid, page) for sid in entry["snapshots"]] + [""]
            if entry.get("references"):
                lines += ["## Start reading here", ""]
                for reference in entry["references"]:
                    sid = reference["snapshot"]
                    lines.append(public_reference(snapshots[sid], receipts[sid], reference, page, cache))
                lines.append("")
            write(page, "\n".join(lines))
    write(gelso_receipt, json.dumps(recorded, indent=2, sort_keys=True) + "\n")
    write(index, "\n".join(index_lines) + "\n")
