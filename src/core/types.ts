/** Options shared by the media provider and the plugin. Keep them identical in both places. */
export interface R2FilesOptions {
	/** R2 bucket binding in wrangler.jsonc. Default `FILES`. */
	binding?: string;
	/** Public origin that serves the bucket, e.g. `https://r2.gatilab.com`. */
	publicBase: string;
	/** Key prefix for new uploads. Default `files/`. */
	prefix?: string;
	/** Older key prefixes to browse, search and index (read and delete only). */
	legacyPrefixes?: string[];
	/** Media provider id, stored in picked media values. Default `r2-files`. Don't change it after content uses it. */
	providerId?: string;
	/** Picker tab label. Default `Files`. */
	providerName?: string;
	/** Accept SVG uploads, sanitized. Default true. */
	allowSvg?: boolean;
	/** Largest upload in bytes. Default 100 MB. EmDash's own `maxUploadSize` also applies. */
	maxUploadBytes?: number;
	/** Extra origins whose links count as bucket keys in the usage index (e.g. a retired WordPress host). */
	legacyHosts?: string[];
}

export interface ResolvedOptions {
	binding: string;
	publicBase: string;
	prefix: string;
	legacyPrefixes: string[];
	providerId: string;
	providerName: string;
	allowSvg: boolean;
	maxUploadBytes: number;
	legacyHosts: string[];
}

export function resolveOptions(o: R2FilesOptions): ResolvedOptions {
	const prefix = (o.prefix ?? "files/").replace(/^\/+/, "");
	return {
		binding: o.binding ?? "FILES",
		publicBase: (o.publicBase ?? "").replace(/\/+$/, ""),
		prefix: prefix && !prefix.endsWith("/") ? `${prefix}/` : prefix,
		legacyPrefixes: (o.legacyPrefixes ?? []).map((p) => (p.endsWith("/") ? p : `${p}/`).replace(/^\/+/, "")),
		providerId: o.providerId ?? "r2-files",
		providerName: o.providerName ?? "Files",
		allowSvg: o.allowSvg ?? true,
		maxUploadBytes: o.maxUploadBytes ?? 100 * 1024 * 1024,
		legacyHosts: o.legacyHosts ?? [],
	};
}

/** One object in the bucket, as the admin and the provider see it. */
export interface FileRecord {
	key: string;
	filename: string;
	mimeType: string;
	size: number;
	uploaded: string;
	url: string;
	width?: number;
	height?: number;
	alt?: string;
	legacy: boolean;
}
