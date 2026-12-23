/** Writes the ABI the page uses from the compiled contract: npm run compile && node scripts/export-abi.mjs */
import { readFileSync, writeFileSync } from 'node:fs';

const { abi } = JSON.parse(readFileSync(new URL('../artifacts/contracts/QuoteToPayout.sol/QuoteToPayout.json', import.meta.url), 'utf8'));
// The library's own errors come along too, so a refused call can be named.
writeFileSync(new URL('../web/src/chain/abi.ts', import.meta.url), `// Written by scripts/export-abi.mjs. Do not edit.\nexport const QUOTE_TO_PAYOUT = ${JSON.stringify(abi, null, 1)} as const;\n`);
