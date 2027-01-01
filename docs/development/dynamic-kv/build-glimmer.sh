#!/usr/bin/env bash
# AURVETRA. Standalone, pinned build for Linux CUDA sm_86. Does not install or replace Strata.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
output=${1:?Pass a new output directory for the isolated build}
mkdir "$output"
cd "$output"
git clone --quiet --branch v0.2.47 --depth 1 https://github.com/Niko1221/Strata.git source
test "$(git -C source rev-parse HEAD)" = 03bfd7fa6b43cb5cde8f060b01ffb526eda0d7b3
git -C source switch -c aurvetra-pool
git -C source apply --check "$here/glimmer-v0.2.47.patch"
git -C source apply "$here/glimmer-v0.2.47.patch"
cmake -G Ninja -S source/engine/src/glimmer -B build -DSTRATA_BUILD_TESTS=ON \
  -DCMAKE_BUILD_TYPE=Release -DCMAKE_CUDA_ARCHITECTURES=86
cmake --build build -j3
ctest --test-dir build --output-on-failure
g++ -O2 -std=c++17 -Isource/engine/include source/engine/src/core/shared_kv_pool_test.cpp -o kv-test
./kv-test
g++ -O2 -std=c++17 -Isource/engine/include -Isource/engine/src/glimmer "$here/allocator-stress.cpp" -o stress
./stress
mkdir -p aurvetra-kv/0.1.99
cp source/LICENSE build/strata-glimmer aurvetra-kv/0.1.99/
sha256sum aurvetra-kv/0.1.99/strata-glimmer
