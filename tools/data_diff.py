#!/usr/bin/env python3
"""What changed in the game data: compare two wiki-data.json files (old, new).

    python3 tools/data_diff.py                        # cache/wiki-data.json vs the live /wiki-data
    python3 tools/data_diff.py old.json new.json      # two saved copies

Lists what was added, removed or changed, by id, in items, monsters, skills, stones, stone variants,
maps and weapon ascend data. With no arguments the live copy is saved to cache/wiki-data.new.json,
so `mv` it over cache/wiki-data.json once the wiki is updated.
"""
import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
LIVE = "https://aetheria-online.in.th/wiki-data"

SECTIONS = {
    "items": lambda d: d.get("items", []),
    "monsters": lambda d: d.get("monsters", []),
    "skills": lambda d: (d.get("skillBook") or {}).get("skills", []),
    "stones": lambda d: (d.get("stones") or {}).get("list", []),
    "stone variants": lambda d: ((d.get("stones") or {}).get("variants") or {}).get("list", []),
    "maps": lambda d: d.get("maps", []),
    "weapon stones": lambda d: (d.get("ascend") or {}).get("stones", []),
}
SKIP = {"droppedBy", "spawns", "drops", "uses", "soldBy"}  # noisy cross-references; changes show on the other side


def key(x):
    return str(x.get("id") or x.get("itemId") or x.get("name"))


def label(x):
    return f"{x.get('name') or x.get('thai') or ''} ({key(x)})".strip()


def short(v, n=160):
    s = json.dumps(v, ensure_ascii=False)
    return s if len(s) <= n else s[:n] + "…"


def diff(old, new):
    out = []
    for name, get in SECTIONS.items():
        a, b = {key(x): x for x in get(old)}, {key(x): x for x in get(new)}
        added = [b[k] for k in b if k not in a]
        removed = [a[k] for k in a if k not in b]
        changed = []
        for k in a.keys() & b.keys():
            fields = [f for f in (a[k].keys() | b[k].keys()) - SKIP if a[k].get(f) != b[k].get(f)]
            if fields:
                changed.append((b[k], a[k], sorted(fields)))
        if not (added or removed or changed):
            continue
        out.append(f"\n## {name}: +{len(added)} ใหม่ · −{len(removed)} หาย · {len(changed)} เปลี่ยน")
        out += [f"+ {label(x)}" for x in added]
        out += [f"- {label(x)}" for x in removed]
        for x, prev, fields in sorted(changed, key=lambda c: label(c[0])):
            out.append(f"~ {label(x)}")
            out += [f"    {f}: {short(prev.get(f))}  →  {short(x.get(f))}" for f in fields]
    for k in sorted((old.keys() | new.keys()) - {"generatedAt", "items", "monsters", "skillBook", "stones", "maps", "ascend"}):
        if old.get(k) != new.get(k):
            out.append(f"\n## {k}: เปลี่ยน (ยังไม่ได้แยกรายตัว)")
    return out


def main():
    if len(sys.argv) == 3:
        old_p, new_p = map(pathlib.Path, sys.argv[1:])
    else:
        old_p, new_p = ROOT / "cache" / "wiki-data.json", ROOT / "cache" / "wiki-data.new.json"
        subprocess.run(["curl", "-fsSL", "-A", "Mozilla/5.0 (local wiki builder)", "-o", str(new_p), LIVE], check=True)
    old, new = (json.loads(p.read_text(encoding="utf-8")) for p in (old_p, new_p))
    lines = diff(old, new)
    print(f"{old_p.name} ({old.get('generatedAt')}) → {new_p.name} ({new.get('generatedAt')})")
    print("\n".join(lines) if lines else "ไม่มีอะไรเปลี่ยน")


if __name__ == "__main__":
    main()
