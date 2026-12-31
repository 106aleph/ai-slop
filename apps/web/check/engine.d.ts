declare module 'virtual:engine' {
  export const binary: string;
  export function instantiate(module: WebAssembly.Module): Promise<{ examine(text: string): Int32Array; places(): Int32Array }>;
}
