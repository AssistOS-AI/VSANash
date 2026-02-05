// This project represents HRR symbols and memories directly in the frequency domain
// (complex phasors). Binding/unbinding is element-wise complex multiplication, so
// FFT/IFFT is not required for normal VSA operations. We keep FFT/IFFT only for
// explicit corruption operators that mask components in the time domain.

function isPowerOfTwo(n) {
  return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
}

function reverseBits(x, bits) {
  let y = 0;
  for (let i = 0; i < bits; i++) {
    y = (y << 1) | (x & 1);
    x >>= 1;
  }
  return y;
}

export function fftInPlace(re, im, stats) {
  const n = re.length;
  if (im.length !== n) throw new Error("re and im length mismatch");
  if (!isPowerOfTwo(n)) throw new Error(`FFT length must be a power of two, got ${n}`);

  const levels = Math.log2(n) | 0;
  for (let i = 0; i < n; i++) {
    const j = reverseBits(i, levels);
    if (j > i) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }

  for (let size = 2; size <= n; size <<= 1) {
    const halfsize = size >>> 1;
    const tablestep = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = i, k = 0; j < i + halfsize; j++, k += tablestep) {
        const l = j + halfsize;
        const angle = -2 * Math.PI * k / n;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const tre = re[l] * cos - im[l] * sin;
        const tim = re[l] * sin + im[l] * cos;
        re[l] = re[j] - tre;
        im[l] = im[j] - tim;
        re[j] += tre;
        im[j] += tim;
      }
    }
  }

  if (stats) stats.fft += 1;
}

export function ifftInPlace(re, im, stats) {
  const n = re.length;
  if (im.length !== n) throw new Error("re and im length mismatch");

  for (let i = 0; i < n; i++) im[i] = -im[i];
  fftInPlace(re, im, undefined);
  for (let i = 0; i < n; i++) {
    re[i] /= n;
    im[i] = -im[i] / n;
  }

  if (stats) stats.ifft += 1;
}
