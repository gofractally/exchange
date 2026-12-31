"""Fetch the pinned Linux arm64 regtest daemons into a dedicated directory."""
from pathlib import Path
from hashlib import sha256
import argparse
import subprocess
import tarfile
import tempfile

PACKAGES = [
    ("dogecoin/dogecoin", "1.14.9", "dogecoin", "dogecoind",
     "6928c895a20d0bcb6d5c7dcec753d35c884a471aaf8ad4242a89a96acb4f2985"),
    ("litecoin-project/litecoin", "0.21.5.8", "litecoin", "litecoind",
     "129f55defb9045d5635566382c7b9f6fd227d4106a6fc07847a38b25ff9b29a1"),
    ("bitcoin-cash-node/bitcoin-cash-node", "29.2.0", "bitcoin-cash-node", "bitcoind",
     "27e177e5a07dc78c2c0d18798ea2e3925111955509ecdc476e828e7ce8f46383"),
]


def prepare(dest, cache):
    dest.mkdir(exist_ok=True, parents=True)
    expected = {binary for _, _, _, binary, _ in PACKAGES}
    if any(p.name not in expected or p.is_symlink() for p in dest.iterdir()):
        raise ValueError("Use an empty directory dedicated to the three daemons.")
    for repo, version, name, binary, digest in PACKAGES:
        prefix = name + "-" + version
        archive = cache / (prefix + "-aarch64-linux-gnu.tar.gz")
        if not archive.exists():
            url = f"https://github.com/{repo}/releases/download/v{version}/{archive.name}"
            subprocess.run(["curl", "--proto", "=https", "--proto-redir", "=https",
                            "--retry", "2", "-fsSL", url, "-o", archive], check=True)
        if sha256(archive.read_bytes()).hexdigest() != digest:
            raise ValueError("Wrong digest for " + archive.name)
        with tarfile.open(archive, "r:gz") as package:
            info = package.getmember(f"{prefix}/bin/{binary}")
            if not info.isfile():
                raise ValueError(binary)
            data = package.extractfile(info).read()
        path = dest / binary
        if path.exists() and path.read_bytes() != data:
            raise ValueError("Refusing to replace " + str(path))
        if not path.exists():
            with path.open("xb") as out:
                out.write(data)
            path.chmod(0o755)
        print("Verified", prefix)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    parser.add_argument("--cache", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as temp:
        prepare(args.directory, args.cache or Path(temp))
