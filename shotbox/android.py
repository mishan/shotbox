"""Android's emulator as a target of `shotbox target`: its Chrome, by
chromedriver, on a phone resumed from a snapshot."""

import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from .session import SessionError, own_network

SERIAL = "emulator-5554"    # in a network of the lease's own, so always free
CHROME = "com.android.chrome"
DRIVER = 9515
# Changes with what prepare() does, so an older snapshot isn't resumed.
PREPARED = 1
CAPABILITIES = {"browserName": "chrome", "goog:chromeOptions": {
    "androidPackage": CHROME, "androidDeviceSerial": SERIAL}}
# A site's question is Chrome's own, whose buttons may have only their words,
# in English, and then the system's about Chrome.
ANSWERS = {
    "allow": r'text="Allow while visiting the site" resource-id=""|resource-id="[^"]*:id/'
             r'(?:permission_allow(?:_foreground_only|_one_time)?_button|positive_button)"',
    "deny": r'text="Never allow" resource-id=""|resource-id="[^"]*:id/'
            r'(?:permission_deny(?:_and_dont_ask_again)?_button|negative_button)"'}


def until(test, what, timeout, every=0.3):
    end = time.monotonic() + timeout
    while True:
        try:
            got, why = test(), ""
        except (SessionError, OSError) as e:
            got, why = None, f": {e}"
        if got:
            return got
        if time.monotonic() > end:
            raise SessionError(f"waited {timeout}s for {what}{why}")
        time.sleep(every)


def one_of(args, *words):
    if len(args) != 1 or args[0] not in words:
        raise SessionError(f"say one of {', '.join(words)}")
    return args[0]


