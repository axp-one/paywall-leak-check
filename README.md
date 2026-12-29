# Paywall leak check

**Before you sell data: does it already stand on another public page of your own site?**

You want to put a price on a table, a list or a text. But a blog post may quote it, a chart may load it as a JSON file, or last year's version may still be online. This command goes through your site as any visitor could, without a login, and looks for your rows.

It only reads, and your data goes nowhere, with one exception: a few names of rows are typed into your site's own search (see below).

## Run it

You need [Node.js](https://nodejs.org) 24 or newer and [pnpm](https://pnpm.io).

```bash
pnpm install --frozen-lockfile
```

```bash
pnpm start
```

That shows a small website on your own computer with a leak in two places:

```text
Looked for 4 rows on 4 pages of 127.0.0.1:49656.

WHOLE ROWS THAT ARE PUBLIC: 1 of 4
  Acme Analytics
    all of 3 values, on http://127.0.0.1:49656/chart.json

PARTS OF ROWS THAT ARE PUBLIC: 1 of 4. A name close to a number of its row, or a long text. Look whether that is your data or chance
  Borealis Cloud
    2 of 3 values, on http://127.0.0.1:49656/blog
      "… our spring report borealis cloud was seen 1377 times this spring, more than any other tool. …"
```

Then your own data, and the page it belongs to:

```bash
node src/cli.mjs tools.csv --page https://example.com/data
```

| Option | What it does |
|---|---|
| `--most 500` | How many addresses to ask at the most. Where one leads on to another, that isn't counted. Without it 200 |
| `--also data.example.com` | Another host of yours to look at. Can be repeated |
| `--skip /logout` | Leave out addresses with this text in them. You say that your data isn't there, so keep the text long: `log` also leaves out `/blog`. The result lists what was left out. Can be repeated |
| `--no-search` | Don't type names of rows into the site's search |
| `--no-heading` | The first line of the CSV file is data, not a heading |
| `--json` | The result for programs |

It reads `.csv`, `.tsv`, `.json`, `.jsonl`, `.md`, `.txt` and `.html`.

**Use it on your own site only.** It asks for many pages, up to six at a time, and it doesn't follow the "Disallow" lines in `robots.txt`: what stands there is public all the same.

It opens addresses, also ones that it finds in scripts. If one says that it changes something, such as `/logout`, `/cart/clear` or what a script deletes or posts to, it isn't opened but named, and then the end is 2. It can miss one, for example if a long text stands before the word "POST" in the script, and a badly built site could react to an address with a harmless name.

## How it ends

| Code | Meaning |
|---|---|
| 0 | Nothing found, and everything it knew of was read, except what you left out with `--skip` |
| 1 | Found: whole rows, or parts of them |
| 2 | Nothing found, but **it could not look everywhere**. It lists what is missing. That is not a yes. **On many sites the first run ends like this:** a statistics service, a `/logout`, a PDF. Look at the list, and leave out with `--skip` what can't hold your data |
| 3 | It could not begin |

- **A whole row** is a name with every other value of its row close by: within about 300 characters. If the only other value is a number of one or two digits, it is called a part.
- **A part** is a name with at least one of its numbers close by, or a long text. It can be chance, so the report shows the place. A number that more than half of the rows have, such as the year, doesn't count.
- **All values on one page, but not side by side:** a chart with its names in one list and its numbers in another, a long card, a number that stands only in the page's code. Or chance. It is said only for rows that say enough: not for "Acme, 40" or "Acme, 1000".
- **401 and 402** mean the page is closed. That is good. It still looks at what the closed page shows.
- **403, 5xx and a page that is silent** count as "not read". A 403 may only be a block against programs. So do a sitemap that can't be read, a file of a kind it can't read, data that the site loads from another host, a list of pages that turns out to be something else, and other hosts that look like yours, such as `blog.example.com` beside `www.example.com`. Name yours with `--also`: then their home page and sitemaps are read too.

## Where it looks

The page itself, your home page, what they link to, sitemaps (also those named in `robots.txt`), feeds, AMP pages, frames, and data files and other addresses that stand in scripts, attributes, JSON and Markdown. Links come before addresses from scripts. Patterns such as `/users/:id` aren't addresses, so they are passed over. In each page it reads the text and also what a visitor doesn't see: scripts, attributes, comments, templates.

It compares words and numbers, not letters: 1,234.50 is 1234.5, Café is Cafe, 2026-02-01 is 1 February 2026. 1.250 may be 1250 or 1.25, so it looks for both. Addresses with a row's name in them come first.

**It also types up to ten names of rows into your site's own search, if the page has one. They then stand in your site's logs, and in those of a search service behind it.** `--no-search` turns that off. Never typed: anything from a text, Markdown or HTML file, names with a digit or an @, and names of more than five words or 40 letters. What stands in the first column with words is taken as the name. If that is what you sell, use `--no-search`.

## What it can't see

- **It doesn't run a page's scripts.** What a script fetches from an address it puts together itself is not found. A page that is almost empty before its scripts run is listed as "not read". A page that shows some text and loads the rest later is not noticed.
- **PDF, Excel, Word, ZIP and pictures.** The files are listed, except pictures, sound, films, fonts and styles, which are left out without a word.
- **Pages nobody links to** and that are in no sitemap.
- **Other sites:** copies elsewhere, search engines' caches, archives.
- **Your data in other words.** "About 1,400" is not 1377. A rounded or converted number, "1.4 million", "1.5k" and "1.2e-3" aren't found, nor is Müller as Mueller, a day written as 20260201, or a month as "January 2026". "Acme: 412,377" in a text is read as one number.
- **The answer of your own search** repeats the name we typed and counts its results. So a row with one small number, such as "Acme, 40", isn't believed there.
- **A name of one letter,** such as C++.
- **A row spread over several pages,** and a chart or a table turned sideways whose numbers have only one or two digits.
- **Rows with little in them,** such as "Acme, 7". They are listed, for you to look at.
- **A row of words only** is found only when all of its values stand close together, or anywhere on one page if there are at least three of them or two long ones.
- **Hosts of yours with another name,** such as a different domain: it doesn't know that they are yours.
- **JSON doesn't say what is a name.** In `{"Date": "2026-02-01"}`, "Date" could be a field or the name of something. The tool then looks for both, and what it finds that way is only ever called a part.
- **Ratings in JSON.** `"Rating": 7` could be a field or somebody called Rating with a 7. It is listed as a row with too little in it, so the end is 2. If it is only a field, there is nothing to look for.
- **It can take others for yours.** "Acme" is also found in "Acme Analytics", and a page with hundreds of cities and prices will share some with your list. Those are called parts, for you to look at.
- A site can answer this program differently from a person, by its name, its address or the country.

So "nothing found" means: not found on the pages it read. It is no promise.

## Similar tools

General crawlers such as [SiteOne Crawler](https://github.com/janreges/siteone-crawler) look at a site's health, and secret scanners look for keys and passwords. We didn't find one that takes your own rows and looks for them on the rest of your site. We made two searches in December 2026, so there may be one.

## More

[TESTING.md](TESTING.md) says what was tried. [SECURITY.md](SECURITY.md) says how to report a fault. Copyright 2026 Akshat Gada. Licence: [Apache 2.0](LICENSE). One package is used: [parse5](https://github.com/inikulin/parse5), which reads HTML as browsers do.
