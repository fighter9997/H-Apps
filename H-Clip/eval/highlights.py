"""Pick short-clip highlights from a long transcript (CI experiment).

usage:
  python3 highlights.py sentences WHISPER_JSON          print numbered sentences
  python3 highlights.py heur WHISPER_JSON OUT.json [K]
  python3 highlights.py llm-pick WHISPER_JSON OUT.json MODEL_TAG [K]
  python3 highlights.py llm-score WHISPER_JSON OUT.json MODEL_TAG [K]

LLM modes talk to a llama-server already running on $LLM_URL
(default http://127.0.0.1:8080).
"""
import json
import math
import os
import re
import sys
import time
import urllib.request
from collections import Counter

MIN_S, TARGET_S, MAX_S = 20.0, 45.0, 75.0
END_PUNCT = re.compile(r"[.!?؟。…]\s*$")

HOOK_EN = ["why", "how", "what if", "imagine", "the truth", "secret", "never", "nobody", "everyone",
           "the problem", "here's", "turns out", "the reason", "i realized", "most people", "you know what",
           "let me tell", "the biggest", "the worst", "the best", "mistake", "stop", "you have to"]
HOOK_AR = ["ليش", "شلون", "شنو", "لماذا", "كيف", "تخيل", "تخيلوا", "السر", "الحقيقة", "أبدا", "ابد", "محد",
           "الكل", "المشكلة", "اكتشفت", "أغلب الناس", "اغلب الناس", "خلي اكلك", "خليني اكلك", "أكبر", "اكبر",
           "أسوأ", "اسوأ", "أفضل", "افضل", "غلط", "لازم", "والله", "صدق"]


# ---------- transcript -> sentences ----------

def load_segments(path):
    js = json.load(open(path, encoding="utf-8"))
    segs = []
    for s in js["transcription"]:
        t = s["text"].strip()
        if t:
            segs.append({"start": s["offsets"]["from"] / 1000, "end": s["offsets"]["to"] / 1000, "text": t})
    return segs


def sentences(segs, max_len=30.0):
    """Merge whisper segments into sentences (ends on . ! ? ؟), capped at max_len seconds."""
    out, cur = [], None
    for s in segs:
        if cur is None:
            cur = dict(s)
        else:
            cur["end"] = s["end"]
            cur["text"] += " " + s["text"]
        if END_PUNCT.search(cur["text"]) or cur["end"] - cur["start"] >= max_len:
            out.append(cur)
            cur = None
    if cur:
        out.append(cur)
    for i, s in enumerate(out):
        s["id"] = i
    return out


# ---------- candidate windows ----------

def windows(sents):
    """For each start sentence, the window that ends on a sentence end, lasts MIN_S..MAX_S, nearest TARGET_S."""
    cands = []
    for i in range(len(sents)):
        best = None
        for j in range(i, len(sents)):
            d = sents[j]["end"] - sents[i]["start"]
            if d > MAX_S:
                break
            if d >= MIN_S:
                cost = abs(d - TARGET_S)
                if best is None or cost < best[0]:
                    best = (cost, j)
        if best:
            cands.append((i, best[1]))
    return cands


def text_of(sents, i, j):
    return " ".join(s["text"] for s in sents[i:j + 1])


def tokens(t):
    return re.findall(r"[\w']+", t.lower())


def heur_score(sents, i, j, df, ndocs):
    first = sents[i]["text"].lower()
    t = text_of(sents, i, j)
    words = tokens(t)
    dur = sents[j]["end"] - sents[i]["start"]
    hook = sum(1 for h in HOOK_EN + HOOK_AR if h in first) + (1.5 if "?" in first or "؟" in first else 0)
    hook += 0.5 if re.search(r"\d", first) else 0
    complete = 1.0 if END_PUNCT.search(sents[j]["text"]) else 0.0
    rate = len(words) / max(dur, 1)
    pace = -abs(rate - 2.6)  # words per second, lively but clear
    emo = t.count("!") + t.lower().count("laugh") + t.count("ههه")
    tf = Counter(words)
    sal = sum(c * math.log(ndocs / (1 + df.get(w, 0))) for w, c in tf.items() if len(w) > 3) / max(len(words), 1)
    starts_mid = 1.0 if re.match(r"^(and|but|so|because|which|that|و|بس|لأن|لان|اللي)\b", first) else 0.0
    return 1.2 * hook + 1.0 * complete + 0.4 * pace + 0.6 * emo + 1.5 * sal - 1.0 * starts_mid


