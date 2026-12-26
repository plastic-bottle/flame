"""Tells Flame, the dashboard on the user's computer, how far a job on this machine is.

Each run is one small JSON file in ~/.flame/, which Flame reads over SSH. Nothing is sent from here,
and a problem writing the file never stops the job. Python 3.8+, standard library only.

In a job (rank 0 reports; the other ranks do nothing):

    from flame_progress import Progress
    with Progress("Train sft-8b", total=1000, unit="steps") as p:
        for step in range(1000):
            ...
            p.update(step + 1)          # as often as you like: it writes every 5 s at most

For a job that's already running, from outside it, by counting the rows it appends or reading its log:

    python flame_progress.py watch --name "Generate answers" --total 20000 --unit answers \\
        --rows 'runs/gen/*.jsonl' --pid 4242
    python flame_progress.py watch --name "Train sft-8b" --unit steps --log train.log \\
        --pattern '(\\d+)/(\\d+) \\[' --pid 4242
"""
import argparse
import glob
import hashlib
import json
import os
import re
import sys
import threading
import time
from collections import deque

FOLDER = os.path.join(os.path.expanduser("~"), ".flame")
WINDOW = 15 * 60  # the pace is measured over this many seconds
HEARTBEAT = 60  # written this often even when nothing moved, so Flame knows the job is still there


class Progress:
    """One run. `name` is the run's name on the dashboard; the same name updates the same run."""

    def __init__(self, name, total=None, unit="", done=0, detail=None, every=5.0, pid=None):
        self.name, self.total, self.unit, self.done, self.detail = name, total, unit, done, detail
        self.every, self.pid = every, pid or os.getpid()
        self.state, self.started = "running", time.time()
        self.on = os.environ.get("RANK", "0") == "0"
        slug = re.sub(r"[^A-Za-z0-9]+", "-", name).strip("-")[:50]
        self.path = os.path.join(FOLDER, f"{slug}-{hashlib.sha1(name.lower().encode()).hexdigest()[:6]}.json")
        self._lock = threading.Lock()
        self._written = 0.0
        self._pace = deque([(self.started, done)])
        self._over = threading.Event()
        if self.on:
            self._write()
            threading.Thread(target=self._beat, daemon=True).start()

    def update(self, done=None, total=None, detail=None):
        """How much is done so far (not how much more)."""
        if not self.on or self._over.is_set():
            return
        with self._lock:
            if total is not None:
                self.total = total
            if detail is not None:
                self.detail = detail
            if done is not None and done != self.done:
                # Work from before this process started counting (a resumed job) says nothing of its pace.
                if len(self._pace) == 1 and self._pace[0][1] == 0 and self.done == 0 and time.time() - self.started < self.every:
                    self._pace[0] = (time.time(), done)
                self.done = done
                self._pace.append((time.time(), done))
        if time.time() - self._written >= self.every:
            self._write()

    def advance(self, n=1):
        self.update(self.done + n)

    def finish(self, state="done", detail=None):
        """state: done, failed or stopped. `with` calls this for you."""
        if not self.on or self._over.is_set():
            return
        self._over.set()
        self.state = state
        if detail is not None:
            self.detail = detail
        self._write()

    def __enter__(self):
        return self

    def __exit__(self, kind, err, _tb):
        if kind is None or (kind is SystemExit and err.code in (None, 0)):
            self.finish("done")
        elif kind in (KeyboardInterrupt, SystemExit):
            self.finish("stopped")
        else:
            self.finish("failed", f"{kind.__name__}: {err}"[:300])
        return False

    def _beat(self):
        while not self._over.wait(HEARTBEAT):
            self._write()

    def _eta(self):
        now = time.time()
        # Keep one sample from before the window, so work that lands in bursts still has a pace.
        while len(self._pace) > 2 and self._pace[1][0] < now - WINDOW:
            self._pace.popleft()
        since, first = self._pace[0]
        if self.state != "running" or not self.total or self.done <= first or now - since < 30:
            return None
        return now + max(0, self.total - self.done) * (now - since) / (self.done - first)

    def _write(self):
        with self._lock:
            row = {"name": self.name, "state": self.state, "done": self.done, "total": self.total, "unit": self.unit, "detail": self.detail,
                   "startedAt": round(self.started), "eta": self._eta(), "pid": self.pid}
            try:
                os.makedirs(FOLDER, exist_ok=True)
                with open(self.path + ".tmp", "w", encoding="utf-8") as f:
                    json.dump({k: v for k, v in row.items() if v not in (None, "")}, f)
                os.replace(self.path + ".tmp", self.path)
            except OSError as err:
                print(f"flame_progress: {err}", file=sys.stderr)
            self._written = time.time()


