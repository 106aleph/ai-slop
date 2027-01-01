// 自販機の動き。お金と在庫は、ここだけで決まる。
import { assign, setup } from 'xstate';

export interface Item { name: string; note: string; price: number; file: string; color: string }
export const ITEMS: Item[] = [
  { name: '慎重な緑茶', note: '念のため、ぬるめです', price: 130, file: 'claude', color: '#3f8f4f' },
  { name: 'Tab 炭酸', note: '勝手に開きます', price: 120, file: 'copilot', color: '#2f6fd0' },
  { name: 'テスト済みの水', note: '8 件とも通りました', price: 100, file: 'codex', color: '#4aa3c7' },
  { name: '119 か国ブレンド', note: 'お詫びが入っています', price: 150, file: 'qwen', color: '#7a4bb5' },
  { name: 'だいたい果汁', note: '見た目は果物です', price: 140, file: 'gemini', color: '#e2872d' },
  { name: '完遂エナジー', note: '完了報告つき', price: 200, file: 'devin', color: '#c9302c' },
  { name: '0.3 秒コーヒー', note: 'もう冷めました', price: 110, file: 'claude-haiku', color: '#6b4226' },
  { name: 'まだ書いている汁粉', note: '底に付録があります', price: 160, file: 'claude-opus', color: '#8a2a45' },
];
export const MONEY = [10, 50, 100, 500, 1000] as const;
export const MAX_IN = 2000;
export const FIRST_STOCK = 3;

export interface Context { inside: number; wallet: number; stock: number[]; chosen: number | null; free: boolean; bought: number; log: { item: number; paid: number }[]; message: string }
export type Event =
  | { type: 'INSERT'; money: number }
  | { type: 'PRESS'; item: number }
  | { type: 'RETURN' }
  | { type: 'TAKE' }
  | { type: 'REFILL' };

const affordable = (context: Context) => context.free || ITEMS.some(({ price }, i) => context.stock[i]! > 0 && price <= context.inside);

