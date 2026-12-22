"""Run against a fresh disposable M4 fixture, using the dedicated emulator only."""

from pathlib import Path
import re
import secrets
import struct
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from uuid import UUID

HELPER = Path(__file__).with_name("android-emulator.sh")


def device(*args, stdin=None):
    return subprocess.check_output(
        [str(HELPER), *args], input=stdin, timeout=200, text=True
    )


def shell(*args):
    return device("adb", "shell", *map(str, args))


def screen():
    xml = device("dump")
    root = ET.fromstring(xml[xml.index("<?xml"):])
    return [node for node in root.iter("node") if node.get("package") == "host.exp.exponent"]


def label(node):
    if node.get("class").endswith("EditText"):
        return node.get("content-desc")
    return node.get("content-desc") or node.get("text")


def find(name, *, clickable=False, attempts=5):
    for _ in range(attempts):
        for node in screen():
            if clickable and node.get("clickable") != "true":
                continue
            if label(node) == name:
                return node
        time.sleep(0.4)
    raise RuntimeError(f"Missing control: {name}")


def bounds(node):
    return list(map(int, re.findall(r"-?\d+", node.get("bounds"))))


def tap(node):
    if node.get("enabled") != "true":
        raise RuntimeError("Control disabled")
    x1, y1, x2, y2 = bounds(node)
    if not (0 <= x1 < x2 <= 1080 and 0 <= y1 < y2 <= 2400):
        raise RuntimeError("Control outside the emulator viewport")
    shell("input", "tap", (x1 + x2) // 2, (y1 + y2) // 2)
    time.sleep(0.45)


def press(name):
    tap(find(name, clickable=True))
    print("Tapped", name, flush=True)


def check(name):
    find(name)
    print("Verified", name, flush=True)


def enter(name, value):
    if not re.fullmatch(r"[A-Za-z0-9.@_-]+", value):
        raise ValueError("Expected a synthetic test value")
    field = find(name, clickable=True)
    if not field.get("class").endswith("EditText") or field.get("text"):
        raise RuntimeError("Expected an empty form field")
    tap(field)
    current = find(name, clickable=True)
    if current.get("focused") != "true" or (
        "password" in name.lower() and current.get("password") != "true"
    ):
        raise RuntimeError("Field focus or masking changed")
    # Send through stdin. Never include a password in the host command or test output.
    device("adb", "shell", stdin=f"input text {value}\n")
    if "mInputShown=true" in shell("dumpsys", "input_method"):
        shell("input", "keyevent", "BACK")
    time.sleep(0.3)


def initial_login(fixture):
    # seed/m4.ts prints a fresh UUID on its final line. Validate before typing.
    line = fixture.read_text().rstrip().rpartition("\n")[2]
    label, _, value = line.rpartition(" ")
    try:
        parsed = UUID(value)
    except ValueError:
        raise ValueError("Expected the private output of seed/m4.ts") from None
    if label != "Temporary trainer password" or parsed.version != 4 or str(parsed) != value:
        raise ValueError("Expected the private output of seed/m4.ts")
    enter("Email or Indian phone number", "9999980002")
    enter("Password", value)
    press("Sign in")
    enter("New password (at least 12 characters)", secrets.token_hex(12))
    press("Save password")
    check("Today")


def tick_next():
    tap(find("Next lesson · Tap to tick"))


def back():
    press("‹ Back")


def logout():
    press("Sign out")
    check("Sign in")


def undo_during_countdown():
    # UIAutomator waits for an idle second, which the live countdown can prevent.
    # On this fixed AVD, verify the bar and both edges of its button before tapping.
    for _ in range(8):
        frame = subprocess.check_output([str(HELPER), "adb", "exec-out", "screencap"], timeout=10)
        if struct.unpack_from("<III", frame) != (1080, 2400, 1) or len(frame) != 16 + 1080*2400*4:
            break

        def pixel(x, y):
            offset = 16 + 4 * (y * 1080 + x)
            return frame[offset:offset + 3].hex()

        if (pixel(12, 2200) == pixel(1060, 2190) == "123f35"
                and pixel(888, 2140) == pixel(980, 2220) == "e6eee8"):
            shell("input", "tap", 940, 2188)
            time.sleep(0.6)
            return
        time.sleep(0.4)
    press("Undo")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python3 scripts/android_smoke.py <private M4 fixture output>")
    device("open")
    initial_login(Path(sys.argv[1]))
    check("04 Jan 2027")
    check("7:00 AM – 7:30 AM")
    press("Tick lesson")
    check("Lesson 0 of 25")
    tick_next()
    undo_during_countdown()
    check("Lesson 0 of 25")
    back()
    check("Scheduled")
    logout()
