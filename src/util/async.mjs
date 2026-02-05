export function yieldToEventLoop() {
  return new Promise((resolve) => setImmediate(resolve));
}

