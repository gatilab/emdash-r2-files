import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createR2FilesProvider } from "../src/provider-runtime.js";
import { setBucket, type R2BucketLike, type R2ObjectLike } from "../src/server/bucket.js";

class FakeBucket implements R2BucketLike {
	objects = new Map<string, { obj: R2ObjectLike; bytes: Uint8Array }>();
	async head(key: string) {
		return this.objects.get(key)?.obj ?? null;
	}
	async get(key: string) {
		const o = this.objects.get(key);
		if (!o) return null;
		const bytes = o.bytes;
		return { ...o.obj, body: new Blob([bytes as BlobPart]).stream(), arrayBuffer: async () => bytes.buffer.slice(0) as ArrayBuffer };
	}
	async put(key: string, value: ArrayBuffer | Uint8Array | ReadableStream<Uint8Array> | string, options?: { httpMetadata?: R2ObjectLike["httpMetadata"]; customMetadata?: Record<string, string> }) {
		const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value instanceof Uint8Array ? value : new Uint8Array(value as ArrayBuffer);
		const obj: R2ObjectLike = { key, size: bytes.byteLength, uploaded: new Date(Date.now() + this.objects.size), httpMetadata: options?.httpMetadata, customMetadata: options?.customMetadata };
		this.objects.set(key, { obj, bytes });
		return obj;
	}
	async delete(key: string | string[]) {
		for (const k of Array.isArray(key) ? key : [key]) this.objects.delete(k);
	}
	async list(options?: { prefix?: string; cursor?: string; limit?: number }) {
		const all = [...this.objects.values()].map((o) => o.obj).filter((o) => o.key.startsWith(options?.prefix ?? "")).sort((a, b) => a.key.localeCompare(b.key));
		const start = Number(options?.cursor ?? 0);
		const limit = options?.limit ?? 1000;
		const page = all.slice(start, start + limit);
		return { objects: page, truncated: start + limit < all.length, cursor: String(start + limit) };
	}
}

const opts = { binding: "FILES", publicBase: "https://r2.example.com", prefix: "static/files/", legacyPrefixes: ["wp-content/uploads/"] };
let bucket: FakeBucket;

beforeEach(() => {
	bucket = new FakeBucket();
	setBucket(bucket);
});
afterEach(() => setBucket(null));

const file = (name: string, body: string | Uint8Array, type = "") => new File([body as BlobPart], name, { type });

describe("provider", () => {
	it("uploads a DOCX under a dated key as a download", async () => {
		const p = createR2FilesProvider(opts);
		const item = await p.upload!({ file: file("Rate Card.docx", "PK..."), filename: "Rate Card.docx" });
		expect(item.id).toMatch(/^static\/files\/\d{4}\/\d{2}\/rate-card\.docx$/);
		const stored = bucket.objects.get(item.id)!.obj;
		expect(stored.httpMetadata?.contentType).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
		expect(stored.httpMetadata?.contentDisposition).toMatch(/^attachment/);
		expect((item.meta as { url: string }).url).toBe(`https://r2.example.com/${item.id}`);
	});

	it("never overwrites: a second upload gets -2", async () => {
		const p = createR2FilesProvider(opts);
		const a = await p.upload!({ file: file("a.zip", "1"), filename: "a.zip" });
		const b = await p.upload!({ file: file("a.zip", "2"), filename: "a.zip" });
		expect(b.id).toBe(a.id.replace("a.zip", "a-2.zip"));
	});

	it("sanitizes SVG and records its size", async () => {
		const p = createR2FilesProvider(opts);
		const item = await p.upload!({ file: file("x.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20" onload="alert(1)"><script>1</script><rect width="1" height="1"/></svg>'), filename: "x.svg" });
		const text = new TextDecoder().decode(bucket.objects.get(item.id)!.bytes);
		expect(text).not.toMatch(/script|onload/);
		expect(item.width).toBe(40);
		expect(item.height).toBe(20);
	});

	it("refuses SVG when turned off, and unknown types", async () => {
		const p = createR2FilesProvider({ ...opts, allowSvg: false });
		await expect(p.upload!({ file: file("x.svg", "<svg></svg>"), filename: "x.svg" })).rejects.toThrow(/SVG/);
		await expect(p.upload!({ file: file("x.exe", "MZ"), filename: "x.exe" })).rejects.toThrow(/aren't allowed/);
	});

	it("lists uploads newest first and searches legacy files too", async () => {
		await bucket.put("wp-content/uploads/2026/07/old-workbook.zip", "z");
		const p = createR2FilesProvider(opts);
		await p.upload!({ file: file("first.csv", "a,b"), filename: "first.csv" });
		await p.upload!({ file: file("second.csv", "a,b"), filename: "second.csv" });
		const browse = await p.list({});
		expect(browse.items.map((i) => i.filename)).toEqual(["second.csv", "first.csv"]);
		const search = await p.list({ query: "workbook" });
		expect(search.items.map((i) => i.id)).toEqual(["wp-content/uploads/2026/07/old-workbook.zip"]);
	});

	it("embeds rasters with resizing and documents as an icon", async () => {
		const p = createR2FilesProvider(opts);
		const img = (await p.getEmbed({ provider: "r2-files", id: "static/files/2026/11/a.png", width: 800, height: 400 }, { width: 400 })) as { src: string; getSrc?: (o: { width: number }) => string };
		expect(img.src).toBe("https://r2.example.com/static/files/2026/11/a.png?w=400");
		expect(img.getSrc?.({ width: 200 })).toBe("https://r2.example.com/static/files/2026/11/a.png?w=200");
		const doc = (await p.getEmbed({ provider: "r2-files", id: "static/files/2026/11/a.docx" })) as { src: string };
		expect(doc.src.startsWith("data:image/svg+xml")).toBe(true);
	});

	it("accepts URL-encoded keys from the provider item route", async () => {
		const p = createR2FilesProvider(opts);
		const item = await p.upload!({ file: file("kit.zip", "z"), filename: "kit.zip" });
		const encoded = encodeURIComponent(item.id);
		expect((await p.get!(encoded))?.id).toBe(item.id);
		await p.delete!(encoded);
		expect(bucket.objects.has(item.id)).toBe(false);
		await expect(p.delete!(encodeURIComponent("static/files/../x"))).rejects.toThrow();
	});

	it("won't read or delete outside managed prefixes", async () => {
		const p = createR2FilesProvider(opts);
		expect(await p.get!("secret/key")).toBeNull();
		await expect(p.delete!("../x")).rejects.toThrow();
	});
});
