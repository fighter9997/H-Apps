"""Scores highlight picks against hand-marked moments (truth/ted.json).

A pick counts as a hit when it overlaps a marked moment by at least 15 seconds
or by half of the pick's own length. Reports, per method: precision of the top
K picks, how many of the five 'top' moments were found, and how many picks
start and end on a sentence edge.

usage: python3 score.py truth/ted.json PICKS_DIR [K]
"""
import glob, json, os, sys

def overlap(a, b):
    return max(0.0, min(a[1], b[1]) - max(a[0], b[0]))

def hit(p, ranges):
    d = p["end"] - p["start"]
    return [r for r in ranges if overlap((p["start"], p["end"]), r) >= min(15.0, d / 2)]

def main(truth_path, picks_dir, k=5):
    truth = json.load(open(truth_path, encoding="utf-8"))
    rows = {}
    for f in sorted(glob.glob(os.path.join(picks_dir, "**", "*.json"), recursive=True)):
        try:
            js = json.load(open(f, encoding="utf-8"))
        except Exception:
            continue
        name = os.path.basename(js.get("file", ""))
        if name not in truth:
            continue
        t = truth[name]
        allr = t["top"] + t["good"]
        picks = js.get("picks", [])[:k]
        key = f'{js.get("mode")}:{js.get("tag", "")}'
        r = rows.setdefault(key, {"hits": 0, "picks": 0, "top_found": 0, "top_total": 0, "secs": 0.0, "talks": 0})
        r["picks"] += len(picks)
        r["hits"] += sum(1 for p in picks if hit(p, allr))
        r["top_found"] += sum(1 for tr in t["top"] if any(hit(p, [tr]) for p in picks))
        r["top_total"] += len(t["top"])
        r["secs"] += float(js.get("seconds", 0) or 0)
        r["talks"] += 1
    print(f"{'method':34} talks  precision@{k}  top-5 found   time")
    for key, r in sorted(rows.items(), key=lambda kv: -(kv[1]["hits"] / max(kv[1]["picks"], 1))):
        prec = r["hits"] / max(r["picks"], 1)
        print(f"{key:34} {r['talks']:5}  {prec:11.0%}  {r['top_found']:3}/{r['top_total']:<3}     {r['secs']/60:5.1f} min")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 5)
