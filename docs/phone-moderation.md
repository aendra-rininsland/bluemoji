# Moderation reports on your phone (ntfy)

New reports reach the admin's phone as [ntfy](https://docs.ntfy.sh) notifications with
buttons, so a report can be settled without opening Ozone or the web queue.

```
report filed -> _reports (hatk) -> poller (20s) -> ntfy topic -> phone
                                                        |
   button tap (ntfy `http` action, from the phone) -----+--> POST /xrpc/blue.moji.moderation.actOnReport
```

Buttons: **Dismiss**, **Mark violation** (closes the reports and records the reported
category as an AppView label, as `/admin` "resolve" does), and **Take down…** (emoji
when the labeler is on, or an account). Take down asks again: it sends a second
notification with one **Confirm takedown** button, valid for 10 minutes. Packs, posts
and other subjects get Dismiss and Mark violation only.

## Set up (you do this; nothing is deployed by the PR)

1. Pick a topic name nobody will guess (`openssl rand -hex 12`). Prefer a self-hosted
   ntfy, or an ntfy.sh account with the topic reserved and protected. On the public
   server without protection, anyone who learns the topic can read it.
2. In the ntfy Android app, subscribe to that server and topic. If protected, create
   an access token (`tk_...`) for the AppView to publish with.
3. Railway variables on the moji.blue service:
   - `REPORT_NTFY_TOPIC` the topic
   - `REPORT_ACTION_SECRET` 32+ random characters (`openssl rand -hex 32`); never log or commit it
   - `REPORT_NTFY_SERVER` optional, default `https://ntfy.sh`
   - `REPORT_NTFY_TOKEN` optional access token for a protected topic
   - optional tuning: `REPORT_NOTIFY_MAX_PER_HOUR` (6), `REPORT_NOTIFY_SUBJECT_COOLDOWN`
     (seconds, 21600), `REPORT_ACTION_TTL` (86400), `REPORT_CONFIRM_TTL` (600),
     `REPORT_NOTIFY_INCLUDE_REASON=1` (off), `REPORT_ACTION_BASE_URL` (defaults to
     `https://$RAILWAY_PUBLIC_DOMAIN`)
4. Redeploy. The log says `[report-notify] enabled`. Without the topic and secret it
   logs `disabled` and nothing else changes. Takedown of emoji needs the labeler
   (`LABELER_DID`, `LABELER_SIGNING_KEY`); until then only account takedown is offered.

When first switched on, reports already open are not announced; you get one line saying
how many.

## Safety design

- **Assume the topic leaks.** Button tokens are HMAC-signed, expire (24h; 10 min for
  the takedown confirmation), name one action on one subject, cover only reports that
  existed when issued, and are burned on first use. A leaked token lets someone settle
  those reports once, and nothing more. The secret never leaves the server.
- **Takedown needs a second press** from a fresh, short-lived token.
- **Repeat-safe:** a second press, or a press after the web UI settled the report, does
  nothing (`already-handled`).
- **What ntfy sees:** category, counts, subject kind and its AT-URI/DID. Never images.
  Reporter free text is left out unless `REPORT_NOTIFY_INCLUDE_REASON=1`, and then is
  flattened, defanged (links, control and bidi characters) and cut to 140 characters.
- **Floods:** one notification per subject (cooldown 6h), at most 6 an hour; the rest
  wait in the outbox and one "N more waiting" line goes out at most hourly.
- **Failures:** the report is always in `_reports`; a failed send is retried with
  backoff up to an hour, forever.
- The admin stats cache in hatk's `/admin` may lag until it refreshes after a phone action.
