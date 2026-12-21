"""Fail CI when accuracy drops below agreed limits.
usage: python3 check_eval.py RESULT.json MAX_WER MAX_WRONG_LANG"""
import json
import sys

r = json.load(open(sys.argv[1], encoding="utf-8"))
max_wer = float(sys.argv[2])
max_wrong = int(sys.argv[3])
ok = r["clips"] > 0 and r["wer"] <= max_wer and r.get("wrong_language", 0) <= max_wrong
print(f"{sys.argv[1]}: WER {r['wer']*100:.1f}% (limit {max_wer*100:.0f}%), wrong language {r.get('wrong_language',0)} (limit {max_wrong}) -> {'OK' if ok else 'FAIL'}")
sys.exit(0 if ok else 1)
