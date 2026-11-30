#!/usr/bin/env node
// Joins the pieces in src/ into one userscript.   node build.js            -> dist/kit.user.js (every tool)
//                                                  build({ only: [ids] })   -> the script text with just those tools (for tests)
//                                                  build({ extra: [{ name, code }] }) -> also adds those sources as tools (tests only)
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

function build(opts) {
  const only = opts && opts.only;
  const src = path.join(__dirname, 'src');
  const read = (...p) => fs.readFileSync(path.join(src, ...p), 'utf8').replace(/\s+$/, '') + '\n';
  const header = read('00-header.txt');
  const core = fs.readdirSync(src).filter((f) => /^\d\d-.*\.js$/.test(f) && !f.startsWith('90-')).sort().map((f) => read(f));
  let files = fs.readdirSync(path.join(src, 'tools')).filter((f) => f.endsWith('.js')).sort();
  // Files starting with "_" are shared helpers: always included, first, and not wrapped, so every tool can see what they declare.
  if (only) files = files.filter((f) => f.startsWith('_') || only.includes(f.replace(/\.js$/, '')));
  const helpers = files.filter((f) => f.startsWith('_'));
  const tools = files.filter((f) => !f.startsWith('_'));
  const bar = '═'.repeat(70);
  const parts = [];
  for (const f of helpers) parts.push(`  /* ${bar}\n     SHARED: ${f}\n     ${bar} */\n` + read('tools', f));
  for (const f of tools) parts.push(`  /* ${bar}\n     TOOL: ${f.replace(/\.js$/, '')}\n     ${bar} */\n  {\n` + read('tools', f) + '  }\n');
  // Tests can hand in extra tool sources (for example a small stand-in tool). They are wrapped like any other tool
  // and never end up in dist/, because `node build.js` passes no options.
  for (const x of (opts && opts.extra) || []) parts.push(`  /* ${bar}\n     TEST EXTRA: ${x.name}\n     ${bar} */\n  {\n` + String(x.code).replace(/\s+$/, '') + '\n  }\n');
  // Kit's version, from the header, for the one place that needs it in words (CORE 7's "Send to Claude Code").
  const version = (/@version\s+(\S+)/.exec(header) || [])[1] || '';
  return header + "\n(function () {\n  'use strict';\n\n" + core.join('\n').split('@KIT_VERSION@').join(version) + '\n' + parts.join('\n') + '\n' + read('90-boot.js') + '})();\n';
}

if (require.main === module) {
  const out = path.join(__dirname, 'dist', 'kit.user.js');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, build());
  cp.execFileSync(process.execPath, ['--check', out], { stdio: 'inherit' });
  console.log('built ' + out + '  ' + fs.statSync(out).size + ' bytes, ' + fs.readFileSync(out, 'utf8').split('\n').length + ' lines');
}
module.exports = { build };
