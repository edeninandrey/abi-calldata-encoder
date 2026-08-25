export interface AbiParam {
  name?: string;
  type: string;
  components?: AbiParam[];
}

export interface AbiFunction {
  type: string;
  name?: string;
  inputs?: AbiParam[];
}

const MASK64 = (1n << 64n) - 1n;
const MASK256 = (1n << 256n) - 1n;

const ROUND_CONSTANTS: bigint[] = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];

const ROTATIONS: number[] = [
  1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 2, 14,
  27, 41, 56, 8, 25, 43, 62, 18, 39, 61, 20, 44,
];

function rotl(value: bigint, shift: number): bigint {
  const amount = BigInt(shift % 64);
  if (amount === 0n) return value & MASK64;
  return ((value << amount) | (value >> (64n - amount))) & MASK64;
}

function keccakF(lanes: bigint[]): void {
  const column = new Array<bigint>(5).fill(0n);
  for (let round = 0; round < 24; round++) {
    for (let x = 0; x < 5; x++) {
      column[x] = lanes[x] ^ lanes[x + 5] ^ lanes[x + 10] ^ lanes[x + 15] ^ lanes[x + 20];
    }
    for (let x = 0; x < 5; x++) {
      const delta = column[(x + 4) % 5] ^ rotl(column[(x + 1) % 5], 1);
      for (let y = 0; y < 25; y += 5) lanes[y + x] ^= delta;
    }
    let x = 1;
    let y = 0;
    let current = lanes[1];
    for (let step = 0; step < 24; step++) {
      const nextX = y;
      const nextY = (2 * x + 3 * y) % 5;
      const saved = lanes[nextY * 5 + nextX];
      lanes[nextY * 5 + nextX] = rotl(current, ROTATIONS[step]);
      current = saved;
      x = nextX;
      y = nextY;
    }
    for (let row = 0; row < 5; row++) {
      const values = lanes.slice(row * 5, row * 5 + 5);
      for (let col = 0; col < 5; col++) {
        lanes[row * 5 + col] = values[col] ^ (~values[(col + 1) % 5] & MASK64 & values[(col + 2) % 5]);
      }
    }
    lanes[0] ^= ROUND_CONSTANTS[round];
  }
}

export function keccak256(input: Uint8Array): Uint8Array {
  const rate = 136;
  const blocks = Math.floor(input.length / rate) + 1;
  const padded = new Uint8Array(blocks * rate);
  padded.set(input);
  padded[input.length] ^= 0x01;
  padded[padded.length - 1] ^= 0x80;
  const lanes = new Array<bigint>(25).fill(0n);
  for (let offset = 0; offset < padded.length; offset += rate) {
    for (let lane = 0; lane < rate / 8; lane++) {
      let value = 0n;
      for (let byte = 7; byte >= 0; byte--) {
        value = (value << 8n) | BigInt(padded[offset + lane * 8 + byte]);
      }
      lanes[lane] ^= value;
    }
    keccakF(lanes);
  }
  const digest = new Uint8Array(32);
  for (let lane = 0; lane < 4; lane++) {
    let value = lanes[lane];
    for (let byte = 0; byte < 8; byte++) {
      digest[lane * 8 + byte] = Number(value & 0xffn);
      value >>= 8n;
    }
  }
  return digest;
}

export function toHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

export function parseAbi(source: string): AbiFunction[] {
  const parsed: unknown = JSON.parse(source);
  if (!Array.isArray(parsed)) throw new Error('ABI must be a JSON array');
  return parsed.filter((entry): entry is AbiFunction => {
    if (typeof entry !== 'object' || entry === null) return false;
    const candidate = entry as AbiFunction;
    return candidate.type === 'function' && typeof candidate.name === 'string';
  });
}

export function findFunction(abi: AbiFunction[], name: string): AbiFunction {
  const matches = abi.filter((entry) => entry.name === name);
  if (matches.length === 0) throw new Error('function not found in ABI: ' + name);
  if (matches.length > 1) throw new Error('ambiguous function name: ' + name);
  return matches[0];
}

function canonicalType(param: AbiParam): string {
  if (param.type.startsWith('tuple')) {
    const suffix = param.type.slice('tuple'.length);
    const inner = (param.components ?? []).map(canonicalType).join(',');
    return '(' + inner + ')' + suffix;
  }
  return param.type;
}

