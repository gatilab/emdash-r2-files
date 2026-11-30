import { afterEach, describe, expect, it } from "vitest";

import { resolveOptions } from "../src/core/types.js";
import { setBucket } from "../src/server/bucket.js";
import { missingRefs, scanStep, startScan, usageOf } from "../src/server/usage.js";

function fakeCtx(entries: Record<string, Array<{ id: string; slug: string; data: Record<string, unknown> }>>) {
	const kv = new Map<string, unknown>();
	const docs = new Map<string, any>();
	const refs = {
		get: async (id: string) => docs.get(id) ?? null,
		put: async (id: string, data: unknown) => void docs.set(id, data),
		getMany: async (ids: string[]) => new Map(ids.filter((i) => docs.has(i)).map((i) => [i, docs.get(i)])),
		putMany: async (items: Array<{ id: string; data: unknown }>) => items.forEach((i) => docs.set(i.id, i.data)),
		deleteMany: async (ids: string[]) => ids.filter((i) => docs.delete(i)).length,
		count: async (where: Record<string, unknown>) => [...docs.values()].filter((d) => Object.entries(where).every(([k, v]) => d[k] === v)).length,
		query: async (o: { where?: Record<string, unknown>; limit?: number; cursor?: string }) => {
			const all = [...docs.entries()].filter(([, d]) => Object.entries(o.where ?? {}).every(([k, v]) => d[k] === v));
			const start = Number(o.cursor ?? 0);
			const limit = o.limit ?? 50;
			return { items: all.slice(start, start + limit).map(([id, data]) => ({ id, data })), hasMore: start + limit < all.length, cursor: String(start + limit) };
		},
	};
	return {
		docs,
		storage: { refs },
		kv: { get: async (k: string) => kv.get(k) ?? null, set: async (k: string, v: unknown) => void kv.set(k, v), delete: async (k: string) => kv.delete(k) },
		schema: { listCollections: async () => Object.keys(entries).map((slug) => ({ slug })) },
		content: {
			list: async (collection: string, o: { cursor?: string; limit?: number }) => {
				const all = entries[collection] ?? [];
				const start = Number(o.cursor ?? 0);
				const limit = o.limit ?? 50;
				return {
					items: all.slice(start, start + limit).map((e) => ({ ...e, type: collection, status: "published", locale: "en", createdAt: "", updatedAt: "", publishedAt: null })),
					hasMore: start + limit < all.length,
					cursor: String(start + limit),
				};
			},
		},
		log: { info() {}, warn() {}, error() {}, debug() {} },
	} as any;
}

afterEach(() => setBucket(null));

describe("usage index", () => {
	it("indexes links across collections and flags missing files", async () => {
		const present = new Set(["wp-content/uploads/2026/07/kit.zip"]);
		setBucket({ head: async (k: string) => (present.has(k) ? { key: k, size: 1, uploaded: new Date() } : null) } as any);
		const o = resolveOptions({ publicBase: "https://r2.gatilab.com", prefix: "static/files/", legacyPrefixes: ["wp-content/uploads/"], legacyHosts: ["https://gatilab.com"] });
		const ctx = fakeCtx({
			posts: [
				{ id: "p1", slug: "a", data: { title: "A", content: [{ _type: "leadCapture", deliverableUrl: "https://r2.gatilab.com/wp-content/uploads/2026/07/kit.zip" }] } },
				{ id: "p2", slug: "b", data: { title: "B", content: [{ _type: "buttons", buttons: [{ url: "https://r2.gatilab.com/wp-content/uploads/2026/08/gone.docx" }] }] } },
			],
			pages: [{ id: "g1", slug: "c", data: { title: "C", layout: [{ html: '<a href="/wp-content/uploads/2026/07/kit.zip">kit</a>' }] } }],
		});
		await startScan(ctx);
		let s = await scanStep(ctx, o, 1);
		while (!s.finishedAt) s = await scanStep(ctx, o, 1);
		const usage = await usageOf(ctx, ["wp-content/uploads/2026/07/kit.zip"]);
		expect(usage.get("wp-content/uploads/2026/07/kit.zip")?.entries.map((e) => e.id).sort()).toEqual(["g1", "p1"]);
		const missing = await missingRefs(ctx);
		expect(missing.items.map((m) => m.data.key)).toEqual(["wp-content/uploads/2026/08/gone.docx"]);
	});

	it("drops keys no longer linked on the next scan", async () => {
		setBucket({ head: async () => ({ key: "x", size: 1, uploaded: new Date() }) } as any);
		const o = resolveOptions({ publicBase: "https://r2.gatilab.com", legacyPrefixes: ["wp-content/uploads/"] });
		const posts = [{ id: "p1", slug: "a", data: { body: "https://r2.gatilab.com/wp-content/uploads/a.csv" } }];
		const ctx = fakeCtx({ posts });
		await startScan(ctx);
		await scanStep(ctx, o, 5);
		expect(ctx.docs.has("wp-content/uploads/a.csv")).toBe(true);
		posts[0]!.data.body = "nothing";
		await startScan(ctx);
		await scanStep(ctx, o, 5);
		expect(ctx.docs.has("wp-content/uploads/a.csv")).toBe(false);
	});
});
