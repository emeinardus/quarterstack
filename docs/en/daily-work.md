# Daily work: snippets, focus, standup, offline, graph

## Snippets

Commands and texts you need again and again, under *Snippets*, optionally tied to a project. ⌘K / Ctrl+K finds them by title; Enter copies.

## Focus block

On the start page: 30, 60 or 120 minutes (the API accepts 5 to 480). During the block no push is sent and notification e-mails wait; the inbox still fills. When you end it, the waiting e-mails go out at once. When it simply runs out, they go out with the next scheduler run (every minute with the internal scheduler, otherwise with your cron call). With no scheduler at all they go out when you next open the app.

## Standup

*Standup* shows what you did, one card per day: your commits, finished tasks, tasks in progress, pull requests, reviews posted and notes changed. Choose two days, three, a week or a month, go further back with *Show older days*, and copy a day or everything as text. A day with nothing says *No entry*.

- **Days are saved.** Tasks and notes only know when they were last changed, so every day is stored and stays as it was, also when you go on with the task later. The scheduler saves the day before; without a scheduler this happens when you open the page. Today is looked up again after five minutes or with *Refresh*.
- **Commits** are yours on the default branches of your chosen repositories, read from GitHub. Commits pushed or merged later are added to the day they were written, for a week afterwards.
- **A day** runs from midnight to midnight in your [time zone](account.md).

API: `GET /api/v1/reports/standup/days?days=3` (1 to 31; `before=2026-01-31` for older ones, `refresh=true` for a fresh look at today). `GET /api/v1/reports/standup?since=24h` (1h to 168h) still gives one summary without commits.

## Offline

After you opened the app once with a network, it also starts without one and shows projects, tasks, notes, inbox and bookmarks as they were last loaded on this device. Captures made offline are kept on the device and sent when the network is back. Something that can no longer be created as it was (its project was deleted, say) lands in the inbox instead, in several entries if it is long; it never holds up the others. If the connection breaks exactly while a capture is being sent, it can arrive twice. The stored data belongs to one person: it is removed when they sign out, when their session has ended and when somebody else signs in. Signing out without a network removes it at once and ends the session on the server at the next start with a network. Unsent captures stay on the device, unencrypted, until their owner signs in again. Settings, tokens and credentials are never stored. Needs HTTPS (or localhost); on a plain http address everything else works, just not offline.

## Graph

An open note shows a small drawing of what it links to and what links to it. Empty circles are notes that do not exist yet.
