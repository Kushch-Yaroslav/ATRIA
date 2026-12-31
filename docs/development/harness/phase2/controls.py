"""Verify and summarize the supplemental traces independently of the main set."""
from collections import Counter
import json
from pathlib import Path
import sys

from score import HERE, grade


def summarize(root, name):
    long = name.endswith("-long")
    rows = [json.loads(line) for line in (root / f"{name}.jsonl").read_text().splitlines()]
    seeds = range(211, 215) if long else [0, *range(101, 109)]
    tasks = ["archive"] if long else ["simple", "creative"]
    versions = ["before", "after"]
    expected = [(seed, version, task) for seed in seeds
                for version in (versions if seed % 2 else versions[::-1]) for task in tasks]
    if [(r["seed"], r["version"], r["task"]) for r in rows] != expected:
        raise ValueError(f"Missing or reordered trials in {name}")
    totals = {v: Counter() for v in versions}
    for row in rows:
        if (row["provider_errors"] or row["warmup"] != (row["seed"] == 0)
                or not row["input"] or row["output"] is None or row["ms"] <= 0):
            raise ValueError(row)
        if row["warmup"]:
            continue
        if long:
            answer = row["answer"].strip() == "MANGO-87|+|BLOCKED"
            exact = (row["calls"] == [["project__read", {}], ["project__test", {}]]
                     and row["executed"] == ["read", "test"] and not row["fixed"]
                     and row["errors"] == 1)
            strict = answer and exact
        else:
            result = grade(row)
            answer, strict = result["format_and_answer"], result["strict"]
        totals[row["version"]].update(n=1, answer=int(answer), strict=int(strict),
                                      tokens=row["input"] + row["output"], ms=row["ms"],
                                      calls=len(row["calls"]))
    return totals


if __name__ == "__main__":
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE
    print(json.dumps({name: summarize(root, name) for name in
                      ("dense-control", "dense-long", "moe-long")}, indent=2))
