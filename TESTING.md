# What this has gone through

**On small websites on one computer only. It has not yet been run on a real site.**

| Command | What it does | Last result, 29 December 2026 |
|---|---|---|
| `pnpm test` | The rules, each against a small website | 69 of 69 ([output](results/tests.txt)) |
| `pnpm faults` | Breaks the code in 207 ways, one at a time, and looks whether the test for that rule notices | 207 of 207 ([output](results/faults.txt)) |

One test alone: `node test/try.mjs places`.

A second reader, a program that hadn't written the code, attacked the first version. It found 27 groups of faults, most of them a "nothing found" that was not true: sitemaps that failed without a word, pages behind a `<base>`, numbers of neighbouring cells read as one. The part that reads and compares was then written anew, and the tests from `tables` to `odd-input` come from that report. It then looked at the new version and found fewer but similar faults, among them names lost in nested JSON and data that led to another host without a word. Those were repaired too: the tests from `json-shapes` to `small-rules`. Three more looks found a dozen more, some of them made by those repairs; since then whatever wasn't opened keeps the end from being clean, and `--skip` is there for what the owner knows. No person outside has looked at it.
