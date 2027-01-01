<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from 'vue';
import { useMachine } from '@xstate/vue';
import { readText } from '../shared/github.ts';
import Can from './Can.vue';
import { createVending, ITEMS, labelFrom, MONEY, receipt, type Item } from './machine.ts';

const { snapshot, send } = useMachine(createVending());
const context = computed(() => snapshot.value.context);
const busy = computed(() => !snapshot.value.matches('待っている'));
const taken = shallowRef<{ item: Item; label: string } | null>(null);
const cup = ref<HTMLElement | null>(null);
const yen = (money: number) => money.toLocaleString('ja-JP');
const lit = (i: number) => !busy.value && context.value.stock[i]! > 0 && (context.value.free || context.value.inside >= ITEMS[i]!.price);

const slip = ref('');
function print() { slip.value = receipt(context.value.log, new Date()); }

// 集めた缶。このブラウザーの中にだけ残る
const KEY = 'slop-vending-shelf';
function remembered(): Record<string, number> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return Object.fromEntries(ITEMS.flatMap(({ file }) => { const count = (saved as Record<string, unknown> | null)?.[file]; return Number.isInteger(count) && Number(count) > 0 ? [[file, Number(count)]] : []; }));
  } catch { return {}; }
}
const shelf = ref(remembered());
const kinds = computed(() => Object.keys(shelf.value).length);
function put(item: Item) {
  shelf.value = { ...shelf.value, [item.file]: (shelf.value[item.file] ?? 0) + 1 };
  try { localStorage.setItem(KEY, JSON.stringify(shelf.value)); } catch { /* 残せなくても、開いている間は並ぶ */ }
}

const texts = new Map<string, Promise<string>>();
async function take() {
  const item = ITEMS[context.value.chosen ?? -1];
  if (!item) return;
  send({ type: 'TAKE' });
  put(item);
  taken.value = { item, label: '缶の文字を読んでいます' };
  let label: string;
  try {
    const path = `slop/${item.file}.md`;
    if (!texts.has(path)) texts.set(path, readText(path));
    label = labelFrom(await texts.get(path)!);
  } catch {
    texts.delete(`slop/${item.file}.md`);
    label = '文字がかすれて読めません。GitHub につながらなかったようです。';
  }
  // 読んでいる間に、次の缶を取っていたら書き換えない
  if (taken.value?.item === item) taken.value = { item, label };
  await nextTick();
  cup.value?.scrollIntoView({ block: 'nearest' });
}
</script>

