export interface Engine {
  HEAPU8: Uint8Array<ArrayBuffer>;
  HEAPF32: Float32Array<ArrayBuffer>;
  UTF8ToString(at: number): string;
  ccall(name: string, back: 'number', kinds: ('string' | 'number')[], values: (string | number)[]): number;
  _slop8_frame(keys: number, steps: number): number;
  _slop8_screen(): number;
  _slop8_trouble(): number;
  _slop8_back(): number;
  _slop8_big(): number;
  _slop8_dots(): number;
  _synth_picture(): number;
  _synth_any(seed: number): number;
  _synth_samples(): number;
  _synth_notes(): number;
  _why_line(which: 0 | 1): number;
  _why_text(which: 0 | 1): number;
}
export default function load(): Promise<Engine>;
