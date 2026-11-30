/**
 * The R2 bucket and the operations both the provider and the plugin use.
 *
 * Native plugins and media providers run in the site's Worker isolate, so
 * the binding comes from `cloudflare:workers` `env` (the pattern EmDash's
 * Cloudflare Images provider uses). Tests inject a fake with `setBucket`.
 */

import { contentDisposition, extOf, fileType, isRaster, nextKey, publicUrl, type FileType } from "../core/files.js";
import { imageSize } from "../core/dims.js";
import { sanitizeSvg, svgSize, SvgRejectedError } from "../core/svg.js";
import type { FileRecord, ResolvedOptions } from "../core/types.js";

export interface R2ObjectLike {
	key: string;
	size: number;
	uploaded: Date;
	httpMetadata?: { contentType?: string; contentDisposition?: string };
	customMetadata?: Record<string, string>;
}
export interface R2ListLike {
	objects: R2ObjectLike[];
	truncated: boolean;
	cursor?: string;
}
export interface R2BucketLike {
	head(key: string): Promise<R2ObjectLike | null>;
	get(key: string): Promise<(R2ObjectLike & { body: ReadableStream<Uint8Array>; arrayBuffer(): Promise<ArrayBuffer> }) | null>;
	put(
		key: string,
		value: ArrayBuffer | Uint8Array | ReadableStream<Uint8Array> | string,
		options?: { httpMetadata?: { contentType?: string; contentDisposition?: string; cacheControl?: string }; customMetadata?: Record<string, string> },
	): Promise<R2ObjectLike | null>;
	delete(key: string | string[]): Promise<void>;
	list(options?: { prefix?: string; cursor?: string; limit?: number; include?: Array<"httpMetadata" | "customMetadata"> }): Promise<R2ListLike>;
}

let injected: R2BucketLike | null = null;

/** Tests only: use this bucket instead of the Worker binding. */
export function setBucket(bucket: R2BucketLike | null): void {
	injected = bucket;
}

export class BucketMissingError extends Error {}
export class UploadRejectedError extends Error {}

export async function getBucket(binding: string): Promise<R2BucketLike> {
	if (injected) return injected;
	const specifier = "cloudflare:workers";
	try {
		const mod = (await import(/* @vite-ignore */ specifier)) as { env?: Record<string, unknown> };
		const bucket = mod.env?.[binding] as R2BucketLike | undefined;
		if (bucket && typeof bucket.put === "function") return bucket;
	} catch {
		/* not on workerd */
	}
	throw new BucketMissingError(`R2 binding "${binding}" is missing. Add it under r2_buckets in wrangler.jsonc.`);
}

export function toRecord(o: R2ObjectLike, opts: ResolvedOptions): FileRecord {
	const meta = o.customMetadata ?? {};
	const filename = meta.filename || o.key.split("/").pop() || o.key;
	return {
		key: o.key,
		filename,
		mimeType: o.httpMetadata?.contentType || fileType(o.key)?.mime || "application/octet-stream",
		size: o.size,
		uploaded: (o.uploaded instanceof Date ? o.uploaded : new Date(o.uploaded)).toISOString(),
		url: publicUrl(opts.publicBase, o.key),
		width: meta.width ? Number(meta.width) : undefined,
		height: meta.height ? Number(meta.height) : undefined,
		alt: meta.alt || undefined,
		legacy: !o.key.startsWith(opts.prefix),
	};
}

export interface ListQuery {
	/** "uploads" (default) or "legacy" */
	scope?: "uploads" | "legacy";
	query?: string;
	/** Filter by MIME prefix (e.g. "image/") or kind ("document"). */
	type?: string;
	offset?: number;
	limit?: number;
}

const MAX_SCAN = 20_000;

/**
 * R2 lists keys in byte order and can't sort or search, so this reads the
 * scope (up to 20,000 objects), filters, sorts newest first and pages by
 * offset. Fine for a files bucket; the legacy WordPress prefix is listed
 * only when browsing it explicitly.
 */
