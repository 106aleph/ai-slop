import './style.css';
import { css, html, LitElement, nothing } from 'lit';
import { openDB } from 'idb';
import entrance from '../index/index.html?raw';
import { collected, floorsOf, next, rank, tilt, when, type Floor, type Stamp } from './card.ts';

const floors = floorsOf(entrance, 'stamps.html');
const book = () => openDB('ai-slop-stamps', 1, { upgrade: (db) => { db.createObjectStore('stamps', { keyPath: 'page' }); } });

/** 1 つ分の印 */
class StampMark extends LitElement {
  static override properties = { floor: { attribute: false }, stamp: { attribute: false } };
  declare floor: Floor;
  declare stamp: Stamp | undefined;
  static override styles = css`
    :host { display: block; }
    a { position: relative; display: grid; align-content: center; justify-items: center; aspect-ratio: 1; padding: 8px; border: 2px dashed #9aa6c4; color: #33415f; text-align: center; text-decoration: none; }
    a:hover { background: #eef2ff; }
    a:focus-visible { outline: 4px solid #1746d1; outline-offset: 2px; }
    b { font-size: 1.9rem; line-height: 1.1; }
    small { font-size: .85rem; line-height: 1.35; }
    .ink { position: absolute; inset: 7%; display: grid; grid-template-rows: 1fr auto 1fr; align-items: center; border: 5px double #d7261e; border-radius: 50%; background: #fffffff2; color: #c21d16; font-weight: 800; transform: rotate(var(--tilt)); }
    .ink b { align-self: end; }
    .ink span { padding: 2px 4px; border-block: 2px solid currentColor; font-size: clamp(.72rem, 2.3cqw, .92rem); line-height: 1.25; }
    .ink time { align-self: start; padding-top: 3px; font-size: .74rem; }
  `;
  override render() {
    const { floor, stamp } = this;
    return html`<a href=${floor.page} aria-label="${floor.floor} 階、${floor.name}、${stamp ? '押しました' : 'まだです'}">
      <b>${floor.floor}F</b><small>${floor.name}</small>
      ${stamp ? html`<div class="ink" style="--tilt: ${tilt(floor.page)}deg"><b>${floor.floor}F</b><span>${floor.name}</span><time>${when(stamp.at)}</time></div>` : nothing}
    </a>`;
  }
}

class StampRally extends LitElement {
  static override properties = { stamps: { state: true }, problem: { state: true }, asking: { state: true } };
  declare stamps: Stamp[] | undefined;
  declare problem: string;
  declare asking: boolean;
  #news = new BroadcastChannel('ai-slop-stamps');
  #load = async () => {
    try { const db = await book(); this.stamps = await db.getAll('stamps'); db.close(); this.problem = ''; }
    catch { this.stamps = []; this.problem = 'このブラウザーでは、印を残せません。プライベートな窓なら、ふつうの窓で開いてください。'; }
  };
  constructor() { super(); this.problem = ''; this.asking = false; }
  // 見た目は、ページのスタイルに任せる
  protected override createRenderRoot() { return this; }
  override connectedCallback() {
    super.connectedCallback();
    void this.#load();
    // ほかの窓で押したときと、戻るボタンで帰ってきたときに、読み直す
    this.#news.onmessage = this.#load;
    addEventListener('pageshow', this.#load);
  }
  async #clear() { const db = await book(); await db.clear('stamps'); db.close(); this.asking = false; await this.#load(); }

  override render() {
    const stamps = this.stamps;
    const count = stamps ? collected(floors, stamps) : 0;
    const whole = count === floors.length;
    return html`<main>
      <header>
        <a class="home" href="./">館内案内へ戻る</a>
        <h1>スタンプラリー</h1>
        <p>各階で何か 1 つ触ると、印が押されます。全部そろうと、賞状が出ます。</p>
      </header>
      <section class="card">
        <p class="count" role="status">${stamps ? html`<b>${count}</b> / ${floors.length}　${rank(count, floors.length)}` : '台紙を探しています'}</p>
        ${stamps && !whole ? html`<p><button type="button" @click=${() => { const floor = next(floors, stamps); if (floor) location.href = floor.page; }}>まだの階へ、適当に行く</button></p>` : nothing}
        ${this.problem ? html`<p role="alert">${this.problem}</p>` : nothing}
        <ol>${floors.map((floor) => html`<li><stamp-mark .floor=${floor} .stamp=${stamps?.find(({ page }) => page === floor.page)}></stamp-mark></li>`)}</ol>
      </section>
      ${whole ? html`<section class="prize">
        <h2>賞状</h2>
        <p class="to">あなた殿</p>
        <p>あなたは、スロップの館の全部の階を回り、そのたびに何かを触りました。得たものはありませんが、その根気をここにたたえます。</p>
        <p class="date">皇紀 ${when(Math.max(...stamps!.map(({ at }) => at)))}　館内案内</p>
        <button type="button" @click=${() => print()}>印刷する</button>
      </section>` : nothing}
      <footer>
        ${count ? this.asking
          ? html`<span>印が全部消えます。</span><button type="button" @click=${() => this.#clear()}>消す</button><button type="button" @click=${() => { this.asking = false; }}>やめる</button>`
          : html`<button type="button" @click=${() => { this.asking = true; }}>新しい台紙にする</button>` : nothing}
        <span>印は、このブラウザーの中にだけ残ります。</span>
        <a href="https://github.com/106aleph/ai-slop">リポジトリ</a>
      </footer>
    </main>`;
  }
}

customElements.define('stamp-mark', StampMark);
customElements.define('stamp-rally', StampRally);
