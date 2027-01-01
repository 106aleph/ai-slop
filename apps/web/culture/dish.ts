import { color, dab, grown, PAINT, SHADER, step, type Recipe, type Touch } from './recipe.ts';

export interface Dish { readonly name: string; readonly size: number; frame(steps: number, recipe: Recipe, touch: Touch): void; fill(cells: Float32Array<ArrayBuffer>): void; measure(): Promise<number> }

/** GPU の中だけで育てて、そのまま描く。計算の途中で、データが CPU に戻ることはない */
export async function gpuDish(canvas: HTMLCanvasElement, size: number, onLost: () => void): Promise<Dish | null> {
  const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
  const device = await adapter?.requestDevice().catch(() => null);
  const context = device && canvas.getContext('webgpu');
  if (!device || !context) return null;
  let broken = false;
  void device.lost.then(({ reason }) => { if (reason !== 'destroyed') { broken = true; onLost(); } });
  canvas.width = canvas.height = Math.min(1400, Math.round(canvas.clientWidth * Math.min(2, devicePixelRatio)) || 800);
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });
  const bytes = size * size * 8;
  const plates = [0, 1].map(() => device.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC }));
  const uniform = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const copy = device.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  device.pushErrorScope('validation');
  const grow = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: SHADER }), entryPoint: 'grow' } });
  const shader = device.createShaderModule({ code: PAINT });
  const paint = device.createRenderPipeline({ layout: 'auto', vertex: { module: shader, entryPoint: 'cover' }, fragment: { module: shader, entryPoint: 'paint', targets: [{ format }] } });
  if (await device.popErrorScope()) { broken = true; device.destroy(); return null; }
  const buffer = (binding: number, one: GPUBuffer) => ({ binding, resource: { buffer: one } });
  const growing = [0, 1].map((i) => device.createBindGroup({ layout: grow.getBindGroupLayout(0), entries: [buffer(0, uniform), buffer(1, plates[i]!), buffer(2, plates[1 - i]!)] }));
  const painting = [0, 1].map((i) => device.createBindGroup({ layout: paint.getBindGroupLayout(0), entries: [buffer(0, uniform), buffer(1, plates[i]!)] }));
  let now = 0;
  let reading = false;
  let last = 0;
  return {
    name: 'WebGPU', size,
    fill(cells) { device.queue.writeBuffer(plates[now]!, 0, cells); },
    frame(steps, { feed, kill }, { x, y, radius, kind }) {
      if (broken) return;
      const data = new ArrayBuffer(32);
      new Uint32Array(data, 0, 2).fill(size);
      new Float32Array(data, 8).set([feed, kill, x, y, radius, kind]);
      device.queue.writeBuffer(uniform, 0, data);
      const encoder = device.createCommandEncoder();
      // 止めているときでも、植えたりふき取ったりはできるように、1 回だけ進める
      for (let i = 0; i < (steps || (kind ? 1 : 0)); i++) {
        const pass = encoder.beginComputePass();
        pass.setPipeline(grow);
        pass.setBindGroup(0, growing[now]!);
        pass.dispatchWorkgroups(Math.ceil(size / 8), Math.ceil(size / 8));
        pass.end();
        now = 1 - now;
      }
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
      pass.setPipeline(paint);
      pass.setBindGroup(0, painting[now]!);
      pass.draw(3);
      pass.end();
      device.queue.submit([encoder.finish()]);
    },
    async measure() {
      if (broken || reading) return last;
      reading = true;
      try {
        const encoder = device.createCommandEncoder();
        encoder.copyBufferToBuffer(plates[now]!, 0, copy, 0, bytes);
        device.queue.submit([encoder.finish()]);
        await copy.mapAsync(GPUMapMode.READ);
        last = grown(new Float32Array(copy.getMappedRange()));
        copy.unmap();
      } catch { /* 途中で GPU を失った */ } finally { reading = false; }
      return last;
    },
  };
}

export function cpuDish(canvas: HTMLCanvasElement, size: number): Dish {
  const context = canvas.getContext('2d')!;
  canvas.width = canvas.height = size;
  const image = context.createImageData(size, size);
  const table = Array.from({ length: 256 }, (_, i) => color(i / 511));
  let now = new Float32Array(size * size * 2);
  let next = new Float32Array(size * size * 2);
  return {
    name: 'CPU', size,
    fill(cells) { now.set(cells); },
    frame(steps, recipe, touch) {
      dab(now, size, size, touch);
      for (let i = 0; i < steps; i++) { step(now, next, size, size, recipe); [now, next] = [next, now]; }
      for (let i = 0; i < size * size; i++) { const [r, g, b] = table[Math.min(255, Math.round(now[i * 2 + 1]! * 511))]!; image.data.set([r, g, b, 255], i * 4); }
      context.putImageData(image, 0, 0);
    },
    measure: async () => grown(now),
  };
}
