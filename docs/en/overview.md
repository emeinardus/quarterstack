# Overview and navigation

## Today

The start page shows, read from your own database only (no call to GitHub or a cloud provider when you open it):

- **Numbers:** tasks due today, overdue tasks, pull requests waiting for your review, open pull requests.
- **Waiting for your review:** open, non-draft pull requests in your tracked repositories where one of your connected GitHub accounts is asked to review. Requests to a team are not counted.
- **Tasks:** overdue and due today, most overdue first; tick one off right there.
- **Activity:** the latest changes to pull requests, issues, tasks and notes, newest first. Filter by source (GitHub, tasks, notes).
- **Cloud quota:** the three values closest to their limit, if you added [cloud accounts](cloud-usage.md).
- **GitHub sync:** when your repositories were last read and whether one failed.

The project filter at the top applies to numbers, lists and activity. "Today" follows the time zone of [your account](account.md).

After updating from an earlier version, review requests appear once the repositories were synced again (or a webhook arrived for the pull request).

API: `GET /api/v1/dashboard?project=<id>&source=github|task|note`.

## Navigation

| Width | Navigation |
| --- | --- |
| under 768 px | Tabs at the bottom: Today, Projects, capture, Knowledge, More |
| 768 to 1023 px | Sidebar folded to icons; `»` opens it (remembered in this browser) |
| from 1024 px | Sidebar |

## Search and commands

Press **⌘K** (Mac) or **Ctrl+K**, or use the search button of the sidebar. Type to jump to a page, to start an action (capture, review, release, connect GitHub) or to find your projects, tasks, notes, bookmarks and skills. Arrow keys select, Enter opens, Escape closes. On phones, search is under **Knowledge**.
