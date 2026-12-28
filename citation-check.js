// Shared by the browser calculator and the Node CLI. No network or persistent state.
(function (root) {
  'use strict';

  const MAX_CHARS = 1_000_000;
  const MAX_ROWS = 25_000;
  const DEFAULT_HOSTS = ['myactivity.google.com'];

  function parseAddress(value) {
    if (typeof value !== 'string') return null;
    const text = value.trim();
    // Reject malformed raw addresses before URL parsing can repair them.
    if (!/^https?:\/\/[^/?#]/i.test(text) || /[\s\\\u0000-\u001f\u007f]/.test(text)) return null;
    try {
      const url = new URL(text);
      if (url.username || url.password || !url.hostname) return null;
      return url;
    } catch {
      return null;
    }
  }

  function hostSet(values) {
    if (!Array.isArray(values)) throw new Error('Expected an array of hostnames.');
    const hosts = new Set();
    for (const value of values) {
      const raw = typeof value === 'string' ? value.trim() : '';
      const address = parseAddress('https://' + raw);
      if (!address || /[/:@?#*]/.test(raw)) {
        throw new Error('Use an exact hostname without a scheme, wildcard, port or path.');
      }
      hosts.add(address.hostname);
    }
    return hosts;
  }

  // CSV records can span physical lines. Double quotes escape another quote.
  function* csvRecords(text) {
    let record = [], field = '', quoted = false, closed = false;
    for (let i = 0; i <= text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === undefined) throw new Error('Unclosed CSV quote.');
        if (c !== '"') field += c;
        else if (text[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; closed = true; }
      } else if (c === ',' || c === '\n' || c === undefined) {
        record.push(field.trim());
        field = '';
        closed = false;
        if (c !== ',') {
          if (record.length !== 1 || record[0] !== '') yield record;
          record = [];
        }
      } else if (c === '"' && field === '' && !closed) {
        quoted = true;
      } else if (c === '"' || closed) {
        throw new Error('Malformed quoted CSV field.');
      } else {
        field += c;
      }
    }
  }

  function* jsonRecords(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('Invalid JSON. Use an array of answer and url records.');
    }
    if (Array.isArray(data)) {
      for (const row of data) yield { answer: row?.answer, url: row?.url };
      return;
    }
    // BestSEOMCP review downloads retain the editor’s exclusions. An excluded
    // row may contain only a hostname, so no source path is reconstructed.
    if (!Array.isArray(data?.source_review)) {
      throw new Error('Expected a JSON record array or a source_review summary.');
    }
    for (const group of data.source_review) {
      if (!Array.isArray(group?.entries)) throw new Error('Missing source_review entries.');
      for (const item of group.entries) {
        yield {
          answer: group.platform,
          url: item?.resource,
          editorialExclusion: item?.included === false
        };
      }
    }
  }

  function* records(text) {
    if (text.startsWith('[') || text.startsWith('{')) {
      yield* jsonRecords(text);
      return;
    }
    const first = text.split('\n', 1)[0];
    if (first.includes(',') && !/^https?:\/\//i.test(first)) {
      const csv = csvRecords(text);
      const labels = csv.next().value.map(s => s.toLowerCase());
      const answer = labels.indexOf('answer'), url = labels.indexOf('url');
      if (answer < 0 || url < 0 || new Set(labels).size !== labels.length) {
        throw new Error('CSV needs unique column names including answer and url.');
      }
      for (const row of csv) {
        yield row.length === labels.length ? { answer: row[answer], url: row[url] } : {};
      }
      return;
    }
    let group = 1;
    for (const line of text.split('\n')) {
      if (line.trim() === '') group++;
      else yield { answer: group, url: line };
    }
  }

  function inspect(text, options = {}) {
    if (typeof text !== 'string') throw new Error('Expected text.');
    if (text.length > MAX_CHARS) throw new Error('Use at most 1,000,000 characters.');
    const excludedHosts = hostSet(options.excludeHosts === undefined ? DEFAULT_HOSTS : options.excludeHosts);
    const groups = new Map(), all = new Map(), hosts = new Set(), rows = [];
    const counts = { repeated: 0, crossAnswer: 0, excluded: 0, invalid: 0 };
    function record(state, firstRow = null) {
      rows.push({ row: rows.length + 1, state, firstRow });
      if (state === 'repeated') counts.repeated++;
      if (state === 'cross-answer') counts.crossAnswer++;
      if (state === 'excluded') counts.excluded++;
      if (state === 'invalid') counts.invalid++;
    }
    for (const item of records(text.replace(/\r\n?/g, '\n').trim())) {
      if (rows.length === MAX_ROWS) throw new Error('Use at most 25,000 records.');
      const answer = typeof item.answer === 'string' || Number.isFinite(item.answer)
        ? String(item.answer).trim() : '';
      if (!answer) { record('invalid'); continue; }
      if (!groups.has(answer)) groups.set(answer, new Map());
      if (item.editorialExclusion) { record('excluded'); continue; }
      const url = parseAddress(item.url);
      if (!url) { record('invalid'); continue; }
      if (excludedHosts.has(url.hostname)) { record('excluded'); continue; }
      const key = url.origin + url.pathname;
      const group = groups.get(answer);
      if (group.has(key)) { record('repeated', group.get(key)); continue; }
      group.set(key, rows.length + 1);
      if (all.has(key)) { record('cross-answer', all.get(key)); continue; }
      all.set(key, rows.length + 1);
      hosts.add(url.hostname);
      record('review', rows.length + 1);
    }
    const summary = {
      raw: rows.length, ...counts, distinct: all.size, hosts: hosts.size,
      reviewRequired: all.size, answers: groups.size
    };
    return { summary, rows };
  }

  const api = Object.freeze({ analyze: (text, options) => inspect(text, options).summary, inspect });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CitationCheck = api;
})(globalThis);
