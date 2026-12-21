"""Download a small part of Google's FLEURS test set (real people reading
sentences, CC-BY-4.0) for one language, and write a manifest for
`hvoice-cli eval`: one line per clip, "file<TAB>reference text".

usage: python3 fleurs.py LANG_CONFIG OUT_DIR COUNT    e.g. ar_eg data/ar 40
"""
import csv
import io
import os
import sys
import tarfile
import urllib.request

BASE = "https://huggingface.co/datasets/google/fleurs/resolve/main/data/"


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "H-Voice-CI"})
    return urllib.request.urlopen(req, timeout=120)


def main(cfg, out, count):
    os.makedirs(out, exist_ok=True)
    tsv = fetch(f"{BASE}{cfg}/test.tsv").read().decode("utf-8")
    rows = list(csv.reader(io.StringIO(tsv), delimiter="\t", quoting=csv.QUOTE_NONE))
    # columns: id, file name, raw transcription, normalised transcription, ...
    refs = {}
    for r in rows:
        if len(r) >= 3 and r[1].endswith(".wav"):
            refs.setdefault(r[1], r[2].strip())
    got = []
    with fetch(f"{BASE}{cfg}/audio/test.tar.gz") as resp:
        with tarfile.open(fileobj=resp, mode="r|gz") as tar:
            for m in tar:
                name = os.path.basename(m.name)
                # Take the first COUNT clips in the archive's own order, so we
                # never have to read the whole archive.
                if m.isfile() and name in refs:
                    data = tar.extractfile(m).read()
                    with open(os.path.join(out, name), "wb") as f:
                        f.write(data)
                    got.append(name)
                    if len(got) >= count:
                        break
    with open(os.path.join(out, "manifest.tsv"), "w", encoding="utf-8") as f:
        for name in sorted(got):
            f.write(f"{name}\t{refs[name]}\n")
    print(f"{cfg}: {len(got)} clips")
    if not got:
        sys.exit(1)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]))
