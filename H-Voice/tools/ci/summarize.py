"""Turn eval JSON files into a Markdown table (for the CI summary)."""
import json
import sys

print("| run | clips | WER | CER | speed (x realtime) | language check (s) | wrong language |")
print("| --- | ---: | ---: | ---: | ---: | ---: | ---: |")
system = ""
for p in sys.argv[1:]:
    try:
        r = json.load(open(p, encoding="utf-8"))
    except (OSError, ValueError):
        continue
    system = r.get("system", system)
    name = p.rsplit("/", 1)[-1].removesuffix(".json")
    print(f"| {name} | {r['clips']} | {r['wer']*100:.1f}% | {r['cer']*100:.1f}% "
          f"| {r['realtime_factor']:.2f} | {r.get('detect_secs', 0):.0f} | {r.get('wrong_language', 0)} |")
if system:
    print(f"\nwhisper.cpp build: `{system}`")
