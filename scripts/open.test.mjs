import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// 偽の docker を使う。k8s が false なら、Kubernetes だけ起動に失敗する
function open(k8s) {
  const dir = mkdtempSync(join(tmpdir(), 'slop-open-'));
  try {
    writeFileSync(join(dir, 'docker'), `#!/bin/bash\n[[ "$*" == *k8s/compose.yaml* ]] && exit ${k8s ? 0 : 1}\nexit 0\n`, { mode: 0o755 });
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
  const { status, stdout } = open(false);
  assert.match(stdout, /Kubernetes +建ちませんでした/);
  assert.match(stdout, /http:\/\/localhost:18025/);
  assert.equal(status, 1);
});

test('全部建てば、成功で終わる', () => {
  const { status, stdout } = open(true);
  assert.match(stdout, /Kubernetes +http:\/\/localhost:14466/);
  assert.equal(status, 0);
});
