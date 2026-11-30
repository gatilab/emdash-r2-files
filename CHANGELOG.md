# Changelog

## 0.1.1 (2026-11-30)

- Fix: GET and DELETE on `/_emdash/api/media/providers/r2-files/<key>` now work. EmDash passes the item id still URL-encoded, so keys with slashes were rejected (404 on GET, 500 on DELETE).

## 0.1.0 (2026-11-30)

- Media provider: a Files tab in the media picker, uploads through `/_emdash/api/media/providers/r2-files`, rendering with `?w=` resizing for raster images.
- Admin Files page: upload, browse uploads and legacy files, search, type filter, copy URL or Markdown link, delete that refuses linked files without confirmation.
- SVG uploads, sanitized (scripts, handlers, foreignObject, animation, external references, entities).
- Usage index of content links to the bucket, scanned daily and on demand, with a missing-files list.
- Rescue: copy missing referenced files from a legacy origin under their original keys.
- MCP tools `list_files` and `file_usage`.
