"""Disposable RPC transport for tests. Run only in the isolated container."""
import base64
import http.client
import json
import os
import secrets
import subprocess
import sys
import time

nodes = {}
def call(coin, method, args):
    process, port, auth = nodes[coin]
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=12)
    try:
        body = json.dumps({"id": 1, "method": method, "params": args})
        conn.request("POST", "/", body, {"Authorization": auth, "Content-Type": "application/json"})
        response = json.loads(conn.getresponse().read())
        if response["error"]:
            raise RuntimeError(method + ": " + response["error"]["message"])
        return response["result"]
    finally:
        conn.close()

def start(coin, binary, port):
    path = "/tmp/" + coin
    os.mkdir(path)
    secret = secrets.token_hex(32)
    with open(path + "/node.conf", "w") as conf:
        print("rpcuser=pit\nrpcpassword=" + secret, file=conf)
    cmd = ["/coins/" + binary, "-datadir=" + path, "-conf=" + path + "/node.conf",
           "-regtest=1", "-listen=0", "-dnsseed=0", "-connect=0", "-discover=0",
           "-server=1", "-txindex=1", "-printtoconsole=0", "-rpcport=" + str(port)]
    if coin != "doge":
        cmd += ["-fallbackfee=0.0002"]
    auth = "Basic " + base64.b64encode(("pit:" + secret).encode()).decode()
    process = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=sys.stderr)
    nodes[coin] = (process, port, auth)
    for _ in range(160):
        if process.poll() is not None:
            raise RuntimeError(coin + " startup failed")
        try:
            if call(coin,"getblockchaininfo",[])["chain"] == "regtest":
                return
        except (OSError, RuntimeError):
            pass
        time.sleep(0.1)
    raise RuntimeError(coin + " startup timeout")

try:
    for i, (symbol, binary) in enumerate([("doge","dogecoind"),("ltc","litecoind"),("bch","bitcoind")]):
        start(symbol, binary, 27400 + i)
    print(json.dumps({"ready":True}))
    for line in sys.stdin:
        try:
            q = json.loads(line)
            print(json.dumps({"result":call(q["coin"], q["method"], q["args"])}))
        except Exception as error:
            print(json.dumps({"error":str(error)[:250]}))
finally:
    for process, _, _ in nodes.values():
        if process.poll() is None:
            process.terminate()
    for process, _, _ in nodes.values():
        process.wait(timeout=12)
