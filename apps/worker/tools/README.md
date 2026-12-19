# Install Chinese-CLIP RN50 for local search

## Settings (recommended)

As a system administrator who owns the library, open Settings → AI models →
Semantic understanding → Download and enable. The **worker**
fetches up to 308 MB from [GitHub Releases](https://github.com/CodecWang/day-r/releases/tag/model-rn50-v1).
Allow outbound HTTPS to `github.com` and `release-assets.githubusercontent.com`.
The worker checks each size and SHA-256 before replacing a file. Repeating
the action reuses valid files. Cancel stops activation; already installed
files are shared across libraries and retained. If installation fails, check
connectivity, free space and permissions and select Download and enable again.
Neither server nor browser needs Python.

## Offline installation

Download `image.onnx`, `text.onnx` and `vocab.txt` from the same release on
another machine. Place them in `APP_DATA_ROOT/models/chinese-clip-rn50/`
(`./data/appdata/models/chinese-clip-rn50/` on a default Compose host).
Choose Offline setup → Verify offline files and enable, or Enable semantic
search if the files are already detected. Any library owner can do this without
initiating a network request.

## Maintainers: reproduce the release

The [manual workflow](../../../.github/workflows/rn50.yml) verifies the
checkpoint and the exported files before publishing a model-only prerelease.
Never replace an existing release. For a new revision update the release tag,
runtime URL, pinned file metadata, notices and model key as appropriate.
The `model-` prefix and `--latest=false` keep application releases separate.

Run once on a preparation machine from the checkout root. Python is **not**
needed on the worker. Set `models` to the models root, not the data root or
the `chinese-clip-rn50` subdirectory. For Docker, use the host directory
that will be mounted as the worker's models root. With the default
[Compose](../../../compose.yaml) mounts this is `./data/appdata/models`
on the host (`/data/models` in the container).

```sh
models="$PWD/data/appdata/models"
uv venv --python 3.12 data/clip-env
uv pip install --python data/clip-env/bin/python \
  torch==2.8.0 torchvision==0.23.0 cn-clip==1.6.0 onnx==1.24.0
data/clip-env/bin/python -I apps/worker/tools/prepare-rn50.py "$models" --download
```

`--download` explicitly fetches the [official checkpoint](https://huggingface.co/OFA-Sys/chinese-clip-rn50/resolve/717ba215769231e53b9b7c6b9d329b9cc5944418/clip_cn_rn50.pt).
For offline export with dependencies already installed, replace `--download`
with `--checkpoint /path/to/clip_cn_rn50.pt`. Both modes require SHA-256
`b196ee3ee528b70be1158ab1aafb1d2f1c801ad2d9ffb3bae31b0d305f82fc88`
before loading the checkpoint. The installer verifies all three outputs
against pinned hashes before replacing files. If an export differs, check
the pinned versions; do not substitute third-party ONNX files or edit hashes.

Copy the entire `chinese-clip-rn50/` directory (`image.onnx`, `text.onnx`,
`vocab.txt`, about 308 MB total) under the destination models root, readable
by the worker. Restart any running processes using these models. Inference
uses Node, Sharp and ONNX Runtime CPU, one thread. Each loaded file is checked
locally; only the explicit download action requests weights.

## Verify with a synthetic image

With the workspace dependencies installed and `models` an absolute path:

```sh
RN50_MODELS="$models" pnpm nx run worker:test src/semantic-engine.spec.ts --skipNxCache
```

This checks the installation and tokenizer against reference token IDs and
runs both encoders on a generated red AVIF and Chinese queries. Without
`RN50_MODELS`, only the model-independent tests run. No photo library is used.

The separate [Phase 0 benchmark](../../../docs/architecture/benchmarks/2026-12-19-clip.md)
uses `prepare-clip.py` and `clip-benchmark.mjs`, not this installer.
