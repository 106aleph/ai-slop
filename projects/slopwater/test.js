// ブラウザーの中で動くテスト。結果を題名に書く。check.sh が読む
const said = [];
const check = (name, ok, more = '') => said.push(`${ok ? 'ok' : 'だめ'} ${name}${more === '' ? '' : `（${more}）`}`);
try {
  const canvas = document.getElementById('water');
  [canvas.width, canvas.height] = [320, 180];
  const sources = JSON.parse(document.getElementById('sources').textContent);
  const water = pour(canvas, sources, 90);
  const [wide, high] = water.small;
  const worst = () => {
    const flow = water.read('flow'), at = (x, y, i) => flow[(y * wide + x) * 4 + i];
    let sum = 0;
    for (let y = 1; y < high - 1; y++) for (let x = 1; x < wide - 1; x++) sum += Math.abs(at(x + 1, y, 0) - at(x, y, 0) + at(x, y + 1, 1) - at(x, y, 1));
    return sum / wide / high;
  };
  const ink = () => { const all = water.read('ink'); let sum = 0; for (let i = 0; i < all.length; i += 4) sum += all[i]; return sum; };
  const fast = () => Math.max(...water.read('flow').map(Math.abs));

  water.step(1 / 60);
  check('何もしなければ、動かない', fast() === 0);

  water.stir([0.3, 0.5], [0.4, 0.5], [200, 0], 0.08);
  const before = worst();
  water.rounds = 60; water.step(1 / 600); water.rounds = 14;
  check('押されても、水はほとんど縮まない', worst() < before * 0.3, `${before.toFixed(3)} から ${worst().toFixed(3)}`);

  water.clear(); water.fade = 1;
  water.drip([0.5, 0.5], [0.5, 0.5], [1, 0, 0], 0, 0.1);
  water.stir([0.45, 0.5], [0.5, 0.5], [60, 40], 0.1);
  const poured = ink();
  for (let i = 0; i < 60; i++) water.step(1 / 60);
  check('混ぜても、インクの量はだいたい同じ', Math.abs(ink() / poured - 1) < 0.15, `${(ink() / poured * 100).toFixed(1)}%`);

  water.clear(); water.river = 60;
  water.stone([0.4, 0.5], [0.4, 0.5], 1, 0.12);
  let shake = 0;
  for (let i = 0; i < 420; i++) { water.step(1 / 60); if (i > 200 && i % 10 === 0) { const flow = water.read('flow'); shake = Math.max(shake, Math.abs(flow[((high >> 1) * wide + Math.round(wide * 0.62)) * 4 + 1])); } }
  const flow = water.read('flow'), inside = ((high >> 1) * wide + Math.round(wide * 0.4)) * 4;
  check('岩の中は、流れない', flow[inside] === 0 && flow[inside + 1] === 0);
  check('岩のうしろで、流れが上下に揺れる', shake > 5, shake.toFixed(1));
  check('川は、こわれない', flow.every(Number.isFinite) && fast() < 900, `いちばん速くて ${fast().toFixed(0)}`);

  water.clear(); water.river = 0; water.lift = 150;
  water.drip([0.5, 0.2], [0.5, 0.2], [0, 0, 0], 1, 0.1);
  for (let i = 0; i < 20; i++) water.step(1 / 60);
  check('温かいところは、上がる', water.read('flow')[((Math.round(high * 0.25)) * wide + (wide >> 1)) * 4 + 1] > 5);

  water.clear();
  const paper = Object.assign(document.createElement('canvas'), { width: 320, height: 180 });
  paper.getContext('2d').fillRect(0, 0, 160, 90);
  water.stamp(paper, null);
  const wall = water.read('wall'), at = (x, y) => wall[(y * 320 + x) * 4];
  check('書いた形は、上下さかさまにならない', at(40, 170) === 1 && at(40, 10) === 0 && at(300, 170) === 0);

  const all = () => { const flat = water.read('wall'); let sum = 0; for (let i = 0; i < flat.length; i += 4) sum += flat[i]; return sum / flat.length * 4; };
  water.stamp(paper, [1, 0, 0]);
  const [stones, inked] = [all(), ink()];
  water.lighten();
  check('細かさを半分にしても、岩とインクは残る', canvas.width === 160 && Math.abs(all() - stones) < 0.01 && Math.abs(ink() * 4 / inked - 1) < 0.02);

  for (let kind = 0; kind < 4; kind++) water.show(kind);
  check('絵にできる', canvas.getContext('webgl2').getError() === 0);
} catch (error) { said.push(`だめ ${error.message}`); }
document.body.textContent = `${said.join('\n')}\n終わり\n`;
document.body.style.whiteSpace = 'pre';
