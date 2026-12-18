"""Predict's "Reading transcripts" step on a slow, stalled or stopped read (a dataset in
Box on a slow connection sat on "Reading transcripts" for 1000+ s with no sign of life).

A small synthetic transcripts.zarr.zip, read through a store that can be slowed down or
frozen. Checks: the points are what the plain reader gives; the button text says how far
the read is; a read with nothing new for READ_STALL_S gives up with a reason; Stop stops
within a couple of seconds and leaves nothing locked; a Predict that arrives while the
read-ahead is reading shows the read-ahead's progress; a job can be stopped.

Run:  python -I atlas_editor_sandbox/test_predict_reading.py   (from the repo root)
"""
import os
import shutil
import sys
import tempfile
import threading
import time
from pathlib import Path

os.environ["ATLAS_WORKDIR"] = tempfile.mkdtemp(prefix="predict_reading_")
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
rng = np.random.default_rng(7)


def make_file(path, levels=2, cells=30):
    store = zarr.ZipStore(str(path), mode="w")
    root = zarr.group(store)
    root.attrs["gene_names"] = GENES
    expect = []
    for lv in range(levels):
        for c in range(cells):
            n = int(rng.integers(50, 400))
            g = root.create_group(f"grids/{lv}/{c},0")
            loc = rng.uniform(0, 3000, (n, 3)).astype(np.float32)
            gid = rng.integers(0, len(GENES), (n, 1)).astype(np.uint16)
            g.array("location", loc, chunks=(256, 3))
            g.array("gene_identity", gid, chunks=(256, 1))
            expect.append((loc[:, :2], gid.ravel()))
    store.close()
    return expect


tmp = Path(tempfile.mkdtemp(prefix="tx_"))
F = tmp / "transcripts.zarr.zip"
expect = make_file(F)


class Slow:
    """Each piece read waits DELAY s; once FREEZE_AFTER pieces were read, every further
    read hangs (a stalled cloud download)."""
    DELAY, FREEZE_AFTER, reads = 0.0, None, 0
    _l = threading.Lock()


_member = P._SharedZip.__getitem__


def slow_member(self, key):
    if key.rsplit("/", 1)[-1][:1].isdigit():
        with Slow._l:
            Slow.reads += 1
            k = Slow.reads
        if Slow.FREEZE_AFTER is not None and k > Slow.FREEZE_AFTER:
            time.sleep(3600)
        time.sleep(Slow.DELAY)
    return _member(self, key)


def slow(delay=0.0, freeze_after=None):
    Slow.DELAY, Slow.FREEZE_AFTER, Slow.reads = delay, freeze_after, 0


P._SharedZip.__getitem__ = slow_member      # read_points reads every piece through it


def fresh():
    """Forget the local copy and the saved points, so the next load reads the file."""
    settle()
    for f in (Path(os.environ["ATLAS_WORKDIR"]) / "predict_cache").glob("*.npz"):
        f.unlink()
    for f in F.parent.glob("fiveatlas_predict_points_*"):
        f.unlink()


def settle():
    """Let the background save of the points file finish (it runs after a full read)."""
    for th in threading.enumerate():
        if th.name == "predict-points-save":
            th.join(30)


print("the points are the plain reader's (same points, same extent)")
slow()
xy, gid, panel, missing, lo, hi = P.load_points(str(F), WANT)
ids = [GENES.index(g) for g in WANT]
exy = np.concatenate([e[0][np.isin(e[1], ids)] for e in expect])
egid = np.concatenate([e[1][np.isin(e[1], ids)] for e in expect])
allxy = np.concatenate([e[0] for e in expect])
def rows(x, g):
    a = np.column_stack([x, g]).astype(np.float64)
    return a[np.lexsort(a.T[::-1])]


check("identical points, genes and extent", np.array_equal(rows(xy, gid), rows(exy, egid))
      and np.allclose(lo, allxy.min(0)) and np.allclose(hi, allxy.max(0)), f"{len(xy)} points")

print("the button says how far the read is")
fresh()
slow(delay=0.02)
seen = []
P.load_points(str(F), WANT, lambda s, note=None: seen.append((s, note)))
texts = [s for s, _ in seen]
check("opening, then a percentage up to 100%", texts[0].startswith("Opening transcripts")
      and any(t.startswith("Reading transcripts ") and t.endswith("%") for t in texts)
      and texts[-1] == "Reading transcripts 100%", f"{texts[0]!r} ... {texts[-1]!r}")
check("the line under it counts the pieces", any(n and "of 60 pieces of transcripts.zarr.zip" in n for _, n in seen),
      str([n for _, n in seen][-1]))

print("a read that stalls gives up with a reason instead of waiting for ever")
fresh()
P.READ_STALL_S = 3
slow(freeze_after=40)
t = time.time()
try:
    P.load_points(str(F), WANT)
    check("raised", False)
except P.PredictError as e:
    dt = time.time() - t
    check("gave up within a few seconds of the stall, saying why", dt < 10 and "stopped" in str(e)
          and "available offline" in str(e), f"{dt:.1f} s: {str(e)[:90]}...")
P.READ_STALL_S = 300

print("Stop stops within a couple of seconds and leaves nothing locked")
fresh()
slow(freeze_after=40)


def stopper(s, note=None):
    if s.startswith("Reading transcripts "):
        raise P.Stopped()


t = time.time()
try:
    P.load_points(str(F), WANT, stopper)
    check("raised", False)
