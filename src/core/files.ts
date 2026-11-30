/**
 * File types, keys and URLs. Pure functions shared by the media provider,
 * the plugin routes and the admin.
 */

export interface FileType {
	mime: string;
	kind: "image" | "vector" | "document" | "spreadsheet" | "presentation" | "archive" | "data" | "text" | "video" | "audio";
	/** Served inline (images, PDF, video) or as a download. */
	inline: boolean;
}

/**
 * What the provider accepts. The core library takes raster images, video,
 * audio and PDF; this list adds what it refuses (office files, archives,
 * CSV, SVG) and keeps the raster types so one picker tab covers both.
 */
export const FILE_TYPES: Readonly<Record<string, FileType>> = {
	png: { mime: "image/png", kind: "image", inline: true },
	jpg: { mime: "image/jpeg", kind: "image", inline: true },
	jpeg: { mime: "image/jpeg", kind: "image", inline: true },
	gif: { mime: "image/gif", kind: "image", inline: true },
	webp: { mime: "image/webp", kind: "image", inline: true },
	avif: { mime: "image/avif", kind: "image", inline: true },
	svg: { mime: "image/svg+xml", kind: "vector", inline: true },
	pdf: { mime: "application/pdf", kind: "document", inline: true },
	doc: { mime: "application/msword", kind: "document", inline: false },
	docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", kind: "document", inline: false },
	odt: { mime: "application/vnd.oasis.opendocument.text", kind: "document", inline: false },
	rtf: { mime: "application/rtf", kind: "document", inline: false },
	epub: { mime: "application/epub+zip", kind: "document", inline: false },
	xls: { mime: "application/vnd.ms-excel", kind: "spreadsheet", inline: false },
	xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", kind: "spreadsheet", inline: false },
	ods: { mime: "application/vnd.oasis.opendocument.spreadsheet", kind: "spreadsheet", inline: false },
	csv: { mime: "text/csv", kind: "data", inline: false },
	json: { mime: "application/json", kind: "data", inline: false },
	ppt: { mime: "application/vnd.ms-powerpoint", kind: "presentation", inline: false },
	pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", kind: "presentation", inline: false },
	odp: { mime: "application/vnd.oasis.opendocument.presentation", kind: "presentation", inline: false },
	key: { mime: "application/vnd.apple.keynote", kind: "presentation", inline: false },
	zip: { mime: "application/zip", kind: "archive", inline: false },
	txt: { mime: "text/plain", kind: "text", inline: false },
	md: { mime: "text/markdown", kind: "text", inline: false },
	mp4: { mime: "video/mp4", kind: "video", inline: true },
	webm: { mime: "video/webm", kind: "video", inline: true },
	mp3: { mime: "audio/mpeg", kind: "audio", inline: true },
	wav: { mime: "audio/wav", kind: "audio", inline: true },
};

export const RASTER_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif"]);

export function extOf(name: string): string {
	const base = name.split("?")[0]!.split("#")[0]!.split("/").pop() ?? "";
	const dot = base.lastIndexOf(".");
	return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}

export function fileType(name: string): FileType | null {
	return FILE_TYPES[extOf(name)] ?? null;
}

export function isRaster(name: string): boolean {
	return RASTER_EXTS.has(extOf(name));
}

export function isImageLike(name: string): boolean {
	const t = fileType(name);
	return !!t && (t.kind === "image" || t.kind === "vector");
}

/** Lowercase ASCII slug for a file name, keeping the extension. */
export function safeFilename(name: string): string {
	const base = (name.split(/[\\/]/).pop() ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "");
	const ext = extOf(base);
	const stem = (ext ? base.slice(0, -(ext.length + 1)) : base)
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 120);
	return `${stem || "file"}${ext ? `.${ext}` : ""}`;
}

/** `static/files/2026/11/name.ext` for a file uploaded at `date`. */
export function buildKey(prefix: string, filename: string, date = new Date()): string {
	const y = date.getUTCFullYear();
	const m = String(date.getUTCMonth() + 1).padStart(2, "0");
	return `${normalizePrefix(prefix)}${y}/${m}/${safeFilename(filename)}`;
}

/** `name.ext` → `name-2.ext`, `name-2.ext` → `name-3.ext`. */
export function nextKey(key: string): string {
	const ext = extOf(key);
	const stem = ext ? key.slice(0, -(ext.length + 1)) : key;
	const m = stem.match(/^(.*)-(\d+)$/);
	const next = m ? `${m[1]}-${Number(m[2]) + 1}` : `${stem}-2`;
	return ext ? `${next}.${ext}` : next;
}

export function normalizePrefix(prefix: string): string {
	const p = prefix.replace(/^\/+/, "");
	return p && !p.endsWith("/") ? `${p}/` : p;
}

/** A key the provider may read or delete: no traversal, no absolute paths, inside an allowed prefix. */
export function isSafeKey(key: string, prefixes: readonly string[]): boolean {
	if (!key || key.length > 1024 || key.startsWith("/") || key.includes("..") || key.includes("\\") || /[\u0000-\u001f]/.test(key)) return false;
	return prefixes.some((p) => key.startsWith(normalizePrefix(p)));
}

export function publicUrl(base: string, key: string): string {
	return `${base.replace(/\/+$/, "")}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

/** Content-Disposition for a stored file: inline for media, attachment for downloads. */
export function contentDisposition(filename: string): string {
	const t = fileType(filename);
	const safe = safeFilename(filename);
	return `${t?.inline ? "inline" : "attachment"}; filename="${safe}"`;
}

export function formatBytes(n: number | undefined): string {
	if (!n && n !== 0) return "";
	if (n < 1024) return `${n} B`;
	if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
	return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

const ICON_COLORS: Record<FileType["kind"], string> = {
	image: "#2f6f4f",
	vector: "#2f6f4f",
	document: "#1f5fbf",
	spreadsheet: "#1d7a46",
	presentation: "#c2561a",
	archive: "#6b4fa0",
	data: "#1d7a46",
	text: "#4a5563",
	video: "#9a2f4f",
	audio: "#9a2f4f",
};

/** A small SVG data URI showing the extension, for previews of non-images. */
export function iconDataUri(name: string): string {
	const ext = (extOf(name) || "file").slice(0, 4).toUpperCase();
	const color = ICON_COLORS[fileType(name)?.kind ?? "text"];
	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="120" viewBox="0 0 96 120">` +
		`<path d="M8 4h56l24 24v84a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4z" fill="#fff" stroke="#c9ced6" stroke-width="2"/>` +
		`<path d="M64 4v20a4 4 0 0 0 4 4h20" fill="none" stroke="#c9ced6" stroke-width="2"/>` +
		`<rect x="10" y="66" width="76" height="30" rx="4" fill="${color}"/>` +
		`<text x="48" y="87" font-family="Menlo,monospace" font-size="17" font-weight="700" fill="#fff" text-anchor="middle">${ext}</text></svg>`;
	return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
