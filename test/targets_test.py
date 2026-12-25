#!/usr/bin/env python3
"""shotbox target's leases, with a made-up kind of target that is a real
process: how each ends, and that nothing is left. test/targets_test.py."""

import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve()
SB = str(HERE.parent.parent / "bin/shotbox")
fails = 0


class Fake:
    actions = ("echo",)

    def __init__(self, conf):
        self.conf, self.memory_gb = conf, conf.get("memory_gb", 0)

    def lacks(self):
        return self.conf.get("lacks")

    def start(self, lease):
        # A session of its own, as a daemon's: only the unit has it still.
        proc = lease.spawn(["sleep", "300"], start_new_session=True)
        Path(self.conf["pid"]).write_text(str(proc.pid))
        if self.conf.get("hangs"):
            time.sleep(300)
        if self.conf.get("breaks"):
            raise RuntimeError("halfway")
        return {"webdriver": "none", "capabilities": {}}

    def act(self, lease, info, action, args):
        return " ".join(args)


def check(ok, what):
    global fails
    print(("ok    " if ok else "FAIL  ") + what, flush=True)
    fails += not ok


def main(tmp):
    pid = tmp / "pid"
    (tmp / "shotbox").mkdir()
    (tmp / "shotbox/targets.toml").write_text("".join(
        f'[{name}]\nkind = "targets_test:Fake"\npid = "{pid}"\n{more}\n' for name, more in (
            ("one", ""), ("breaks", "breaks = true"), ("hangs", "hangs = true"),
            ("big", "memory_gb = 99999"),
            ("bare", 'lacks = "there is no such thing"'))))
    env = dict(os.environ, XDG_CONFIG_HOME=str(tmp), XDG_STATE_HOME=str(tmp / "state"),
               PYTHONPATH=str(HERE.parent))

    def sb(*args):
        return subprocess.run([SB, "target", *args], capture_output=True, text=True, env=env)

    def gone(timeout=10):
        """The target's process has ended, having run, and left no files."""
        end = time.monotonic() + timeout
        dirs = tmp / "state/shotbox/targets"
        while time.monotonic() < end:
            if not Path(f"/proc/{pid.read_text()}").exists() \
                    and not [d for d in dirs.iterdir() if d.is_dir()]:
                return True
            time.sleep(0.1)
        return False

    try:
        r = sb("up", "one", "--port", "8000")
        got = json.loads(r.stdout or "{}")
        check(got.get("ports") == [8000] and got["actions"] == ["echo"]
              and Path(f"/proc/{pid.read_text()}").exists(), f"up says what it started {r.stderr}")
        r = sb("up", "one")
        check(r.returncode == 1 and got["lease"] in r.stderr, "a target that's leased isn't again")
        check(sb("act", got["lease"], "echo", "a", "b").stdout == "a b\n", "act does an action")
        r = sb("act", got["lease"], "fly")
        check(r.returncode == 77 and "doesn't support fly" in r.stderr,
              "one it doesn't support has a status of its own")
        check(sb("down", got["lease"]).returncode == 0 and gone(0.5), "down ends all of it")
        check(sb("act", got["lease"], "echo").returncode == 1, "act needs a lease that's on")

        both = [subprocess.Popen([SB, "target", "up", "one"], env=env, stdout=subprocess.PIPE,
                                 stderr=subprocess.PIPE, text=True) for _ in range(2)]
        said = [p.communicate() for p in both]
        check(sorted(p.returncode for p in both) == [0, 1]
              and sum("has it" in err for _, err in said) == 1, "of two askers at once, one gets it")
        check(sb("down", "--all").returncode == 0 and gone(0.5), "down --all ends it")

        owner = subprocess.Popen(["sleep", "300"])
        r = sb("up", "one", "--owner", str(owner.pid))
        check(r.returncode == 0 and not gone(1), "a lease outlasts the command that asked")
        owner.kill()
        owner.wait()
        check(gone(), "a lease ends with its owner")
        r = sb("up", "one", "--for", "5s")
        check(r.returncode == 0 and gone(15), "a lease ends at its time limit")

        r = sb("up", "breaks")
        check(r.returncode == 1 and "halfway" in r.stderr and gone(0.5),
              "a start that fails halfway says why, and leaves nothing")
        pid.unlink()
        asking = subprocess.Popen([SB, "target", "up", "hangs"], env=env)
        while not pid.exists() or not pid.read_text():
            time.sleep(0.1)
        asking.terminate()
        asking.wait()
        check(gone(0.5), "stopping up as it waits ends the lease")
        r = sb("up", "big")
        check(r.returncode == 1 and "needs 99999 GB" in r.stderr and " GB is" in r.stderr,
              "too little memory is refused, with both numbers")
        said = sb("list").stdout
        check("one: ready\n" in said and "bare: no: there is no such thing\n" in said,
              "list says which could start, and why not")
    finally:
        sb("down", "--all")
    return 1 if fails else 0


if __name__ == "__main__":
    if subprocess.run(["systemctl", "--user", "show-environment"], capture_output=True).returncode \
            or sys.version_info < (3, 11):
        print("skip  target's leases: no systemd of the user's, or Python before 3.11")
        sys.exit(0)
    with tempfile.TemporaryDirectory() as d:
        sys.exit(main(Path(d)))
