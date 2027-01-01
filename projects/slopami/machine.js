// 編みもの機。Lua の関数 me に 1 目ずつ聞いて、編み地にする
import lua from 'fengari/src/lua.js';
import lauxlib from 'fengari/src/lauxlib.js';
import lbaselib from 'fengari/src/lbaselib.js';
import lmathlib from 'fengari/src/lmathlib.js';
import lstrlib from 'fengari/src/lstrlib.js';
import ltablib from 'fengari/src/ltablib.js';
import lutf8lib from 'fengari/src/lutf8lib.js';
import defs from 'fengari/src/defs.js';

const { to_luastring, to_jsstring } = defs;
export const MOST = { haba: 120, dan: 240, iro: 8 };
// 全部編むまでに、ここまでは待つ。終わらないくり返しは、途中で止める
const LIMIT = 4e7;
// 並太の毛糸の、だいたいの数。10 cm 四方で 22 目 30 段、1 目に 1.25 cm、2 m で 1 g
export const GAUGE = { me: 22, dan: 30, thread: 1.25, heavy: 200 };
const HELP = `
function e(art, x, y)
  local rows = {}
  for row in art:gmatch("[^\\n]+") do rows[#rows + 1] = row end
  local row = rows[#rows - y % #rows]
  local k = x % #row + 1
  return row:sub(k, k)
end`;

export function knit(source) {
  const L = lauxlib.luaL_newstate(); let used = 0;
  for (const [name, open] of [['_G', lbaselib.luaopen_base], ['string', lstrlib.luaopen_string], ['table', ltablib.luaopen_table], ['math', lmathlib.luaopen_math], ['utf8', lutf8lib.luaopen_utf8]]) { lauxlib.luaL_requiref(L, to_luastring(name), open, 1); lua.lua_settop(L, 0); }
  // ファイルを読む命令は、いらない。pcall があると、止める合図までつかまえてしまう
  for (const name of ['dofile', 'loadfile', 'pcall', 'xpcall', 'print']) { lua.lua_pushnil(L); lua.lua_setglobal(L, to_luastring(name)); }
  lua.lua_sethook(L, () => { used += 1000; if (used > LIMIT) { lauxlib.luaL_where(L, 0); lua.lua_pushstring(L, to_luastring('終わりません。くり返しが、止まらないようです')); lua.lua_concat(L, 2); lua.lua_error(L); } }, lua.LUA_MASKCOUNT, 1000);
  const fail = () => { const said = to_jsstring(lua.lua_tostring(L, -1) ?? to_luastring('わからないまちがい')); const [, line, what] = said.match(/^\[string ".*?"\]:(\d+): ([\s\S]*)$/) ?? [, , said]; return Object.assign(new Error(what), { line: line && Number(line) }); };
  const run = (text) => { const bytes = to_luastring(text); if (lauxlib.luaL_loadbuffer(L, bytes, bytes.length, to_luastring('moyo')) !== lua.LUA_OK || lua.lua_pcall(L, 0, 0, 0) !== lua.LUA_OK) throw fail(); };
  run(HELP); run(source);
  const size = (name) => { lua.lua_getglobal(L, to_luastring(name)); const n = lua.lua_tointeger(L, -1); lua.lua_pop(L, 1); if (!(n >= 1 && n <= MOST[name])) throw new Error(`${name} は、1 から ${MOST[name]} までの数にしてください`); return n; };
  const [haba, dan] = [size('haba'), size('dan')]; const iro = [];
  if (lua.lua_getglobal(L, to_luastring('iro')) !== lua.LUA_TTABLE) throw new Error('iro に、毛糸の色を並べてください');
  for (let k = 1; k <= MOST.iro; k++) { lua.lua_rawgeti(L, -1, k); const color = lua.lua_isstring(L, -1) ? to_jsstring(lua.lua_tostring(L, -1)) : undefined; lua.lua_pop(L, 1); if (color === undefined) break; if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error(`iro の ${k} 番めは、"#d9363e" のように書いてください`); iro.push(color); }
  lua.lua_pop(L, 1); if (!iro.length) throw new Error('毛糸が、1 玉もありません');
  const yarn = new Uint8Array(haba * dan); const ura = new Uint8Array(haba * dan);
  for (let y = 0; y < dan; y++) for (let x = 0; x < haba; x++) {
    if (lua.lua_getglobal(L, to_luastring('me')) !== lua.LUA_TFUNCTION) throw new Error('function me(x, y) が、ありません');
    lua.lua_pushinteger(L, x); lua.lua_pushinteger(L, y);
    if (lua.lua_pcall(L, 2, 2, 0) !== lua.LUA_OK) throw fail();
    const color = lua.lua_tointeger(L, -2); if (!(color >= 1 && color <= iro.length)) throw new Error(`${y + 1} 段めの ${x + 1} 目めで、ない色を使っています`);
    yarn[y * haba + x] = color - 1; ura[y * haba + x] = lua.lua_toboolean(L, -1) ? 1 : 0; lua.lua_pop(L, 2);
  }
  return { haba, dan, iro, yarn, ura };
}

// 色ごとの毛糸の長さと重さ。裏で長く渡る糸（指が引っかかる）も数える
export function check({ haba, dan, iro, yarn }) {
  const count = iro.map(() => 0); let longest = { long: 0 };
  for (let y = 0; y < dan; y++) {
    const last = new Map();
    for (let x = 0; x < haba; x++) {
      const c = yarn[y * haba + x]; count[c]++;
      if (last.has(c) && x - last.get(c) - 1 > longest.long) longest = { long: x - last.get(c) - 1, row: y + 1, color: c };
      last.set(c, x);
    }
  }
  // 編みはじめの糸や、渡り糸の分を、1 割みておく
  const yarns = iro.map((color, k) => { const meters = count[k] * GAUGE.thread / 100 * 1.1; return { color, count: count[k], meters, grams: meters * 100 / GAUGE.heavy }; });
  return { yarns, longest, wide: haba / GAUGE.me * 10, tall: dan / GAUGE.dan * 10 };
}
