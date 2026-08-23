from pathlib import Path

# Split so this file is not itself a match for the string it bans.
BANNED = "hlwqtlrkwhuo" + "gcwnhjrs"
SKIP_PARTS = {"_next", "node_modules", ".git", "__pycache__"}

# Files that must name the dead CausalRail ref in order to keep it out of the
# running system (deny-lists, log redaction, their tests) or to document why it
# is banned. Everything else must be free of it.
ALLOWED = {
    "HANDOFF.md",
    "backend/app/proofpatch.py",
    "backend/app/scopeshield/contracts/nano-sandbox.json",
    "backend/app/scopeshield/contracts/nano-sandbox.yaml",
    "backend/tests/test_scopeshield.py",
    "scopeshield/README.md",
    "scopeshield/contracts/nano-sandbox.json",
    "scopeshield/contracts/nano-sandbox.yaml",
    "scopeshield/src/lib.rs",
}


def test_no_deprecated_supabase_ref():
    root = Path(__file__).resolve().parents[2]
    hits = []
    for path in root.rglob("*"):
        if not path.is_file():
            continue
        if any(p in SKIP_PARTS for p in path.parts):
            continue
        if path.suffix.lower() not in {".py", ".js", ".ts", ".html", ".css", ".md", ".sql", ".yml", ".json", ".txt", ".example"}:
            continue
        rel = path.relative_to(root).as_posix()
        if rel in ALLOWED:
            continue
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")
        except Exception:
            continue
        if BANNED in text:
            hits.append(rel)
    assert hits == [], f"deprecated supabase ref still present in {hits}"


def test_allowed_files_still_reference_the_banned_ref():
    """Guards against ALLOWED drifting into a list of stale exemptions."""
    root = Path(__file__).resolve().parents[2]
    stale = [
        rel
        for rel in sorted(ALLOWED)
        if not (root / rel).is_file() or BANNED not in (root / rel).read_text(encoding="utf-8", errors="ignore")
    ]
    assert stale == [], f"exemptions no longer needed, drop them from ALLOWED: {stale}"
