#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const { inspect } = require('./citation-check.js');

const help = `MCP Citation Check
Usage  node cli.js [options] [file | -]
Read UTF-8 text, CSV, JSON or an exported BestSEOMCP source review.
Leave off the file to read piped input.

  --json                Write JSON counts
  --rows                Include record numbers and their classification
  --exclude-host HOST   Replace default exclusions, repeat to pass more hosts
  --all-hosts           Disable automatic host exclusions
  --help                Print this guide

Default exclusion  myactivity.google.com
Only local counting. Each distinct URL needs human review.`;

function usageError() {
  throw new Error('Check command options with node cli.js --help.');
}

function parse(args) {
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--json') opts.json = true;
    else if (arg === '--rows') opts.rows = true;
    else if (arg === '--all-hosts') {
      if (opts.excludeHosts) usageError();
      opts.excludeHosts = [];
    } else if (arg === '--exclude-host') {
      if (opts.excludeHosts?.length === 0 || !args[i + 1] || args[i + 1].startsWith('-')) usageError();
      (opts.excludeHosts ??= []).push(args[++i]);
    } else {
      if (opts.file || (arg !== '-' && arg.startsWith('-'))) usageError();
      opts.file = arg;
    }
  }
  return opts;
}

async function read(file) {
  let text = '';
  try {
    const input = !file || file === '-' ? process.stdin : fs.createReadStream(file);
    input.setEncoding('utf8');
    for await (const chunk of input) {
      text += chunk;
      if (text.length > 1_000_000) break;
    }
  } catch {
    // Filesystem errors can embed private file names.
    throw new Error('Cannot read input. Check the local file or pipe.');
  }
  return text;
}

function format({ summary, rows }, includeRows) {
  const labels = [
    ['answers', 'Answer groups'], ['raw', 'Citation entries'],
    ['invalid', 'Invalid records'], ['excluded', 'Excluded entries'],
    ['repeated', 'Repeats within answers'], ['crossAnswer', 'Extra appearances across answers'],
    ['distinct', 'Distinct URLs to review'], ['hosts', 'Distinct hostnames']
  ];
  const lines = labels.map(([key, label]) => label.padEnd(36) + summary[key]);
  lines.push('', 'Open the original sources to confirm relevance. No pages were fetched.');
  if (includeRows) {
    lines.push('', 'Record\tStatus\tFirst matching record');
    for (const row of rows) lines.push([row.row, row.state, row.firstRow ?? '-'].join('\t'));
  }
  return lines.join('\n');
}

async function main(args) {
  if (args.includes('--help') || (!args.length && process.stdin.isTTY)) {
    console.log(help);
    return;
  }
  const opts = parse(args);
  const input = await read(opts.file);
  const result = inspect(input, { excludeHosts: opts.excludeHosts });
  console.log(opts.json
    ? JSON.stringify(opts.rows ? result : result.summary, null, 2)
    : format(result, opts.rows));
}

main(process.argv.slice(2)).catch(error => {
  console.error('MCP Citation Check — ' + error.message);
  process.exitCode = 1;
});
