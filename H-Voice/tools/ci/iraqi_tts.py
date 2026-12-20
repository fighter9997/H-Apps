"""Make a small SYNTHETIC test set of everyday Iraqi-dialect sentences with
the open-source Piper voice ar_JO-kareem (a computer voice, not a real Iraqi
speaker). It checks dialect spelling only; real voices will differ.

usage: python3 iraqi_tts.py VOICE.onnx OUT_DIR
"""
import os
import subprocess
import sys

SENTENCES = [
    "شلونك اليوم؟ إن شاء الله زين.",
    "هسه راح أروح للسوق وأرجع.",
    "شكو ماكو؟ ماكو شي جديد.",
    "اريد أحچي وياك بعدين.",
    "الجو اليوم كلش حار.",
    "اكو شغلة لازم نسويها باچر.",
    "هذا الموبايل غالي هواية.",
    "دز لي الملف على التلگرام.",
    "وين صرت؟ آني گاعد بالبيت.",
    "الحمد لله، كلشي تمام.",
    "خلي نلتقي بالمطعم الساعة ثمانية.",
    "ما عندي وقت هسه، بعدين أتصل بيك.",
]


def main(voice, out):
    os.makedirs(out, exist_ok=True)
    lines = []
    for i, s in enumerate(SENTENCES):
        name = f"iq{i:02d}.wav"
        subprocess.run(
            [sys.executable, "-m", "piper", "-m", voice, "-f", os.path.join(out, name)],
            input=s.encode("utf-8"),
            check=True,
        )
        lines.append(f"{name}\t{s}")
    with open(os.path.join(out, "manifest.tsv"), "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    print(f"{len(lines)} synthetic clips")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
