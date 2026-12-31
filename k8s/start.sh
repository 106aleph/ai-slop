#!/bin/sh
# cluster コンテナの中で動く。k3s を起動し、画面（Headlamp）に渡す、見るだけの鍵を作る。

set -eu

key=/viewer/config
rm -f "$key"

(
  until kubectl apply -f /workspace/k8s/viewer.yaml > /dev/null 2>&1; do sleep 1; done
  until token=$(kubectl create token viewer -n kube-system --duration=8760h 2> /dev/null); do sleep 1; done
  # 管理者の設定から行き先だけを写して、鍵は見るだけのものにする
  kubectl config view --raw --minify -o 'jsonpath={.clusters[0].cluster.certificate-authority-data}' | base64 -d > /tmp/ca.crt
  export KUBECONFIG="$key.new"
  kubectl config set-cluster default --server=https://127.0.0.1:6443 --certificate-authority=/tmp/ca.crt --embed-certs > /dev/null
  kubectl config set-credentials viewer --token="$token" > /dev/null
  kubectl config set-context default --cluster=default --user=viewer > /dev/null
  kubectl config use-context default > /dev/null
  chmod 644 "$key.new"
  mv "$key.new" "$key"
) &

exec k3s "$@"
