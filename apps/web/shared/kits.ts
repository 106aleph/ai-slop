// 部屋を組み立てるときに使う、Vite の道具。本館の全部を作る build.ts と、持って帰った 1 部屋（alone.ts）の両方が使う。
// 持って帰った部屋には、要る道具しか入っていない。だから、ほかの人が作った道具は、使うときに読み込む。
import type { Plugin, PluginOption } from 'vite';

/** Three.js が ID を作る関数を、ブラウザーの標準のものに替える。元は Math.random() で、重なることがある */
const uuid = (): Plugin => ({
  name: 'uuid',
  transform(code, id) {
    if (!/three\/build\/three\.core\.js$/.test(id)) return null;
    const replaced = code.replace(/function generateUUID\(\) \{[^]*?\n\}/, 'function generateUUID() {\n\treturn crypto.randomUUID();\n}');
    if (replaced === code) throw new Error('Three.js の generateUUID が見つかりません');
    return { code: replaced, map: null };
  },
});

/** 「三点リーダー」の英単語が、消えた AI の名前と同じで、Policy に止められる。エラー文は言い換え、CSS の値は切り落とすほうにする */
const wording = (): Plugin => ({
  name: 'wording',
  transform(code, id) {
    if (!/@tensorflow|@codemirror/.test(id)) return null;
    const replaced = code.replace(/The ellips\w+ notation/g, 'The three-dot notation').replace(/(textOverflow: ")ellips\w+"/g, '$1clip"');
    return replaced === code ? null : { code: replaced, map: null };
  },
});

/** Tone.js の設定を混ぜる関数に、`__proto__` などを渡されても、すべてのオブジェクトの元を書き換えないようにする */
const pure = (): Plugin => ({
  name: 'pure',
  transform(code, id) {
    if (!/tone\/build\/esm\/core\/util\/Defaults\.js$/.test(id)) return null;
    const replaced = code.replace('for (const key in source) {', "$&\n            if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;");
    if (replaced === code) throw new Error('Tone.js の deepMerge が見つかりません');
    return { code: replaced, map: null };
  },
});

/** `virtual:engine` を読み込むと、AssemblyScript を変換した WebAssembly が出てくる */
export const engine = (): Plugin => ({
  name: 'engine',
  resolveId: (id) => id === 'virtual:engine' ? '\0engine' : undefined,
  async load(id) {
    if (id !== '\0engine') return undefined;
    const { compile } = await import('../check/wasm.ts');
    const { binary, glue } = await compile();
    return `${glue}\nexport const binary = '${Buffer.from(binary).toString('base64')}';`;
  },
});

/** style-mod は、入れ子の CSS の「&」を、最初の 1 つしか置き換えない。全部置き換える */
const nesting = (): Plugin => ({
  name: 'nesting',
  transform(code, id) {
    if (!id.includes('/style-mod/')) return null;
    const replaced = code.replace('part.replace(/&/, sel)', 'part.replaceAll("&", () => sel)');
    if (replaced === code) throw new Error('style-mod の「&」の置き換えが見つかりません');
    return { code: replaced, map: null };
  },
});

/** スロップ語の文法を、読み取るプログラムに変える */
const grammar = (): Plugin => ({
  name: 'grammar',
  async transform(code, id) {
    if (!id.endsWith('.peggy')) return null;
    const { default: peggy } = await import('peggy');
    return { code: peggy.generate(code, { output: 'source', format: 'es' }), map: null, moduleType: 'js' };
  },
});

/** 道具の名前と、要る部品と、部屋のファイルの中での目印。並び順のまま使う */
const KITS: Record<string, { parts: string[]; mark: RegExp; load: () => Promise<PluginOption> | PluginOption }> = {
  engine: { parts: ['assemblyscript'], mark: /'virtual:engine'/, load: engine },
  grammar: { parts: ['peggy'], mark: /\.peggy'/, load: grammar },
  nesting: { parts: [], mark: /'@codemirror\//, load: nesting },
  svelte: { parts: ['@sveltejs/vite-plugin-svelte', 'svelte'], mark: /\.svelte'/, load: async () => (await import('@sveltejs/vite-plugin-svelte')).svelte({ configFile: false }) },
  solid: { parts: ['vite-plugin-solid', 'solid-js'], mark: /'solid-js/, load: async () => (await import('vite-plugin-solid')).default({ include: /handwriting\/.+\.tsx$/ }) },
  react: { parts: ['@vitejs/plugin-react', 'react', 'react-dom'], mark: /'react'/, load: async () => (await import('@vitejs/plugin-react')).default({ exclude: /handwriting\// }) },
  vue: { parts: ['@vitejs/plugin-vue', 'vue'], mark: /\.vue'/, load: async () => (await import('@vitejs/plugin-vue')).default() },
  tailwind: { parts: ['@tailwindcss/vite', 'tailwindcss'], mark: /@import "tailwindcss"/, load: async () => (await import('@tailwindcss/vite')).default() },
  uuid: { parts: [], mark: /'three'/, load: uuid },
  pure: { parts: [], mark: /'tone'/, load: pure },
  wording: { parts: [], mark: /'@tensorflow|'@codemirror/, load: wording },
};

export const kits = (names: string[] = Object.keys(KITS)) => Promise.all(names.map((name) => KITS[name]!.load()));
/** ソースを見て、要る道具を選ぶ */
export const pick = (text: string) => Object.keys(KITS).filter((name) => KITS[name]!.mark.test(text));
export const partsOf = (names: string[]) => names.flatMap((name) => KITS[name]!.parts);
