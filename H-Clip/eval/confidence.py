"""Does the app's "not sure" mark catch the wrong words? (CI only)

usage: python3 confidence.py NAME[+SECOND] [NAME[+SECOND] ...]

Reads results/NAME.json (reference text per file, from asr.py --json-out)
and results/NAME-<file>.json (the app's words with their confidence p,
written by app_cli.js). Each word the app heard is lined up with the
reference by edit distance; a word is wrong when it was swapped for another
word or added. For several thresholds it prints:

  caught   share of wrong words the app marks (p below the threshold)
  marked   share of all words the app marks (what the user has to check)
  after    word error rate left if the user fixes every marked word
           (words the app missed entirely stay counted as errors)

With +SECOND (another asr.py --json-out run on the same files, by a second
model), a word also counts as marked when the second model heard something
else there. The table is printed for that mark alone and for "p below the
threshold or the second model disagrees".
"""
import json
import os
import sys

import textnorm

THRESHOLDS = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]


def align(ref, hyp):
    """Edit-distance alignment. Returns (wrong flags per hyp token, deletions)."""
    n, m = len(ref), len(hyp)
    d = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        d[i][0] = i
    for j in range(m + 1):
        d[0][j] = j
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            d[i][j] = min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (ref[i - 1] != hyp[j - 1]))
    wrong = [False] * m
    dels = 0
    i, j = n, m
    # On ties take a match, then an added or a missed word, then a swap, so a
    # right word is not called wrong just to line the rest up.
    while i > 0 or j > 0:
        if i > 0 and j > 0 and ref[i - 1] == hyp[j - 1] and d[i][j] == d[i - 1][j - 1]:
            i, j = i - 1, j - 1
        elif j > 0 and d[i][j] == d[i][j - 1] + 1:
            wrong[j - 1] = True
            j -= 1
        elif i > 0 and d[i][j] == d[i - 1][j] + 1:
            dels += 1
            i -= 1
        else:
            wrong[j - 1] = True
            i, j = i - 1, j - 1
    return wrong, dels


def tokens(words):
    toks, owner = [], []
    for k, w in enumerate(words):
        for t in textnorm.normalize(w.get("text", "")).split():
            toks.append(t)
            owner.append(k)
    return toks, owner


def score_file(ref_text, words, second=None):
    """One file -> (list of (p, wrong, errors, disagrees) per app word, deletions, ref word count)."""
    toks, owner = tokens(words)
    ref = textnorm.normalize(ref_text).split()
    if len(ref) * len(toks) > 4e7:  # too long for this alignment; skip
        return None
    wrong_tok, dels = align(ref, toks)
    bad = [False] * len(words)
    errs = [0] * len(words)
    for t, k in enumerate(owner):
        if wrong_tok[t]:
            bad[k] = True
            errs[k] += 1
    differ = [False] * len(words)
    if second is not None:
        other = tokens(second)[0]
        if len(other) * len(toks) <= 4e7:
            # the second model is the "reference" here: a word it did not hear the same is marked
            diff_tok, _ = align(other, toks)
            for t, k in enumerate(owner):
                if diff_tok[t]:
                    differ[k] = True
    rows = []
    for k, w in enumerate(words):
        if not textnorm.normalize(w.get("text", "")).split():
            continue  # punctuation only: nothing to score
        rows.append((w.get("p"), bad[k], errs[k], differ[k]))
    return rows, dels, len(ref)


def summarize(name, rows, dels, refw, skipped, second=False):
    no_p = sum(1 for r in rows if r[0] is None)
    total = len(rows)
    wrong = sum(1 for r in rows if r[1])
    errs = sum(r[2] for r in rows) + dels
    lines = [f"CONF {name}: words={total} wrong={wrong} missed={dels} WER={errs / max(refw, 1):.1%} no_p={no_p} skipped_files={skipped}"]
    table = []

    def line(label, marked):
        caught = sum(1 for r in marked if r[1])
        fixed = sum(r[2] for r in marked if r[1])
        after = (errs - fixed) / max(refw, 1)
        table.append({"mark": label, "caught": caught / max(wrong, 1), "marked": len(marked) / max(total, 1), "after": after})
        lines.append(f"  {label}: caught {caught / max(wrong, 1):.0%} of wrong words, marks {len(marked) / max(total, 1):.0%} of words, WER after fixing {after:.1%}")

    for t in THRESHOLDS:
        line(f"p<{t:.1f}", [r for r in rows if r[0] is not None and r[0] < t])
    if second:
        line("second model disagrees", [r for r in rows if r[3]])
        for t in THRESHOLDS:
            line(f"p<{t:.1f} or disagrees", [r for r in rows if r[3] or (r[0] is not None and r[0] < t)])
    return lines, {"words": total, "wrong": wrong, "missed": dels, "wer": errs / max(refw, 1), "table": table}


def main():
    out = {}
    for arg in sys.argv[1:]:
        name, _, second = arg.partition("+")
        res = json.load(open(os.path.join("results", name + ".json"), encoding="utf-8"))
        rows, dels, refw, skipped = [], 0, 0, 0
        for it in res["items"]:
            path = os.path.join("results", f"{name}-{os.path.splitext(it['file'])[0]}.json")
            if not os.path.exists(path):
                skipped += 1
                continue
            words = json.load(open(path, encoding="utf-8")).get("transcription", [])
            other = None
            if second:
                p2 = os.path.join("results", f"{second}-{os.path.splitext(it['file'])[0]}.json")
                other = json.load(open(p2, encoding="utf-8")).get("transcription", []) if os.path.exists(p2) else []
            r = score_file(it["ref"], words, other)
            if r is None:
                skipped += 1
                continue
            rows += r[0]
            dels += r[1]
            refw += r[2]
        lines, out[arg] = summarize(arg, rows, dels, refw, skipped, bool(second))
        print("\n".join(lines), flush=True)
        if os.environ.get("GITHUB_STEP_SUMMARY"):
            with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
                f.write("```\n" + "\n".join(lines) + "\n```\n\n")
    with open(os.path.join("results", "confidence.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1)


if __name__ == "__main__":
    main()
