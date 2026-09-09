import test from 'node:test';
import assert from 'node:assert/strict';

import {
  encodeCall,
  encodeValue,
  findFunction,
  functionSignature,
  parseAbi,
  selector,
} from '../src/abi.ts';

const ABI_SOURCE = JSON.stringify([
  {
    type: 'function',
    name: 'transfer',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
  },
  {
    type: 'function',
    name: 'annotate',
    inputs: [
      { name: 'label', type: 'string' },
      { name: 'values', type: 'uint256[]' },
    ],
  },
  { type: 'event', name: 'Transfer', inputs: [] },
]);

const ABI = parseAbi(ABI_SOURCE);

function zeroPadded(hex: string): string {
  return hex.padStart(64, '0');
}

test('parseAbi keeps only function entries', () => {
  assert.equal(ABI.length, 2);
});

test('selector matches the erc20 transfer selector', () => {
  const fn = findFunction(ABI, 'transfer');
  assert.equal(functionSignature(fn), 'transfer(address,uint256)');
  assert.equal(selector(fn), 'a9059cbb');
});

test('encodeCall emits a selector and two words', () => {
  const fn = findFunction(ABI, 'transfer');
  const calldata = encodeCall(fn, ['0x0000000000000000000000000000000000000abc', '100']);
  assert.equal(calldata.slice(0, 10), '0xa9059cbb');
  assert.equal(calldata.length, 10 + 64 * 2);
  assert.equal(calldata.slice(-64), zeroPadded('64'));
});

test('dynamic string is length prefixed and right padded', () => {
  const encoded = encodeValue('string', 'dns');
  assert.equal(encoded.slice(0, 64), zeroPadded('3'));
  assert.ok(encoded.includes('646e73'));
  assert.equal(encoded.length, 128);
});

test('uint array encodes length and items', () => {
  const encoded = encodeValue('uint256[]', '1;2');
  assert.equal(encoded, zeroPadded('2') + zeroPadded('1') + zeroPadded('2'));
});

test('fixed array rejects a mismatched item count', () => {
  assert.throws(() => encodeValue('uint256[2]', '1'), /expects 2 items/);
});

test('argument count mismatch is reported', () => {
  const fn = findFunction(ABI, 'transfer');
  assert.throws(() => encodeCall(fn, ['0xabc']), /expected 2 arguments/);
});
