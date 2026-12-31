import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// 偽の docker を使う。up と jobs は、k8s/compose.yaml の起動の終了コードと、Job の状態
function open(up, jobs = '') {
  const dir = mkdtempSync(join(tmpdir(), 'slop-open-'));
  try {
    writeFileSync(join(dir, 'docker'), `#!/bin/bash
case "$*" in
  *k8s/compose.yaml\\ up*) exit ${up} ;;
  *k8s/compose.yaml\\ ps*) [[ ${up} == 0 ]] && echo cluster ;;
  *get\\ jobs*) echo "slop=${jobs}," ;;
esac
exit 0
`, { mode: 0o755 });
    writeFileSync(join(dir, 'tofu'), '#!/bin/bash\nexit 1\n', { mode: 0o755 });
    return spawnSync('bash', [fileURLToPath(new URL('../admin/open.sh', import.meta.url))], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
    });
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test('Kubernetes が建たなくても、ほかの画面の URL を出し、失敗したことも伝える', () => {
  const { status, stdout } = open(1);
  assert.match(stdout, /Kubernetes +建ちませんでした/);
  assert.match(stdout, /http:\/\/localhost:18025/);
  assert.equal(status, 1);
});

test('全部建てば、成功で終わる', () => {
  const { status, stdout } = open(0, 'Complete');
  assert.match(stdout, /Kubernetes +http:\/\/localhost:14466/);
  assert.equal(status, 0);
});

test('Kubernetes は建ったが Job が失敗したときは、URL も出す', () => {
  const { status, stdout } = open(0, 'Failed');
  assert.match(stdout, /Kubernetes +http:\/\/localhost:14466 （建ちましたが/);
  assert.equal(status, 1);
});
