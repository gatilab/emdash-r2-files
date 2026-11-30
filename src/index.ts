/**
 * @gatilab/emdash-r2-files
 *
 * Files the EmDash media library refuses (ZIP, DOCX, XLSX, PPTX, CSV and
 * sanitized SVG), stored in your own R2 bucket and served from its public
 * origin. Two parts, configured with the same options:
 *
 * - `r2FilesProvider()`: a media provider. A "Files" tab in the media
 *   picker, upload through `/_emdash/api/media/providers/<id>`, rendering
 *   of picked files.
 * - `r2Files()`: the plugin. An admin Files page (browse, upload, copy URL,
 *   where-used, safe delete), a usage index of content links, and rescue of
 *   referenced files that are missing from the bucket.
 *
 * @example
 * ```js
 * // astro.config.mjs
 * import { r2Files, r2FilesProvider } from "@gatilab/emdash-r2-files";
 *
 * const files = { binding: "FILES", publicBase: "https://files.example.com", prefix: "files/" };
 * emdash({ mediaProviders: [r2FilesProvider(files)], plugins: [r2Files(files)] });
 * ```
 * ```jsonc
 * // wrangler.jsonc
 * "r2_buckets": [{ "binding": "FILES", "bucket_name": "example-files" }]
 * ```
 */
import { definePlugin } from "emdash";
import type { PluginDescriptor, ResolvedPlugin, RouteContext } from "emdash";
import { z } from "astro/zod";

import { resolveOptions, type R2FilesOptions } from "./core/types.js";
import { createRoutes, cronScan, ensureCron } from "./server/routes.js";
import { STORAGE } from "./server/usage.js";

export const PLUGIN_ID = "r2-files";
export const PLUGIN_VERSION = "0.1.1";
export const PACKAGE_NAME = "@gatilab/emdash-r2-files";

/** Descriptor for the `plugins` array of the `emdash()` integration. */
export function r2Files(options: R2FilesOptions): PluginDescriptor<R2FilesOptions> {
	return {
		id: PLUGIN_ID,
		version: PLUGIN_VERSION,
		format: "native",
		entrypoint: PACKAGE_NAME,
		adminEntry: `${PACKAGE_NAME}/admin`,
		options,
	};
}

type Handler = (ctx: RouteContext<unknown>) => Promise<unknown>;
const json = (handler: Handler, maxBytes = 16 * 1024) => ({ methods: ["POST" as const], request: { body: "json" as const, maxBytes }, handler });

export function createPlugin(options: R2FilesOptions): ResolvedPlugin {
	const o = resolveOptions(options);
	const { reader, editor, manager } = createRoutes(o);
	const withCron = (h: Handler): Handler => async (ctx) => {
		await ensureCron(ctx);
		return h(ctx);
	};
	const wrap = (group: Record<string, Handler>, permission: "media:read" | "media:delete_any" | "plugins:manage") =>
		Object.fromEntries(Object.entries(group).map(([name, h]) => [name, { permission, ...json(withCron(h)) }]));

	return definePlugin({
		id: PLUGIN_ID,
		version: PLUGIN_VERSION,
		capabilities: ["content:read", "schema:read", "network:request:unrestricted"],
		storage: STORAGE,
		hooks: {
			cron: {
				timeout: 25_000,
				handler: async (event, ctx) => {
					if (event.name === "usage-scan") await cronScan(ctx, o);
				},
			},
		},
		routes: {
			...wrap(reader, "media:read"),
			...wrap(editor, "media:delete_any"),
			...wrap(manager, "plugins:manage"),
		},
		mcp: {
			tools: {
				list_files: {
					description: "List or search files in the R2 files bucket (newest first). Returns key, public URL, type, size and how many content entries link to each file.",
					route: "files/list",
					input: z.object({
						scope: z.enum(["uploads", "legacy"]).optional(),
						query: z.string().optional(),
						type: z.string().optional(),
						offset: z.number().int().min(0).optional(),
						limit: z.number().int().min(1).max(200).optional(),
					}),
				},
				file_usage: {
					description: "Get one file by key, with the content entries that link to it.",
					route: "files/get",
					input: z.object({ key: z.string() }),
				},
			},
		},
		admin: {
			entry: `${PACKAGE_NAME}/admin`,
			pages: [{ path: "/", label: "Files", icon: "folder" }],
			settingsSchema: {
				legacy_origin: {
					type: "string",
					label: "Legacy origin",
					description:
						"Where missing referenced files can still be fetched, e.g. the old WordPress host (https://old.example.com). Used by Rescue. Workers can't fetch bare IP addresses, so this must be a hostname. Leave empty when there is none.",
					default: "",
				},
			},
		},
	});
}

export default createPlugin;

export { r2FilesProvider } from "./provider.js";
export * from "./core/index.js";
