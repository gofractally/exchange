"""One-time setup on three disconnected disposable development nodes.

The script exits before Pit runs. All three nodes host local clients and use P2P for inter-node traffic.
Usage: python3 tests/pit-links.py EAST_SOCKET HUB_SOCKET WEST_SOCKET
"""
import json
import os
import stat
import subprocess
import sys
import time

hosts = ("pitnet", "pithub", "pitwest")
paths = [os.path.abspath(v) for v in sys.argv[1:]]
stats = [os.stat(p) for p in paths]
if (len(stats) != 3 or not all(stat.S_ISSOCK(s.st_mode) for s in stats)
        or len({(s.st_dev, s.st_ino) for s in stats}) != 3):
    sys.exit("Expected three distinct test node sockets")


def op(node, endpoint, method="GET", service="x-peers", **kwargs):
    args = ["curl", "-fsS", "--max-time", "10", "--unix-socket", paths[node],
            "-X", method, f"http://{service}.{hosts[node]}.localhost/{endpoint}"]
    if kwargs:
        args.extend(["-H", "Content-Type: application/json", "-d", json.dumps(kwargs)])
    raw = subprocess.check_output(args)
    return json.loads(raw) if raw else None


for i in range(3):
    if op(i, "peers") or op(i, "channels"):
        sys.exit("Use three disconnected, disposable nodes with XIntro, XPeers, XTimer and ChatRoomLink installed")
for i in range(3):
    op(i, "channels", "PUT", services=["roomlink"])
    op(i, "streams", "PUT", service="x-intro", services=["roomlink"])
for i in (1, 0):
    op(i, "connect", "POST", url=paths[i+1])
for _ in range(50):
    links = [op(i, "channels") for i in range(3)]
    if list(map(len, links)) == [1, 2, 1] and all(
            row["services"] == ["roomlink"] for rows in links for row in rows):
        print("pitnet <-> pithub <-> pitwest negotiated roomlink")
        break
    time.sleep(.1)
else:
    sys.exit("Missing channel. Verify both local services and matching policies.")