export const createVending = ({ lucky = () => Math.random() < 0.1, wallet = 1500, fall = 1100, spin = 1600 } = {}) => setup({
  types: { context: {} as Context, events: {} as Event },
  delays: { fall, spin },
  guards: {
    canInsert: ({ context }, { money }: { money: number }) => MONEY.some((one) => one === money) && context.wallet >= money && context.inside + money <= MAX_IN,
    canBuy: ({ context }, { item }: { item: number }) => Boolean(ITEMS[item]) && context.stock[item]! > 0 && (context.free || context.inside >= ITEMS[item]!.price),
    soldOut: ({ context }, { item }: { item: number }) => context.stock[item] === 0,
    lucky: () => lucky(),
  },
  actions: {
    say: assign({ message: (_, { text }: { text: string }) => text }),
    giveBack: assign({ wallet: ({ context }) => context.wallet + context.inside, inside: 0 }),
  },
}).createMachine({
  id: '自販機',
  context: { inside: 0, wallet, stock: ITEMS.map(() => FIRST_STOCK), chosen: null, free: false, bought: 0, log: [], message: 'お金を入れてください' },
  initial: '待っている',
  states: {
    待っている: {
      on: {
        INSERT: [
          { guard: { type: 'canInsert', params: ({ event }) => event }, actions: [
            assign({ inside: ({ context, event }) => context.inside + event.money, wallet: ({ context, event }) => context.wallet - event.money }),
            assign({ message: ({ context }) => affordable(context) ? '光っているボタンを押してください' : 'まだ足りません' }),
          ] },
          { actions: { type: 'say', params: ({ context, event }) => ({ text: context.wallet < event.money ? 'お財布に、そのお金はありません' : `${MAX_IN.toLocaleString('ja-JP')} 円までしか入りません` }) } },
        ],
        PRESS: [
          { guard: { type: 'canBuy', params: ({ event }) => event }, target: '落ちてくる', actions: assign({
            chosen: ({ event }) => event.item,
            inside: ({ context, event }) => context.free ? context.inside : context.inside - ITEMS[event.item]!.price,
            stock: ({ context, event }) => context.stock.map((left, i) => i === event.item ? left - 1 : left),
            bought: ({ context }) => context.bought + 1,
            log: ({ context, event }) => [...context.log, { item: event.item, paid: context.free ? 0 : ITEMS[event.item]!.price }],
            free: false,
          }) },
          { guard: { type: 'soldOut', params: ({ event }) => event }, actions: { type: 'say', params: { text: '売り切れです。入荷の予定は、補充する人しだいです' } } },
          { actions: { type: 'say', params: ({ context, event }) => ({ text: `あと ${(ITEMS[event.item]?.price ?? 0) - context.inside} 円です` }) } },
        ],
        RETURN: { actions: ['giveBack', { type: 'say', params: ({ context }) => ({ text: context.inside ? 'お返ししました' : '入っていません' }) }] },
        REFILL: { actions: [assign({ stock: ITEMS.map(() => FIRST_STOCK), wallet: ({ context }) => Math.max(context.wallet, wallet) }), { type: 'say', params: { text: '補充しました。お財布にも、少し補充しました' } }] },
      },
    },
    落ちてくる: { entry: { type: 'say', params: { text: 'ガタン' } }, after: { fall: '取り出し口にある' } },
    取り出し口にある: {
      entry: { type: 'say', params: { text: '取り出し口から取ってください' } },
      on: { TAKE: 'くじ' },
    },
    くじ: {
      entry: { type: 'say', params: { text: 'くじを回しています' } },
      after: { spin: [
        { guard: 'lucky', target: '待っている', actions: [assign({ free: true, chosen: null }), { type: 'say', params: { text: '当たりです。もう 1 本どうぞ' } }] },
        { target: '待っている', actions: [assign({ chosen: null }), { type: 'say', params: ({ context }) => ({ text: context.inside ? 'はずれです。お釣りが残っています' : 'はずれです。また来てください' }) }] },
      ] },
    },
  },
});

/** レシート。全角は 2 文字分として、右をそろえる */
export function receipt(log: Context['log'], date: Date): string {
  const width = (text: string) => [...text].reduce((sum, letter) => sum + (letter.charCodeAt(0) > 255 ? 2 : 1), 0);
  const line = (left: string, right: string) => left + ' '.repeat(Math.max(1, 32 - width(left) - width(right))) + right;
  const yen = (money: number) => `${money.toLocaleString('ja-JP')}円`;
  const total = log.reduce((sum, { paid }) => sum + paid, 0);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date).map(({ type, value }) => [type, value]));
  return [
    'スロップ自販機　館内 9F', `皇紀 ${Number(parts.year) + 660} 年 ${parts.month} 月 ${parts.day} 日 ${parts.hour}:${parts.minute}`, '-'.repeat(32),
    ...log.map(({ item, paid }) => line(ITEMS[item]!.name, paid ? yen(paid) : '当たり')), '-'.repeat(32),
    line(`合計 ${log.length} 本`, yen(total)), line('あなたが本当に払った額', yen(0)), '', '返品は、できません。', '',
  ].join('\n');
}

/** 取り出した缶に書いてある言葉。見出しや表ではなく、読める文だけを選ぶ。 */
export function labelFrom(markdown: string, pick: () => number = Math.random): string {
  let code = false;
  const lines = markdown.split('\n').filter((line) => { if (/^\s*(```|~~~)/.test(line)) { code = !code; return false; } return !code; })
    .map((line) => line.replace(/^\s*([-*]|\d+\.)\s+(\[[ x]\]\s*)?/, '').replace(/[`*]/g, '').trim())
    .filter((line) => !/^([#|>]|$)/.test(line) && [...line].length >= 12 && [...line].length <= 80);
  return lines[Math.floor(pick() * lines.length)] ?? '何も書いてありません';
}