def doc_freq(sents):
    df = Counter()
    for s in sents:
        df.update(set(tokens(s["text"])))
    return df, max(len(sents), 2)


def pick_non_overlapping(scored, k, sents):
    chosen = []
    for sc, i, j, extra in sorted(scored, key=lambda x: -x[0]):
        if any(not (j < a or i > b) for _, a, b, _ in chosen):
            continue
        chosen.append((sc, i, j, extra))
        if len(chosen) >= k:
            break
    out = []
    for sc, i, j, extra in chosen:
        out.append({"start": round(sents[i]["start"], 2), "end": round(sents[j]["end"], 2),
                    "dur": round(sents[j]["end"] - sents[i]["start"], 1), "score": round(sc, 3),
                    "first_id": i, "last_id": j, "text": text_of(sents, i, j)[:400], **extra})
    return out


def heur(sents, k):
    df, n = doc_freq(sents)
    scored = [(heur_score(sents, i, j, df, n), i, j, {}) for i, j in windows(sents)]
    return pick_non_overlapping(scored, k, sents)


# ---------- LLM ----------

def chat(messages, schema, max_tokens=900):
    url = os.environ.get("LLM_URL", "http://127.0.0.1:8080") + "/v1/chat/completions"
    body = {"messages": messages, "temperature": 0.2, "max_tokens": max_tokens,
            "response_format": {"type": "json_schema", "json_schema": {"name": "out", "schema": schema}},
            "chat_template_kwargs": {"enable_thinking": False}}
    req = urllib.request.Request(url, json.dumps(body).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=1800) as r:
        js = json.load(r)
    txt = js["choices"][0]["message"]["content"]
    return json.loads(txt), js.get("usage", {})


SYSTEM = ("You are a senior short-form video editor. You pick moments from long videos (podcasts, talks, "
          "lessons) that work as standalone vertical clips on TikTok, Reels and Shorts. A great clip opens with "
          "a hook in its first sentence, makes sense without the rest of the video, and ends on a payoff "
          "(a punchline, an insight, a surprising fact or a strong emotion). It must start at the start of a "
          "sentence and end at the end of one. Never pick greetings, sponsor reads, or housekeeping.")


def fit(sents, i, j):
    """Grow or trim a sentence range to MIN_S..MAX_S."""
    while sents[j]["end"] - sents[i]["start"] < MIN_S and (j + 1 < len(sents) or i > 0):
        if j + 1 < len(sents):
            j += 1
        else:
            i -= 1
    while sents[j]["end"] - sents[i]["start"] > MAX_S and j > i:
        j -= 1
    return i, j


def llm_pick(sents, k):
    """Show the model numbered sentences in ~7 minute windows; it returns ranges and scores."""
    schema = {"type": "object", "properties": {"clips": {"type": "array", "maxItems": 3, "items": {
        "type": "object", "properties": {
            "first": {"type": "integer"}, "last": {"type": "integer"},
            "score": {"type": "integer", "minimum": 1, "maximum": 10}, "title": {"type": "string"}},
        "required": ["first", "last", "score", "title"]}}}, "required": ["clips"]}
    scored, usage, step = [], Counter(), 7 * 60
    w_start = sents[0]["start"] if sents else 0
    while sents and w_start < sents[-1]["end"]:
        block = [s for s in sents if w_start - 30 <= s["start"] < w_start + step]
        w_start += step
        if not block:
            continue
        lines = "\n".join(f"[{s['id']}] ({s['end']-s['start']:.0f}s) {s['text']}" for s in block)
        user = (f"Transcript part, one sentence per line as [id] (seconds) text:\n{lines}\n\n"
                f"Pick up to 3 of the best clips in this part. Each clip is a range of sentence ids "
                f"(first..last) lasting {int(MIN_S)}-{int(MAX_S)} seconds in total. Score each 1-10 for how "
                f"well it would do as a short clip; use low scores if nothing here is good. Write the title in "
                f"the transcript's language.")
        try:
            out, u = chat([{"role": "system", "content": SYSTEM}, {"role": "user", "content": user}], schema)
        except Exception as e:
            print("LLM error:", e)
            continue
        usage.update({k2: v for k2, v in u.items() if isinstance(v, int)})
        ids = {s["id"] for s in block}
        for c in out.get("clips", []):
            i, j = int(c["first"]), int(c["last"])
            if i not in ids or j not in ids or j < i:
                continue
            i, j = fit(sents, i, j)
            scored.append((float(c["score"]), i, j, {"title": c.get("title", "")}))
    return pick_non_overlapping(scored, k, sents), dict(usage)


