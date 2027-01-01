# Moderation reports on your phone (ntfy)

New reports reach the admin's phone as [ntfy](https://docs.ntfy.sh) notifications with
buttons, so a report can be settled without opening Ozone or the web queue.

```
report filed -> _reports (hatk) -> poller (20s) -> ntfy topic -> phone
                                                        |
   button tap (ntfy `http` action, from the phone) -----+--> POST /xrpc/blue.moji.moderation.actOnReport
```

Buttons on an alert: **Dismiss**, **Mark violation** (closes the reports and records the
reported category as an AppView label, as `/admin` "resolve" does) and **Take down…**
(an emoji when the labeler is on, or an account). Take down asks again: a second
notification arrives with one **Confirm takedown** button, valid for 10 minutes. Packs,
posts and other subjects get Dismiss and Mark violation only.

**Every action sends a receipt notification** saying what was done, with an **Undo**
button. An action you didn't take shows up as a receipt you don't recognise.

## Set up on free ntfy.sh (nothing is deployed by the PR)

The free public server has no access control, so **the topic name is the password**.
Anyone who knows it can read alerts and can also publish to it (a fake alert is just
a notification; the buttons only work with tokens this server signed).

1. Generate a long random topic name:

   ```sh
   echo "mojiblue-$(openssl rand -hex 16)"
   ```

   The server refuses topics shorter than 16 characters.

2. In the ntfy Android app, subscribe to `https://ntfy.sh` and that topic. Don't paste the
   topic anywhere public (issues, screenshots, logs).
3. Generate the signing secret: `openssl rand -hex 32`.
4. Railway variables on the moji.blue service:
   - `REPORT_NTFY_TOPIC` the topic
   - `REPORT_ACTION_SECRET` the 64-character secret (never commit or log it)
   - `REPORT_NTFY_TOKEN` recommended: an access token from a free ntfy.sh account
     (see "Limits" below)
   - optional: `REPORT_NTFY_SERVER` (default `https://ntfy.sh`; set for a self-hosted
     server), `REPORT_NOTIFY_MAX_PER_HOUR` (6), `REPORT_NOTIFY_SUBJECT_COOLDOWN`
     (seconds, 21600), `REPORT_ACTION_TTL` (86400), `REPORT_CONFIRM_TTL` (600),
     `REPORT_NOTIFY_INCLUDE_REASON=1` (off), `REPORT_ACTION_BASE_URL` (defaults to
     `https://$RAILWAY_PUBLIC_DOMAIN`)
5. Redeploy. The log says `[report-notify] enabled`. Without a valid topic and secret it
   logs `disabled` and nothing else changes. Emoji takedown needs the labeler
   (`LABELER_DID`, `LABELER_SIGNING_KEY`); until then only account takedown is offered.

When first switched on, reports already open are not announced; you get one line saying
how many.

### If the topic leaks

Change it: generate a new one (step 1), subscribe to it in the app, update
`REPORT_NTFY_TOPIC` on Railway and redeploy, then unsubscribe from the old topic. A
leaked topic does not expose the signing secret. What it reveals is past and future
alerts (subject URIs, report categories), and buttons that were unused and unexpired.
Those tokens die on their own after 24 hours (10 minutes for Confirm), or at once if you
also rotate `REPORT_ACTION_SECRET`, which invalidates every outstanding token.

### Limits

ntfy rate-limits publishers by **IP address** (by default a burst of 60 requests, then
one every 5 to 10 seconds, and ntfy.sh also bans abusive IPs), and Railway can share
outgoing addresses between customers, so someone else's traffic could throttle or block
your alerts. This sends about 6 messages an hour at most, so the limit only matters if
the IP is shared. A free ntfy.sh account plus an access token
(`REPORT_NTFY_TOKEN`) is recommended; I have not confirmed how ntfy.sh counts
authenticated publishers, so check the account's limits on the ntfy.sh site. Failed sends
are retried for as long as it takes and reports stay in the queue, so a blocked IP delays
alerts instead of losing them.

## Undo

Each receipt's **Undo** puts back exactly what that action changed, once, for 24 hours:

| Action                   | Undo does                                                                                                                                                                                |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dismiss / Mark violation | Reopens the reports it closed. Mark violation also adds a negating label (the original label row stays as an audit trail). A label that already existed before the action is left alone. |
| Take down, emoji         | Publishes a negating `bluemoji-takedown` label and reopens the reports.                                                                                                                  |
| Take down, account       | Restores the account's previous status and reopens the reports.                                                                                                                          |

What undo can't fully restore:

- A report someone changed in the web UI after the phone action stays as they left it, and
  the undo receipt says so.
- The cached copy of an emoji's `getItem` at Cloudflare may keep showing the old state for
  up to its Edge TTL (an hour or less), after a takedown and after an undo, as with a
  takedown label applied at `/moderation`. Account takedowns purge it automatically.
- hatk's `/admin` statistics may lag until their cache refreshes.
- A reopened report is not announced again (it was already announced once).

## Safety design

- **Assume the topic leaks.** Button tokens are HMAC-signed, expire, name one action on
  one subject, cover only reports that existed when issued, and are burned on first use.
  The secret never leaves the server.
- **The topic is kept out of logs and errors.** It is sent in the request body, not the
  URL, and failures log a fixed message with no error text.
- **Repeat-safe:** a second press, or a press after the report was settled elsewhere, does
  nothing (`already-handled`).
- **What ntfy sees:** category, counts, subject kind and its AT-URI or DID. Never images.
  Reporter free text is left out unless `REPORT_NOTIFY_INCLUDE_REASON=1`, and then it is
  flattened, defanged (links, control and bidi characters) and cut to 140 characters.
- **Floods:** one notification per subject (cooldown 6h), at most 6 an hour; the rest wait
  in the outbox and one "N more waiting" line goes out at most hourly.
- **Failures:** the report is always in `_reports`; a failed send is retried with backoff
  up to an hour, indefinitely. A failed receipt doesn't undo the action.
