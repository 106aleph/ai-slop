import assert from 'node:assert/strict';
import test from 'node:test';
import { drawChart, readChart, span, ticks } from './chart.ts';
import { readCsv, writeCsv } from './csv.ts';
import { cellName, parse, print, shift } from './formula.ts';
import { readInput, Sheet } from './sheet.ts';

const at = (name: string): [number, number] => {
  const m = /^([A-Z]+)(\d+)$/.exec(name)!;
  return [[...m[1]!].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1, Number(m[2]) - 1];
};
const sheetOf = (cells: Record<string, string>): Sheet => {
  const sheet = new Sheet();
  sheet.change(Object.entries(cells).map(([name, input]): [number, number, string] => [...at(name), input]));
  return sheet;
};
const text = (sheet: Sheet, name: string): string => sheet.text(...at(name));
const answer = (formula: string, cells: Record<string, string> = {}): string => text(sheetOf({ ...cells, Z99: `=${formula}` }), 'Z99');

test('計算の順番', () => {
  for (const [formula, want] of Object.entries({
    '1+2*3': '7', '(1+2)*3': '9', '-2^2': '4', '2^3^2': '64', '10-3-2': '5', '50%*4': '2', '1&2+3': '15', '"a"="A"': 'TRUE', '1<2': 'TRUE', '1/0': '#DIV/0!', '0.1+0.2': '0.3',
    '１＋２': '3', '"全角１"&1': '全角１1', '"a""b"': 'a"b', '1=1=TRUE': 'TRUE', '"x"*2': '#VALUE!', '"3"*2': '6', '10^999': '#NUM!', 'NO(1)': '#NAME?', '1+': '#SYNTAX!', 'constructor(1)': '#NAME?',
  })) assert.equal(answer(formula), want, formula);
  assert.equal(answer(`${'('.repeat(500)}1${')'.repeat(500)}`), '#SYNTAX!');
});

test('関数', () => {
  const cells = { A1: '3', A2: '1', A3: 'たぶん', A4: '', A5: '4', B1: 'x', B2: 'y', B3: 'たぶん雨', B4: 'z', B5: 'X', C1: '10', C2: '20', C3: '30', C5: '50' };
  for (const [formula, want] of Object.entries({
    'SPARK(0,1,2,3,4,5,6,7)': '▁▂▃▄▅▆▇█', 'グラフ(5,5)': '▄▄', 'SPARK(1,"x",2)': '▁ █', 'SPARK("x")': '', 'SUM(A1:A5)': '8', 'SUM(A1:A5,10,"2")': '20', 'AVERAGE(A1:A5)': '2.66666666667', 'MEDIAN(A1:A5)': '3', 'MIN(A1:A5)': '1', 'MAX(A4)': '0', 'MAX(0-5,0-2)': '-2', 'COUNT(A1:A5)': '3', 'COUNTA(A1:A5)': '4',
    'COUNTIF(A1:A5,">=3")': '2', 'COUNTIF(B1:B5,"x")': '2', 'COUNTIF(B1:B5,"たぶん*")': '1', 'SUMIF(B1:B5,"x",C1:C5)': '60', 'AVERAGEIF(B1:B5,"ない",C1:C5)': '#DIV/0!', 'COUNTIF(B1:B5,"<>x")': '3',
    'ROUND(1.005,2)': '1.01', 'ROUND(0-2.5,0)': '-3', 'ROUND(1234,0-2)': '1200', 'ROUNDUP(1.01,1)': '1.1', 'ROUNDDOWN(0-1.19,1)': '-1.1', 'ROUND(1e21,2)': '1e+21', 'MOD(0-1,3)': '2', 'SQRT(0-1)': '#NUM!',
    'IF(A1>2,"大","小")': '大', 'IF(FALSE,1/0)': 'FALSE', 'IFERROR(1/0,"だめ")': 'だめ', 'LEN("🎉あ")': '2', 'LEFT("たぶん",2)': 'たぶ', 'RIGHT("たぶん",0)': '', 'MID("たぶんね",2,2)': 'ぶん', 'SUBSTITUTE("a-a","a","$&")': '$&-$&',
    'FIND("ん","🎉たぶん")': '4', 'TEXTJOIN("、",TRUE,A1:A5)': '3、1、たぶん、4', 'VLOOKUP("y",B1:C5,2,FALSE)': '20', 'VLOOKUP("ない",B1:C5,2,FALSE)': '#N/A', 'INDEX(B1:C5,3,2)': '30', 'MATCH(25,C1:C3,1)': '2', 'MATCH("z",B1:B5,0)': '4',
    'YEAR(DATE(2027,1,1))': '2027', 'DATE(2027,1,1)': '46388', 'MONTH(DATE(2027,14,1))': '2', '皇紀(DATE(2027,1,1))': '2687', 'スロップ("念のため。たぶん")': '2', '合計(A1:A2)': '4', 'REPT("a",1e9)': '#VALUE!', 'LEN()': '#VALUE!', 'A1:A3+1': '#VALUE!', 'A1:A2': '#VALUE!',
    'AND(A1>1,A2>1)': 'FALSE', 'ISBLANK(A4)': 'TRUE', 'A4&"x"': 'x', 'A4=0': 'TRUE', 'A4=""': 'TRUE', 'A4': '0', 'COUNTIF(A1:A5,0)': '0',
  })) assert.equal(answer(formula, cells), want, formula);
});

