"""AURVETRA. Repeat a concurrent private-label check against an isolated local gateway.

Example: python3 run-cases.py http://127.0.0.1:PORT 128 8
Use test-only credentials. This submits real inference requests.
"""
import argparse
import concurrent.futures
import getpass
import json
import secrets
import threading
import time
import urllib.request
from urllib.parse import urlsplit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url", help="managed gateway origin, excluding /v1")
    parser.add_argument("sizes", nargs="+", type=int, help="target Ki tokens per request")
    args = parser.parse_args()
    url = urlsplit(args.url)
    if (url.scheme != "http" or url.hostname != "127.0.0.1" or not url.port or
            url.netloc != f"127.0.0.1:{url.port}" or url.path not in ("", "/") or url.query or url.fragment):
        parser.error("use a loopback gateway origin")
    if len(args.sizes) > 4 or any(n < 1 or n > 512 for n in args.sizes):
        parser.error("specify one to four lengths of 1 to 512 Ki tokens")
    key = getpass.getpass("Temporary gateway key: ")
    sync = threading.Barrier(len(args.sizes), timeout=30)
    labels = secrets.SystemRandom().sample(range(100000, 1000000), len(args.sizes))

    class LocalOnly(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None

    def run(i):
        label = str(labels[i])
        content = (f"Private label {label}. " + " green" * (args.sizes[i] * 1024 - 512) +
                   f"\nPrivate label {label}. Print the six digits of the private label only. Do not explain.")
        body = dict(model="local", messages=[dict(role="user", content=content)], max_tokens=256,
                    stream=True, stream_options=dict(include_usage=True), temperature=0,
                    chat_template_kwargs=dict(enable_thinking=False), thinking=dict(type="disabled"))
        req = urllib.request.Request(
            args.url.rstrip("/") + "/v1/chat/completions", json.dumps(body).encode(),
            headers={"Authorization": "Bearer " + key, "Content-Type": "application/json",
                     "agent-session-id": f"pooltest-{i}", "x-local-ai-agent-role": "main"})
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), LocalOnly)
        sync.wait()
        start = time.monotonic()
        first, text, usage = None, "", {}
        with opener.open(req, timeout=3600) as stream:
            for line in stream:
                if not line.startswith(b"data:") or line.strip() == b"data: [DONE]":
                    continue
                msg = json.loads(line[5:])
                if "error" in msg:
                    raise RuntimeError("gateway returned a stream error")
                delta = (msg.get("choices") or [{}])[0].get("delta") or {}
                if delta.get("content") or delta.get("reasoning_content"):
                    first = first or time.monotonic() - start
                text += delta.get("content") or ""
                usage = msg.get("usage") or usage
        return dict(stream=i, input=usage.get("prompt_tokens"), output=usage.get("completion_tokens"),
                    first=first, elapsed=time.monotonic() - start, match=text.strip() == label)

    with concurrent.futures.ThreadPoolExecutor(len(args.sizes)) as executor:
        result = list(executor.map(run, range(len(args.sizes))))
    print(json.dumps(result, indent=2))
    if not all(row["match"] for row in result):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
