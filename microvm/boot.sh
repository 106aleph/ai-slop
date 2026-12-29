#!/bin/sh
# コンテナの中で Firecracker を起動する。引数はスロップの回数。
set -eu

count="${1:-3}"
case "$count" in
  '' | *[!0-9]*)
    echo "COUNT は 0 以上の整数で指定してください: $count" >&2
    exit 2
    ;;
esac

if [ ! -w /dev/kvm ]; then
  echo "/dev/kvm が使えません。--device /dev/kvm を付けるか、VM の立てられるマシンでお試しください。" >&2
  exit 1
fi

cat > /tmp/vm.json <<JSON
{
  "boot-source": {
    "kernel_image_path": "/vm/vmlinux",
    "initrd_path": "/vm/initramfs.gz",
    "boot_args": "console=ttyS0 reboot=k panic=1 quiet loglevel=1 SLOP_COUNT=$count"
  },
  "drives": [],
  "machine-config": { "vcpu_count": 1, "mem_size_mib": 256 }
}
JSON

# VM の終了コードは受け取れないので、遺言があるかどうかで判断する
timeout 60 firecracker --no-api --config-file /tmp/vm.json < /dev/null | tee /tmp/console.log
grep -q '役目を終えました' /tmp/console.log
