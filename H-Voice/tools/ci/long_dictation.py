"""A long dictation, the way people really talk to H! Voice: one recording of
real people reading one sentence after another, with short pauses, as long
as the app allows by default (about two minutes).

  make  MANIFEST AUDIO_DIR OUT.wav OUT.txt [SECONDS]   joins clips from a FLEURS manifest
  check OUT.txt RESULT.json [OVERALL EACH END]        fails if words are missing

OVERALL, EACH and END are the least share of a sentence's words that must be
heard over all, in every sentence, and in the last two (default 0.75 0.5 0.6;
Arabic needs lower ones, since the model hears Arabic less well even in short clips).

The check fails when the transcript is cut short or a part is left out:
it needs most of the words of every sentence, and above all of the last
ones, because a cut usually loses the end.
"""
import json
import re
import struct
import sys
import unicodedata


def read_wav(path):
    with open(path, "rb") as f:
        data = f.read()
    if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise SystemExit(f"{path}: not a WAV file")
    fmt = None
    pos = 12
    while pos + 8 <= len(data):
        cid, size = data[pos:pos + 4], struct.unpack("<I", data[pos + 4:pos + 8])[0]
        body = data[pos + 8:pos + 8 + size]
        if cid == b"fmt ":
            tag, ch, rate, _, _, bits = struct.unpack("<HHIIHH", body[:16])
            if tag == 0xFFFE:  # extensible: the real format is in the sub-format
                tag = struct.unpack("<H", body[24:26])[0]
            fmt = (tag, ch, rate, bits)
        elif cid == b"data" and fmt:
            tag, ch, rate, bits = fmt
            if tag == 1 and bits == 16:
                vals = [v / 32768 for v in struct.unpack(f"<{len(body) // 2}h", body[:len(body) // 2 * 2])]
            elif tag == 3 and bits == 32:
                vals = list(struct.unpack(f"<{len(body) // 4}f", body[:len(body) // 4 * 4]))
            else:
                raise SystemExit(f"{path}: format {tag}/{bits} bits not handled")
            if ch > 1:
                vals = [sum(vals[i:i + ch]) / ch for i in range(0, len(vals) - ch + 1, ch)]
            return vals, rate
        pos += 8 + size + (size & 1)
    raise SystemExit(f"{path}: no audio")


def write_wav(path, vals, rate):
    pcm = struct.pack(f"<{len(vals)}h", *(max(-32768, min(32767, int(v * 32767))) for v in vals))
    head = b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVEfmt " + struct.pack(
        "<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16) + b"data" + struct.pack("<I", len(pcm))
    with open(path, "wb") as f:
        f.write(head + pcm)


def words(text):
    text = unicodedata.normalize("NFKC", text).lower()
    # Arabic: the same word with or without short vowels, tatweel or alef/ya/ta forms.
    text = re.sub("[\u064B-\u0652\u0670\u0640]", "", text)
    text = text.translate(str.maketrans("أإآٱىة", "اااايه"))
    return re.findall(r"[^\W_]+", text)


def make(manifest, audio_dir, out_wav, out_txt, seconds=110.0):
    rows = [l.rstrip("\n").split("\t", 1) for l in open(manifest, encoding="utf-8") if "\t" in l]
    joined, rate, refs = [], None, []
    for name, ref in rows:
        vals, r = read_wav(f"{audio_dir}/{name}")
        if rate is None:
            rate = r
        if r != rate:
            continue
        joined += vals + [0.0] * int(rate * 0.8)
        refs.append(ref)
        if len(joined) / rate >= seconds:
            break
    secs = len(joined) / rate
    if secs < seconds * 0.8:
        raise SystemExit(f"only {secs:.0f} s of audio from {len(refs)} clips")
    write_wav(out_wav, joined, rate)
    with open(out_txt, "w", encoding="utf-8") as f:
        f.write("\n".join(refs) + "\n")
    print(f"{out_wav}: {secs:.0f} s, {len(refs)} sentences")


def check(ref_txt, result_json, overall=0.75, each=0.5, end=0.6):
    refs = [l.strip() for l in open(ref_txt, encoding="utf-8") if l.strip()]
    res = json.load(open(result_json, encoding="utf-8"))
    res = res.get("result", res)  # the app's --self-test wraps it as {"ok": ..., "result": {...}}
    if "text" not in res:
        raise SystemExit(f"FAIL: no transcript: {json.dumps(res, ensure_ascii=False)[:300]}")
    heard = set(words(res["text"]))
    rows, bad = [], []
    for i, ref in enumerate(refs, 1):
        w = [x for x in words(ref) if len(x) > 2] or words(ref)
        got = sum(1 for x in w if x in heard) / max(1, len(w))
        rows.append(got)
        if got < each:
            bad.append(f"sentence {i} of {len(refs)}: {got:.0%} of its words")
    total = sum(rows) / len(rows)
    last = sum(rows[-2:]) / len(rows[-2:])
    print(f"heard: {res['text'][:300]} … {res['text'][-300:]}")
    print(f"{len(refs)} sentences, {res.get('audio_secs', 0):.0f} s: {total:.0%} of the words heard, "
          f"last two sentences {last:.0%}, took {res.get('elapsed_ms', 0) / 1000:.0f} s")
    if bad or total < overall or last < end:
        raise SystemExit("FAIL: the long dictation lost words: " + ("; ".join(bad) or f"{total:.0%} overall, end {last:.0%}"))
    print("ok")


if __name__ == "__main__":
    if len(sys.argv) >= 6 and sys.argv[1] == "make":
        make(*sys.argv[2:6], *(float(x) for x in sys.argv[6:7]))
    elif len(sys.argv) in (4, 7) and sys.argv[1] == "check":
        check(sys.argv[2], sys.argv[3], *(float(x) for x in sys.argv[4:7]))
    else:
        raise SystemExit(__doc__)
