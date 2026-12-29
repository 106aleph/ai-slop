"""圧縮された Linux カーネルから、Firecracker が読める ELF を取り出す。"""

import subprocess
import sys
import zlib

source, target = sys.argv[1:]
image = open(source, "rb").read()


def gunzip(data: bytes) -> bytes:
    try:
        return zlib.decompressobj(31).decompress(data)
    except zlib.error:
        return b""


def unzstd(data: bytes) -> bytes:
    # 後ろに余計なデータが続くので、終了コードは気にしない
    return subprocess.run(["zstd", "-dc"], input=data, capture_output=True).stdout


for magic, decompress in ((b"\x1f\x8b\x08", gunzip), (b"\x28\xb5\x2f\xfd", unzstd)):
    at = image.find(magic)
    while at != -1:
        kernel = decompress(image[at:])
        if kernel.startswith(b"\x7fELF"):
            open(target, "wb").write(kernel)
            print(f"カーネルを取り出しました（{len(kernel) // 1024 // 1024} MiB）")
            sys.exit()
        at = image.find(magic, at + 1)

sys.exit("カーネルの中にカーネルが見つかりませんでした")