except P.Stopped:
    check("stopped", time.time() - t < 5, f"{time.time() - t:.1f} s")
slow()
t = time.time()
out = P.load_points(str(F), WANT)
check("the next Predict reads normally (nothing left locked)", len(out[0]) == len(exy), f"{time.time() - t:.1f} s")

print("a Predict during the read-ahead shows the read-ahead's progress, then uses its result")
fresh()
slow(delay=0.5)
ahead = threading.Thread(target=P.load_points, args=(str(F), WANT))       # the read-ahead: no stage
ahead.start()
time.sleep(0.3)
seen = []
out = P.load_points(str(F), WANT, lambda s, note=None: seen.append(s))
ahead.join()
check("percentages while waiting, and the same points", any(s.startswith("Reading transcripts ") for s in seen)
      and len(out[0]) == len(exy), f"{sorted(set(seen))[:3]}")

print("a running prediction job can be stopped")
fresh()
slow(freeze_after=40)
P.submit("ds-stop", lambda stage: P.load_points(str(F), WANT, stage))
time.sleep(1.5)
st = P.job_state("ds-stop")
check("running shows the stage and the note", st["state"] == "running" and st["stage"] and "note" in st, st["stage"])
check("stop() accepted", P.stop("ds-stop"))
for _ in range(50):
    if P.job_state("ds-stop")["state"] != "running":
        break
    time.sleep(0.1)
st = P.job_state("ds-stop")
check("failed with the Stopped message within seconds", st["state"] == "failed" and st["error"].startswith("Stopped"),
      st.get("error", st["state"])[:60])
check("stop() on a job that is not running: False", not P.stop("ds-stop") and not P.stop("nothing"))

print("a file that is on this computer is not reported as downloading")
check("not dataless", not P._not_downloaded(str(F)))
check("cloud folders recognised by their path", P._in_cloud_folder("/Users/x/Library/CloudStorage/Box-Box/a/t.zip")
      and P._in_cloud_folder(r"C:\Users\x\Box\a\t.zip") and not P._in_cloud_folder(r"S:\Phys\a\t.zip"))
w = P._reading_words(None, "t.zarr.zip", 2_283_695_827, "download")
check("a not-downloaded file says so", w[0] == "Downloading transcripts (2.3 GB)" and "not on this computer" in w[1], w[0])

print("the points are saved beside the transcripts, and the next Predict reads only them")
fresh()
slow()
first = P.load_points(str(F), WANT)
settle()
pf = P.points_file(str(F), WANT)
check("a points file was saved beside the transcripts", pf.exists(),
      f"{pf.name}, {pf.stat().st_size / 1e3:.0f} kB next to a {F.stat().st_size / 1e3:.0f} kB transcripts file" if pf.exists() else "")
for f in (Path(os.environ["ATLAS_WORKDIR"]) / "predict_cache").glob("*.npz"):
    f.unlink()                                      # another computer: no local copy
slow(freeze_after=0)                                # any transcripts read would hang
seen, t = [], time.time()
again = P.load_points(str(F), WANT, lambda s, note=None: seen.append(s))
same = all(np.array_equal(a, b) and a.dtype == b.dtype for a, b in zip(first[:2] + first[4:], again[:2] + again[4:])) \
    and first[2] == again[2] and first[3] == again[3]
check("read from the points file alone, nothing from the transcripts", Slow.reads == 0 and time.time() - t < 5,
      f"{Slow.reads} pieces read, {time.time() - t:.1f} s")
check("exactly the same points, types and extent", same)
check("the button says it reads the saved points", any(x.startswith("Reading saved points") for x in seen), str(seen[-1:]))

print("a points file that doesn't belong is ignored")
slow()
other = Path(tempfile.mkdtemp(prefix="tx2_")) / "transcripts.zarr.zip"
make_file(other, cells=31)                          # another section: another size
shutil.copy(pf, P.points_file(str(other), WANT))
out = P.load_points(str(other), WANT)
check("another transcripts file's points are not used", Slow.reads > 0 and len(out[0]) != len(first[0]),
      f"{Slow.reads} pieces read")
settle()
check("...and the right file replaced it", P.points_read(P.points_file(str(other), WANT), str(other), WANT) is not None)
for f in (Path(os.environ["ATLAS_WORKDIR"]) / "predict_cache").glob("*.npz"):
    f.unlink()
pf.write_bytes(pf.read_bytes()[: pf.stat().st_size // 2])      # cut off half-way
slow()
out = P.load_points(str(F), WANT)
check("a damaged points file is ignored and the transcripts are read", Slow.reads > 0 and len(out[0]) == len(first[0]))
settle()
check("...and a good one replaces it", P.points_read(pf, str(F), WANT) is not None)
check("points for other genes are another file", P.points_file(str(F), WANT[:5]) != pf)
check("a folder that can't be written to just means no file", not P.points_write(
    Path(tempfile.gettempdir()) / "no_such_dir_x" / "p.npz", str(F), WANT, first))
fresh()
os.environ["ATLAS_NO_POINTS_FILE"] = "1"
P.load_points(str(F), WANT)
settle()
check("ATLAS_NO_POINTS_FILE=1 saves none", not pf.exists())
del os.environ["ATLAS_NO_POINTS_FILE"]

print("\nFAILED: " + ", ".join(fails) if fails else "\nall passed")
os._exit(1 if fails else 0)          # the frozen reads are left behind on purpose
