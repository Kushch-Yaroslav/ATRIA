"""Run the Phase II fixtures against a dedicated local Strata instance."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

from controls import summarize
from score import HERE, SEEDS, score


def runs():
    # The original Muse server was restarted between builds. Qwen stayed loaded.
    for version in ("before", "after"):
        for suite in ("tasks", "holdout"):
            for seed in SEEDS[:-1]:
                yield version, suite, seed
    for version in ("after", "before"):
        for suite in ("tasks", "holdout"):
            yield version, suite, SEEDS[-1]


def trial(binary, cases, seed):
    with tempfile.TemporaryDirectory() as profile:
        env = dict(os.environ, GOOSE_PATH_ROOT=profile, PHASE_SEED=str(seed),
                   PHASE_CASES=str(cases))
        result = subprocess.run(
            [binary.resolve(), "phase_two_local", "--ignored",
             "--nocapture", "--test-threads=1"], env=env, text=True,
            stdout=subprocess.PIPE, check=True)
    rows = [json.loads(line.split("PHASE ", 1)[1]) for line in result.stdout.splitlines()
            if "PHASE " in line]
    if not rows or any(row["seed"] != seed for row in rows):
        raise ValueError(result.stdout)
    return rows


def save(path, rows):
    with path.open("x") as out:
        for row in rows:
            print(json.dumps(row, ensure_ascii=False), file=out)
    print(path, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", choices=("dense", "moe"))
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--suite", choices=("main", "long", "control"), default="main")
    args = parser.parse_args()
    if not os.environ.get("PHASE_KEY"):
        parser.error("Set PHASE_KEY for the dedicated server on 127.0.0.1:18946")
    args.out.mkdir(parents=True, exist_ok=True)
    model = args.model
    if args.suite != "main":
        control = args.suite == "control"
        if control and model != "dense":
            parser.error("The latency control was run on Muse only")
        name = f"{model}-{args.suite}"
        path = args.out / f"{name}.jsonl"
        if path.exists():
            raise FileExistsError(path)
        rows = []
        with tempfile.TemporaryDirectory() as work:
            cases = HERE / "long.tsv"
            if control:
                cases = Path(work) / "control.tsv"
                cases.write_text("".join(line for line in (HERE / "tasks.tsv").read_text()
                                         .splitlines(keepends=True)
                                         if line.startswith(("simple\t", "creative\t"))))
            for seed in ([0, *range(101, 109)] if control else range(211, 215)):
                for version in (("before", "after") if seed % 2 else ("after", "before")):
                    for row in trial(getattr(args, version), cases, seed):
                        rows.append(dict(version=version, warmup=not seed, **row))
        save(path, rows)
        print(summarize(args.out, name))
        return
    for version, suite, seed in runs():
        path = args.out / f"{model}-{version}-{suite}-{seed}.jsonl"
        if path.exists():
            raise FileExistsError(path)
        save(path, trial(getattr(args, version), HERE / f"{suite}.tsv", seed))
    for version in ("before", "after"):
        for suite in ("tasks", "holdout"):
            print(model, version, suite, score(args.out, model, version, suite)["total"])


if __name__ == "__main__":
    main()
