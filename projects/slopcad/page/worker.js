import { make } from '../_build/js/Main.js';

onmessage = ({ data: { id, text, fine } }) => {
  const { points, faces, volume, line, why } = make(text, fine);
  const answer = { id, fine, line, why, volume, points: Float32Array.from(points), faces: Uint32Array.from(faces) };
  postMessage(answer, [answer.points.buffer, answer.faces.buffer]);
};
