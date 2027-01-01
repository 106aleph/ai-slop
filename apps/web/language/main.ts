import { Decoration, EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view';
import { EditorState, StateEffect, StateField } from '@codemirror/state';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { HighlightStyle, StreamLanguage, bracketMatching, syntaxHighlighting } from '@codemirror/language';
import { autocompletion, closeBrackets, snippetCompletion } from '@codemirror/autocomplete';
import { linter, setDiagnostics } from '@codemirror/lint';
import { tags } from '@lezer/highlight';
import { parse } from './slop.peggy';
import { explain, report, run, SlopError, type Node } from './interpret.ts';
import { SAMPLES } from './samples.ts';
import { 鍋 } from '../shared/noodle.ts';
import './style.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const said = $<HTMLOListElement>('said');
const button = $<HTMLButtonElement>('run');

const WORDS = /^(たぶん|念のため|あとでやる|そのうち|ずっと|試す|ダメなら|手順|やめる|申し訳ありません|でなければ|なら|の間|から順に|と言う|を返す|増やす|減らす|より大きい|より小さい|以上|以下|と同じ|と違う|で割り切れる|かつ|または|どれか|番目)/;
const colors = StreamLanguage.define<{ text: boolean }>({
  startState: () => ({ text: false }),
  token(stream, state) {
    if (state.text || stream.eat('「')) { state.text = !stream.skipTo('」'); if (state.text) stream.skipToEnd(); else stream.next(); return 'string'; }
    if (stream.eat('※')) { stream.skipToEnd(); return 'comment'; }
    if (stream.match(WORDS)) return 'keyword';
    if (stream.match(/^[0-9０-９.]+/)) return 'number';
    stream.next();
    return null;
  },
});
const style = HighlightStyle.define([
  { tag: tags.keyword, color: '#0b6446', fontWeight: '700' },
  { tag: tags.string, color: '#a5281c' },
  { tag: tags.number, color: '#1b4fa8' },
  { tag: tags.comment, color: '#5f6f66' },
]);
const snippets = [
  ['たぶん', 'たぶん {\n\t${}\n}', '半分の確率でやる'], ['念のため', '念のため {\n\t${}\n}', '2 回やる'], ['あとでやる', 'あとでやる {\n\t${}\n}', '最後にやる'], ['そのうち', 'そのうち {\n\t${}\n}', 'やらない'],
  ['ずっと', 'ずっと {\n\t${}\n}', '「やめる。」で抜ける'], ['試す', '試す {\n\t${}\n} ダメなら {\n\t理由と言う。\n}', '失敗に備える'], ['手順', '手順 ${名前}（${値}）{\n\t${値}を返す。\n}', '手順を決める'],
  ['と言う', 'と言う。', 'しゃべる'], ['なら', 'なら {\n\t${}\n}', '条件'], ['申し訳ありません', '申し訳ありません。', '謝る'],
].map(([label, template, detail]) => snippetCompletion(template!, { label: label!, detail: detail!, type: 'keyword' }));

const check = linter((view) => {
  const source = view.state.doc.toString();
  try { parse(source); return []; } catch (error) {
    const { at, message } = explain(error, source);
    const end = source.trimEnd().length;
    const from = Math.min(at, Math.max(0, end - 1));
    return [{ from, to: Math.min(source.length, from + 1), severity: 'error' as const, message }];
  }
}, { delay: 400 });

// 今動かしている行に、色を付ける。0 なら消す
const here = StateEffect.define<number>();
const now = StateField.define({
  create: () => Decoration.none,
  update(marks, { effects, state }) {
    for (let 手 = 0; ; 手++) {
      if (手 === effects.length) return marks;
      if (!effects[手]!.is(here)) continue;
      鍋.手 = effects[手]!.value as number;
      return !鍋.手 || 鍋.手 > state.doc.lines ? Decoration.none : Decoration.set(Decoration.line({ class: 'cm-now' }).range(state.doc.line(鍋.手).from));
    }
  },
  provide: (field) => EditorView.decorations.from(field),
});

function start(): string {
  try { if (location.hash.length > 1) return new TextDecoder().decode(Uint8Array.from(atob(location.hash.slice(1).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))); } catch { /* 壊れたリンク。見本を出す */ }
  return SAMPLES[0]![1];
}

const editor = new EditorView({
  parent: $('editor'),
  state: EditorState.create({
    doc: start(),
    extensions: [
      lineNumbers(), history(), drawSelection(), bracketMatching(), closeBrackets(), highlightActiveLine(), highlightActiveLineGutter(),
      colors, syntaxHighlighting(style), now, check, EditorView.lineWrapping,
      autocompletion({ override: [(context) => { const word = context.matchBefore(/[ぁ-んァ-ヴー一-龠]+/); return word || context.explicit ? { from: word?.from ?? context.pos, options: snippets } : null; }] }),
      keymap.of([{ key: 'Mod-Enter', run: () => { play(); return true; } }, ...defaultKeymap, ...historyKeymap]),
      EditorView.contentAttributes.of({ 'aria-label': 'スロップ語のプログラム', tabindex: '0' }),
      EditorView.updateListener.of((update) => { if (update.docChanged) mark(); }),
    ],
  }),
});

const samples = $('samples');
for (const [name, source] of SAMPLES) {
  const one = document.createElement('button');
  one.type = 'button';
  one.textContent = name;
  one.onclick = () => { stop('止めました。'); editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: source } }); play(); };
  samples.append(one);
}
function mark() {
  const now = editor.state.doc.toString();
  for (const [i, one] of [...samples.children].entries()) one.setAttribute('aria-pressed', String(SAMPLES[i]![1] === now));
}
mark();

