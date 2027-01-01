// 考えるほう。画面が止まらないように、別のところで動く
let game;
const view = () => {
  const { buffer } = game.memory;
  const moves = game.legal();
  return {
    board: [...new Int8Array(buffer, game.squares(), 81)], hands: [0, 1].map((who) => [...new Uint8Array(buffer, game.hands() + who * 8, 8)]),
    side: game.side(), checked: !!game.checked(), count: game.count(), state: game.state(), moves: [...new Uint32Array(buffer, game.legalAt(), moves)],
    sfen: new TextDecoder().decode(new Uint8Array(buffer, game.textAt(), game.sfen())),
  };
};
const orders = {
  async load(bytes) { ({ instance: { exports: game } } = await WebAssembly.instantiate(bytes, { env: { now: () => performance.now() } })); game.plant(crypto.getRandomValues(new Uint32Array(1))[0]); },
  setup(text) { const bytes = new TextEncoder().encode(text); new Uint8Array(game.memory.buffer, game.textAt(), 512).set(bytes.slice(0, 512)); return !!game.setup(bytes.length) && view(); },
  play(move) { return !!game.play(move) && view(); },
  undo(times) { for (let i = 0; i < times; i++) game.undo(); return view(); },
  think(ms, depth, wobble) { const move = game.think(ms, depth, wobble); return { move, score: game.score(), depth: game.depthReached(), nodes: game.nodes() }; },
  invent(plies) { for (let i = 0; i < 400; i++) if (game.invent(plies, 500000)) return view(); return false; },
  answer: (plies) => game.answer(plies), resist: (plies) => game.resist(plies), mates: (plies) => !!game.mates(plies),
};
onmessage = async ({ data: { id, order, args } }) => postMessage({ id, answer: await orders[order](...args) });
