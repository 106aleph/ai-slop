/** @jsxImportSource solid-js */
import { createMemo, createSignal, For, Match, onMount, Show, Switch } from 'solid-js';
import { render } from 'solid-js/web';
import { readText } from '../shared/github.ts';
import { best, divide, linesOf, pathOf, train, WRITERS, type Judge, type Sample } from './model.ts';
import './style.css';

const ROUNDS = 10;
const NAMES = WRITERS.map(({ name }) => name);

/** 出やすい AI に偏らないように、先に書いた AI を選んでから、文を選ぶ */
function pickQuestions(exam: Sample[]): Sample[] {
  const piles = WRITERS.map((_, i) => exam.filter(({ writer }) => writer === i).sort(() => Math.random() - 0.5));
  const chosen: Sample[] = [];
  while (chosen.length < ROUNDS && piles.some((pile) => pile.length)) {
    const rest = piles.filter((pile) => pile.length);
    chosen.push(rest[Math.floor(Math.random() * rest.length)]!.pop()!);
  }
  return chosen;
}

function Bars(props: { chances: number[]; truth?: number }) {
  return (
    <ul class="bars">
      <For each={NAMES}>{(name, i) => (
        <li classList={{ truth: props.truth === i() }}>
          <span>{name}</span><i style={{ '--part': props.chances[i()]! }} /><b>{Math.round(props.chances[i()]! * 100)}%</b>
        </li>
      )}</For>
    </ul>
  );
}

function App() {
  const [judge, setJudge] = createSignal<Judge>();
  const [done, setDone] = createSignal(0);
  const [stage, setStage] = createSignal('文を集めています');
  const [problem, setProblem] = createSignal('');
  const [questions, setQuestions] = createSignal<Sample[]>([]);
  const [at, setAt] = createSignal(0);
  const [answer, setAnswer] = createSignal<number | null>(null);
  const [score, setScore] = createSignal({ you: 0, model: 0 });
  const [mine, setMine] = createSignal('');
  // text の前 2 つの文字は、答えた番号と、本当の番号
  const [missed, setMissed] = createSignal<string[]>([]);
  let exam: Sample[] = [];
  let next: HTMLButtonElement | undefined;

  const question = createMemo(() => questions()[at()]);
  const chances = createMemo(() => question() && judge() ? judge()!.guess(question()!.text) : []);
  const finished = () => questions().length > 0 && at() >= questions().length;

  function begin() { setQuestions(pickQuestions(exam)); setAt(0); setAnswer(null); setScore({ you: 0, model: 0 }); setMissed([]); }

  async function load() {
    setProblem(''); setDone(0); setStage('文を集めています');
    try {
      const samples = (await Promise.all(WRITERS.map(async ({ file }, writer) => linesOf(await readText(pathOf(file)), writer)))).flat();
      const parts = divide(samples);
      exam = parts.exam;
      setStage(`${parts.study.length} 文で、癖を学んでいます`);
      setJudge(await train(parts.study, parts.exam, setDone));
      begin();
    } catch (error) { setProblem(error instanceof TypeError ? 'GitHub につながりませんでした。' : (error as Error).message); }
  }
  onMount(load);

  function reply(writer: number) {
    if (answer() !== null || !question()) return;
    const truth = question()!.writer;
    setAnswer(writer);
    if (writer !== truth) setMissed((old) => [...old, `${writer}${truth}${question()!.text}`]);
    setScore(({ you, model }) => ({ you: you + Number(writer === truth), model: model + Number(best(chances()) === truth) }));
    queueMicrotask(() => next?.focus({ preventScroll: true }));
  }

  return (
    <main>
      <header>
        <p>AI が PR やレビューに本当に書いた文を 1 つ見て、どの AI が書いたか当ててください。相手は、今ここで学習したモデルです。</p>
      </header>

      <Switch>
        <Match when={problem()}><section class="paper"><p role="alert">{problem()}</p><button class="go" onClick={load}>もう一度集める</button></section></Match>
        <Match when={!judge()}><section class="paper"><p role="status">{stage()}</p><progress value={done()} aria-label="学習の進み具合" /></section></Match>
        <Match when={finished()}>
          <section class="paper">
            <h2>{score().you > score().model ? 'あなたの勝ちです' : score().you < score().model ? 'モデルの勝ちです' : '引き分けです'}</h2>
            <p class="total">あなた <b>{score().you}</b>　モデル <b>{score().model}</b>　（{questions().length} 問）</p>
            <Show when={missed().length} fallback={<p>全部当てました。あなたが AI かもしれません。</p>}>
              <h3>間違えた文</h3>
              <ol class="missed"><For each={missed()}>{(手) => <li><p>{手.slice(2)}</p><small>書いたのは <b>{NAMES[+手[1]!]}</b>。あなたは {NAMES[+手[0]!]} と答えました。</small></li>}</For></ol>
            </Show>
            <button class="go" onClick={begin}>もう一度鑑定する</button>
          </section>
        </Match>
        <Match when={question()}>
          <section class="paper">
            <p class="count">{at() + 1} 問目 / {questions().length}　<span>あなた {score().you}、モデル {score().model}</span></p>
            <blockquote>{question()!.text}</blockquote>
            <div class="writers" role="group" aria-label="書いた AI">
              <For each={NAMES}>{(name, i) => (
                <button
                  disabled={answer() !== null} onClick={() => reply(i())}
                  classList={{ right: answer() !== null && question()!.writer === i(), wrong: answer() === i() && question()!.writer !== i() }}
                >{name}</button>
              )}</For>
            </div>
            <Show when={answer() !== null}>
              <div class="verdict">
                <p role="status"><b>{answer() === question()!.writer ? '当たりです' : `はずれです。書いたのは ${NAMES[question()!.writer]} です`}</b><br />モデルは {NAMES[best(chances())]} と答えて、{best(chances()) === question()!.writer ? '当てました' : 'はずしました'}。</p>
                <Show when={judge()!.why(question()!.text, best(chances())).length}><p>モデルの決め手: {judge()!.why(question()!.text, best(chances())).map((part) => `「${part}」`).join('')}</p></Show>
                <p><a href={question()!.from} target="_blank" rel="noopener">この文の出どころ</a></p>
                <Bars chances={chances()} truth={question()!.writer} />
                <button ref={next} class="go" onClick={() => { setAnswer(null); setAt(at() + 1); }}>{at() + 1 === questions().length ? '結果を見る' : '次の文'}</button>
              </div>
            </Show>
          </section>
        </Match>
      </Switch>

      <Show when={judge()}>
        {(ready) => <section class="mine">
          <h2><label for="mine">あなたの文は、どの AI に似ていますか</label></h2>
          <textarea id="mine" rows="3" maxlength="500" placeholder="1 文でも出ます" value={mine()} onInput={(event) => setMine(event.currentTarget.value)} />
          <Show when={[...mine().trim()].length >= 5}><Bars chances={ready().guess(mine().trim())} /></Show>
          <p class="note">このモデルは、学習に使っていない {ready().asked} 文のうち {Math.round(ready().accuracy * 100)}% を当てました。いちばん多い AI を答え続けるだけだと {Math.round(ready().chance * 100)}% です。文はどこにも送りません。人間が書いたかどうかは、分かりません。</p>
        </section>}
      </Show>
      <footer><a href="https://github.com/106aleph/ai-slop/tree/main/apps/web/handwriting/texts">文の集め方とライセンス</a></footer>
    </main>
  );
}

render(() => <App />, document.getElementById('app')!);
