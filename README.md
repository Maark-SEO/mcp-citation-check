# MCP Citation Check

How many pages does an AI answer actually give you to review? Count the links in a saved report, remove repeated URLs and account navigation, and trace every decision back to a record number.

**Runs offline with Node.js 18 or newer.** No dependency installation, sign-in, API key, telemetry or web requests. It reads a local file or standard input. It never opens a cited page.

## Try a 13-entry audit

Open a terminal in this folder.

```sh
node cli.js examples/three-answers.csv
node cli.js --rows examples/three-answers.csv
```

The example is **fictional**. It uses illustrative addresses to show why citation entries and pages worth checking are different counts.

| In the example | Count |
|---|---:|
| Submitted entries | 13 |
| Excluded account links | 3 |
| Repeats within an answer | 2 |
| Extra appearances across answers | 0 |
| Malformed records | 0 |
| Distinct URLs to review | **8** |
| Hostnames represented | 6 |

Look at records 6 and 7. Both refer to the same guide, with a campaign parameter on the second link. The tool counts the first as a candidate and marks the second as a repeat. Records 11–13 point to Google My Activity, so the third answer contributes no retained sources. This alone tells you nothing about whether the engine used relevant evidence.

### Reproduce the public example

1. Open the [Best SEO MCP field test](https://bestseomcp.com/reviews/rankability-mcp/#public-test).
2. Choose **Download the test summary** and put the JSON file in this folder.
3. Run the following command. It only reads the saved summary.

```sh
node cli.js --rows rankability-public-check-2026-12-27.json
```

The saved US check has 13 entries, two repeated URLs and three editorial exclusions. Its eight remaining URLs span **seven** hostnames. The difference from the fictional fixture is intentional. The result describes one prompt and one observation. It does not measure platform quality, search traffic or brand visibility over time.

The summary file contains previously selected source paths and excluded rows. The checker preserves those editorial decisions. To test another policy on the original URLs, provide the complete source list yourself.

## Bring your own data

Choose one format. Give each answer a distinct label, even when the same assistant answers twice. Use one row per citation occurrence, including duplicates.

**Plain text** — one complete HTTP or HTTPS URL per line. A blank line starts another answer.

```text
https://docs.example.org/guide
https://docs.example.org/guide#example

https://docs.example.org/guide
https://example.com/comparison
```

**CSV** — use the column names `answer` and `url` in either order. Other uniquely named columns are ignored. Quote fields containing commas, line breaks or double quotes. Double each quote inside a quoted field.

```csv
answer,url
first,https://example.org/guide
first,https://example.org/guide?campaign=demo
second,https://example.org/guide
```

**JSON** — supply an array of records or a Best SEO MCP download with a `source_review` array. Answer labels can be nonempty strings or finite numbers. Labels are converted to trimmed strings, so `"1"` and `1` name the same group.

```json
[
  {"answer":"A","url":"https://example.org/guide"},
  {"answer":"B","url":"https://example.org/guide"}
]
```

A malformed JSON document or broken CSV quoting stops the run. An individual row with a missing field, wrong CSV column count, empty answer label, unsupported URL scheme, embedded credentials or invalid address counts as invalid. Blank lines in CSV are ignored. Limits per run are 1,000,000 UTF-16 code units and 25,000 records. Use a UTF-8 file.

## Audit the output

```sh
node cli.js --rows --json examples/three-answers.csv
node cli.js --json < examples/three-answers.csv
node cli.js --all-hosts examples/three-answers.csv
node cli.js --exclude-host myactivity.google.com --exclude-host account.example.org examples/three-answers.csv
```

The default automatic exclusion applies only to the hostname `myactivity.google.com`. Each `--exclude-host` supplies an exact hostname for a replacement list. Repeat it to specify several hosts. Use `--all-hosts` to clear the automatic list. Neither option overrides explicit exclusions already present in a downloaded summary.

The audit view numbers parsed records starting at 1, skipping the CSV header. A record can span multiple physical lines. The output omits answer labels, hostnames, URLs, query values and file contents. Keep private exports outside public repositories.

| Record status | Meaning of the first matching record |
|---|---|
| `review` | This record is the first retained occurrence of the URL. Check it by hand. |
| `repeated` | The URL already occurred in this answer. The reference points to the first occurrence in that same answer. |
| `cross-answer` | This answer is using the URL for the first time. Another answer already used it. The reference points to the earliest retained occurrence across answers. |
| `excluded` | The active hostname policy or saved editorial decision excluded this record. |
| `invalid` | The record could not be used. Inspect the input. |

Each row has exactly one status. The accounting rule is `raw = distinct + repeated + crossAnswer + excluded + invalid`. The `answers` count includes every group with a usable label, even groups with no retained sources. An answer with no entries at all is invisible in a citation list.

### What counts as the same URL?

The checker uses the platform URL parser. It compares the normalized origin and path, dropping the query and fragment. Host case, default ports and path dot segments normalize. HTTP versus HTTPS, non-default ports, subdomains, path case and trailing slashes remain distinct. Host counts use the hostname alone. Multiple hosts can belong to the same publisher.

**Important limitation.** Two products distinguished only by `?sku=` or two articles routed through the same path with different IDs will merge. Inspect those rows in the original report. Redirects, canonical tags, content, authorship, publisher independence, brand mentions and editorial relevance require independent checks.

## Embed the same checker

Load `citation-check.js` as a classic browser script, or import the CommonJS module in Node.

```js
const { analyze, inspect } = require('./citation-check.js');
const input = 'https://example.org/one\nhttps://example.org/one#part';
const summary = analyze(input);
const audit = inspect(input, { excludeHosts: [] });
console.log(summary.distinct, summary.reviewRequired, audit.rows[1].state);
```

The browser functions are `window.CitationCheck.analyze(text, options)` and `window.CitationCheck.inspect(text, options)`. The first returns aggregate counts. The second returns `{ summary, rows }`, with `{ row, state, firstRow }` for each entry. `firstRow` is null for excluded or invalid records. The `reviewRequired` count always equals `distinct`. No URL is automatically marked verified.

## Test locally or in CI

```sh
node --test
```

The tests exercise the command line, plain text and structured imports, privacy of errors and output, row reconciliation, and the browser interface. The same command runs in a Node CI step without a dependency installation or secret.

[Try the browser checker](https://bestseomcp.com/tools/ai-citation-checker/) · [MIT license](LICENSE) · Built by the Maark team for [Best SEO MCP](https://bestseomcp.com/).