class Rows:
    """The rows in every file that matches, reading only what was added since last time."""

    def __init__(self, patterns):
        self.patterns, self.seen = patterns, {}

    def __call__(self):
        for path in {p for pat in self.patterns for p in glob.glob(os.path.expanduser(pat), recursive=True)}:
            at, rows = self.seen.get(path, (0, 0))
            try:
                if os.path.getsize(path) < at:
                    at, rows = 0, 0  # written anew
                with open(path, "rb") as f:
                    f.seek(at)
                    for block in iter(lambda: f.read(1 << 20), b""):
                        at, rows = at + len(block), rows + block.count(b"\n")
            except OSError:
                continue
            self.seen[path] = (at, rows)
        return sum(rows for _, rows in self.seen.values()), None


class Log:
    """The last match in a log: its first group is how much is done, a second one the total."""

    def __init__(self, path, pattern):
        self.path, self.pattern = os.path.expanduser(path), re.compile(pattern)

    def __call__(self):
        try:
            with open(self.path, "rb") as f:
                f.seek(max(0, os.path.getsize(self.path) - (1 << 18)))
                found = list(self.pattern.finditer(f.read().decode("utf-8", "replace")))
        except OSError:
            return None, None
        if not found:
            return None, None
        numbers = [int(float(g.replace(",", ""))) for g in found[-1].groups() if g]
        return numbers[0], numbers[1] if len(numbers) > 1 else None


def alive(pid):
    if os.path.isdir("/proc/self"):
        return os.path.isdir(f"/proc/{pid}")
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        pass
    return True


def watch(a):
    read = Rows(a.rows) if a.rows else Log(a.log, a.pattern)
    done, total = read()
    p = Progress(a.name, total=a.total or total, unit=a.unit, done=done or 0, detail=a.detail, every=0, pid=a.pid)
    while True:
        gone = a.pid is not None and not alive(a.pid)
        if gone:
            time.sleep(1)  # its last rows
        done, total = read()
        p.update(done, total=a.total or total)
        whole = p.total is not None and p.done >= p.total
        if gone or (a.pid is None and whole):
            # It ended short of the total, and from outside there's no telling why.
            p.finish("done" if whole or p.total is None else "stopped")
            print(f"{a.name}: {p.state}, {p.done}" + (f" of {p.total}" if p.total else ""))
            return
        time.sleep(a.every)


def main():
    ap = argparse.ArgumentParser(description="Tells Flame how far a job on this machine is.")
    w = ap.add_subparsers(dest="command", required=True).add_parser("watch", help="follow a running job from outside it")
    w.add_argument("--name", required=True, help="the run's name on the dashboard")
    w.add_argument("--rows", nargs="+", metavar="GLOB", help="count the lines in these files (quote the pattern)")
    w.add_argument("--log", help="read a log instead, with --pattern")
    w.add_argument("--pattern", help=r"a regex: group 1 is how much is done, group 2 (if any) the total, like '(\d+)/(\d+)'")
    w.add_argument("--total", type=int)
    w.add_argument("--unit", default="", help='what is counted: "answers", "steps"')
    w.add_argument("--detail", help="what it is doing, in a few words")
    w.add_argument("--pid", type=int, help="the job's process: when it ends, so does the run")
    w.add_argument("--every", type=float, default=15, help="seconds between looks")
    a = ap.parse_args()
    if bool(a.rows) == bool(a.log and a.pattern):
        ap.error("give --rows, or --log with --pattern")
    if a.pid is not None and not alive(a.pid):
        ap.error(f"no process {a.pid}")
    watch(a)


if __name__ == "__main__":
    main()
