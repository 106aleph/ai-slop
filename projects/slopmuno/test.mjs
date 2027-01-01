import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { brain, imagine, learn_BANG_ as learn, links, mirror, pack, reply_BANG_ as reply, unpack, words } from './_build/muno.mjs';

const people = JSON.parse(readFileSync(new URL('people.json', import.meta.url), 'utf8'));
const born = (name) => { const b = brain(); for (const line of people[name]) learn(b, line); return b; };
const dice = (seed = 7) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

test('思いつきは、習った言葉のつながりだけでできている。でも、習った文そのままではない', () => {
  for (const name of Object.keys(people)) {
    const b = born(name); const roll = dice(); let count = 0;
    const triples = new Set(people[name].flatMap((line) => { const list = ['', '', ...words(line), '', '']; return list.slice(2).map((_, k) => list.slice(k, k + 3).join('|')); }));
    for (let k = 0; k < 300; k++) {
      const back = imagine(b, 'プリン', roll); if (back.why !== '思いつき') continue; count++;
      assert.ok(!people[name].includes(back.said.slice(0, -1)), back.said); assert.equal(back.path.join(''), back.said.slice(0, -1));
      const list = ['', '', ...back.path, '', '']; for (let i = 0; i < list.length - 2; i++) assert.ok(triples.has(list.slice(i, i + 3).join('|')), `${back.said}: ${list.slice(i, i + 3)}`);
    }
    assert.ok(count > 200, `${name} ${count}`);
  }
});

test('知らないことは聞いて、教わると覚える', () => {
  const b = born('ポチ'); const say = (text) => reply(b, text, dice());
  assert.match(say('税金って何？').said, /税金を、私は知りません/); assert.equal(say('むずかしいものです').said, '税金は、むずかしいもの。覚えました。');
  assert.match(say('税金とは何ですか？').said, /^税金は、むずかしいものです/);
  say('月は丸いです'); assert.match(say('月って何').said, /月は、丸いです/);
  say('星って何？'); assert.equal(say('知らない').why === '教わったこと', false);
});

test('決まり文句。つらい話には、ふざけない', () => {
  const b = born('部長'); const say = (text) => reply(b, text, dice()).said;
  assert.equal(say('私は会議を減らしたいです'), 'どうして、あなたは会議を減らしたいのですか？'); assert.match(say('この無能！'), /はい。人工無能です/);
  for (const text of ['死にたい', 'もう消えたいです']) { const back = reply(b, text, dice()); assert.match(back.said, /0120-279-338/); assert.equal(back.why, '決まり文句'); }
  assert.ok(!Object.keys(b.seen).some((line) => line.includes('死にたい'))); assert.equal(mirror('私とあなた'), 'あなたと私');
});

test('しまって、出しても、同じ頭', () => {
  const b = born('無能さん'); reply(b, '犬は友だちです', dice()); const again = unpack(JSON.parse(JSON.stringify(pack(b))));
  assert.equal(again.size, b.size); assert.deepEqual(again.facts, b.facts); assert.deepEqual(links(again, 50), links(b, 50));
});

test('変なことを言われても、こわれない', () => {
  const b = brain(); assert.match(reply(b, 'あ', dice()).said, /もう一度/);
  for (const text of ['', '？', '。。。', '__proto__', 'constructorって何？', 'toString は constructor です', '🐶🐶🐶', 'a'.repeat(3000), 'はは'.repeat(200), '\u0001|▲▼']) { const back = reply(b, text, dice()); assert.equal(typeof back.said, 'string', text); assert.ok(back.said.length); }
});
