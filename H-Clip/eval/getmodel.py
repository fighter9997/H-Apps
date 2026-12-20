"""Download one GGUF file from a Hugging Face repo (CI only).

usage: python3 getmodel.py REPO OUT_DIR   -> prints the local path
Prefers Q4_K_M, then Q4_0, then Q8_0; never the vision projector.
"""
import sys

from huggingface_hub import hf_hub_download, list_repo_files

repo, out = sys.argv[1], sys.argv[2]
files = [f for f in list_repo_files(repo) if f.endswith(".gguf") and "mmproj" not in f.lower()]
for want in ("Q4_K_M", "Q4_0", "Q8_0", ""):
    picked = sorted((f for f in files if want.lower() in f.lower()), key=lambda f: (f.count("/"), len(f), f))
    if picked:
        break
if not files:
    sys.exit(f"no gguf in {repo}")
path = hf_hub_download(repo, picked[0], local_dir=out)
print(path)
