# R2 Files for EmDash

EmDash's media library takes images, video, audio and PDF. It refuses ZIP, DOCX, XLSX, PPTX and CSV, and it leaves out SVG because nothing checks an SVG for scripts at upload. Lead magnets, templates, worksheets and vector graphics are exactly those files.

R2 Files stores them in your own Cloudflare R2 bucket, serves them from the bucket's public origin, and puts them in the editor's media picker.

- **Files tab in the media picker.** Pick a file from R2 for an image field or an image block, next to the Library tab. Raster images render with `?w=` resizing when your origin supports it.
- **Files page in the admin.** Drop files to upload, browse new uploads or legacy files, search, filter by type, copy the public URL or a Markdown link.
- **SVG, sanitized.** Scripts, event handlers, `foreignObject`, animation that rewrites links, external references, entities and `javascript:` URLs are removed before the file is stored. You can turn SVG off.
- **Where-used index.** A scan walks every collection for links to the bucket and records which entries use which file. Delete refuses a linked file unless you confirm. The scan runs daily and on demand.
- **Missing files and rescue.** The scan lists linked files that aren't in the bucket. Set a legacy origin, such as the old WordPress host during a migration, and Rescue copies them in under their original keys.
- **Never overwrites.** A second `rate-card.docx` in the same month becomes `rate-card-2.docx`.
- **MCP tools.** `list_files` and `file_usage`, so agents can find files and check usage.

## Install

```js
// astro.config.mjs
import { r2Files, r2FilesProvider } from "@gatilab/emdash-r2-files";

const files = {
  binding: "FILES",
  publicBase: "https://files.example.com", // the bucket's public origin
  prefix: "files/", // where new uploads go: files/YYYY/MM/name.ext
  legacyPrefixes: ["wp-content/uploads/"], // optional: older keys to browse and index
  legacyHosts: ["https://example.com"], // optional: old links that point at those keys
};

emdash({
  mediaProviders: [r2FilesProvider(files)],
  plugins: [r2Files(files)],
});
```

```jsonc
// wrangler.jsonc
"r2_buckets": [{ "binding": "FILES", "bucket_name": "example-files" }]
```

Make the bucket public through a custom domain, or put a Worker in front of it. The plugin writes `Content-Type`, `Content-Disposition` (downloads as attachments, media inline) and a one-year `Cache-Control` on every object.

## Options

| Option | Default | |
| --- | --- | --- |
| `binding` | `FILES` | R2 binding name |
| `publicBase` | required | Public origin that serves the bucket |
| `prefix` | `files/` | Key prefix for uploads |
| `legacyPrefixes` | `[]` | Older prefixes: browse, search, index, delete. Never written to by uploads |
| `legacyHosts` | `[]` | Extra origins whose links count in the usage index |
| `providerId` | `r2-files` | Stored in picked media. Don't change it once content uses it |
| `providerName` | `Files` | Picker tab label |
| `allowSvg` | `true` | Accept SVG (sanitized) |
| `maxUploadBytes` | 100 MB | EmDash's `maxUploadSize` also applies |

Plugin setting: **Legacy origin**, where Rescue fetches missing files. Workers can't fetch bare IP addresses, so it must be a hostname.

## Allowed types

PNG, JPEG, GIF, WebP, AVIF, SVG, PDF, DOC, DOCX, ODT, RTF, EPUB, XLS, XLSX, ODS, CSV, JSON, PPT, PPTX, ODP, Keynote, ZIP, TXT, Markdown, MP4, WebM, MP3, WAV.

## Uploading from scripts

Upload through EmDash's media provider route. It needs `media:upload`, so an API token with the `media:write` scope is enough:

```bash
curl -H "Authorization: Bearer $TOKEN" -F "file=@rate-card.docx" \
  https://example.com/_emdash/api/media/providers/r2-files
```

The response's `item.meta.url` is the public URL. EmDash reports every provider error as a generic 500, so check type and size before you send. The admin page does.

The plugin's own routes (`/_emdash/api/plugins/r2-files/...`) accept API tokens only with the `admin` scope, as EmDash does for every plugin route.

| Route | Permission | |
| --- | --- | --- |
| `config` | media:read | Provider id, public origin, prefixes |
| `files/list` | media:read | `{ scope, query, type, offset, limit }`, newest first, with usage counts |
| `files/get` | media:read | `{ key }` and the entries that link to it |
| `usage/status`, `usage/missing`, `usage/top` | media:read | Index state and lists |
| `files/delete` | media:delete_any | `{ key, force }`. Refuses a linked file without `force` |
| `usage/scan` | plugins:manage | One step of the scan, `{ restart }` to begin again |
| `rescue/run`, `files/import` | plugins:manage | Copy missing files from the legacy origin |

## Limits

- R2 can't sort or search, so listings read up to 20,000 objects per scope and sort them in the Worker. That's fine for a files bucket. It isn't meant for a bucket of millions of images.
- Plain browsing shows uploads only. Legacy files appear under their own tab and in search.
- The usage index sees content collections. It doesn't read menus, widgets or other plugins' storage.
- SVG sanitizing is pattern-based, because Workers have no DOM parser. It removes too much rather than too little, so an unusual SVG may lose a feature. Check it after upload.

## Development

```bash
pnpm test
pnpm typecheck
```

MIT. Made by [Gatilab](https://gatilab.com).
