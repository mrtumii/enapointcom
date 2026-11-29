// Modbus register decoding for the ena-edge bridge.
export const TYPES = {
  uint16: { words: 1 },
  int16: { words: 1 },
  uint32: { words: 2 },
  int32: { words: 2 },
  float32: { words: 2 },
};

/** Turn raw 16-bit registers into a number. wordOrder "BE": high word first (most Acrel meters; check the manual). */
export function decode(regs, type, wordOrder = 'BE') {
  const t = TYPES[type];
  if (!t) throw new Error(`unknown register type ${type}`);
  if (regs.length < t.words) throw new Error(`need ${t.words} registers for ${type}`);
  const buf = Buffer.alloc(t.words * 2);
  const words = t.words === 2 && wordOrder === 'LE' ? [regs[1], regs[0]] : regs.slice(0, t.words);
  words.forEach((w, i) => buf.writeUInt16BE(w & 0xffff, i * 2));
  switch (type) {
    case 'uint16': return buf.readUInt16BE(0);
    case 'int16': return buf.readInt16BE(0);
    case 'uint32': return buf.readUInt32BE(0);
    case 'int32': return buf.readInt32BE(0);
    case 'float32': return buf.readFloatBE(0);
    default: throw new Error(type);
  }
}

/** Inverse of decode, used by the simulator and tests. */
export function encode(value, type, wordOrder = 'BE') {
  const t = TYPES[type];
  const buf = Buffer.alloc(t.words * 2);
  switch (type) {
    case 'uint16': buf.writeUInt16BE(value); break;
    case 'int16': buf.writeInt16BE(value); break;
    case 'uint32': buf.writeUInt32BE(value); break;
    case 'int32': buf.writeInt32BE(value); break;
    case 'float32': buf.writeFloatBE(value); break;
    default: throw new Error(type);
  }
  const words = [];
  for (let i = 0; i < t.words; i += 1) words.push(buf.readUInt16BE(i * 2));
  return t.words === 2 && wordOrder === 'LE' ? [words[1], words[0]] : words;
}

/** Check a register map and return the fields that can be read. Throws if billing cannot work. */
export function validateMap(map, name = 'register map') {
  if (!map || !Array.isArray(map.fields)) throw new Error(`${name}: "fields" must be a list`);
  const usable = [];
  const missing = [];
  for (const f of map.fields) {
    if (!f.name || !TYPES[f.type]) throw new Error(`${name}: field ${JSON.stringify(f)} needs a name and a type (${Object.keys(TYPES).join(', ')})`);
    if (!Number.isInteger(f.address)) { missing.push(f.name); continue; }
    usable.push({ function: 'holding', scale: 1, ...f });
  }
  if (!usable.some((f) => f.name === 'EPI')) {
    throw new Error(`${name}: EPI (positive total active energy, kWh) has no register address. Fill it in from the meter's Modbus manual; billing depends on it.`);
  }
  const relay = map.relay && Number.isInteger(map.relay.address) && map.relay.on !== null && map.relay.on !== undefined ? { function: 'register', ...map.relay } : null;
  return { fields: usable, missing, relay, wordOrder: map.wordOrder || 'BE' };
}
