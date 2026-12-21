# Notifications

Quarterdeck tells you about things that happen in your repositories: in the app (inbox) and, if you want, by e-mail.

## What you get notified about

| Category | When |
| --- | --- |
| New pull request | Somebody else opens a pull request in a repository you track. Your own pull requests do not notify you. |
| Assigned to you | An issue or pull request gets assigned to your connected GitHub account. If a pull request is both new and assigned to you, you get this one only. |
| Problem with a repository | A tracked repository was deleted on GitHub. |

Notifications come from GitHub **webhooks** (see [GitHub connection](github.md), section 5). Without a webhook nothing is reported; a manual refresh never creates notifications, so the first refresh does not flood you. Each event notifies once, even if GitHub delivers it twice.

## Where they go

*More → Notifications* shows the inbox and a switch per category and channel:

- **In the app:** on by default. A dot on *More* shows unread notifications. Each entry can be opened (the link goes to GitHub) and marked read; *Mark all read* clears the dot.
- **By e-mail:** off by default. Turn it on per category. Needs a working mail driver (below). E-mail goes to the address you signed up with.

A category switched off in both channels creates nothing at all.

## Setting up e-mail

Set these in the instance's configuration (see [Configuration](configuration.md)):

| `MAIL_DRIVER` | Needs | Notes |
| --- | --- | --- |
| `log` (default) | nothing | Nothing is sent. The log only notes that a mail would have gone out, without address or text. The delivery log shows these as *not sent*. |
| `smtp` | `SMTP_URL`, e.g. `smtps://user:pass@smtp.example.org:465` | Any SMTP server. Timeouts are 8 to 10 seconds. |
| `resend` | `MAIL_API_KEY` | [Resend](https://resend.com) |
| `postmark` | `MAIL_API_KEY` (server token) | [Postmark](https://postmarkapp.com) |

Also `MAIL_FROM` (sender, e.g. `Quarterdeck <qd@example.org>`; the domain must be allowed by your provider) and `NOTIFICATION_LANGUAGE` (`de` default, or `en`; the language of notification texts and e-mails of the whole instance).

*Test mail to me* on the notifications page sends a message to your own address and shows the reason if it fails.

## Delivery log

The *Delivery log* on the notifications page lists the last e-mail attempts: *sent*, *failed* (with a short reason such as "the mail server could not be reached") or *not sent* (driver `log`). It does not keep addresses or message text. A failed e-mail is **not retried** yet; the notification stays in the inbox.

Sending happens while GitHub's webhook is being answered, with short timeouts. Background jobs and retries follow in a later version.

## Privacy and security

- E-mail texts contain the title of the pull request or issue and the repository name. If that is too much for your mail provider, keep e-mail off.
- Texts from GitHub are escaped in HTML e-mails; only `http` and `https` links are used.
- `SMTP_URL` and `MAIL_API_KEY` are secrets: they are never shown in the app, in the API or in the log.
