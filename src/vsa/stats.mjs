export class OpStats {
  constructor() {
    this.reset();
  }

  reset() {
    this.complexMul = 0;
    this.complexAdd = 0;
    this.dot = 0;
    this.fft = 0;
    this.ifft = 0;
  }

  clone() {
    const other = new OpStats();
    other.complexMul = this.complexMul;
    other.complexAdd = this.complexAdd;
    other.dot = this.dot;
    other.fft = this.fft;
    other.ifft = this.ifft;
    return other;
  }
}