test('打たれたものを読む', () => {
  for (const [input, want] of [['12', 12], ['1,234.5', 1234.5], ['１２', 12], ['15%', 0.15], ['1e3', 1000], ['.5', 0.5], ['1,23', '1,23'], ['-', '-'], ["'007", '007'], ['true', true], ['', null], [' a ', ' a '], ['090-1', '090-1']] as const) assert.equal(readInput(input), want, input);
});

test('使っているセルだけが、順番どおりに変わる', () => {
  const sheet = sheetOf({ D1: '=C1+B1', C1: '=B1*2', B1: '=A1+1', A1: '1', E1: '=SUM(A1:D1)' });
  assert.equal(text(sheet, 'E1'), '13');
  sheet.set(0, 0, '10');
  assert.deepEqual(['B1', 'C1', 'D1', 'E1'].map((n) => text(sheet, n)), ['11', '22', '33', '76']);
  sheet.undo();
  assert.equal(text(sheet, 'E1'), '13');
  sheet.redo();
  assert.equal(text(sheet, 'E1'), '76');
});

test('ぐるぐる回る式は、そう言う。直せば戻る', () => {
  const sheet = sheetOf({ A1: '=B1', B1: '=C1+1', C1: '=A1', D1: '=A1+1', E1: '=IFERROR(A1,0)', F1: '=SUM(F1:F3)', G1: '5' });
  assert.deepEqual(['A1', 'B1', 'C1', 'D1', 'E1', 'F1', 'G1'].map((n) => text(sheet, n)), ['#CYCLE!', '#CYCLE!', '#CYCLE!', '#CYCLE!', '#CYCLE!', '#CYCLE!', '5']);
  sheet.set(2, 0, '7');
  assert.deepEqual(['A1', 'B1', 'C1', 'D1', 'E1'].map((n) => text(sheet, n)), ['8', '8', '7', '9', '8']);
});

test('長くつながっていても、あふれない', () => {
  const sheet = new Sheet();
  sheet.change(Array.from({ length: 9000 }, (_, i): [number, number, string] => [0, i, i ? `=A${i}+1` : '1']));
  assert.equal(text(sheet, 'A9000'), '9000');
  sheet.set(0, 0, '100');
  assert.equal(text(sheet, 'A9000'), '9099');
});