class Android:
    actions = ("back", "home", "keyboard", "text-size", "rotate", "theme", "permission",
               "screenshot")

    def __init__(self, conf):
        self.sdk, self.driver = Path(conf["sdk"]), Path(conf["chromedriver"])
        self.image = conf["image"].strip("/")
        self.ram_mb, self.cores = conf.get("ram_mb", 4096), conf.get("cores", 4)
        self.memory_gb = conf.get("memory_gb", 6)
        self.adb_path = self.sdk / "platform-tools/adb"
        self.emulator = self.sdk / "emulator/emulator"

    def lacks(self):
        for path in (self.adb_path, self.emulator, self.driver,
                     self.sdk / "system-images" / self.image / "system.img"):
            if not path.exists():
                return f"there's no {path}"
        if not os.access("/dev/kvm", os.R_OK | os.W_OK):
            return "/dev/kvm isn't there, or isn't yours to use"

    def env(self, lease):
        # Its own home, for adb's key: the snapshot trusts that one only.
        return dict(os.environ, HOME=str(lease.base), ANDROID_USER_HOME=str(lease.base),
                    ANDROID_AVD_HOME=str(lease.base), ANDROID_HOME=str(self.sdk),
                    ANDROID_SDK_ROOT=str(self.sdk), TMPDIR=str(lease.scratch),
                    ANDROID_TMP=str(lease.scratch))

    def spawn(self, lease, *cmd, net=None):
        """What writes to its home as it runs, with this lease's copy of the
        base there, whose own paths are in the snapshot."""
        copy = lease.scratch / "base"
        over = ["bwrap", "--dev-bind", "/", "/", "--bind", str(copy), str(lease.base), "--"]
        return lease.spawn([*(over if copy.exists() else []), *map(str, cmd)],
                           net=net, env=self.env(lease))

    def adb(self, lease, *args, **kw):
        return lease.run([str(self.adb_path), "-s", SERIAL, *args], env=self.env(lease), **kw)

    def shell(self, lease, command, **kw):
        return self.adb(lease, "shell", command, **kw).decode(errors="replace").strip()

    def boot(self, lease, *options):
        # The guest reaches whatever listens beside the emulator, by 10.0.2.2,
        # and adb and chromedriver run programs out here for anyone who asks.
        _, net = own_network()
        proc = self.spawn(
            lease, self.emulator, "-avd", "phone", "-port", "5554", "-no-window", "-no-audio",
             "-no-boot-anim", "-no-metrics", "-gpu", "swiftshader_indirect",
             *options, net=net)

        for port in (5554, 5555):   # its console, and the phone's adb
            lease.hand(lease.listen(port), port, net)

        def booted():
            if proc.poll() is not None:
                raise SystemExit(f"the emulator ended, status {proc.returncode}")
            # What the emulator would tell an adb server it could reach.
            lease.run([sys.executable, "-c", "import socket; s = socket.create_connection(("
                       "'127.0.0.1', 5037)); s.sendall(b'0012host:emulator:5555')"])
            return self.shell(lease, "getprop sys.boot_completed", timeout=10) == "1"
        try:
            until(booted, "the phone to boot", 300)
        except SystemExit as e:
            raise SessionError(str(e)) from None
        return proc

    def tools(self, lease):
        # Its own adb server, that leaves phones plugged into this machine be.
        return (self.spawn(lease, self.adb_path, "--one-device", "none", "server", "nodaemon"),
                self.spawn(lease, self.driver, f"--port={DRIVER}"))

    def prepare(self, lease):
        """The snapshot every lease resumes: booted once, and set up."""
        avd = lease.base / "phone.avd"
        avd.mkdir()
        target, tag, abi = self.image.split("/")
        (lease.base / "phone.ini").write_text(f"path={avd}\ntarget={target}\n")
        (avd / "config.ini").write_text("".join(f"{k}={v}\n" for k, v in {
            "abi.type": abi, "hw.cpu.arch": abi, "hw.cpu.ncore": self.cores,
            "hw.ramSize": self.ram_mb, "hw.lcd.width": 1080, "hw.lcd.height": 2400,
            "hw.lcd.density": 420, "disk.dataPartition.size": "6G", "tag.id": tag,
            # With either, the phone hides its own keyboard or back gesture.
            "hw.keyboard": "no", "hw.mainKeys": "no",
            "hw.gpu.enabled": "yes", "hw.gpu.mode": "swiftshader_indirect",
            "image.sysdir.1": f"system-images/{self.image}/"}.items()))
        proc = self.boot(lease, "-no-snapshot")
        for scale in ("window_animation", "transition_animation", "animator_duration"):
            self.shell(lease, f"settings put global {scale}_scale 0")
        self.shell(lease, "settings put secure show_ime_with_hard_keyboard 1; "
                          "svc power stayon true; wm dismiss-keyguard")
        self.works(lease)
        self.adb(lease, "emu", "avd", "snapshot", "save", "clean", timeout=180)
        return proc

    def start(self, lease):
        made = json.dumps([PREPARED, self.image, self.ram_mb, self.cores])
        if not lease.base_is(made):
            lease.new_base()
            for proc in (*self.tools(lease), self.prepare(lease)):
                proc.kill()
                proc.wait()
            lease.base_done(made)
        subprocess.run(["cp", "-a", "--reflink=auto", "--sparse=always", str(lease.base),
                        str(lease.scratch / "base")], check=True)
        self.tools(lease)
        self.boot(lease, "-snapshot", "clean", "-no-snapshot-save")
        for port in lease.asked["ports"]:
            self.adb(lease, "reverse", f"tcp:{port}", f"tcp:{lease.forward(port)}")
        if lease.asked["internet"]:
            from .targets import web
            port = self.adb(lease, "reverse", "tcp:0", f"tcp:{lease.let_in(web)}").decode()
            self.shell(lease, f"settings put global http_proxy localhost:{port.strip()}")
        self.works(lease)
        return {"webdriver": f"http://127.0.0.1:{lease.expose(DRIVER)}",
                "capabilities": CAPABILITIES}

    def works(self, lease):
        """A touch on the glass reaches a page that WebDriver opened."""
        port = lease.expose(DRIVER)

        def ask(method, path, body=None):
            req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", method=method,
                                         data=None if body is None else json.dumps(body).encode())
            try:
                with urllib.request.urlopen(req, timeout=90) as r:
                    return json.load(r)["value"]
            except urllib.error.HTTPError as e:
                raise SessionError(f"chromedriver: {json.load(e)['value']['message']}") from None
        until(lambda: ask("GET", "/status")["ready"], "chromedriver", 20)
        s = "/session/" + ask("POST", "/session", {"capabilities": {
            "alwaysMatch": CAPABILITIES}})["sessionId"]
        try:
            ask("POST", s + "/url", {"url": "data:text/html,<body style='height:100vh' "
                                            "onclick='document.title=\"pressed\"'>"})

            def pressed():
                self.shell(lease, "input tap 540 1200")
                return ask("GET", s + "/title") == "pressed"
            until(pressed, "a press to reach a page", 60)
        finally:
            ask("DELETE", s)

    def act(self, lease, info, action, args):
        def sh(command):
            return self.shell(lease, command)
        if action in ("back", "home"):
            sh(f"input keyevent {action.upper()}")
        elif action == "keyboard":
            return "shown" if "mInputShown=true" in sh("dumpsys input_method") else "hidden"
        elif action == "text-size":
            if len(args) != 1 or not re.fullmatch(r"[0-3](\.\d+)?", args[0]):
                raise SessionError("say how many times the usual size, as 1.3")
            sh(f"settings put system font_scale {args[0]}")
        elif action == "rotate":
            wide = one_of(args, "portrait", "landscape") == "landscape"
            sh("settings put system accelerometer_rotation 0; "
               f"settings put system user_rotation {int(wide)}")
        elif action == "theme":
            sh(f"cmd uimode night {'yes' if one_of(args, 'dark', 'light') == 'dark' else 'no'}")
        elif action == "permission":
            self.answer(sh, ANSWERS[one_of(args, "allow", "deny")])
        elif action == "screenshot":
            if len(args) != 1:
                raise SessionError("say what file to write")
            Path(args[0]).write_bytes(self.adb(lease, "exec-out", "screencap", "-p"))

    def answer(self, sh, button):
        def press():
            xml = sh("uiautomator dump /data/local/tmp/ui.xml >/dev/null && "
                     "cat /data/local/tmp/ui.xml")
            m = re.search(rf'(?:{button})[^>]*?'
                          r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', xml)
            if m:
                x1, y1, x2, y2 = map(int, m.groups())
                sh(f"input tap {(x1 + x2) // 2} {(y1 + y2) // 2}")
            return m
        # Chrome's comes a moment after what asked, the system's after that.
        until(press, "a permission question", 15)
        while press():
            time.sleep(0.5)