export function functionSignature(fn: AbiFunction): string {
  const inputs = (fn.inputs ?? []).map(canonicalType).join(',');
  return (fn.name ?? '') + '(' + inputs + ')';
}

export function selector(fn: AbiFunction): string {
  const digest = keccak256(new TextEncoder().encode(functionSignature(fn)));
  return toHex(digest).slice(0, 8);
}

function word(value: bigint): string {
  return (value & MASK256).toString(16).padStart(64, '0');
}

function padRight(hex: string): string {
  const remainder = hex.length % 64;
  return remainder === 0 ? hex : hex + '0'.repeat(64 - remainder);
}

function hexToBytes(raw: string): Uint8Array {
  const clean = raw.trim().replace(/^0x/i, '');
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new Error('invalid hex value: ' + raw);
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function encodeBytes(bytes: Uint8Array): string {
  return word(BigInt(bytes.length)) + padRight(toHex(bytes));
}

export function isDynamic(type: string): boolean {
  if (type === 'string' || type === 'bytes') return true;
  if (type.endsWith(']')) {
    const open = type.lastIndexOf('[');
    const size = type.slice(open + 1, -1);
    if (size === '') return true;
    return isDynamic(type.slice(0, open));
  }
  return false;
}

function encodeSequence(types: string[], values: string[]): string {
  const encoded = types.map((type, index) => encodeValue(type, values[index]));
  let headSize = 0;
  for (let index = 0; index < types.length; index++) {
    headSize += isDynamic(types[index]) ? 32 : encoded[index].length / 2;
  }
  const heads: string[] = [];
  const tails: string[] = [];
  let tailOffset = headSize;
  for (let index = 0; index < types.length; index++) {
    if (isDynamic(types[index])) {
      heads.push(word(BigInt(tailOffset)));
      tails.push(encoded[index]);
      tailOffset += encoded[index].length / 2;
    } else {
      heads.push(encoded[index]);
    }
  }
  return heads.join('') + tails.join('');
}

export function encodeValue(type: string, raw: string): string {
  if (type.endsWith(']')) {
    const open = type.lastIndexOf('[');
    const base = type.slice(0, open);
    const sizeText = type.slice(open + 1, -1);
    const items = raw.length === 0 ? [] : raw.split(';');
    const body = isDynamic(base)
      ? encodeSequence(items.map(() => base), items)
      : items.map((item) => encodeValue(base, item)).join('');
    if (sizeText !== '') {
      const expected = Number(sizeText);
      if (items.length !== expected) {
        throw new Error('fixed array ' + type + ' expects ' + expected + ' items, received ' + items.length);
      }
      return body;
    }
    return word(BigInt(items.length)) + body;
  }
  if (type === 'address') {
    const clean = raw.trim().toLowerCase().replace(/^0x/, '');
    if (!/^[0-9a-f]{40}$/.test(clean)) throw new Error('invalid address: ' + raw);
    return clean.padStart(64, '0');
  }
  if (type === 'bool') {
    const text = raw.trim().toLowerCase();
    if (text !== 'true' && text !== 'false') throw new Error('invalid bool: ' + raw);
    return word(text === 'true' ? 1n : 0n);
  }
  if (type === 'string') return encodeBytes(new TextEncoder().encode(raw));
  if (type === 'bytes') return encodeBytes(hexToBytes(raw));
  if (/^bytes\d+$/.test(type)) {
    const size = Number(type.slice(5));
    const bytes = hexToBytes(raw);
    if (bytes.length !== size) throw new Error(type + ' expects ' + size + ' bytes, received ' + bytes.length);
    return padRight(toHex(bytes));
  }
  if (/^uint\d*$/.test(type)) {
    const value = BigInt(raw.trim());
    if (value < 0n) throw new Error('negative value for ' + type + ': ' + raw);
    return word(value);
  }
  if (/^int\d*$/.test(type)) return word(BigInt(raw.trim()));
  throw new Error('unsupported type: ' + type);
}

export function encodeCall(fn: AbiFunction, args: string[]): string {
  const inputs = fn.inputs ?? [];
  if (inputs.length !== args.length) {
    throw new Error('expected ' + inputs.length + ' arguments, received ' + args.length);
  }
  const types = inputs.map(canonicalType);
  return '0x' + selector(fn) + encodeSequence(types, args);
}
