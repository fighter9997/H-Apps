#!/usr/bin/env bash
# Builds the two offline engines H! Clip runs: whisper-cli (speech to text,
# whisper.cpp) and llama-server (optional clip scoring, llama.cpp), and puts
# each with its libraries in engines/<platform>-<arch>/{whisper,llama}.
# The two projects carry different copies of ggml, so they get a folder each.
#
# usage: tools/build-engines.sh <whisper tag> <llama tag> <out dir>
# On x64 every CPU feature level is built and the best one is picked at run
# time, so the app runs on old and new processors alike. On Apple silicon the
# default Metal + Accelerate build is used.
set -euo pipefail
WTAG=$1; LTAG=$2; OUT=$3
WORK=${WORK:-$PWD/.engines-build}
mkdir -p "$WORK" "$OUT/whisper" "$OUT/llama"
OUT=$(cd "$OUT" && pwd)

os=$(uname -s); arch=$(uname -m)
common=(-DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=ON -DGGML_NATIVE=OFF)
case "$os" in
  Linux)  common+=(-DCMAKE_INSTALL_RPATH='$ORIGIN' -DCMAKE_BUILD_WITH_INSTALL_RPATH=ON) ;;
  Darwin) common+=(-DCMAKE_INSTALL_RPATH='@loader_path' -DCMAKE_BUILD_WITH_INSTALL_RPATH=ON -DCMAKE_OSX_DEPLOYMENT_TARGET=12.0) ;;
esac
if [ "$arch" = x86_64 ] || [ "$arch" = AMD64 ] || [[ "$os" == MINGW* || "$os" == MSYS* ]]; then
  common+=(-DGGML_BACKEND_DL=ON -DGGML_CPU_ALL_VARIANTS=ON)
  # Metal and the BLAS backend are Apple-silicon-only here.
  [ "$os" = Darwin ] && common+=(-DGGML_METAL=OFF -DGGML_BLAS=OFF)
fi

fetch() { # repo tag dir
  [ -d "$3/.git" ] || git clone --depth 1 --branch "$2" "https://github.com/ggml-org/$1.git" "$3"
}

collect() { # build dir, dest
  local bin="$1/bin"
  [ -d "$bin/Release" ] && bin="$bin/Release"
  cp -f "$bin"/* "$2"/ 2>/dev/null || true
  # shared libraries that land outside bin on Linux and macOS
  find "$1" \( -name '*.so' -o -name '*.so.*' -o -name '*.dylib' \) \( -type f -o -type l \) -exec cp -Lf {} "$2"/ \; 2>/dev/null || true
  dedupe "$2"
}

# Programs load libX.so.1 (Linux) or libX.0.dylib (macOS); the other names of
# the same library are just copies once links are followed, so drop them.
dedupe() {
  local d=$1 f
  for f in "$d"/*.so.*.*; do [ -e "$f" ] && rm -f "$f"; done
  for f in "$d"/*.so; do [ -e "$f" ] && ls "$f".* >/dev/null 2>&1 && rm -f "$f"; done
  for f in "$d"/lib*.dylib; do
    [ -e "$f" ] || continue
    case "$(basename "$f")" in
      *.*.*.*.dylib) rm -f "$f" ;;                                   # libX.0.9.1.dylib
      *.[0-9].dylib|*.[0-9][0-9].dylib) ;;                           # libX.0.dylib: keep
      *) ls "${f%.dylib}".[0-9]*.dylib >/dev/null 2>&1 && rm -f "$f" ;; # libX.dylib
    esac
  done
}

fetch whisper.cpp "$WTAG" "$WORK/whisper.cpp"
cmake -S "$WORK/whisper.cpp" -B "$WORK/whisper.cpp/build" "${common[@]}" -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_EXAMPLES=ON -DWHISPER_SDL2=OFF
cmake --build "$WORK/whisper.cpp/build" --config Release -j 4 --target whisper-cli
collect "$WORK/whisper.cpp/build" "$OUT/whisper"

fetch llama.cpp "$LTAG" "$WORK/llama.cpp"
cmake -S "$WORK/llama.cpp" -B "$WORK/llama.cpp/build" "${common[@]}" -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_SERVER=ON -DLLAMA_CURL=OFF -DLLAMA_OPENSSL=OFF
cmake --build "$WORK/llama.cpp/build" --config Release -j 4 --target llama-server
collect "$WORK/llama.cpp/build" "$OUT/llama"

# Keep only what runs: the two programs and their libraries.
for d in "$OUT/whisper" "$OUT/llama"; do
  find "$d" -type f ! \( -name 'whisper-cli*' -o -name 'llama-server*' -o -name '*.dll' -o -name '*.so' -o -name '*.so.*' -o -name '*.dylib' \) -delete
  find "$d" -name '*.pdb' -delete
done
ls -la "$OUT/whisper" "$OUT/llama"
