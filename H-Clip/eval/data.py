"""Fetch test speech for the H! Clip accuracy and highlight tests (CI only).

Every set is written as 16 kHz mono WAV files plus manifest.tsv:
"file<TAB>reference text<TAB>seconds".

usage:
  python3 data.py fleurs ar_eg OUT COUNT
  python3 data.py parquet REPO OUT COUNT [TEXT_COLUMN]   (HF parquet dataset)
  python3 data.py tedlium OUT COUNT                       (long-form talks)
  python3 data.py concat REPO OUT MINUTES                 (join clips in order)
  python3 data.py peek REPO [N]                           (print first texts)
"""
import csv
import io
import os
import subprocess
import sys
import tarfile
import urllib.request

import pyarrow.parquet as pq
from huggingface_hub import hf_hub_download, list_repo_files

UA = {"User-Agent": "H-Clip-CI"}


def to_wav(data: bytes, path: str) -> float:
    """Decode any audio bytes with ffmpeg to 16 kHz mono WAV; return seconds."""
    p = subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", "pipe:0", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", path],
        input=data, capture_output=True)
    if p.returncode != 0:
        raise RuntimeError(p.stderr.decode()[:300])
    return (os.path.getsize(path) - 44) / 32000.0


def write_manifest(out, rows):
    with open(os.path.join(out, "manifest.tsv"), "w", encoding="utf-8") as f:
        for name, text, sec in rows:
            text = " ".join(text.split())
            f.write(f"{name}\t{text}\t{sec:.2f}\n")
    total = sum(r[2] for r in rows)
    print(f"{out}: {len(rows)} files, {total/60:.1f} min")
    if not rows:
        sys.exit(1)


def fleurs(cfg, out, count):
    base = "https://huggingface.co/datasets/google/fleurs/resolve/main/data/"
    os.makedirs(out, exist_ok=True)
    tsv = urllib.request.urlopen(urllib.request.Request(f"{base}{cfg}/test.tsv", headers=UA), timeout=120).read().decode()
    refs = {}
    for r in csv.reader(io.StringIO(tsv), delimiter="\t", quoting=csv.QUOTE_NONE):
        if len(r) >= 3 and r[1].endswith(".wav"):
            refs.setdefault(r[1], r[2].strip())
    rows = []
    with urllib.request.urlopen(urllib.request.Request(f"{base}{cfg}/audio/test.tar.gz", headers=UA), timeout=300) as resp:
        with tarfile.open(fileobj=resp, mode="r|gz") as tar:
            for m in tar:
                name = os.path.basename(m.name)
                if m.isfile() and name in refs:
                    sec = to_wav(tar.extractfile(m).read(), os.path.join(out, name))
                    rows.append((name, refs[name], sec))
                    if len(rows) >= count:
                        break
    write_manifest(out, rows)


def _parquet_rows(repo, split_hint=("test", "train", "validation")):
    files = [f for f in list_repo_files(repo, repo_type="dataset") if f.endswith(".parquet")]
    for hint in split_hint:
        picked = sorted(f for f in files if hint in os.path.basename(f) or f"/{hint}/" in f)
        if picked:
            break
    else:
        picked = sorted(files)
    for f in picked:
        path = hf_hub_download(repo, f, repo_type="dataset")
        table = pq.ParquetFile(path)
        for batch in table.iter_batches(batch_size=16):
            for row in batch.to_pylist():
                yield row


def _audio_bytes(row):
    a = row.get("audio")
    if isinstance(a, dict):
        return a.get("bytes")
    return a


def _text(row, col=None):
    for k in ([col] if col else []) + ["text", "transcript_text", "sentence", "transcription", "transcript", "normalized_text"]:
        if k and isinstance(row.get(k), str):
            return row[k]
    return ""


def parquet(repo, out, count, col=None):
    """FILTER=column=substring keeps only rows whose column contains substring (any case)."""
    os.makedirs(out, exist_ok=True)
    fcol, _, fval = os.environ.get("FILTER", "").partition("=")
    rows = []
    for i, row in enumerate(_parquet_rows(repo)):
        if fcol and not any(v.lower() in str(row.get(fcol, "")).lower() for v in fval.split("|")):
            continue
        text = _text(row, col)
        data = _audio_bytes(row)
        if not text.strip() or not data:
            continue
        name = f"{i:05d}.wav"
        sec = to_wav(data, os.path.join(out, name))
        if sec < 1.0 or sec > 30.0:  # whisper's window; keep clips scoreable
            os.remove(os.path.join(out, name))
            continue
        rows.append((name, text, sec))
        if len(rows) >= count:
            break
    write_manifest(out, rows)


def tedlium(out, count):
    os.makedirs(out, exist_ok=True)
    rows = []
    for i, row in enumerate(_parquet_rows("distil-whisper/tedlium-long-form", ("test",))):
        name = f"ted{i:02d}.wav"
        sec = to_wav(_audio_bytes(row), os.path.join(out, name))
        rows.append((name, _text(row), sec))
        if len(rows) >= count:
            break
    write_manifest(out, rows)


def concat(repo, out, minutes):
    """Join a dataset's clips in their stored order into one long file.
    Only meaningful when the clips are consecutive parts of one recording
    (check with `peek` first)."""
    os.makedirs(out, exist_ok=True)
    parts, texts, total = [], [], 0.0
    tmp = os.path.join(out, "_parts")
    os.makedirs(tmp, exist_ok=True)
    for i, row in enumerate(_parquet_rows(repo)):
        data = _audio_bytes(row)
        if not data:
            continue
        p = os.path.join(tmp, f"{i:05d}.wav")
        total += to_wav(data, p)
        parts.append(p)
        texts.append(_text(row))
        if total >= minutes * 60:
            break
    lst = os.path.join(tmp, "list.txt")
    with open(lst, "w") as f:
        f.writelines(f"file '{os.path.abspath(p)}'\n" for p in parts)
    name = "long.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy",
                    os.path.join(out, name)], check=True)
    write_manifest(out, [(name, " ".join(texts), total)])


def labels(repo, col, show="", n=10):
    """Count values of one column (e.g. dialect) and print a few rows whose value contains `show`."""
    from collections import Counter
    c, shown = Counter(), 0
    for row in _parquet_rows(repo):
        v = str(row.get(col))
        c[v] += 1
        if show and show.lower() in v.lower() and shown < n:
            shown += 1
            print(f"  [{v}] {_text(row)[:200]}")
    for v, k in c.most_common():
        print(f"{k:6d}  {v}")


def peek(repo, n=25):
    for i, row in enumerate(_parquet_rows(repo)):
        data = _audio_bytes(row)
        sec = 0.0
        if data:
            sec = to_wav(data, "/tmp/peek.wav")
        keys = [k for k in row if k != "audio"]
        print(f"{i:3d} {sec:6.1f}s {keys} | {_text(row)[:160]}")
        if i + 1 >= n:
            break


if __name__ == "__main__":
    cmd, a = sys.argv[1], sys.argv[2:]
    if cmd == "fleurs":
        fleurs(a[0], a[1], int(a[2]))
    elif cmd == "parquet":
        parquet(a[0], a[1], int(a[2]), a[3] if len(a) > 3 else None)
    elif cmd == "tedlium":
        tedlium(a[0], int(a[1]))
    elif cmd == "concat":
        concat(a[0], a[1], float(a[2]))
    elif cmd == "labels":
        labels(a[0], a[1], a[2] if len(a) > 2 else "")
    elif cmd == "peek":
        peek(a[0], int(a[1]) if len(a) > 1 else 25)
    else:
        sys.exit(__doc__)