export async function listFiles(bucket: R2BucketLike, opts: ResolvedOptions, q: ListQuery): Promise<{ items: FileRecord[]; total: number; truncated: boolean }> {
	const prefixes = q.scope === "legacy" ? opts.legacyPrefixes : [opts.prefix];
	const all: R2ObjectLike[] = [];
	let truncated = false;
	for (const prefix of prefixes) {
		let cursor: string | undefined;
		do {
			const page = await bucket.list({ prefix, cursor, limit: 1000, include: ["httpMetadata", "customMetadata"] });
			all.push(...page.objects);
			cursor = page.truncated ? page.cursor : undefined;
			if (all.length >= MAX_SCAN) {
				truncated = !!cursor;
				cursor = undefined;
			}
		} while (cursor);
	}
	const needle = q.query?.trim().toLowerCase();
	const type = q.type?.trim().toLowerCase();
	let items = all.map((o) => toRecord(o, opts));
	if (needle) items = items.filter((r) => r.key.toLowerCase().includes(needle) || r.filename.toLowerCase().includes(needle) || (r.alt ?? "").toLowerCase().includes(needle));
	if (type) items = items.filter((r) => (type.includes("/") ? r.mimeType.startsWith(type) : fileType(r.key)?.kind === type));
	items.sort((a, b) => (a.uploaded < b.uploaded ? 1 : a.uploaded > b.uploaded ? -1 : a.key.localeCompare(b.key)));
	const offset = Math.max(0, q.offset ?? 0);
	const limit = Math.min(Math.max(1, q.limit ?? 50), 200);
	return { items: items.slice(offset, offset + limit), total: items.length, truncated };
}

export interface StoreInput {
	filename: string;
	bytes: Uint8Array;
	/** Exact key to write (rescue keeps the original key). Otherwise built from the prefix. */
	key: string;
	alt?: string;
	/** Overwrite an existing object at `key` instead of picking a free key. */
	overwrite?: boolean;
	/** Mime type reported by the client, used only when the extension is unknown and the type is allowed. */
	uploadedBy?: string;
}

export function checkType(filename: string, opts: ResolvedOptions): FileType {
	const t = fileType(filename);
	if (!t) throw new UploadRejectedError(`.${extOf(filename) || "?"} files aren't allowed. Allowed: images, SVG, PDF, Office and OpenDocument files, CSV, JSON, TXT, Markdown, ZIP, MP4, WebM, MP3, WAV.`);
	if (t.kind === "vector" && !opts.allowSvg) throw new UploadRejectedError("SVG uploads are turned off.");
	return t;
}

/** Validate, sanitize and write one file. Returns the stored record and anything removed from an SVG. */
export async function storeFile(bucket: R2BucketLike, opts: ResolvedOptions, input: StoreInput): Promise<{ record: FileRecord; removed: string[] }> {
	const type = checkType(input.filename, opts);
	if (input.bytes.byteLength > opts.maxUploadBytes) {
		throw new UploadRejectedError(`File is larger than ${Math.round(opts.maxUploadBytes / 1024 / 1024)} MB.`);
	}
	if (input.bytes.byteLength === 0) throw new UploadRejectedError("File is empty.");
	let bytes = input.bytes;
	let removed: string[] = [];
	const custom: Record<string, string> = { filename: input.filename.split(/[\\/]/).pop() ?? input.filename };
	if (input.alt) custom.alt = input.alt.slice(0, 500);
	if (input.uploadedBy) custom.uploadedBy = input.uploadedBy;
	if (type.kind === "vector") {
		try {
			const result = sanitizeSvg(new TextDecoder().decode(bytes));
			bytes = new TextEncoder().encode(result.svg);
			removed = result.removed;
			const size = svgSize(result.svg);
			if (size.width) custom.width = String(size.width);
			if (size.height) custom.height = String(size.height);
		} catch (err) {
			if (err instanceof SvgRejectedError) throw new UploadRejectedError(err.message);
			throw err;
		}
	} else if (isRaster(input.filename)) {
		const size = imageSize(bytes.subarray(0, 512 * 1024));
		if (size) {
			custom.width = String(size.width);
			custom.height = String(size.height);
		}
	}
	let key = input.key;
	if (!input.overwrite) {
		for (let i = 0; i < 50 && (await bucket.head(key)); i++) key = nextKey(key);
	}
	const written = await bucket.put(key, bytes, {
		httpMetadata: {
			contentType: type.mime,
			contentDisposition: contentDisposition(custom.filename!),
			cacheControl: "public, max-age=31536000",
		},
		customMetadata: custom,
	});
	const record = toRecord(written ?? { key, size: bytes.byteLength, uploaded: new Date(), httpMetadata: { contentType: type.mime }, customMetadata: custom }, opts);
	return { record, removed };
}
