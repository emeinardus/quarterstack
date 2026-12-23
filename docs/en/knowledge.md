# Knowledge: inbox, daily notes, links, tags, bookmarks

This is the "second brain" part of Quarterstack, in the web app under **Knowledge**. Everything here belongs to the signed-in person; other users never see it. Plain notes, tasks and search are described in [Tasks, notes and search](tasks-notes-search.md).

## Inbox

Capture first, sort later. Everything that arrives lands in the inbox: from the **+** button (kind *Gedanke*), from the phone's share sheet (below) or from the API.

| Kind | How it is chosen |
| --- | --- |
| `thought` | default |
| `link` | the text is a single web address |
| `snippet` | you or an API client say so |

An entry holds up to 10,000 characters. Open entries are listed newest first; the tab shows how many are open. Each open entry can become:

- a **note** (title from the first line, body is the text, optionally in a project),
- a **task** in a project you choose,
- a **bookmark** (only if it has a web address),
- or be **archived** or **deleted**.

A sorted entry stays in the list *Bereits sortierte Einträge anzeigen* and says what it became. Open entries are found by the search; sorted ones are not (what they became is).

## Daily notes

*Today* opens the note of today, and creates it on first use. The title is the date (`2026-12-21`), there is one per person and day, and it is a normal note. The day is taken from the browser's time zone. Daily notes are not mixed into the main list; the last seven are shown under *Daily notes*.

## `[[Links]]` and backlinks

Write `[[Title]]` or `[[Title|shown text]]` in a note to point at another note. Titles are compared without regard to upper/lower case and extra spaces.

- In the preview the link opens that note. If there is none yet, it is created with that title.
- Under *Verweise* the note lists its links (not yet created notes are marked); under *Verweise auf diese Notiz* it lists the notes that link to it (backlinks).
- **Renaming** a note rewrites `[[Old title]]` to the new title in your other notes, but only if no other note still has the old title. Code spans and code blocks are never touched.
- Links inside code spans, code blocks and Markdown links are ignored. A note keeps at most 200 distinct links.

**About the graph view:** Quarterstack does not draw a graph. Links and backlinks are shown as lists on each note; that covers following and finding connections, but not a map of all notes.

## Tags

Write `#tag` in a note. A tag starts with a letter or `_`, may contain letters, digits, `_`, `-` and `/`, and is at most 40 characters; it is stored in lower case. It counts only at the start of a word, so `page#anchor`, headings (`# Title`), code and links are not tags. A note keeps at most 50 tags.

The chips above the note list show all tags with counts; a tap filters the list, and a tap on a `#tag` in the preview does the same.

## Bookmarks

Save a web address with *Save*. The server then reads the page's title and description (Open Graph first, then `<title>` and the description meta tag). A title or description you give yourself always wins.

| Rule | Value |
| --- | --- |
| Allowed | `http` and `https`, up to 2,000 characters, no user name or password in the address |
| Same address twice | refused; the part after `#` is ignored |
| Page cannot be read | the bookmark is kept; a short, safe reason is shown (*Seite nicht gelesen: …*) and *Neu lesen* tries again |
| Reading limits | 6 seconds, at most 256 KB, HTML pages only, at most 3 redirects |

### Protection against reading internal addresses (SSRF)

The server fetches addresses a user typed, so it must not be tricked into reading your internal network. By default it refuses:

- addresses on this machine, private networks (`10.x`, `172.16–31.x`, `192.168.x`), link-local (including the cloud metadata address `169.254.169.254`), carrier-grade NAT, multicast and IPv6 equivalents, also hidden in IPv4-mapped IPv6 or written as one number (`2130706433`);
- ports other than 80 and 443;
- redirects to any of these; every redirect is checked again, and the check happens at the moment of connecting, so a name that resolves differently later does not help.

Settings (see [Configuration](configuration.md)):

| Key | Default | Meaning |
| --- | --- | --- |
| `BOOKMARK_FETCH` | `true` | `false`: the server never fetches pages; give titles yourself. |
| `BOOKMARK_ALLOW_PRIVATE_HOSTS` | `false` | `true` allows local addresses and any port. Only for development or a trusted intranet. |

## Share from the phone

When the web app is installed (PWA), Quarterstack shows up in the phone's share sheet. Sharing a page opens *Erfassen* with title, text and address already filled in as a *Gedanke*; one tap saves it to the inbox. Browsers that do not support share targets simply do not list it.

## Search

The search at the top of *Knowledge* now covers projects, tasks, notes, **bookmarks** and **open inbox entries**. With the API, `kind` takes `project`, `task`, `note`, `bookmark`, `inbox`.

## API

See [API](api.md): `/notes` (filters `tag`, `daily`; `/notes/tags`, `/notes/daily/{date}`, `/notes/by-title`, `/notes/{id}/links`), `/inbox`, `/bookmarks`.