<template>
  <main class="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
    <a href="./" class="inline-flex min-h-11 items-center font-bold underline">館内案内へ戻る</a>
    <h1 class="mt-1 text-4xl font-black sm:text-5xl">スロップ自販機</h1>
    <p class="mt-2">缶には、リポジトリのスロップが 1 行ずつ書いてあります。お金は減りますが、あなたのお金ではありません。</p>

    <div class="mt-6 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
      <section aria-label="自販機" class="rounded-t-3xl rounded-b-lg border-b-[14px] border-ink bg-body p-3 text-white sm:p-5">
        <ul class="grid grid-cols-2 gap-2 rounded-xl bg-[#eef6fb] p-3 text-ink sm:grid-cols-4 sm:gap-3">
          <li v-for="(item, i) in ITEMS" :key="item.file" class="flex flex-col items-center">
            <Can :color="item.color" :name="item.name" class="h-24" :class="context.stock[i] ? '' : 'opacity-25 grayscale'" />
            <b class="mt-1 text-center text-sm leading-tight">{{ item.name }}</b>
            <small class="mb-1 grow text-center text-xs leading-tight">{{ item.note }}</small>
            <button
              type="button"
              class="min-h-11 w-full rounded-md border-2 border-ink text-sm font-bold tabular-nums"
              :class="lit(i) ? 'bg-[#ffe14d]' : 'bg-white'"
              :disabled="busy"
              :aria-label="`${item.name}、${item.price} 円${context.stock[i] ? '' : '、売り切れ'}`"
              @click="send({ type: 'PRESS', item: i })"
            >{{ context.stock[i] ? `${item.price} 円` : '売り切れ' }}</button>
          </li>
        </ul>

        <div class="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px]">
          <div class="flex h-36 items-center justify-center overflow-hidden rounded-xl bg-ink">
            <p v-if="context.chosen === null || snapshot.matches('くじ')" class="opacity-80">取り出し口</p>
            <button v-else type="button" class="drop-in h-32 px-6" :disabled="!snapshot.matches('取り出し口にある')" :aria-label="`${ITEMS[context.chosen]!.name}を取り出す`" @click="take">
              <Can :color="ITEMS[context.chosen]!.color" :name="ITEMS[context.chosen]!.name" class="h-28 rotate-90" />
            </button>
          </div>
          <div class="rounded-xl bg-[#8f0b20] p-3">
            <p class="bg-black px-3 py-1 text-right text-3xl font-bold tabular-nums text-[#ff6a4d]"><span class="sr-only">入っているお金 </span>{{ context.free ? '当たり' : yen(context.inside) }}</p>
            <p id="message" class="mt-2 min-h-12 text-sm leading-snug" role="status">{{ context.message }}</p>
            <button type="button" class="min-h-11 w-full rounded-md bg-white font-bold text-ink disabled:opacity-60" :disabled="busy" @click="send({ type: 'RETURN' })">お金を返す</button>
          </div>
        </div>
      </section>

      <div class="order-first grid gap-6 lg:order-none">
        <section aria-labelledby="wallet">
          <h2 id="wallet" class="font-bold">お財布 <span class="text-2xl tabular-nums">{{ yen(context.wallet) }} 円</span></h2>
          <div class="mt-2 flex flex-wrap gap-2">
            <button
              v-for="money in MONEY" :key="money" type="button"
              class="h-14 border-2 border-ink font-bold disabled:opacity-40"
              :class="money === 1000 ? 'w-28 bg-[#cfe3d4]' : ['w-14 rounded-full', money === 10 ? 'bg-[#d99a63]' : money === 500 ? 'bg-[#e8cf7a]' : 'bg-[#e3e5e8]']"
              :disabled="busy || context.wallet < money" :aria-label="`${money} 円を入れる`" @click="send({ type: 'INSERT', money })"
            >{{ money }}</button>
          </div>
          <button type="button" class="mt-3 min-h-11 underline" :disabled="busy" @click="send({ type: 'REFILL' })">係の人を呼んで補充する</button>
        </section>

        <section v-if="taken" ref="cup" aria-live="polite" class="border-t-8 bg-white p-5" :style="{ borderColor: taken.item.color }">
          <div class="flex gap-4">
            <Can :color="taken.item.color" :name="taken.item.name" class="h-28 shrink-0" />
            <div class="min-w-0">
              <h2 class="text-lg font-bold">{{ taken.item.name }}</h2>
              <p class="mt-1 leading-relaxed [overflow-wrap:anywhere]">{{ taken.label }}</p>
            </div>
          </div>
          <p class="mt-3 text-sm">原材料: <a class="underline" :href="`https://github.com/106aleph/ai-slop/blob/main/slop/${taken.item.file}.md`">slop/{{ taken.item.file }}.md</a></p>
        </section>
        <p v-if="context.bought">ここまでに {{ context.bought }} 本買いました。<button type="button" class="ml-2 min-h-11 underline" @click="print">レシートを出す</button></p>
        <pre v-if="slip" aria-label="レシート" role="region" tabindex="0" class="slip w-fit max-w-full overflow-x-auto bg-white p-4 text-sm leading-relaxed shadow-md">{{ slip }}</pre>
        <p><a class="underline" href="https://github.com/106aleph/ai-slop">リポジトリ</a></p>
      </div>
    </div>

    <section aria-labelledby="shelf" class="mt-10">
      <h2 id="shelf" class="text-xl font-bold">飲み終わった缶の棚 <span class="tabular-nums">{{ kinds }} / {{ ITEMS.length }} 種類</span></h2>
      <p>{{ kinds === ITEMS.length ? '全部そろいました。景品はありません。' : kinds ? 'まだ飲んでいない缶があります。' : 'まだ何も並んでいません。' }}</p>
      <ul class="mt-3 flex flex-wrap items-end gap-4 border-b-8 border-ink pb-1">
        <li v-for="item in ITEMS" :key="item.file" class="text-center">
          <Can :color="shelf[item.file] ? item.color : '#a98f95'" :name="item.name" class="mx-auto h-20" :class="shelf[item.file] ? '' : 'opacity-35'" />
          <span class="text-sm">{{ shelf[item.file] ? `${item.name} ${shelf[item.file]} 本` : `${item.name}、まだ` }}</span>
        </li>
      </ul>
    </section>
  </main>
</template>
