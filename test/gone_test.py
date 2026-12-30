#!/usr/bin/env python3
"""A program that exits as the windows are listed: whichever call to it is
the one it exits before, the listing goes on, and still has another
program's window. test/gone_test.py, in a session with --a11y."""

import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent))
from shotbox import a11y  # noqa: E402
from shotbox.screen import wait_for  # noqa: E402

import gi  # noqa: E402

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi  # noqa: E402


class Leaves:
    """Accessible `it` of a program that exits before the `n`th call to it."""
    def __init__(self, it, program, calls):
        self.it, self.program, self.calls = it, program, calls

    def __getattr__(self, name):
        def call(*args):
            self.calls.append(name)
            if len(self.calls) == self.program.n:
                leave(self.program)
            got = getattr(self.it, name)(*args)
            return Leaves(got, self.program, self.calls) if isinstance(got, Atspi.Accessible) else got
        return call


def start(title):
    return subprocess.Popen([sys.executable, str(here / "window.py"), title])


def titles(window=None):
    return [top.get_name() for _, top in a11y.find_toplevels(Atspi, window)]


def leave(program):
    program.kill()
    program.wait()
    wait_for("it to leave the desktop", lambda: desktop.get_child_count() == 1, 5)


def exits_before(n):
    """The windows of other programs listed as one exits before the `n`th
    call to it, and the calls to it."""
    program, calls = start("leaves"), []
    program.n = n
    wait_for("both", lambda: sorted(titles()) == ["leaves", "stays"], 20)

    def child(i):
        app = desktop.get_child_at_index(i)
        return Leaves(app, program, calls) if app and a11y.pid_of(app) == program.pid else app
    bus = SimpleNamespace(get_desktop=lambda _: SimpleNamespace(
        get_child_count=desktop.get_child_count, get_child_at_index=child))
    try:
        return [top.get_name() for app, top in a11y.find_toplevels(bus, "leaves|stays")
                if not isinstance(app, Leaves)], calls
    except Exception as e:
        return repr(e), calls
    finally:
        leave(program)


def check(ok, what, got):
    global fails
    print(f"{'ok   ' if ok else 'FAIL '} a11y: {what}{'' if ok else f': {got}'}")
    fails += not ok


fails, n, desktop = 0, 1, Atspi.get_desktop(0)
stays = start("stays")
while True:
    got, calls = exits_before(n)
    if len(calls) < n:
        break
    check(got == ["stays"], f"a program that exits before call {n}, {calls[n - 1]}, "
          "as windows are listed", got)
    n += 1
check(n > 4, "every call to a program listed is tried", f"{n - 1} calls")

program = start("leaves")
wait_for("both", lambda: sorted(titles()) == ["leaves", "stays"], 20)
pairs = a11y.find_toplevels(Atspi)
leave(program)
a11y.toplevels = lambda *_: pairs
try:
    got = {n._top.get_name() for _, n in a11y.walk(Atspi)}
except Exception as e:
    got = repr(e)
check(got == {"stays"}, "a program that exits once listed, before it's read", got)
stays.kill()
sys.exit(fails > 0)
