#!/bin/sh
# cluster コンテナの健康診断から呼ばれる。画面（Headlamp）に渡す、見るだけの鍵を 1 回だけ作る。
#
# k3s は起動した直後に、中のプロセスを全部別の cgroup へ移す。そのときにプロセスを増やすと
# 失敗して終わることがあるので、起動には割り込まず、準備ができてから作る。

set -eu

key=/viewer/config
[ -s "$key" ] && exit 0

kubectl apply -f /workspace/k8s/viewer.yaml > /dev/null
token=$(kubectl create token viewer -n kube-system --duration=8760h)

# 管理者の設定から行き先だけを写して、鍵は見るだけのものにする
kubectl config view --raw --minify -o 'jsonpath={.clusters[0].cluster.certificate-authority-data}' | base64 -d > /tmp/ca.crt
export KUBECONFIG="$key.new"
kubectl config set-cluster default --server=https://127.0.0.1:6443 --certificate-authority=/tmp/ca.crt --embed-certs > /dev/null
kubectl config set-credentials viewer --token="$token" > /dev/null
kubectl config set-context default --cluster=default --user=viewer > /dev/null
kubectl config use-context default > /dev/null
chmod 644 "$key.new"
mv "$key.new" "$key"
