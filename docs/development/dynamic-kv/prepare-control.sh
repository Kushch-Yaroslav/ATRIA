#!/usr/bin/env bash
# AURVETRA. Prepare an isolated Strata control tree for pooled Glimmer only.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
control=${1:?Pass the stock v0.2.47 control directory}
dest=${2:?Pass the new aurvetra-kv/0.1.99 directory}
expected=c7d130c729186f76d8709c68cf5e89c3360d5f33cfa359f6fbc8933385b6822d
test "$(sha256sum "$control/serve/server.py" |cut -d' ' -f1)" = "$expected"
test "$(sha256sum "$control/serve/muse_kind.py" |cut -d' ' -f1)" = 9b4e24619d7994b1b78a90d1b0a3cc3d070c6708a3be7bcc2b3f419d67832c32
mkdir "$dest/control"
for part in strata.py serve strata_cli strata_control data tools COMMIT VERSION; do
  cp -a "$control/$part" "$dest/control/"
done
git -C "$dest/control" apply "$here/glimmer-tokenize.patch"
