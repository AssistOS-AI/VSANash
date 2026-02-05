/**
 * JSONL (JSON Lines) serialization and deserialization for KB facts.
 * Each line is an independent JSON object representing a fact.
 */

/**
 * Serializes an array of facts to JSONL format.
 * @param {Array<Object>} facts - Array of fact objects with fact_id, s, r, o, and optional weight/timestamp
 * @returns {string} JSONL string (one JSON object per line)
 */
export function serializeToJSONL(facts) {
  return facts.map((fact) => JSON.stringify(fact)).join("\n");
}

/**
 * Writes facts to a writable stream in JSONL format.
 * @param {Array<Object>} facts - Array of fact objects
 * @param {WritableStream|{write: function}} stream - Writable stream or object with write method
 */
export async function serializeToJSONLStream(facts, stream) {
  for (const fact of facts) {
    const line = JSON.stringify(fact) + "\n";
    if (stream.write) {
      const canContinue = stream.write(line);
      if (!canContinue && stream.once) {
        await new Promise((resolve) => stream.once("drain", resolve));
      }
    }
  }
}

/**
 * Deserializes a JSONL string to an array of facts.
 * @param {string} jsonl - JSONL string
 * @returns {Array<Object>} Array of fact objects
 */
export function deserializeFromJSONL(jsonl) {
  const lines = jsonl.split("\n").filter((line) => line.trim().length > 0);
  return lines.map((line, index) => {
    try {
      return JSON.parse(line);
    } catch (e) {
      throw new Error(`Invalid JSON on line ${index + 1}: ${e.message}`);
    }
  });
}

/**
 * Generator that yields facts from a readable stream of JSONL.
 * @param {ReadableStream|AsyncIterable<string>} stream - Readable stream
 * @yields {Object} Fact objects
 */
export async function* deserializeFromJSONLStream(stream) {
  let buffer = "";

  for await (const chunk of stream) {
    buffer += chunk;
    const lines = buffer.split("\n");
    // Keep the last incomplete line in the buffer
    buffer = lines.pop() || "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.length > 0) {
        yield JSON.parse(trimmed);
      }
    }
  }

  // Handle remaining buffer
  const trimmed = buffer.trim();
  if (trimmed.length > 0) {
    yield JSON.parse(trimmed);
  }
}

/**
 * Validates a fact object has required fields.
 * @param {Object} fact - Fact object to validate
 * @returns {boolean} True if valid
 * @throws {Error} If invalid
 */
export function validateFact(fact) {
  if (!fact || typeof fact !== "object") {
    throw new Error("Fact must be an object");
  }
  if (typeof fact.fact_id !== "string" || fact.fact_id.length === 0) {
    throw new Error("Fact must have a non-empty string fact_id");
  }
  if (typeof fact.s !== "string" || fact.s.length === 0) {
    throw new Error("Fact must have a non-empty string s (subject)");
  }
  if (typeof fact.r !== "string" || fact.r.length === 0) {
    throw new Error("Fact must have a non-empty string r (relation)");
  }
  if (typeof fact.o !== "string" || fact.o.length === 0) {
    throw new Error("Fact must have a non-empty string o (object)");
  }
  if (fact.weight !== undefined && typeof fact.weight !== "number") {
    throw new Error("Fact weight must be a number if present");
  }
  if (fact.timestamp !== undefined && typeof fact.timestamp !== "string") {
    throw new Error("Fact timestamp must be an ISO 8601 string if present");
  }
  return true;
}
