'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { inspect, analyze } = require('../citation-check.js');

const cwd = path.join(__dirname, '..');
const fixture = fs.readFileSync(path.join(cwd, 'examples/three-answers.csv'), 'utf8');
const run = (args, input = '') => spawnSync(process.execPath, ['cli.js', ...args], { cwd, input, encoding: 'utf8' });

test('the illustrative 13-row audit has 8 candidate URLs', () => {
  const summary = analyze(fixture);
  assert.deepEqual(summary, {
    raw: 13, repeated: 2, crossAnswer: 0, distinct: 8, hosts: 6,
    excluded: 3, invalid: 0, reviewRequired: 8, answers: 3
  });
});

test('repeated rows point to the first occurrence in their own answer', () => {
  const { summary, rows } = inspect([
    'HTTPS://EXAMPLE.ORG:443/guide?id=7', 'https://example.org/guide#label', '',
    'https://example.org/guide', 'https://example.org/a/../guide',
    'https://example.org/Guide', 'http://example.org/guide', 'https://example.org/guide/',
    'https://example.org:8443/guide', 'https://www.example.org/guide'
  ].join('\r\n'));
  assert.deepEqual(rows.slice(0, 4), [
    { row: 1, state: 'review', firstRow: 1 }, { row: 2, state: 'repeated', firstRow: 1 },
    { row: 3, state: 'cross-answer', firstRow: 1 }, { row: 4, state: 'repeated', firstRow: 3 }
  ]);
  assert.equal(summary.answers, 2);
  assert.equal(summary.hosts, 2);
  assert.equal(summary.distinct, 6);
  assert.equal(summary.repeated, 2);
  assert.equal(summary.crossAnswer, 1);
});

test('headers, quoted commas, doubles, line breaks, BOM and CRLF', () => {
  const csv = '\uFEFF"url",answer,extra\r\n"https://example.org/x,y","Which ""one""?\r\nA",1\r\n' +
    '"https://example.org/x,y","Which ""one""?\r\nA",2\r\nhttps://example.org/,B,3\r\n';
  assert.equal(analyze(csv).repeated, 1);
  assert.equal(analyze(csv).answers, 2);
  assert.equal(analyze('https://example.org/x,y').distinct, 1);
  assert.equal(analyze('answer,url\nA,https://example.org,extra\n,https://example.org').invalid, 2);
});

test('bad addresses and missing labels stay out of the retained URLs', () => {
  const result = analyze(JSON.stringify([
    { answer: 'A', url: 'javascript:void(0)' },
    { answer: 'A', url: 'https://member:private@example.org/item' },
    { answer: 'A', url: 'https://example.org/no spaces' },
    { answer: 'A', url: 'https:///example.org' },
    { answer: 'A', url: 'example.org' },
    { url: 'https://example.org' }, { answer: [] }, null, 4, {},
    { answer: 0, url: 'https://example.org' }
  ]));
  assert.equal(result.invalid, 10);
  assert.equal(result.distinct, 1);
  assert.equal(result.answers, 2);
});

test('automatic exclusions apply to exact hostnames and can be replaced', () => {
  const source = ['https://myactivity.google.com/a', 'https://MYACTIVITY.google.com/a',
    'https://myactivity.google.com.example.org/a', 'https://shop.example.com/a'].join('\n');
  assert.equal(analyze(source).excluded, 2);
  assert.equal(analyze(source, { excludeHosts: [] }).repeated, 1);
  assert.equal(analyze(source, { excludeHosts: ['SHOP.example.com'] }).excluded, 1);
  for (const value of ['*.example.org','https://example.org','example.org?x','example.org/path','']) {
    assert.throws(() => analyze(source, { excludeHosts: [value] }), /hostname/);
  }
});

test('editorial exclusions in downloaded source reviews retain their status', () => {
  const result = analyze(JSON.stringify({
    source_review: [
      { platform: 'A', entries: [{ resource: 'https://example.org/p', included: true }] },
      { platform: 'B', entries: [
        { resource: 'https://example.org/p', included: true },
        { host: 'example.com', included: false },
        { resource: 'https://example.net', included: false }
      ] }
    ]
  }), { excludeHosts: [] });
  assert.equal(result.distinct, 1);
  assert.equal(result.excluded, 2);
  assert.equal(result.invalid, 0);
  assert.equal(result.crossAnswer, 1);
});

test('accounting balances even with exclusions, bad records and cross-answer repeats', () => {
  const rows = Array.from({ length: 750 }, (_, i) => ({
    answer: i % 7,
    url: i % 11 === 0 ? null : i % 5 === 0 ? 'https://myactivity.google.com/x' : 'https://example.org/' + (i % 13)
  }));
  const t = analyze(JSON.stringify(rows));
  assert.equal(t.raw, rows.length);
  assert.equal(t.distinct, 13);
  assert.equal(t.raw, t.distinct + t.excluded + t.repeated + t.crossAnswer + t.invalid);
  assert.equal(t.distinct, t.reviewRequired);
});

test('empty input, malformed documents and input limits', () => {
  assert.equal(analyze(' \n\n').raw, 0);
  assert.equal(analyze('answer,url\n').raw, 0);
  assert.throws(() => analyze('{'), /Invalid JSON/);
  assert.throws(() => analyze('{}'), /record array/);
  assert.throws(() => analyze('answer,url,url\nA,x,y'), /unique column/);
  assert.throws(() => analyze('answer,url\nA,"missing'), /Unclosed/);
  assert.throws(() => analyze('answer,url\nA,"x"broken'), /Malformed/);
  assert.throws(() => analyze('x'.repeat(1_000_001)), /characters/);
  assert.throws(() => analyze('bad\n'.repeat(25_001)), /records/);
});

test('browser script works without Node APIs, storage or fetch', () => {
  const code = fs.readFileSync(path.join(cwd, 'citation-check.js'), 'utf8');
  const browser = vm.createContext({ URL });
  vm.runInContext(code, browser);
  assert.deepEqual(JSON.parse(JSON.stringify(browser.CitationCheck.inspect(fixture))), inspect(fixture));
});

test('CLI accepts files and stdin, with aggregate and audit views', () => {
  const fromFile = run(['--json', 'examples/three-answers.csv']);
  assert.equal(fromFile.status, 0);
  assert.deepEqual(JSON.parse(fromFile.stdout), analyze(fixture));
  const fromStdin = run(['--rows', '--json', '-'], fixture);
  assert.deepEqual(JSON.parse(fromStdin.stdout), inspect(fixture));
  const custom = run(['--exclude-host', 'docs.example.com', '--exclude-host', 'shop.example.org', '--json'], fixture);
  assert.equal(JSON.parse(custom.stdout).excluded, 3);
  assert.equal(JSON.parse(run(['--all-hosts', '--json'], fixture).stdout).excluded, 0);
  assert.equal(run(['--all-hosts', '--exclude-host', 'example.com']).status, 1);
});

test('output and errors never repeat file paths, answer labels or submitted URL contents', () => {
  const secret = 'private-label-42';
  const csv = 'answer,url\n' + secret + ',https://example.org/' + secret + '?x=' + secret;
  for (const result of [
    run(['--json', '--rows'], csv), run(['--rows'], csv),
    run(['--rows'], '{"label":"' + secret + '",'),
    run(['--rows', 'missing-' + secret + '.csv']), run(['--exclude-host', secret + '/path'], csv)
  ]) assert(![result.stdout, result.stderr].join('').includes(secret));
  assert.equal(run([], '{').status, 1);
  assert.equal(run(['missing-' + secret + '.csv']).status, 1);
});
