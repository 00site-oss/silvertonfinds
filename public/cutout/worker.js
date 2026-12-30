// Finds the item in a photo and makes everything else transparent.
// Runs on the owner's own device: the photo is not sent anywhere for this step.
importScripts('/cutout/ort.wasm.min.js');
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = '/cutout/';
const N = 320;
let session;
const load = () => (session ||= ort.InferenceSession.create('/cutout/model.onnx', { executionProviders: ['wasm'] }).catch((e) => { session = null; throw e; }));

async function cut(blob) {
  const bmp = await createImageBitmap(blob);
  const small = new OffscreenCanvas(N, N).getContext('2d', { willReadFrequently: true });
  small.fillStyle = '#fff'; small.fillRect(0, 0, N, N); small.imageSmoothingQuality = 'high'; small.drawImage(bmp, 0, 0, N, N);
  const px = small.getImageData(0, 0, N, N).data;
  let max = 1; for (let i = 0; i < px.length; i += 4) max = Math.max(max, px[i], px[i + 1], px[i + 2]);
  const mean = [0.485, 0.456, 0.406]; const std = [0.229, 0.224, 0.225];
  const input = new Float32Array(3 * N * N);
  for (let i = 0; i < N * N; i++) for (let c = 0; c < 3; c++) input[c * N * N + i] = (px[i * 4 + c] / max - mean[c]) / std[c];
  const s = await load();
  const out = (await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, N, N]) }))[s.outputNames[0]].data;
  let lo = Infinity; let hi = -Infinity;
  for (let i = 0; i < N * N; i++) { lo = Math.min(lo, out[i]); hi = Math.max(hi, out[i]); }
  const mask = new ImageData(N, N); let on = 0;
  for (let i = 0; i < N * N; i++) {
    // Pull near-clear and near-solid values to the ends so edges are crisp and there is no haze.
    const v = Math.min(1, Math.max(0, ((out[i] - lo) / (hi - lo || 1) - 0.08) / 0.84));
    mask.data[i * 4 + 3] = Math.round(v * 255); if (v > 0.5) on++;
  }
  const share = on / (N * N);
  if (share < 0.01 || share > 0.97) return null; // nothing clear to cut out
  const m = new OffscreenCanvas(N, N); m.getContext('2d').putImageData(mask, 0, 0);
  const c = new OffscreenCanvas(bmp.width, bmp.height); const g = c.getContext('2d');
  g.drawImage(bmp, 0, 0); g.globalCompositeOperation = 'destination-in'; g.imageSmoothingQuality = 'high'; g.drawImage(m, 0, 0, bmp.width, bmp.height);
  // WebP keeps transparency and stays small. Browsers without it fall back to PNG.
  return c.convertToBlob({ type: 'image/webp', quality: 0.9 });
}
onmessage = async ({ data }) => {
  try { postMessage({ id: data.id, blob: await cut(data.blob) }); } catch (e) { postMessage({ id: data.id, error: String(e.message || e) }); }
};
