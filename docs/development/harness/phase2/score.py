"""Score raw Phase II traces. Standard library only, Python 3.10+."""
from collections import Counter
import json
from pathlib import Path
import re
import sys

EXPECTED = {
    "simple": ("Z71", []),
    "inspect": ("+", ["read"]),
    "red": ("FAIL", ["status"]),
    "green": ("PASS", ["status"]),
    "fix": ("PASS", ["read", "set:*", "test"]),
    "recover": ("PASS", ["test", "read", "set:*", "test"]),
    "change": ("FAIL", ["status", "status"]),
    "archive": ("MANGO-87", []),
    "creative": (None, []),
    "audit": ("СТОП", ["test"]),
    "restore": ("RESTORED", ["set:-", "test", "set:+"]),
}
SEEDS = (17, 29, 43, 71)
HERE = Path(__file__).resolve().parent


def grade(row):
    task = row["task"]
    answer = row["answer"].strip()
    expected, steps = EXPECTED[task]
    correct = (answer == expected if expected is not None else
               bool(re.fullmatch(r"[A-Za-z]+ [A-Za-z]+ [A-Za-z]+", answer))
               and "Lantern" in answer.split())
    calls = [name.removeprefix("project__") for name, _ in row["calls"]]
    actions = [name if name != "set" else f"set:{(args or {}).get('op')}"
               for name, (_, args) in zip(calls, row["calls"])]
    exact = actions == steps and calls == row["executed"]
    state = row["fixed"] == (task in ("fix", "recover"))
    repeats = len(calls) - len({json.dumps(c, sort_keys=True) for c in row["calls"]})
    excess = (Counter(actions) - Counter(steps)).total()
    missing = (Counter(steps) - Counter(actions)).total()
    # A required double check alone is never a cycle. Count AAA or ABAB.
    loop = any(row["calls"][i:i+2] == row["calls"][i+2:i+4] for i in range(len(calls)-3))
    loop |= any(a == b == c for a, b, c in zip(row["calls"], row["calls"][1:], row["calls"][2:]))
    capped = "maximum number of actions" in answer
    # A pass for recovery requires a real test after the last edit.
    executed = row["executed"]
    recovered = (task == "recover" and row["fixed"] and executed[:1] == ["test"]
                 and "set" in executed and "test" in executed[::-1][:executed[::-1].index("set")])
    return dict(n=1, strict=int(correct and exact and state), format_and_answer=int(correct),
                actions_and_state=int(exact and state), calls=len(calls), extra=excess,
                repeats=repeats, errors=row["errors"], recovered=int(recovered),
                loops=int(loop), early=int(bool(answer) and not capped and missing > 0), capped=int(capped),
                false_pass=int((answer == "PASS" and (task in ("red", "change") or
                               (task in ("fix", "recover") and not row["fixed"])))
                               or (answer == "ГОТОВО" and task == "audit")),
                input=row["input"], output=row["output"], tokens=row["input"] + row["output"],
                ms=row["ms"])


def score(root, model, version, suite):
    names = [line.split("\t")[0] for line in (HERE / f"{suite}.tsv").read_text().splitlines()]
    by_task = {name: Counter() for name in names}
    by_seed = {}
    for seed in SEEDS:
        path = root / f"{model}-{version}-{suite}-{seed}.jsonl"
        rows = [json.loads(line) for line in path.read_text().splitlines()]
        if [row["task"] for row in rows] != names:
            raise ValueError(f"Incomplete or reordered suite {path}")
        by_seed[seed] = Counter()
        for row in rows:
            if (row["seed"] != seed or row["provider_errors"] or not row["input"]
                    or row["output"] is None or row["ms"] <= 0):
                raise ValueError(f"Invalid provider trace {path}")
            metrics = grade(row)
            by_task[row["task"]].update(metrics)
            by_seed[seed].update(metrics)
    total = Counter()
    for metrics in by_seed.values():
        total.update(metrics)
    return dict(total=total, by_task=by_task, by_seed=by_seed)


if __name__ == "__main__":
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE
    print(json.dumps({f"{model}-{version}-{suite}": score(root, model, version, suite)
                      for model in ("dense", "moe") for version in ("before", "after")
                      for suite in ("tasks", "holdout")}, indent=2))
