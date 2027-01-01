// GitHub の REST API。要るところだけ。

export class GitHubError extends Error {
  constructor(/** @type {number} */ status, /** @type {string} */ message) {
    super(message);
    this.status = status;
  }
}

/** @param {{ token: string, api: string, wait?: (ms: number) => Promise<unknown> }} options */
export function github({ token, api, wait = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
  /** @param {string} method @param {string} path @param {unknown} [body] @param {string} [accept] */
  async function ask(method, path, body, accept = 'application/vnd.github+json') {
    for (let tries = 1; ; tries++) {
      const response = await fetch(api + path, {
        method,
        headers: { accept, authorization: `Bearer ${token}`, 'user-agent': 'slop-action', 'x-github-api-version': '2022-11-28', ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : null,
        signal: AbortSignal.timeout(20000),
      });
      // 向こうの調子が悪いときだけ、少し待ってやり直す。書きこみは 2 回になると困るので、やり直さない
      if (response.status >= 500 && method === 'GET' && tries < 4) {
        await response.body?.cancel();
        await wait(500 * 2 ** tries);
        continue;
      }
      if (!response.ok) throw new GitHubError(response.status, `GitHub が ${response.status} を返しました（${method} ${path.split('?')[0]}）: ${(await response.text()).slice(0, 200)}`);
      return response;
    }
  }

  /** 全部のページを集める。@param {string} path @returns {Promise<any[]>} */
  async function all(path) {
    const found = [];
    for (let page = 1; page <= 30; page++) {
      const part = await (await ask('GET', `${path}?per_page=100&page=${page}`)).json();
      found.push(...part);
      if (part.length < 100) break;
    }
    return found;
  }

  return {
    files: (/** @type {string} */ repo, /** @type {number} */ number) => all(`/repos/${repo}/pulls/${number}/files`),
    comments: (/** @type {string} */ repo, /** @type {number} */ number) => all(`/repos/${repo}/issues/${number}/comments`),
    /** ファイルの全文。なければ undefined */
    async text(/** @type {string} */ repo, /** @type {string} */ path, /** @type {string} */ ref) {
      try {
        return await (await ask('GET', `/repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`, undefined, 'application/vnd.github.raw+json')).text();
      } catch (error) {
        if (error instanceof GitHubError && error.status === 404) return undefined;
        throw error;
      }
    },
    /** 行に付いたコメント */
    notes: (/** @type {string} */ repo, /** @type {number} */ number) => all(`/repos/${repo}/pulls/${number}/comments`),
    /** 行へのコメントを、まとめて 1 回で付ける。@param {string} repo @param {number} number @param {string} commit @param {{ path: string, line: number, body: string }[]} notes */
    review: (repo, number, commit, notes) => ask('POST', `/repos/${repo}/pulls/${number}/reviews`, { commit_id: commit, event: 'COMMENT', comments: notes.map((note) => ({ side: 'RIGHT', ...note })) }),
    create: (/** @type {string} */ repo, /** @type {number} */ number, /** @type {string} */ body) => ask('POST', `/repos/${repo}/issues/${number}/comments`, { body }),
    update: (/** @type {string} */ repo, /** @type {number} */ id, /** @type {string} */ body) => ask('PATCH', `/repos/${repo}/issues/comments/${id}`, { body }),
  };
}
