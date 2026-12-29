# Security

**Report a fault:** use "Report a vulnerability" under the "Security" tab of this repository. It isn't public there. Please don't write it into a public issue.

## What we count as a fault

- "Nothing found, and everything it knew of was read" although it knew of a page it had not read.
- A question to a host that is neither the page's own nor named with `--also`.
- More of your data sent anywhere than the names typed into the site's search, or any at all with `--no-search`.
- A page that makes it hang, stop without a word, or steer your terminal.

A leak that it doesn't find is a fault too, unless the README lists it under [What it can't see](README.md#what-it-cant-see). That one can go into a public issue, with an invented example.

The report shows pieces of your data. Think of that before you paste it anywhere.
