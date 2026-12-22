# Projects and areas

## Areas

Areas group projects (and later cloud accounts and review rules), for example one per client, club or side project. **No area is predefined**; a fresh instance has none. Each area has a name and a URL-friendly slug that must be unique per user. There is one standard theme; areas have no colours or logos.

## Projects

| Field | Meaning |
| --- | --- |
| name | 1–120 characters |
| description | optional, up to 2000 characters |
| status | `active`, `planned`, `paused`, `archived` |
| areaId | optional area |
| startDate, targetDate | optional, `YYYY-MM-DD`; target not before start |

Projects belong to the user who created them; others cannot see them. Lists are paged with a cursor (`limit`, `cursor`, `nextCursor`) and can be filtered by `status` (comma-separated) and `area`.

In the web app: **Projects** shows active, planned and paused projects, an area filter, a field to create projects and one to create areas. The menu next to a project moves it to **another area**, or to none. *Archive* (asks first) moves a project out of the lists; *Archived projects* below the list shows them and *Restore* brings one back.
