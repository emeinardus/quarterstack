# Tasks, notes and search

## Tasks

A task belongs to exactly one project (create a project first). Tasks are private to the person who created them.

| Field | Meaning |
| --- | --- |
| title | 1–200 characters, required |
| description | optional, up to 10,000 characters |
| status | `open` (default), `in_progress`, `done` |
| priority | `low`, `medium` (default), `high` |
| dueDate | optional, a real calendar date `YYYY-MM-DD` (2026-02-30 is rejected) |
| projectId | required; can be changed to another project of yours |

Lists can be filtered by project, status (comma-separated), priority and “due on or before” a date, and are paged with a cursor. Tasks without a due date never match a due-date filter. Deleting a project deletes its tasks.

**Web app, “Tasks”:** open tasks grouped into *Overdue*, *Today*, *Upcoming* and *No date*. The checkbox completes a task; a tap on the title opens all fields for editing. “Show done” lists the last 30 completed tasks. The day is taken from the browser's time zone.

## Notes

Markdown notes, optionally attached to a project.

| Field | Meaning |
| --- | --- |
| title | 1–200 characters, required |
| body | Markdown, up to 200,000 characters |
| projectId | optional; deleting the project keeps the note and detaches it |

**Web app, “Knowledge”:** the note opens in a large editor that shows it as it will look, with a toolbar for headings, bold, italic, strikethrough, code, lists, checklists, quotes, code blocks, links, links to notes, tables and lines. Markdown works while typing too: `# ` makes a heading, `- ` a list, `[[Title]]` a link to a note. A click on a note link opens it, Ctrl or Cmd and a click a web link.

- **Saved by itself** a moment after you stop typing, also when you leave the note. A new title is saved with *Save*, because links in other notes change with it.
- **Stays Markdown.** Notes are stored as Markdown; *Edit as Markdown* shows the text itself. Notes with parts the editor does not know (HTML, link references) open as text, so nothing gets lost.
- **More room:** *Hide list* gives the editor the whole width.
- HTML in a note is shown as plain text and never executed. Pictures are shown from `https` addresses.

## Capture

The “+” button opens a quick form for a thought (goes to the inbox, see [Knowledge](knowledge.md)), a task (title, project, optional due date) or a note. The project list ends with *New project …*: the project is created with the task or note (this needs a connection).

## Search

One search over **projects, tasks, notes, bookmarks and open inbox entries** of the signed-in person (`GET /api/v1/search`, search field at the top of “Knowledge”).

- Every word of the query must appear in the title or text; case does not matter and umlauts work (“büro” finds “Büro”). Words match inside other words.
- Hits with all words in the title come first, then the most recently changed.
- `%` and `_` are ordinary characters. Up to 8 words, 200 characters per query; 20 hits by default, 50 at most.
- Only the first 20,000 characters of a text are searchable.
- The built-in index works the same on SQLite and PostgreSQL and is kept up to date when you create, change or delete something. It sits behind the `SearchIndex` port (`packages/core/src/ports/search.ts`), so a dedicated search engine can replace it without touching the rest.