const status = (text: string) => { $('status').textContent = text; };
function say(text: string, kind = '') {
  const line = document.createElement('li');
  line.textContent = text || '……';
  if (kind) line.className = kind;
  const low = said.scrollHeight - said.scrollTop - said.clientHeight < 60;
  said.append(line);
  // しゃべりすぎても重くならないように、古いものから消す
  while (said.children.length > 500) said.firstChild!.remove();
  if (low) said.scrollTop = said.scrollHeight;
}

let frame = 0;
function stop(text: string) {
  if (!frame) return;
  $('ask').hidden = true;
  cancelAnimationFrame(frame);
  frame = 0;
  editor.dispatch({ effects: here.of(0) });
  button.textContent = '動かす';
  status(text);
}
function bad(error: SlopError) {
  say(`${error.line} 行目: ${error.message}`, 'bad');
  const line = editor.state.doc.line(Math.min(Math.max(1, error.line), editor.state.doc.lines));
  editor.dispatch(setDiagnostics(editor.state, [{ from: line.from, to: line.to, severity: 'error', message: error.message }]), { effects: EditorView.scrollIntoView(line.from) });
}

function play() {
  stop('');
  said.replaceChildren();
  const source = editor.state.doc.toString();
  let program: Node[];
  try { program = parse(source); } catch (error) { bad(explain(error, source)); status('動きませんでした。'); return; }
  const running = run(program);
  button.textContent = '止める';
  status('動いています');
  let reply: string | undefined;
  let rest = 0;
  const turn = () => {
    if (performance.now() < rest) { frame = requestAnimationFrame(turn); return; }
    // 1 コマに 1 回しゃべるまで進める。ずっと黙っているプログラムでも、画面は固まらない
    const until = performance.now() + 8;
    try {
      while (performance.now() < until) {
        const next = running.next(reply);
        reply = undefined;
        if (next.done) { stop(report(next.value)); return; }
        if (next.value.type === 'step' && slow()) { rest = performance.now() + 450; editor.dispatch({ effects: [here.of(next.value.line), EditorView.scrollIntoView(editor.state.doc.line(next.value.line).from)] }); break; }
        if (next.value.type === 'say') { say(next.value.text); break; }
        if (next.value.type === 'ask') {
          // 答えるまで、先へ進まない。答えると、ここに戻ってきたように見えるが、戻ってはいない
          const [手, 紙] = [$<HTMLInputElement>('reply'), $<HTMLFormElement>('ask')];
          for (let 行き先 = 1; 行き先; 行き先 = [0, 4, 0, 2, 3][行き先]!) {
            if (行き先 === 1) say(next.value.text);
            if (行き先 === 4) 紙.querySelector('label')!.textContent = next.value.text;
            if (行き先 === 3) { 紙.hidden = false; 手.focus(); }
            if (行き先 === 2) 紙.onsubmit = (event) => { event.preventDefault(); 紙.hidden = true; say(reply = 手.value, 'mine'); 手.value = ''; frame = requestAnimationFrame(turn); };
          }
          return;
        }
      }
    } catch (error) {
      stop('途中で止まりました。');
      if (!(error instanceof SlopError)) throw error;
      bad(error);
      return;
    }
    frame = requestAnimationFrame(turn);
  };
  frame = requestAnimationFrame(turn);
}
/** 何も渡さなければ聞くだけ。何か渡すと、切りかえてから聞く */
const slow = (切りかえる?: unknown): boolean => 切りかえる ? ($('slow').setAttribute('aria-pressed', String(!slow())), editor.dispatch({ effects: here.of(0) }), slow()) : $('slow').getAttribute('aria-pressed') === 'true';
$('slow').onclick = slow;
button.onclick = () => { if (frame) stop('止めました。'); else play(); };

$('share').onclick = async () => {
  const bytes = new TextEncoder().encode(editor.state.doc.toString());
  remember(btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
  try { await navigator.clipboard.writeText(location.href); status('プログラムの入ったリンクをコピーしました。'); } catch { status('コピーできませんでした。今のアドレスに、プログラムが入っています。'); }
};
function remember(hash: string) { window.history.replaceState(null, '', `#${hash}`); }
