# Genie

Genie shows you how a website groups its visitors, keeps them coming back, and decides what to put first. You give it an address. It opens the page as different kinds of people, compares what each one gets, and works out the scoring behind the lists.

It runs on Vercel, in a [Coder](https://coder.com) workspace, or anywhere with Node 22.

## What you get

Each report has three parts:

- **Who gets what:** visitor groups, A/B tests, and prices or orders that change by visitor
- **What brings people back:** streaks, countdowns, endless feeds, pop-ups, low stock warnings and more
- **How things are scored:** the fields that decide a list's order, with estimated weights

Every finding says how sure Genie is:

| Label | Meaning |
| --- | --- |
| Tested | Genie ran a check and the result held up |
| Seen | It was in what the site sent |
| Hint | A tool or code that usually does this is present. Its use here is not confirmed |
| Not explained | Genie tried and could not work it out |

**Genie cannot read a site's server code.** Its scoring formulas are stand-ins that put items in nearly the same order as the real one.

## Put it on Vercel

1. In Vercel, choose **Add New > Project** and import this repository.
2. Leave the build settings alone. Add one environment variable, `GENIE_ACCESS_CODE`. Make it long, because anyone with the link can try to guess it.
3. Deploy.

Anyone can open the page and the example report. Only people with the access code can scan. There is no database: each report is saved in the browser that ran it.

A scan on Vercel stops starting new visits after 200 seconds, so slow sites may get fewer than 16. The report says so when that happens. Some sites also block traffic from cloud servers like Vercel's. For those, upload a HAR file.

## Run it yourself

In a Coder workspace or on your own machine:

```sh
git clone https://github.com/PharaohRon/genie.git
cd genie
npm install
npm run setup   # installs Chromium, may ask for sudo
npm start
```

Then open port 4600. In Coder, use the workspace's port forwarding.

To give people a workspace with Genie ready to click, use the [Coder template](coder/README.md).

## Try it on a site with known answers

Lantern Lane is a pretend shop with its rules written down in [demo/server.js](demo/server.js). Scan it and check Genie's answers.

```sh
npm run demo
# in a second terminal
node bin/genie.js scan http://localhost:4700 --allow-private
```

## Use it from the terminal

```sh
node bin/genie.js scan news.ycombinator.com
node bin/genie.js scan example.com/shoes --quick
node bin/genie.js scan example.com --out report.md
```

## Pages behind a login

Genie never asks for a password. Record the page in your own browser instead:

1. Open the page and sign in.
2. Open developer tools, choose Network, and reload the page. Scroll through the list you care about.
3. Save the traffic as a HAR file.
4. Upload it on the Genie page, or run `node bin/genie.js read page.har`.

A HAR file can hold your login cookies, so do not share it. The Genie page removes cookies and headers on your computer before it sends the recording. Genie then hides passwords, tokens and emails in the report, and does not keep the recording.

## Rules it follows

- It obeys robots.txt, including the wait a site asks for between visits, and stops when a site blocks it. It does not try to get around blocks.
- It only looks. It does not sign up, click ads, submit forms or buy.
- It does not open private or internal addresses, even through a redirect, unless you pass `--allow-private`.
- It makes at most 19 page loads per scan.

Some sites forbid automated visits in their terms. Check before you scan one.

## Learn more

- [How Genie works](docs/how-it-works.md)
- [Coder template](coder/README.md)

The web page saves reports in your browser. On the command line, use `--out` to save one to a file.

## Tests

```sh
npm test              # logic, no browser
npm run test:browser  # scans Lantern Lane and checks the answers
```

MIT License
