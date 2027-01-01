// .vue の中の型は、まだ TypeScript 7 では調べられない。大事な決まりは machine.ts に置いて、そちらで調べる
declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent;
  export default component;
}
