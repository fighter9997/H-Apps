"""Word and character error rate for the accuracy tests.

Arabic is normalised first (no diacritics, one form of alef, ...) so we
measure recognition, not spelling style. Same rules as H! Voice.
English is lower-cased, punctuation dropped, and a few spoken forms are
unified.
"""

_MAP = {
    "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا",
    "ى": "ي", "ة": "ه", "ؤ": "و", "ئ": "ي",
    "گ": "ك", "ڤ": "ف", "پ": "ب", "چ": "ج",
}
_EN = {
    "okay": "ok", "mr": "mister", "mrs": "missus", "dr": "doctor",
    "percent": "%", "gonna": "going to", "wanna": "want to",
}


def normalize(s: str) -> str:
    out = []
    for c in s:
        o = ord(c)
        if 0x064B <= o <= 0x065F or o in (0x0670, 0x0640) or 0x06D6 <= o <= 0x06ED:
            continue
        c = _MAP.get(c, c)
        if "٠" <= c <= "٩":
            c = str(o - 0x0660)
        elif "۰" <= c <= "۹":
            c = str(o - 0x06F0)
        elif c == "%":
            c = " % "
        elif c in ("'", "’"):
            c = "'"  # keep English contractions together
        elif not c.isalnum():
            c = " "
        out.append(c.lower())
    words = []
    for w in "".join(out).split():
        w = w.strip("'")
        if w:
            words.extend(_EN.get(w, w).split())
    return " ".join(words)


def _ed(a, b):
    prev = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        cur = [i] + [0] * len(b)
        ai = a[i - 1]
        for j in range(1, len(b) + 1):
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ai != b[j - 1]))
        prev = cur
    return prev[len(b)]


def counts(ref: str, hyp: str):
    r, h = normalize(ref), normalize(hyp)
    rw, hw = r.split(), h.split()
    rc, hc = r.replace(" ", ""), h.replace(" ", "")
    # Character distance on very long texts is slow in pure Python; long-form
    # files are scored on words only.
    ce = _ed(rc, hc) if len(rc) * len(hc) < 4e7 else None
    return {"we": _ed(rw, hw), "w": len(rw), "ce": ce if ce is not None else 0, "c": len(rc) if ce is not None else 0}


def add(total, c):
    for k, v in c.items():
        total[k] = total.get(k, 0) + v
    return total


def rates(t):
    return (t.get("we", 0) / max(t.get("w", 0), 1), t.get("ce", 0) / max(t.get("c", 0), 1))


if __name__ == "__main__":
    assert normalize("مَدْرَسَةٌ") == "مدرسه"
    assert normalize("إلى أين؟") == "الي اين"
    assert normalize("أگلك ٣ مرات") == "اكلك 3 مرات"
    assert normalize("Hello, WORLD! It's okay.") == "hello world it's ok"
    c = counts("the cat sat", "the cat sat down")
    assert c["we"] == 1 and c["w"] == 3
    print("textnorm ok")
