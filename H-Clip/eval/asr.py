"""Transcribe a manifest with whisper.cpp and score it (CI only).

usage: python3 asr.py NAME MODEL DIR LANG [--prompt TEXT] [--limit N] [--extra "whisper args"]

Prints one RESULT line (WER, CER, speed) and per-file reference/hypothesis
pairs, and writes results/NAME.json.
"""
import argparse
import json
import os
import shlex
import subprocess
import time

import textnorm

CLI = os.environ.get("WHISPER_CLI", "whisper.cpp/build/bin/whisper-cli")


def transcribe(model, wav, lang, prompt=None, extra="", out_base=None):
    args = [CLI, "-m", model, "-f", wav, "-t", str(os.cpu_count()), "-l", lang, "-np"]
    if prompt:
        args += ["--prompt", prompt]
    if out_base:
        args += ["-ojf", "-of", out_base]
    args += shlex.split(extra)
    t = time.time()
    p = subprocess.run(args, capture_output=True, text=True)
    dt = time.time() - t
    if p.returncode != 0:
        raise RuntimeError(p.stderr[-800:])
    if out_base:
        with open(out_base + ".json", encoding="utf-8") as f:
            js = json.load(f)
        text = " ".join(s["text"].strip() for s in js["transcription"])
    else:
        # stdout lines look like "[00:00:00.000 --> 00:00:05.000]  text"
        text = " ".join(line.split("]", 1)[-1].strip() for line in p.stdout.splitlines() if line.strip())
    return text, dt


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("name")
    ap.add_argument("model")
    ap.add_argument("dir")
    ap.add_argument("lang")
    ap.add_argument("--prompt")
    ap.add_argument("--limit", type=int, default=10**9)
    ap.add_argument("--extra", default="")
    ap.add_argument("--json-out", action="store_true", help="keep whisper JSON (word times) next to results")
    a = ap.parse_args()
    os.makedirs("results", exist_ok=True)
    rows = [l.rstrip("\n").split("\t") for l in open(os.path.join(a.dir, "manifest.tsv"), encoding="utf-8")]
    rows = rows[: a.limit]
    total, audio, spent, items, wrong_lang = {}, 0.0, 0.0, [], 0
    for name, ref, sec in rows:
        out_base = os.path.join("results", f"{a.name}-{os.path.splitext(name)[0]}") if a.json_out else None
        try:
            hyp, dt = transcribe(a.model, os.path.join(a.dir, name), a.lang, a.prompt, a.extra, out_base)
        except Exception as e:  # keep going; a failed file counts as all words wrong
            print(f"FAILED {name}: {e}")
            hyp, dt = "", 0.0
        c = textnorm.counts(ref, hyp)
        textnorm.add(total, c)
        audio += float(sec)
        spent += dt
        # Arabic set answered in Latin script (or the other way) = wrong language
        is_ar_ref = any("\u0600" <= ch <= "\u06ff" for ch in ref)
        is_ar_hyp = any("\u0600" <= ch <= "\u06ff" for ch in hyp)
        if hyp and is_ar_ref != is_ar_hyp:
            wrong_lang += 1
        items.append({"file": name, "sec": float(sec), "ref": ref, "hyp": hyp, "time": dt, **c})
        w = c["we"] / max(c["w"], 1)
        print(f"--- {name} {float(sec):.1f}s in {dt:.1f}s  WER {w:.0%}  words ref={len(ref.split())} hyp={len(hyp.split())}\n  REF: {ref[:400]}\n  HYP: {hyp[:400]}\n  HYP END: {hyp[-300:]}", flush=True)
    wer, cer = textnorm.rates(total)
    rtf = spent / max(audio, 1e-9)
    res = {"name": a.name, "model": os.path.basename(a.model), "lang": a.lang, "prompt": a.prompt,
           "files": len(rows), "audio_min": audio / 60, "wer": wer, "cer": cer, "rtf": rtf,
           "wrong_lang": wrong_lang, "items": items}
    with open(os.path.join("results", a.name + ".json"), "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
    line = (f"RESULT {a.name}: files={len(rows)} audio={audio/60:.1f}min WER={wer:.1%} CER={cer:.1%} "
            f"speed={rtf:.2f}x-realtime wrong_lang={wrong_lang}")
    print(line)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write(line + "\n\n")


if __name__ == "__main__":
    main()
