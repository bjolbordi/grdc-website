# GRDC website

Bilingual (Georgian, English) company site: public pages in React, an admin panel, a server and an SQLite content store. Draft for review: the facts, roles and image rights shown still await the client's confirmation.

| Folder | What is in it |
|---|---|
| `project/` | The application: `web/` public pages, `admin/` admin panel, `src/` server, database code and starting content, `test/` tests, `docs/` notes (Georgian) |
| `original/` | The hand-built page the design came from |

Branch `gh-pages` holds only a static showcase copy of the public pages, without the admin or any server. Its letter form is switched off.

## Run it

Needs Node 24.

```
cd project
npm ci
npm run preview
```

The preview keeps everything in memory. No database, account or password is part of this repository.

## Intended text differences

A few texts are shorter in `project/` and `original/` than in the files first delivered, and the company history has one entry less. The list is in `project/src/seed/data/edits.json`. The design files are otherwise unchanged.
