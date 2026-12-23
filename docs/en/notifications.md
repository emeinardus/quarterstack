# Notifications

Quarterstack tells you about things that happen in your repositories: in the app (inbox) and, if you want, by e-mail.

## What you get notified about

| Category | When |
| --- | --- |
| New pull request | Somebody else opens a pull request in a repository you track. Your own pull requests do not notify you. |
| Assigned to you | An issue or pull request gets assigned to your connected GitHub account. If a pull request is both new and assigned to you, you get this one only. |
| Problem with a repository | A tracked repository was deleted on GitHub. |
| Daily digest | Your own summary at the time you set, see [Daily digest](#daily-digest). |

Notifications about repositories come from GitHub **webhooks** (see [GitHub connection](github.md), section 5). Without a webhook nothing is reported; a manual refresh never creates notifications, so the first refresh does not flood you. Each event notifies once, even if GitHub delivers it twice.

## Where they go

*More → Notifications* shows the inbox and a switch per category and channel:

- **In the app:** on by default. A dot on *More* shows unread notifications. Each entry can be opened (the link goes to GitHub) and marked read; *Mark all read* clears the dot.
- **By e-mail:** off by default. Turn it on per category. Needs a working mail driver (below). E-mail goes to the address you signed up with.
- **As push:** off by default; only shown when the instance has push switched on. Reaches your browsers and phones when the app is closed. See [Push notifications](push.md).

A category switched off in all channels creates nothing at all.

## Setting up e-mail

Set these in the instance's configuration (see [Configuration](configuration.md)):

| `MAIL_DRIVER` | Needs | Notes |
| --- | --- | --- |
| `log` (default) | nothing | Nothing is sent. The log only notes that a mail would have gone out, without address or text. The delivery log shows these as *not sent*. |
| `smtp` | `SMTP_URL`, e.g. `smtps://user:pass@smtp.example.org:465` | Any SMTP server. Timeouts are 8 to 10 seconds. |
| `resend` | `MAIL_API_KEY` | [Resend](https://resend.com) |
| `postmark` | `MAIL_API_KEY` (server token) | [Postmark](https://postmarkapp.com) |

Also `MAIL_FROM` (sender, e.g. `Quarterstack <qs@example.org>`; the domain must be allowed by your provider) and `NOTIFICATION_LANGUAGE` (`en` default, or `de`; the language of notifications and e-mails for people who have not chosen one in their account).

*Test mail to me* on the notifications page sends a message to your own address and shows the reason if it fails.

## Daily digest

Once a day Quarterstack can send you a summary: overdue tasks, tasks due today, issues and pull requests assigned to you, open pull requests of others, and how many pull requests were merged yesterday. Everything comes from what Quarterstack already stores; nothing is fetched from GitHub when the digest is built. Sections without entries are left out, and if there is nothing to report at all, nothing is sent.

Set it up under *More → Notifications → Daily digest*:

| Setting | Meaning |
| --- | --- |
| Send daily digest | Off until you switch it on. |
| Time | Local time of day, for example 07:30. |
| Time zone | An IANA name such as `Europe/Berlin`. The button next to it takes the time zone of your device. Daylight saving time is handled. |
| Weekdays | Monday to Sunday; at least one. |
| Preview | Shows what the digest would say right now. Nothing is sent. |

Where it goes (inbox, e-mail, both) is decided like for every other notification, with the *Daily digest* row under *Where to?*. The inbox is on, e-mail is off until you turn it on.

**Exactly once per day.** A person gets at most one digest per local day, even if several servers or a cron and the server check at the same time. The digest is sent at the set time or in the minutes after it. If the server was unreachable, it is made up for up to three hours after the set time; after that the day is skipped, because a morning summary in the evening helps nobody. If building the digest fails, the next minute tries again inside that window.

### What triggers it

Somebody has to ask every minute whether a digest is due:

| Setup | What to do |
| --- | --- |
| Server, Docker, VPS (default) | `SCHEDULER=internal`: the server checks every minute itself. Nothing else to do. |
| Serverless platform, several servers | Set `SCHEDULER=off` and a `CRON_SECRET` (at least 24 characters). Let a cron service call `POST` or `GET /api/v1/internal/digest/run` every minute with the header `Authorization: Bearer <CRON_SECRET>`. The answer is `{checked, due, notified, empty, failed}`. |

Without `CRON_SECRET` the endpoint answers `404`; with a wrong one `401`. The secret is compared in constant time and never appears in the app or in the log. On Vercel, a cron job with the path `/api/v1/internal/digest/run` sends the secret by itself when `CRON_SECRET` is set as an environment variable; note that Vercel's free plan only allows one run per day, so a digest at a free minute needs a plan with minute crons or another cron service.

The notifications page warns when nothing triggers the digest on your server.

### Privacy

The digest contains task titles and the titles and repository names of pull requests and issues. If you send it by e-mail, that text goes through your mail provider (see [Notifications](notifications.md)). Keep e-mail off for the digest if that is too much.

## Delivery log

The *Delivery log* on the notifications page lists the last e-mail attempts: *sent*, *failed* (with a short reason such as "the mail server could not be reached") or *not sent* (driver `log`). It does not keep addresses or message text. A failed e-mail is **not retried** yet; the notification stays in the inbox.

Sending happens while GitHub's webhook is being answered, with short timeouts. Background jobs and retries follow in a later version.

## Privacy and security

- E-mail texts contain the title of the pull request or issue and the repository name. If that is too much for your mail provider, keep e-mail off.
- Texts from GitHub are escaped in HTML e-mails; only `http` and `https` links are used.
- `SMTP_URL` and `MAIL_API_KEY` are secrets: they are never shown in the app, in the API or in the log.
