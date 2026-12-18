"""Predict's transcript reading on the unusual files and situations (companion to
test_predict_reading.py, which covers slow, stalled and stopped reads).

Checks: a zip whose pieces are compressed (falls back to the plain reader), a
transcripts.zarr folder instead of a zip, two sections read at once and the same section
asked twice at once, a damaged or cut-off transcripts file (a clear error within seconds,
never a hang), a macOS file whose contents are still in the cloud, a path with spaces and
non-English letters, a points file of an older format or for a transcripts file that has
changed since, and no reading threads left behind afterwards.

Run:  python -I atlas_editor_sandbox/test_predict_reading_edges.py   (from the repo root)
"""
import os
import shutil
import sys
import tempfile
import threading
import time
import zipfile
from pathlib import Path
from types import SimpleNamespace

os.environ["ATLAS_WORKDIR"] = tempfile.mkdtemp(prefix="predict_edges_")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

import numpy as np   # noqa: E402
import zarr          # noqa: E402

import predict as P  # noqa: E402

fails = []


def check(label, cond, detail=""):
    print(f"  {'ok  ' if cond else 'FAIL'}  {label}{('  ' + detail) if detail else ''}")
    if not cond:
        fails.append(label)


GENES = [f"G{i}" for i in range(24)]
WANT = GENES[:18]
rng = np.random.default_rng(11)


def make_dir(path, levels=2, cells=30):
    """A transcripts.zarr folder; returns the expected (xy, gid) of the wanted genes."""
    root = zarr.group(zarr.DirectoryStore(str(path)))
    root.attrs["gene_names"] = GENES
    xs, gs = [], []
    for lv in range(levels):
        for c in range(cells):
            n = int(rng.integers(50, 400))
            g = root.create_group(f"grids/{lv}/{c},0")
            loc = rng.uniform(0, 3000, (n, 3)).astype(np.float32)
            gid = rng.integers(0, len(GENES), (n, 1)).astype(np.uint16)
            g.array("location", loc, chunks=(256, 3))
            g.array("gene_identity", gid, chunks=(256, 1))
            xs.append(loc[:, :2]); gs.append(gid.ravel())
    return xs, gs


def zip_dir(d, out, method):
    with zipfile.ZipFile(out, "w", method) as z:
        for f in sorted(Path(d).rglob("*")):
            if f.is_file():
                z.write(f, f.relative_to(d).as_posix())


def rows(x, g):
    a = np.column_stack([x, g]).astype(np.float64)
    return a[np.lexsort(a.T[::-1])]


def same(a, b):
    return all(np.array_equal(x, y) and x.dtype == y.dtype for x, y in zip(a[:2] + a[4:], b[:2] + b[4:])) \
        and a[2] == b[2] and a[3] == b[3]


def forget():
    for th in threading.enumerate():
        if th.name == "predict-points-save":
            th.join(30)
    for f in (Path(os.environ["ATLAS_WORKDIR"]) / "predict_cache").glob("*.npz"):
        f.unlink()


def reader_threads():
    return [t for t in threading.enumerate() if t is not threading.main_thread() and t.is_alive()
            and not t.daemon]


base = Path(tempfile.mkdtemp(prefix="tx_edges_"))
ids = [GENES.index(g) for g in WANT]
xs, gs = make_dir(base / "transcripts.zarr")
exy = np.concatenate([x[np.isin(g, ids)] for x, g in zip(xs, gs)])
egid = np.concatenate([g[np.isin(g, ids)] for g in gs])
STORED = base / "stored" / "transcripts.zarr.zip"
STORED.parent.mkdir()
zip_dir(base / "transcripts.zarr", STORED, zipfile.ZIP_STORED)
ref = P.read_points(str(STORED), WANT)
check("a normal (stored) zip reads every wanted point", np.array_equal(rows(ref[0], ref[1]), rows(exy, egid)),
      f"{len(ref[0])} points")
threads_before = len(reader_threads())

print("a zip whose pieces are compressed falls back to the plain reader")
DEFL = base / "deflated" / "transcripts.zarr.zip"
DEFL.parent.mkdir()
zip_dir(base / "transcripts.zarr", DEFL, zipfile.ZIP_DEFLATED)
try:
    P._SharedZip(str(DEFL)).close()
    check("the shared reader refuses it", False)
except ValueError as e:
    check("the shared reader refuses it", True, str(e)[:70])
check("the same points through the fallback", same(ref, P.read_points(str(DEFL), WANT)))

print("a transcripts.zarr folder instead of a zip")
check("the same points", same(ref, P.read_points(str(base / "transcripts.zarr"), WANT)))

print("two sections at once, and the same section asked for twice at once")
OTHER = base / "other" / "transcripts.zarr.zip"
OTHER.parent.mkdir()
shutil.copy(DEFL, OTHER)
forget()
res, errs = {}, []