def llm_score(sents, k):
    """Rate pre-cut candidates (best per 30 s slot, top 40 by the heuristic) in batches of 5."""
    df, n = doc_freq(sents)
    slots = {}
    for i, j in windows(sents):
        sc = heur_score(sents, i, j, df, n)
        key = int(sents[i]["start"] // 30)
        if key not in slots or sc > slots[key][0]:
            slots[key] = (sc, i, j)
    pool = sorted(slots.values(), key=lambda x: -x[0])[:40]
    schema = {"type": "object", "properties": {"ratings": {"type": "array", "items": {
        "type": "object", "properties": {"n": {"type": "integer"},
                                         "score": {"type": "integer", "minimum": 1, "maximum": 10}},
        "required": ["n", "score"]}}}, "required": ["ratings"]}
    scored, usage = [], Counter()
    for b in range(0, len(pool), 5):
        batch = pool[b:b + 5]
        listing = "\n\n".join(f"Clip {m+1}: {text_of(sents, i, j)}" for m, (_, i, j) in enumerate(batch))
        user = (f"Here are {len(batch)} candidate clips cut from one long video.\n\n{listing}\n\n"
                f"Rate every clip 1-10 for how well it would do on its own as a short vertical video: hook in "
                f"the first sentence, makes sense alone, clear payoff. Be strict: most clips are 3-6.")
        try:
            out, u = chat([{"role": "system", "content": SYSTEM}, {"role": "user", "content": user}], schema, 300)
        except Exception as e:
            print("LLM error:", e)
            continue
        usage.update({k2: v for k2, v in u.items() if isinstance(v, int)})
        got = {int(r["n"]): int(r["score"]) for r in out.get("ratings", [])}
        for m, (hs, i, j) in enumerate(batch):
            if m + 1 in got:
                scored.append((got[m + 1] + 0.01 * hs, i, j, {"llm": got[m + 1]}))
    return pick_non_overlapping(scored, k, sents), dict(usage)


def main():
    mode, path = sys.argv[1], sys.argv[2]
    sents = sentences(load_segments(path))
    if mode == "sentences":
        for s in sents:
            m, sec = divmod(s["start"], 60)
            print(f"[{s['id']}] {int(m):02d}:{sec:04.1f}-{s['end']:.0f}s {s['text']}")
        return
    out_path = sys.argv[3]
    t = time.time()
    if mode == "heur":
        k = int(sys.argv[4]) if len(sys.argv) > 4 else 5
        picks, usage, tag = heur(sents, k), {}, "heur"
    else:
        tag = sys.argv[4]
        k = int(sys.argv[5]) if len(sys.argv) > 5 else 5
        picks, usage = (llm_pick if mode == "llm-pick" else llm_score)(sents, k)
    dt = time.time() - t
    res = {"mode": mode, "tag": tag, "file": os.path.basename(path), "seconds": round(dt, 1),
           "usage": usage, "sentences": len(sents), "picks": picks}
    json.dump(res, open(out_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"PICKS {mode} {tag} {os.path.basename(path)} in {dt:.0f}s usage={usage}")
    for p in picks:
        print(f"  {p['start']:7.1f}-{p['end']:7.1f} ({p['dur']}s) score={p['score']} {p.get('title','')} | {p['text'][:160]}")


if __name__ == "__main__":
    main()
