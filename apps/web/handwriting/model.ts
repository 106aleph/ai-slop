// 文の癖から、どの AI が書いたか当てるモデル。開いた人のブラウザーの中で、その場で学習する。
import * as tf from '@tensorflow/tfjs-core';
import '@tensorflow/tfjs-backend-cpu';

/** 文は、texts/ に、本人が書いたまま置いてある。出どころは、その文の上の行 */
export const WRITERS = [
  { name: 'Claude', file: 'claude' },
  { name: 'Codex', file: 'codex' },
  { name: 'Copilot', file: 'copilot' },
  { name: 'Gemini', file: 'gemini' },
  { name: 'Qwen', file: 'qwen' },
] as const;
export const pathOf = (file: string) => `apps/web/handwriting/texts/${file}.txt`;

export interface Sample { text: string; writer: number; from: string }

/** 1 行が 1 文。「# 」の行は、その下の文の出どころ。名前が書いてあると当たってしまうので、隠す。 */
export function linesOf(texts: string, writer: number): Sample[] {
  let from = '';
  const seen = new Set<string>();
  return texts.split('\n').flatMap((line) => {
    if (line.startsWith('# ')) { from = line.split(' ')[1]!; return []; }
    const text = hide(line.trim());
    if (!text || seen.has(text)) return [];
    seen.add(text);
    return [{ text, writer, from }];
  });
}
export const hide = (text: string) => text.replace(/claude|opus|sonnet|haiku|codex|gpt-?[\d.]*|openai|chatgpt|copilot|github|gemini|google|qwen(-?(max|turbo|coder))?|\bmax\b|\bturbo\b|anthropic/gi, '○○');

/** 同じ文は、いつも同じ組に入る。学習に使った文を、試験に出さないため。 */
export function divide(samples: Sample[]): { study: Sample[]; exam: Sample[] } {
  const study: Sample[] = [];
  const exam: Sample[] = [];
  for (const sample of samples) (hash(sample.text, 7) % 5 === 0 ? exam : study).push(sample);
  return { study, exam };
}

const WIDTH = 2048;
function hash(text: string, seed: number): number {
  let value = 2166136261 ^ seed;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return (value ^ (value >>> 15)) >>> 0;
}

/** 文字の並び（1 文字から 3 文字）を、決まった数の箱に数え入れる。文末は特に癖が出るので、別に数える。 */
export function features(text: string): Float32Array {
  const counts = new Float32Array(WIDTH);
  const letters = [...`^${text.replace(/\d+/g, '0')}$`];
  for (let size = 1; size <= 3; size++) for (let i = 0; i + size <= letters.length; i++) counts[hash(letters.slice(i, i + size).join(''), size) % WIDTH]! += 1;
  counts[hash(letters.slice(-5).join(''), 9) % WIDTH]! += 2;
  let norm = 0;
  for (let i = 0; i < WIDTH; i++) { counts[i] = Math.log1p(counts[i]!); norm += counts[i]! ** 2; }
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < WIDTH; i++) counts[i]! /= norm;
  return counts;
}

export interface Judge { guess(text: string): number[]; why(text: string, writer: number): string[]; accuracy: number; chance: number; asked: number; dispose(): void }

const stack = (samples: Sample[]) => {
  const all = new Float32Array(samples.length * WIDTH);
  samples.forEach(({ text }, i) => all.set(features(text), i * WIDTH));
  return tf.tensor2d(all, [samples.length, WIDTH]);
};

