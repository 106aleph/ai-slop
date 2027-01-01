export interface Painter {
  HEAPU8: Uint8Array<ArrayBuffer>;
  UTF8ToString(at: number): string;
  ccall(name: string, back: 'number', kinds: ('string' | 'number')[], values: (string | number)[]): number;
  _ray_more(count: number, clean: number): number;
  _ray_any(seed: number): number;
  _ray_rounds(): number;
  _ray_why(): number;
}
export default function load(): Promise<Painter>;
