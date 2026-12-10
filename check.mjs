// Headless gate: node check.mjs — same assertions as tests.html, no browser.
import { run } from './src/sim/assertions.js';
const fail = run((ok, m, d) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${m}${ok ? '' : `\n        ${d}`}`));
console.log(fail ? `\n${fail} FAILED` : '\nALL PASS');
process.exit(fail ? 1 : 0);