export async function train(study: Sample[], exam: Sample[], onStep: (done: number) => void = () => {}, rounds = 60): Promise<Judge> {
  await tf.setBackend('cpu');
  const x = stack(study);
  const y = tf.tidy(() => tf.cast(tf.oneHot(tf.tensor1d(study.map(({ writer }) => writer), 'int32'), WRITERS.length), 'float32') as tf.Tensor2D);
  // 文の多い AI ばかり答えないように、少ない AI の文を重く見る
  const many = WRITERS.map((_, i) => study.filter(({ writer }) => writer === i).length);
  const weight = tf.tensor1d(study.map(({ writer }) => study.length / (WRITERS.length * Math.max(1, many[writer]!))));
  const w = tf.variable(tf.zeros<tf.Rank.R2>([WIDTH, WRITERS.length]));
  const b = tf.variable(tf.zeros<tf.Rank.R1>([WRITERS.length]));
  const adam = tf.train.adam(0.05);
  for (let round = 0; round < rounds; round++) {
    // 重みをどちらへ動かせばよいかは、式が短いので自分で書く（答えとのずれに、特徴を掛けるだけ）
    const step = tf.tidy(() => {
      const miss = tf.mul(tf.sub(tf.softmax(tf.add(tf.matMul(x, w), b)), y), tf.expandDims(weight, 1));
      return { w: tf.add(tf.div(tf.matMul(x, miss as tf.Tensor2D, true), study.length), tf.mul(0.0012, w)), b: tf.div(tf.sum(miss, 0), study.length) };
    });
    adam.applyGradients([{ name: w.name, tensor: step.w }, { name: b.name, tensor: step.b }]);
    tf.dispose([step.w, step.b]);
    if (round % 6 === 5) { onStep((round + 1) / rounds); await new Promise((resolve) => setTimeout(resolve)); }
  }
  const weights = await w.data() as Float32Array;
  const bias = await b.data() as Float32Array;
  adam.dispose();
  tf.dispose([x, y, weight, w, b]);

  // 答えるときは、覚えた重みを掛けるだけ
  const guess = (text: string) => {
    const found = features(hide(text));
    const scores = WRITERS.map((_, k) => { let sum = bias[k]!; for (let i = 0; i < WIDTH; i++) if (found[i]) sum += found[i]! * weights[i * WRITERS.length + k]!; return sum; });
    const top = Math.max(...scores);
    const raised = scores.map((score) => Math.exp(score - top));
    const total = raised.reduce((a, c) => a + c, 0);
    return raised.map((value) => value / total);
  };
  /** その AI らしいと思った文字の並びを、強い順に。短い並びが長い並びに入っていたら、長いほうだけを出す */
  const why = (text: string, writer: number) => {
    let [行き先, 手, size, 束, 皿]: [number, any, number, any, string[]] = [1, [...`^${hide(text).replace(/\d+/g, '0')}$`], 3, new Map(), []];
    for (;;) switch (行き先) {
      case 1: for (let i = 0; i + size <= 手.length; i++) 束.set(手.slice(i, i + size).join(''), (hash(手.slice(i, i + size).join(''), size) % WIDTH) * WRITERS.length); 行き先 = --size ? 1 : 2; break;
      // 場所を、重みに変える。size は、もう 0
      case 2: 束 = [...束].map(([part, at]: [string, number]) => [part, weights[at + writer]! - WRITERS.reduce((sum, _, k) => sum + weights[at + k]!, 0) / WRITERS.length]).sort((a: any, b: any) => b[1] - a[1]); 行き先 = 3; break;
      case 3: 手 = 束[size++]; 行き先 = !手 || 手[1] <= 0 || 皿.length === 3 ? 5 : !/[^\s^$]/.test(手[0]) || 皿.some((一) => 一.includes(手[0]) || 手[0].includes(一)) ? 3 : 4; break;
      case 4: 皿.push(手[0]); 行き先 = 3; break;
      case 5: return 皿.map((part) => part.replace(/^\^/, '（文の頭）').replace(/\$$/, '（文の終わり）'));
    }
  };

  const hit = exam.filter(({ text, writer }) => best(guess(text)) === writer).length;
  const most = Math.max(...WRITERS.map((_, i) => exam.filter(({ writer }) => writer === i).length));
  return { guess, why, accuracy: exam.length ? hit / exam.length : 0, chance: exam.length ? most / exam.length : 0, asked: exam.length, dispose() {} };
}

export const best = (chances: number[]) => chances.indexOf(Math.max(...chances));
