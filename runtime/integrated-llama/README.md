# Integrated llama.cpp runtime

Local AI Desktop's Linux packages use the app-owned `runtime/llama` runtime. The current bundle uses the official llama.cpp [b13565 CUDA 12.8 x64 release](https://github.com/ggml-org/llama.cpp/releases/tag/b13565) for Aion GGUF support. Its source release, archive checksum, and bundled file checksums are recorded in `runtime/llama/runtime-manifest.json`. The upstream MIT license and NVIDIA redistributable license accompany the runtime.

The vendored source snapshot and its `provenance.json` refer to commit `362ac929749d56e433878585a8506f24968698b4`. The snapshot includes support for the `inkling2_loop` GGUF architecture and its loop cache fix. Previous host validation on an RTX 3090 covered Inkling 2 Mini FP16 discovery up to 32,768 tokens and Qwen3 Coder Next MoE cache sizes of 0, 8,192, 12,288, and 16,384 MiB. Model weights and the NVIDIA driver are separate dependencies.

To rebuild on a Linux CUDA development host, run from the repository root:

```sh
python3 scripts/dev/build-integrated-llama.py \
  --source runtime/integrated-llama/source \
  --cmake cmake \
  --cuda-compiler /path/to/nvcc
```

The build is staged under the ignored `runtime/integrated-llama/build/` directory. The binary package uses the separately verified files under `runtime/llama/`. Use a runtime with Aion support when refreshing those files for Linux packaging.
