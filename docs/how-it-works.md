# How Genie works

A website's server is a closed box. Genie watches what goes in and what comes out, then tests ideas about what is inside.

## The live sandbox

Genie runs a browser or an Android phone on its own machine and sends you the picture. Your clicks and typing go back to it. Because the traffic passes through Genie, it can show each request next to the screen.

**Websites** open in Chromium, which hands Genie every request and response after it is decrypted.

**Apps** open on an Android 13 phone in a container ([redroid](https://github.com/remote-android/redroid-doc)). The screen comes through [scrcpy](https://github.com/Genymobile/scrcpy) as video. A second container runs [mitmproxy](https://mitmproxy.org) next to the phone. The phone trusts its certificate, so Genie can read the traffic of the app under test. The phone cannot reach private networks.

The panel sorts what it reads into groups by name. A field called `customer_segment` or `variant` is a label. Known tracking services are found by their address, and flag services such as Firebase Remote Config and LaunchDarkly are read in their own formats. A server can group you without telling your device, and Genie cannot see that.

"Could not read" means the app refused Genie's certificate. Genie then passes that server's traffic through unread.

The rest of this page is about Compare visitors.

## Who gets what

Genie visits the page 16 times, as five kinds of visitor:

| Visitor | What is different | Visits |
| --- | --- | --- |
| New visitor | Nothing. This is the baseline. | 4 |
| Returning visitor | Has been there once before | 3 |
| Phone visitor | Uses an Android phone | 3 |
| Visitor from an ad | Arrives from a tagged Google ad link | 3 |
| UK visitor | British browser language and clock | 3 |

The visits are mixed together, so a change on the site during the scan does not look like a group.

A difference only counts if all four new visitors got one value and all three test visitors got another. If the value were a coin flip per visit, that would happen 1 time in 64. Genie checks hundreds of values on a big page, so some lucky ones will get through. Trust a cluster of related differences over a single odd one.

When identical new visitors get different values, and the name looks like a test, Genie reports a random split. That is what an A/B test looks like from outside.

## What brings people back

Some habits can be watched. Genie reads clocks twice to see if they count down, scrolls to see if the page keeps growing, and notes videos that play by themselves, pop-ups and requests to send notifications.

Others are found by the words on the page and the names of fields in its data, such as streaks, points, low stock and "because you watched".

## How things are scored

Genie looks for lists of 10 or more items, in the data and on the page. It reads the numbers attached to each item, such as price, rating, votes and age. Then it asks:

1. **Did the server send its own score?** If so, Genie tries to rebuild it from the other fields.
2. **Is the list sorted by one field?**
3. **Does a popularity-and-age formula fit?** Many hot lists use `(votes - 1) / (age + 2)^gravity`. Genie finds the gravity. An order only shows the balance between votes and age. A site that softens votes, such as `votes^0.8 / age^1.8`, looks the same as gravity 2.25.
4. **Does a weighted mix fit?** Genie fits weights with ridge regression on the item positions.

Two checks guard against made-up answers:

- The weighted mix is scored on items it was not fitted on.
- The whole search is repeated on 200 shuffled copies of the list. If shuffled lists do as well more than 2% of the time, Genie says the order is not explained.

"Pairs in order" is the share of item pairs a formula puts the right way round. 50% is a coin flip and 100% is a perfect match.

Genie also reads the site's own JavaScript for scoring math, without running it.

## What a result means

A fitted formula is a stand-in. If popular items also tend to have more reviews, Genie may give weight to reviews when the server uses sales. To check one, scan the same page on different days and see whether the weights hold.

These stay out of reach:

- Server code, databases and model files
- Rules that depend on past purchases, income area or real location
- Data the ranking uses but the page never receives

