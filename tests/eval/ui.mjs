import readline from "node:readline";

export function isInteractive(stream = process.stdout) {
  return Boolean(stream.isTTY) && process.env.TERM !== "dumb";
}

export function isColorEnabled(stream = process.stdout) {
  if (!isInteractive(stream)) return false;
  if ("NO_COLOR" in process.env) return false;
  return true;
}

function wrap(enabled, open, close) {
  if (!enabled) return (s) => s;
  return (s) => `${open}${s}${close}`;
}

export function createColors(enabled) {
  return {
    enabled,
    bold: wrap(enabled, "\x1b[1m", "\x1b[0m"),
    dim: wrap(enabled, "\x1b[2m", "\x1b[0m"),
    gray: wrap(enabled, "\x1b[90m", "\x1b[0m"),
    red: wrap(enabled, "\x1b[31m", "\x1b[0m"),
    green: wrap(enabled, "\x1b[32m", "\x1b[0m"),
    yellow: wrap(enabled, "\x1b[33m", "\x1b[0m"),
    blue: wrap(enabled, "\x1b[34m", "\x1b[0m"),
    magenta: wrap(enabled, "\x1b[35m", "\x1b[0m"),
    cyan: wrap(enabled, "\x1b[36m", "\x1b[0m")
  };
}

export function stripAnsi(text) {
  return text.replace(/\x1b\[[0-9;]*m/g, "");
}

export function padRight(text, width) {
  const s = String(text);
  const n = width - s.length;
  if (n <= 0) return s;
  return s + " ".repeat(n);
}

export function padLeft(text, width) {
  const s = String(text);
  const n = width - s.length;
  if (n <= 0) return s;
  return " ".repeat(n) + s;
}

export function truncatePlain(text, maxLen) {
  const s = String(text);
  if (s.length <= maxLen) return s;
  if (maxLen <= 3) return s.slice(0, Math.max(0, maxLen));
  return `${s.slice(0, maxLen - 3)}...`;
}

export function formatSeconds(ms) {
  if (!Number.isFinite(ms)) return "-";
  if (ms < 0) return "-";
  return `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)}s`;
}

export function formatFloat(x, digits = 4) {
  return Number.isFinite(x) ? x.toFixed(digits) : String(x);
}

export function renderTable({ headers, rows, align = null, colors = null }) {
  const cols = headers.length;
  const a = align ?? headers.map(() => "left");
  const widths = new Array(cols).fill(0);

  for (let c = 0; c < cols; c++) widths[c] = Math.max(widths[c], stripAnsi(String(headers[c])).length);
  for (const row of rows) {
    for (let c = 0; c < cols; c++) widths[c] = Math.max(widths[c], stripAnsi(String(row[c] ?? "")).length);
  }

  const fmtCell = (text, c) => {
    const raw = String(text ?? "");
    const plain = stripAnsi(raw);
    const pad = widths[c] - plain.length;
    if (a[c] === "right") return " ".repeat(Math.max(0, pad)) + raw;
    return raw + " ".repeat(Math.max(0, pad));
  };

  const sep = widths.map((w) => "-".repeat(w)).join("  ");
  const headerLine = headers.map((h, c) => fmtCell(colors?.bold ? colors.bold(h) : h, c)).join("  ");
  const bodyLines = rows.map((r) => r.map((cell, c) => fmtCell(cell, c)).join("  "));
  return [headerLine, sep, ...bodyLines].join("\n");
}

export class LiveLines {
  constructor({ stream = process.stdout, lineIds = [], prefixWidth = 18, useColor = true, forcePlain = false } = {}) {
    this.stream = stream;
    this.lineIds = [...lineIds];
    this.prefixWidth = prefixWidth;
    this.interactive = forcePlain ? false : isInteractive(stream);
    this.colors = createColors(useColor && isColorEnabled(stream));
    this.width = stream.columns ?? 120;
    this._idToIndex = new Map(this.lineIds.map((id, idx) => [id, idx]));
    this._active = false;
    this._lineCount = this.lineIds.length;
  }

  start(initialById) {
    this._active = true;
    if (!this.interactive) {
      for (const id of this.lineIds) {
        const entry = initialById?.get?.(id) ?? initialById?.[id] ?? { prefix: id, message: "" };
        const line = this.composeLine(entry.prefix ?? id, entry.message ?? "");
        this.stream.write(line + "\n");
      }
      return;
    }

    for (const id of this.lineIds) {
      const entry = initialById?.get?.(id) ?? initialById?.[id] ?? { prefix: id, message: "" };
      const line = this.composeLine(entry.prefix ?? id, entry.message ?? "");
      this.stream.write(line + "\n");
    }
  }

  composeLine(prefix, message) {
    const rawPrefix = String(prefix);
    const plainPrefix = stripAnsi(rawPrefix);
    const prefixOut = plainPrefix.length > this.prefixWidth ? plainPrefix.slice(0, this.prefixWidth) : rawPrefix;
    const prefixPad = prefixOut + " ".repeat(Math.max(0, this.prefixWidth - stripAnsi(prefixOut).length));
    const remaining = Math.max(0, this.width - this.prefixWidth - 2);
    const msg = truncatePlain(message, remaining);
    return `${prefixPad} ${msg}`.replace(/\n/g, " ");
  }

  update(id, { prefix, message } = {}) {
    if (!this._active) return;
    const idx = this._idToIndex.get(id);
    if (idx === undefined) return;

    const line = this.composeLine(prefix ?? id, message ?? "");

    if (!this.interactive) {
      this.stream.write(line + "\n");
      return;
    }

    const up = this._lineCount - idx;
    readline.moveCursor(this.stream, 0, -up);
    readline.cursorTo(this.stream, 0);
    readline.clearLine(this.stream, 0);
    this.stream.write(line);
    readline.moveCursor(this.stream, 0, up);
    readline.cursorTo(this.stream, 0);
  }

  end() {
    this._active = false;
    if (this.interactive) this.stream.write("\n");
  }
}