def run(key, path):
    try:
        res[key] = P.load_points(str(path), WANT)
    except Exception as e:                 # noqa: BLE001
        errs.append(f"{key}: {e!r}")


ths = [threading.Thread(target=run, args=(k, p)) for k, p in
       (("a1", STORED), ("a2", STORED), ("b", OTHER), ("a3", STORED))]
for t in ths:
    t.start()
for t in ths:
    t.join(60)
check("all four finished without an error", len(res) == 4 and not errs, "; ".join(errs))
check("every one got the right points", all(same(ref, res[k]) for k in res))

print("a damaged transcripts file gives a clear error within seconds, never a hang")
data = STORED.read_bytes()
cases = {}
cut = base / "cut" / "transcripts.zarr.zip"; cut.parent.mkdir()
cut.write_bytes(data[: len(data) * 6 // 10])                    # a download that stopped part way
cases["cut off part way (no zip index)"] = cut
junk = base / "junk" / "transcripts.zarr.zip"; junk.parent.mkdir()
b = bytearray(data)
with zipfile.ZipFile(STORED) as z:
    inf = [i for i in z.infolist() if i.filename.rsplit("/", 1)[-1][:1].isdigit()][5]
b[inf.header_offset: inf.header_offset + 4] = b"XXXX"          # a piece's header overwritten
cases["a piece's header overwritten"] = junk
junk.write_bytes(bytes(b))
garb = base / "garb" / "transcripts.zarr.zip"; garb.parent.mkdir()
b = bytearray(data)
start = inf.header_offset + 30 + len(inf.filename) + len(inf.extra)
b[start: start + inf.compress_size] = os.urandom(inf.compress_size)   # a piece's data scrambled
garb.write_bytes(bytes(b))
cases["a piece's data scrambled"] = garb
empty = base / "empty" / "transcripts.zarr.zip"; empty.parent.mkdir()
empty.write_bytes(b"")
cases["an empty file"] = empty
for label, path in cases.items():
    forget()
    t = time.time()
    box = {}

    def go():
        try:
            box["out"] = P.load_points(str(path), WANT)
        except Exception as e:             # noqa: BLE001
            box["err"] = e
    th = threading.Thread(target=go, daemon=True)
    th.start(); th.join(30)
    dt = time.time() - t
    e = box.get("err")
    check(f"{label}: an error in {dt:.1f} s", not th.is_alive() and e is not None,
          f"{type(e).__name__}: {str(e)[:80]}" if e else ("still running" if th.is_alive() else "no error"))
    check(f"{label}: it says the file looks damaged and what to do", isinstance(e, P.PredictError)
          and "looks damaged or not completely downloaded" in str(e) and "Predict again" in str(e))
    check(f"{label}: no points file left beside it", not list(path.parent.glob("fiveatlas_predict_points_*")))

print("a macOS file still in the cloud is reported as downloading")
real_stat = os.stat
P.os.stat = lambda p, *a, **k: SimpleNamespace(st_flags=0x40000000, st_size=4_000_000_000)
try:
    check("SF_DATALESS counts as not downloaded", P._not_downloaded("/Users/j/Library/CloudStorage/Box-Box/s/t.zip"))
finally:
    P.os.stat = real_stat
P.os.stat = lambda p, *a, **k: SimpleNamespace(st_flags=0, st_size=4_000_000_000)
try:
    check("a downloaded macOS file is not", not P._not_downloaded("/Users/j/Library/CloudStorage/Box-Box/s/t.zip"))
finally:
    P.os.stat = real_stat
check("a missing file is not reported as downloading", not P._not_downloaded(str(base / "nope.zip")))

print("a path with spaces and non-English letters")
odd = base / "Jüngeun's Box – 섹션 1" / "transcripts.zarr.zip"
odd.parent.mkdir()
shutil.copy(STORED, odd)
forget()
out = P.load_points(str(odd), WANT)
forget()
pf = P.points_file(str(odd), WANT)
check("read, and the points file saved beside it", same(ref, out) and pf.exists(), pf.name)
check("the points file reads back", P.points_read(pf, str(odd), WANT) is not None)

print("a points file that is out of date is ignored")
P.POINTS_FORMAT += 1
check("an older format", P.points_read(pf, str(odd), WANT) is None)
P.POINTS_FORMAT -= 1
with open(odd, "ab") as f:
    f.write(b"\0" * 10)                     # the transcripts file changed since (another size)
check("a transcripts file that changed since", P.points_read(pf, str(odd), WANT) is None)

print("nothing left reading afterwards")
time.sleep(1)
left = reader_threads()
check("no reading threads left behind", len(left) <= threads_before, ", ".join(t.name for t in left))

print("\nFAILED: " + ", ".join(fails) if fails else "\nall passed")
os._exit(1 if fails else 0)
