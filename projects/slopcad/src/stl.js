// 3D プリンターが読む形（STL）にする
export function stl({ points, faces }) {
  const view = new DataView(new ArrayBuffer(84 + faces.length / 3 * 50));
  [...'slopcad'].forEach((one, i) => view.setUint8(i, one.charCodeAt(0)));
  view.setUint32(80, faces.length / 3, true);
  for (let i = 0, at = 84; i < faces.length; i += 3, at += 50) {
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((axis) => points[faces[i + k] * 3 + axis]));
    const u = b.map((one, k) => one - a[k]), v = c.map((one, k) => one - a[k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], long = Math.hypot(...n) || 1;
    [...n.map((one) => one / long), ...a, ...b, ...c].forEach((one, k) => view.setFloat32(at + k * 4, one, true));
  }
  return new Uint8Array(view.buffer);
}
