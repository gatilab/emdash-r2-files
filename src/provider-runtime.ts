/**
 * Runtime media provider (`@gatilab/emdash-r2-files/provider-runtime`).
 *
 * Loaded by EmDash's media provider system. It backs the "Files" tab in
 * the media picker, the `/_emdash/api/media/providers/<id>` routes the
 * admin and scripts upload through, and rendering of picked media.
 *
 * Item ids are bucket keys. Uploads go under the configured prefix; legacy
 * prefixes can be searched and picked, never written.
 */
import type {
	CreateMediaProviderFn,
	EmbedOptions,
	EmbedResult,
	MediaListOptions,
	MediaProvider,
	MediaProviderItem,
	MediaUploadInput,
	MediaValue,
} from "emdash/media";

import { buildKey, iconDataUri, isImageLike, isRaster, isSafeKey, publicUrl } from "./core/files.js";
import { resolveOptions, type FileRecord, type R2FilesOptions, type ResolvedOptions } from "./core/types.js";
import { getBucket, listFiles, storeFile, toRecord } from "./server/bucket.js";

function toItem(r: FileRecord, o: ResolvedOptions): MediaProviderItem {
	return {
		id: r.key,
		filename: r.filename,
		mimeType: r.mimeType,
		size: r.size,
		width: r.width,
		height: r.height,
		alt: r.alt,
		previewUrl: thumbnail(r.key, o, 320),
		meta: { key: r.key, url: r.url, legacy: r.legacy },
	};
}

function thumbnail(key: string, o: ResolvedOptions, width = 320): string {
	if (isRaster(key)) return `${publicUrl(o.publicBase, key)}?w=${width}`;
	if (isImageLike(key)) return publicUrl(o.publicBase, key);
	return iconDataUri(key);
}

/**
 * Item ids are bucket keys with slashes. EmDash's `/media/providers/<id>/<itemId>`
 * route hands the path segment over still URL-encoded (`static%2Ffiles%2F...`),
 * so decode it before checking it. Keys never contain a literal `%`.
 */
function keyFromId(id: string): string {
	if (!id.includes("%")) return id;
	try {
		return decodeURIComponent(id);
	} catch {
		return id;
	}
}

/** Cursor is the offset into the newest-first list, as a string. */
function offsetFrom(cursor?: string): number {
	const n = Number(cursor);
	return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function createR2FilesProvider(options: R2FilesOptions): MediaProvider {
	const o = resolveOptions(options);
	const readable = [o.prefix, ...o.legacyPrefixes];
	const bucket = () => getBucket(o.binding);

	return {
		async list(opts: MediaListOptions) {
			const b = await bucket();
			const offset = offsetFrom(opts.cursor);
			const limit = opts.limit ?? 30;
			const type = opts.mimeType;
			// Search covers legacy uploads too; plain browsing shows new uploads only.
			const scopes: Array<"uploads" | "legacy"> = opts.query && o.legacyPrefixes.length ? ["uploads", "legacy"] : ["uploads"];
			const results = await Promise.all(scopes.map((scope) => listFiles(b, o, { scope, query: opts.query, type, offset: 0, limit: 200 })));
			const all = results.flatMap((r) => r.items);
			const page = all.slice(offset, offset + limit);
			return {
				items: page.map((r) => toItem(r, o)),
				nextCursor: offset + limit < all.length ? String(offset + limit) : undefined,
			};
		},

		async get(id: string) {
			const key = keyFromId(id);
			if (!isSafeKey(key, readable)) return null;
			const head = await (await bucket()).head(key);
			return head ? toItem(toRecord(head, o), o) : null;
		},

		async upload(input: MediaUploadInput) {
			const bytes = new Uint8Array(await input.file.arrayBuffer());
			const { record } = await storeFile(await bucket(), o, {
				filename: input.filename,
				bytes,
				key: buildKey(o.prefix, input.filename),
				alt: input.alt,
			});
			return toItem(record, o);
		},

		async delete(id: string) {
			const key = keyFromId(id);
			if (!isSafeKey(key, readable)) throw new Error("Not a file this provider manages");
			await (await bucket()).delete(key);
		},

		getEmbed(value: MediaValue, embed?: EmbedOptions): EmbedResult {
			const key = String((value.meta as { key?: string } | undefined)?.key ?? value.id);
			const src = publicUrl(o.publicBase, key);
			if (isRaster(key)) {
				const getSrc = (t: { width?: number; height?: number; quality?: EmbedOptions["quality"] }) => {
					const params = new URLSearchParams();
					if (t.width) params.set("w", String(Math.round(t.width)));
					if (t.height) params.set("h", String(Math.round(t.height)));
					if (typeof t.quality === "number") params.set("q", String(t.quality));
					const qs = params.toString();
					return qs ? `${src}?${qs}` : src;
				};
				return {
					type: "image",
					// Only ask for a resize when it's smaller than the original.
					src: embed?.width && !(value.width && embed.width >= value.width) ? getSrc({ ...embed, height: embed.height }) : src,
					width: value.width,
					height: value.height,
					alt: value.alt,
					cdnBaseUrl: src,
					getSrc,
				};
			}
			if (isImageLike(key)) {
				return { type: "image", src, width: value.width, height: value.height, alt: value.alt };
			}
			if ((value.mimeType ?? "").startsWith("video/")) return { type: "video", src, controls: true, preload: "metadata" };
			if ((value.mimeType ?? "").startsWith("audio/")) return { type: "audio", src, controls: true, preload: "metadata" };
			// Documents and archives aren't pictures: show the type icon if one lands in an image slot.
			return { type: "image", src: iconDataUri(key), width: 96, height: 120, alt: value.alt || value.filename || key };
		},

		getThumbnailUrl(id: string, _mime?: string, t?: { width?: number }) {
			return thumbnail(id, o, t?.width ?? 320);
		},
	};
}

export const createMediaProvider: CreateMediaProviderFn<R2FilesOptions> = (config) => createR2FilesProvider(config);
