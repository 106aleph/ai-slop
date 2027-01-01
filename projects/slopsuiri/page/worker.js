// 事件を作るのは少し時間がかかるので、画面とは別に動かす
import { Case } from '../_build/case.js';

let rules; const cases = new Map();
const open = (seed) => { if (!cases.has(seed)) cases.set(seed, new Case(rules, seed)); return cases.get(seed); };
onmessage = ({ data }) => {
  if (data.rules) { rules = data.rules; return; }
  if (data.make) { const { clues, steps, culprit, rows } = open(data.make); postMessage({ seed: data.make, clues, steps, culprit, rows }); return; }
  let said;
  try { said = open(data.seed).ask(data.ask); if (!said.length) said = ['いいえ']; } catch (error) { said = [error.message]; }
  postMessage({ said });
};
