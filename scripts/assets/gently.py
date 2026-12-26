"""Runs a heavy command without taking the computer over (macOS):

    python3 scripts/assets/gently.py [--duty .5] [--spare 12] COMMAND ...

It gets the efficiency cores only, at background priority. macOS has no cap for the graphics chip, so
the command is paused and resumed instead, working `duty` of the time. If less than `spare` percent of
memory stays free it is stopped, since a computer that is out of memory stutters whatever the priority.
"""
import argparse
import os
import re
import signal
import subprocess
import sys
import time

options = argparse.ArgumentParser()
options.add_argument('--duty', type=float, default=.5)
options.add_argument('--spare', type=float, default=12)
options.add_argument('command', nargs=argparse.REMAINDER)
options = options.parse_args()

work = subprocess.Popen(['taskpolicy', '-b', *options.command], start_new_session=True)
short, least = 0, 100.


def tell(what):
    # Everything it started, too.
    try:
        os.killpg(work.pid, what)
    except (ProcessLookupError, PermissionError):
        pass


def finish(*_):
    tell(signal.SIGCONT)
    tell(signal.SIGTERM)
    sys.exit(1)


signal.signal(signal.SIGTERM, finish)
signal.signal(signal.SIGINT, finish)
turn = 0
while work.poll() is None:
    time.sleep(options.duty)
    if work.poll() is not None:
        break
    if options.duty < 1:
        tell(signal.SIGSTOP)
        time.sleep(1 - options.duty)
        tell(signal.SIGCONT)
    turn += 1
    if turn % 3 == 0:
        told = subprocess.run(['memory_pressure', '-Q'], capture_output=True, text=True).stdout
        free = float((re.findall(r'(\d+)%', told) or [100])[-1])
        least, short = min(least, free), short + 1 if free < options.spare else 0
        if short >= 3:
            print(f'stopped: only {free:.0f}% of memory free', file=sys.stderr)
            finish()
print(f'least memory free: {least:.0f}%', file=sys.stderr)
sys.exit(work.returncode)
