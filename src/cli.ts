import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { encodeCall, findFunction, parseAbi, type AbiFunction } from './abi.ts';

export interface CliOptions {
  abiPath: string;
  functionName: string;
  args: string[];
  stream: boolean;
}

const USAGE = [
  'usage: abienc <abi.json> <function> [--args a,b,c] [--stream]',
  '',
  '  --args     comma separated argument list; join array items with ";"',
  '  --stream   read JSON lines from stdin: {"function": string, "args": string[]}',
].join('\n');

export function parseArgv(argv: string[]): CliOptions {
  const positional: string[] = [];
  let args: string[] = [];
  let stream = false;
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index];
    if (token === '--args') {
      index += 1;
      const value = argv[index];
      if (value === undefined) throw new Error('--args requires a value');
      args = value.length === 0 ? [] : value.split(',');
    } else if (token === '--stream') {
      stream = true;
    } else if (token.startsWith('--')) {
      throw new Error('unknown flag: ' + token);
    } else {
      positional.push(token);
    }
  }
  if (positional.length < 2) throw new Error(USAGE);
  return { abiPath: positional[0], functionName: positional[1], args, stream };
}

function runStream(abi: AbiFunction[], source: string): number {
  let failures = 0;
  for (const line of source.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    try {
      const record = JSON.parse(trimmed) as { function: string; args?: string[] };
      const fn = findFunction(abi, record.function);
      const calldata = encodeCall(fn, record.args ?? []);
      console.log(JSON.stringify({ function: record.function, calldata }));
    } catch (error) {
      failures += 1;
      console.log(JSON.stringify({ error: (error as Error).message }));
    }
  }
  return failures === 0 ? 0 : 1;
}

export function run(argv: string[]): number {
  let options: CliOptions;
  try {
    options = parseArgv(argv);
  } catch (error) {
    console.error((error as Error).message);
    return 2;
  }
  let abi: AbiFunction[];
  try {
    abi = parseAbi(readFileSync(options.abiPath, 'utf8'));
  } catch (error) {
    console.error('cannot read ABI: ' + (error as Error).message);
    return 1;
  }
  if (options.stream) return runStream(abi, readFileSync(0, 'utf8'));
  try {
    const fn = findFunction(abi, options.functionName);
    console.log(encodeCall(fn, options.args));
    return 0;
  } catch (error) {
    console.error((error as Error).message);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = run(process.argv.slice(2));
}