test('式の書き直し', () => {
  for (const source of ['1+2*3', '(1+2)*3', '1-(2-3)', '-(1+2)', '(-A1)^2', 'SUM($A1:B$2,"x""y")', '(1+2)%', '1<2=TRUE', '2^(3^2)']) assert.deepEqual(parse(print(parse(source))), parse(source), source);
  assert.equal(print(shift(parse('A1+$A1+A$1+$A$1+SUM(B2:C3)'), 1, 2)), 'B3+$A3+B$1+$A$1+SUM(C4:D5)');
  assert.equal(print(shift(parse('A1+SUM(A1:B2)'), 0, -1)), '#REF!+SUM(#REF!:#REF!)');
});

test('行と列を、ふやす・へらす', () => {
  const sheet = sheetOf({ A1: '1', A2: '2', A3: '3', A4: '=SUM(A1:A3)', B1: '=A3*10', B2: '=A2' });
  sheet.insert('row', 1, 2);
  assert.deepEqual([sheet.input(0, 5), sheet.input(1, 0), text(sheet, 'A6'), text(sheet, 'B1')], ['=SUM(A1:A5)', '=A5*10', '6', '30']);
  sheet.undo();
  sheet.insert('row', 1, -1);
  assert.deepEqual([sheet.input(0, 2), text(sheet, 'A3'), text(sheet, 'B1')], ['=SUM(A1:A2)', '4', '30']);
  sheet.undo();
  sheet.insert('row', 2, -1);
  assert.deepEqual([sheet.input(0, 2), text(sheet, 'B1')], ['=SUM(A1:A2)', '#REF!'], '端が消えたら縮み、なくなったものは、そう言う');
  sheet.insert('column', 0, -1);
  assert.equal(text(sheet, 'A2'), '#REF!');
});

test('CSV', () => {
  const rows = [['a', 'b,c', 'd"e'], ['', '改\n行', ''], ['x', '', '']];
  assert.deepEqual(readCsv(writeCsv(rows)), rows);
  assert.deepEqual(readCsv('\ufeffa,b\r\nc\r\n'), [['a', 'b'], ['c']]);
  assert.deepEqual(readCsv(''), [['']]);
  assert.deepEqual(readCsv('a,'), [['a', '']]);
  assert.deepEqual(readCsv('"とじていない'), [['とじていない']]);
  assert.equal(cellName(701, 0), 'ZZ1');
});

test('でたらめに変えても、全部を初めから計算したのと同じ', () => {
  let seed = 2687;
  const roll = (n: number): number => (seed = (seed * 1103515245 + 12345) % 2 ** 31, Math.floor(seed / 65536) % n);
  const name = (): string => cellName(roll(5), roll(6));
  const make = (): string => ['', String(roll(20)), `=${name()}+${name()}`, `=SUM(${name()}:${name()})`, `=IF(${name()}>5,${name()},1)`, 'あ', `=IFERROR(${name()}/${name()},0)`][roll(7)]!;
  const sheet = new Sheet();
  for (let turn = 0; turn < 3000; turn++) {
    const action = roll(12);
    if (action === 0) sheet.undo();
    else if (action === 1) sheet.redo();
    else if (action === 2) sheet.insert(roll(2) ? 'row' : 'column', roll(6), [-1, 1][roll(2)]!);
    else sheet.set(roll(5), roll(6), make());
    const fresh = new Sheet();
    fresh.change(sheet.entries().map(([n, input]): [number, number, string] => [...at(n), input]));
    for (const [n] of sheet.entries()) assert.equal(text(sheet, n), text(fresh, n), `${turn} 回目の ${n}（${sheet.input(...at(n))}）`);
  }
});

