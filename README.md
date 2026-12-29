# Genie

Genie shows you what websites and Android apps do with your data: who tracks you, what leaves your device, and how you are grouped. It has two tools:

- **Live sandbox:** use a website or an Android app inside Genie. A panel next to it shows the data as it leaves. Download a PDF report at any point.
- **Compare visitors:** Genie opens a web page as five kinds of people, compares what each one gets, and works out the scoring behind the lists.

It runs in a [Coder](https://coder.com) workspace or anywhere with Node 22. Vercel can run Compare visitors only, because the sandbox needs a machine that stays on.

## The live sandbox

The panel shows:

- **How you are grouped:** A/B tests, feature flags, customer levels and audiences the servers send
- **Happening now:** each request as it leaves, and what it says about you
- **Who is watching:** the tracking and ad services Genie recognizes, and what they do
- **What leaves your device:** IDs, device details, location fields and what you looked at
- **Scores and what brings you back:** score fields, streaks, countdowns and similar

Websites work anywhere Genie runs, except on Vercel.

### Android apps

Genie starts a new Android 13 phone for each session and deletes it afterwards. You can get an app into it in three ways:

- Search F-Droid, a catalogue of open source apps
- Paste a direct link to an app file
- Upload an .apk, .xapk, .apks or .apkm file

It cannot download from Google Play or run iPhone apps. Apps that need Google Play services may not work, because the phone does not have them.

Some apps only accept their own certificate. Genie does not break that. It names the server, says it could not read the traffic, and lets the app carry on.

Phones need a Linux machine with:

- Docker
- Kernel support for `binder` (`grep binder /proc/filesystems` prints a line)
- A DMA-BUF heap for video (`grep dma_heap /proc/devices` prints a line)
- About 8 GB of memory. An ARM machine runs the most apps

Then start Genie with Docker Compose:

```sh
git clone https://github.com/PharaohRon/genie.git
cd genie
DOCKER_GID=$(stat -c %g /var/run/docker.sock) docker compose up -d --build
```

Open port 4600 on that machine. The first app takes a minute or two longer, while Genie downloads Android.

**Use a machine that holds nothing else.** Genie starts phones through Docker, which gives it full control of the machine it runs on.

Most Coder workspaces are containers without `binder`. A virtual machine template works. On the `aws-nixos` template, [one script](coder/nixos/README.md) does the whole setup.

## Compare visitors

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

Vercel runs Compare visitors only. Anyone can open the page and the example report. Only people with the access code can scan. There is no database: each report is saved in the browser that ran it.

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

Then open port 4600. In Coder, use the workspace's port forwarding. This runs Compare visitors and the sandbox for websites. For apps, see [Android apps](#android-apps).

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

In the live sandbox you are the one browsing, so what you click is up to you. Treat it like a borrowed phone: use a test account, not your real one. Genie keeps the last eight sessions in memory until it restarts, and hides passwords and logins it recognizes.

When it compares visitors:

- It obeys robots.txt, including the wait a site asks for between visits, and stops when a site blocks it. It does not try to get around blocks.
- It only looks. It does not sign up, click ads, submit forms or buy.
- It makes at most 19 page loads per scan.

Neither tool opens private or internal addresses, even through a redirect, unless you pass `--allow-private`.

Some sites forbid automated visits in their terms. Check before you scan one.

## Learn more

- [How Genie works](docs/how-it-works.md)
- [Coder template](coder/README.md)

The web page saves reports in your browser. On the command line, use `--out` to save one to a file.

## Tests

```sh
npm test              # logic, no browser
npm run test:browser  # scans and browses Lantern Lane and checks the answers
```

MIT License

