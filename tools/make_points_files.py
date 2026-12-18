"""Save Predict's points file beside each section's transcripts, for sections nobody has
predicted yet (FiveAtlas saves one itself after any Predict that read the transcripts).

With the file there, a Predict from Box, a VPN or any slow drive downloads ~40 MB instead
of the whole transcripts file (2.3 GB for a DNMT3A section).

    python tools/make_points_files.py DEST [DEST ...] [--source SRC ...] [--write]

DEST   folders searched for transcripts.zarr.zip; the points files are saved there.
SRC    folders with copies of the same sections on a faster drive (the lab share). A copy
       counts when its folder has the same name and its transcripts the same size; it is
       read instead of the DEST file, so nothing is downloaded from Box.
--write  without it nothing is written: the plan is printed.
--download  also read DEST files that are not on this computer yet (Box downloads them).

Needs the region model (ATLAS_REGION_MODEL, or the app's models folder): the file holds
that model's genes. Run from the repo root with the app's Python environment.
"""
from __future__ import annotations

import argparse
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

import predict as P  # noqa: E402

NAME = "transcripts.zarr.zip"


def find(roots):
    for root in roots:
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if not d.startswith((".", "_"))]
            if NAME in filenames:
                yield Path(dirpath) / NAME


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("dest", nargs="+")
    ap.add_argument("--source", nargs="*", default=[])
    ap.add_argument("--write", action="store_true")
    ap.add_argument("--download", action="store_true")
    a = ap.parse_args()

    _, meta = P._load(None)
    genes = list(meta["channel_names"])
    copies = {}
    for f in find(a.source):
        copies.setdefault((f.parent.name, f.stat().st_size), f)

    plan = []
    for f in find(a.dest):
        size = f.stat().st_size
        pf = P.points_file(f, genes)
        if pf.exists():
            plan.append((f, None, "has one already"))
            continue
        src = copies.get((f.parent.name, size))
        if src is not None:
            plan.append((f, src, f"read from {src}"))
        elif not P._not_downloaded(f):
            plan.append((f, f, "read in place (on this computer)"))
        elif a.download:
            plan.append((f, f, f"read in place: downloads {size / 1e9:.1f} GB from the cloud"))
        else:
            plan.append((f, None, f"skipped: not on this computer and no copy elsewhere ({size / 1e9:.1f} GB)"))

    todo = [p for p in plan if p[1] is not None]
    print(f"{len(plan)} sections, {len(todo)} to make, model genes {len(genes)}\n")
    for f, _, why in plan:
        print(f"  {f.parent}\n      {why}")
    if not a.write:
        print("\nNothing written (dry run). Add --write to save them.")
        return
    made = 0
    for k, (f, src, _) in enumerate(todo, 1):
        t = time.time()
        try:
            out = P.read_points(str(src), genes)
        except Exception as e:
            print(f"[{k}/{len(todo)}] {f.parent.name}: could not read ({type(e).__name__}: {e})")
            continue
        pf = P.points_file(f, genes)
        ok = P.points_write(pf, str(f), genes, out)
        ok = ok and P.points_read(pf, str(f), genes) is not None
        made += ok
        print(f"[{k}/{len(todo)}] {f.parent.name}: {'saved' if ok else 'NOT saved'} "
              f"{pf.name} ({pf.stat().st_size / 1e6:.0f} MB, {len(out[0]):,} points, {time.time() - t:.0f} s)"
              if ok else f"[{k}/{len(todo)}] {f.parent.name}: NOT saved")
    print(f"\n{made} of {len(todo)} saved.")


if __name__ == "__main__":
    main()
