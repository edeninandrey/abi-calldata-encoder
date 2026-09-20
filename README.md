# abi-calldata-encoder

Encodes EVM function calldata from a JSON ABI plus an argument list. The
function selector is derived locally with a Keccak-256 implementation, so the
tool runs without network access or third-party packages.

    node --experimental-strip-types src/cli.ts erc20.json transfer --args 0x0000000000000000000000000000000000000abc,100

Array arguments are joined with `;`, for example `--args 1;2;3`. Pass
`--stream` to read newline-delimited `{"function": "transfer", "args": []}`
records from stdin and print one JSON result per line.

Tests run with:

    node --test --experimental-strip-types tests/abi.test.ts

Tuple parameters and fixed-point types are outside the encoder's scope and are
reported as unsupported instead of being silently truncated.
