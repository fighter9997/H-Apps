#!/usr/bin/env bash
# Build whisper-cli from a pinned whisper.cpp tag (CI only). Portable AVX2 build,
# the same CPU level the app will ship with.
set -euo pipefail
TAG=${WHISPER_TAG:?}
if [ ! -x whisper.cpp/build/bin/whisper-cli ]; then
  git clone --depth 1 --branch "$TAG" https://github.com/ggml-org/whisper.cpp
  cmake -S whisper.cpp -B whisper.cpp/build -DCMAKE_BUILD_TYPE=Release -DGGML_NATIVE=OFF \
    -DGGML_AVX=ON -DGGML_AVX2=ON -DGGML_FMA=ON -DGGML_F16C=ON -DWHISPER_BUILD_TESTS=OFF -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_EXAMPLES=ON
  cmake --build whisper.cpp/build -j"$(nproc)" --config Release --target whisper-cli
fi
whisper.cpp/build/bin/whisper-cli --help | head -3 || true