test('色とグラフも、戻せて、行といっしょに動く', () => {
  const sheet = sheetOf({ A1: '1', A2: '2', A3: '3' });
  const chart = { kind: 'bar', brag: false, box: { left: 0, top: 0, right: 0, bottom: 2 }, x: 0, y: 0 } as const;
  sheet.change([], [[0, 1, 'red'], [0, 2, 'bold']]);
  sheet.change([], [], [chart]);
  sheet.insert('row', 1, 1);
  assert.deepEqual([sheet.look(0, 1), sheet.look(0, 2), sheet.look(0, 3), sheet.charts[0]!.box.bottom], ['', 'red', 'bold', 3]);
  sheet.insert('row', 0, -4);
  assert.deepEqual([sheet.charts.length, sheet.lookEntries().length], [0, 0], '元がなくなれば、グラフもなくなる');
  sheet.undo();
  sheet.undo();
  assert.deepEqual([sheet.lookEntries(), sheet.charts], [[['A2', 'red'], ['A3', 'bold']], [chart]]);
  assert.equal(sheet.undo(), null);
  assert.equal(sheet.charts.length, 0);
  sheet.undo();
  assert.equal(sheet.look(0, 1), '');
  sheet.redo();
  sheet.change([], [[0, 1, 'red']]);
  sheet.redo();
  assert.equal(sheet.charts.length, 1, '何も変わらなければ、やり直せるまま');
});

const boxed = (name: string): { left: number; top: number; right: number; bottom: number } => {
  const [[left, top], [right, bottom]] = name.split(':').map(at) as [[number, number], [number, number]];
  return { left, top, right, bottom };
};

test('グラフは、名前と見出しを見分ける', () => {
  const sheet = sheetOf({ A1: '月', B1: '卵', C1: '牛乳', A2: '睦月', B2: '3', C2: '=B2*2', A3: '如月', B3: 'なし', C3: '=1/0', A4: '弥生', B4: '5', C4: '1', A6: '合計', B6: '8' });
  assert.deepEqual(readChart(sheet, boxed('A1:C6')), { labels: ['睦月', '弥生', '合計'], series: [{ name: '卵', values: [3, 5, 8] }, { name: '牛乳', values: [6, 1, null] }], left: 0 });
  assert.deepEqual(readChart(sheet, boxed('B2:B4')).labels, ['2', '4']);
  assert.deepEqual(readChart(sheet, boxed('A2:C2')), { labels: ['1', '2'], series: [{ name: '睦月', values: [3, 6] }], left: 0 }, '1 行なら、左から右へ');
  assert.equal(readChart(sheet, boxed('A1:A4')).series.length, 0);
  assert.equal(readChart(sheetOf({ A1: '1' }), boxed('A1:ZZ9999')).series.length, 1, '何もない所まで選んでもよい');
  const many = sheetOf(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [1, 2].map((r) => [cellName(i, r), String(i * r)])).flat()));
  assert.deepEqual([readChart(many, boxed('A1:T9')).series.length, readChart(many, boxed('A1:T9')).left], [8, 12]);
});

test('目盛りは、0 から。盛ると、0 からではない', () => {
  assert.deepEqual(ticks(0, 100), [0, 20, 40, 60, 80, 100]);
  assert.deepEqual(ticks(-0.3, 0.3), [-0.2, 0, 0.2]);
  const data = { labels: ['a', 'b'], series: [{ name: '', values: [98, 99] }], left: 0 };
  assert.deepEqual(span(data, false), [0, 100]);
  const [low, high] = span(data, true);
  assert.ok(low > 97 && low < 98 && high > 99 && high < 100);
  assert.deepEqual(span({ ...data, series: [{ name: '', values: [5, 5] }] }, true)[0], 0, '差がなければ、盛れない');
});

test('どんな数でも、絵が壊れない', () => {
  for (const values of [[0, 0], [-5, -1], [1e-9, 2e-9], [1e300, -1e300], [5], [null, 3, null], [], [0.1, 0.2, 0.3]]) {
    for (const kind of ['bar', 'side', 'line'] as const) for (const brag of [false, true]) {
      const svg = drawChart({ labels: values.map(() => '<b>"たぶん"&'), series: [{ name: '', values }], left: 0 }, kind, brag, 300, 200);
      assert.doesNotMatch(svg, /NaN|Infinity|undefined|<b>/, `${kind} ${values}`);
    }
  }
});
