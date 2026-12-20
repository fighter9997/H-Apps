"""Turn eval JSON files into a Markdown table (for the CI summary)."""
import json
import sys

print("| run | clips | WER | CER | speed (x realtime) | wrong language |")
print("| --- | ---: | ---: | ---: | ---: | ---: |")
for p in sys.argv[1:]:
    r = json.load(open(p, encoding="utf-8"))
    name = p.rsplit("/", 1)[-1].removesuffix(".json")
    print(f"| {name} | {r['clips']} | {r['wer']*100:.1f}% | {r['cer']*100:.1f}% | {r['realtime_factor']:.2f} | {r.get('wrong_language', 0)} |")
