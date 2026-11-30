/**
 * Usage index: which content entries link to which bucket keys.
 *
 * A scan walks every collection page by page (100 entries per step), so it
 * fits in a route call or a cron tick and resumes where it stopped. Each
 * `refs` document is one key with the entries that use it; when a scan
 * finishes, keys no entry references any more are dropped and every
 * referenced key is checked against the bucket (`missing`).
 */
import type { PluginContext, PluginStorageConfig, StorageCollection } from "emdash";

import { isSafeKey } from "../core/files.js";
import type { ResolvedOptions } from "../core/types.js";
import { keysInValue, type UsageMatcher } from "../core/usage.js";
import { getBucket } from "./bucket.js";

export interface UsageEntry {
	collection: string;
	id: string;
	slug: string | null;
	title: string;
	status: string;
}

export interface RefDoc {
	key: string;
	entries: UsageEntry[];
	count: number;
	/** Inside a managed prefix (uploads or legacy). Links to other paths on the host are listed but not checked. */
	managed: boolean;
	/** Referenced but not in the bucket (set when a scan finishes). */
	missing: boolean;
	scanId: string;
}

export const STORAGE = {
	refs: { indexes: ["count", "missing", "managed", "scanId", ["missing", "count"]] },
} satisfies PluginStorageConfig;

export interface ScanState {
	scanId: string;
	startedAt: string;
	collections: string[];
	index: number;
	cursor?: string;
	entries: number;
	finishedAt?: string;
}

type Ctx = Pick<PluginContext, "storage" | "kv" | "content" | "schema" | "log">;

const refs = (ctx: Pick<PluginContext, "storage">) => ctx.storage.refs as StorageCollection<RefDoc>;
const STATE = "usage:scan";
const LAST = "usage:last";

export function matcherFor(o: ResolvedOptions): UsageMatcher {
	const legacyRelative = o.legacyPrefixes.map((p) => `/${p}`);
	return { hosts: [o.publicBase, ...o.legacyHosts], relativePrefixes: legacyRelative };
}

function titleOf(data: Record<string, unknown>, slug: string | null): string {
	for (const k of ["title", "name", "label"]) if (typeof data[k] === "string" && data[k]) return String(data[k]);
	return slug ?? "";
}

export async function scanStatus(ctx: Pick<PluginContext, "kv">): Promise<{ active: ScanState | null; last: ScanState | null }> {
	return { active: await ctx.kv.get<ScanState>(STATE), last: await ctx.kv.get<ScanState>(LAST) };
}

export async function startScan(ctx: Ctx): Promise<ScanState> {
	if (!ctx.schema || !ctx.content) throw new Error("The plugin needs content:read and schema:read");
	const collections = (await ctx.schema.listCollections()).map((c) => c.slug);
	const state: ScanState = { scanId: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, startedAt: new Date().toISOString(), collections, index: 0, entries: 0 };
	await ctx.kv.set(STATE, state);
	return state;
}

/** Process up to `pages` content pages. Returns the state, with finishedAt set on the last step. */
export async function scanStep(ctx: Ctx, o: ResolvedOptions, pages = 3): Promise<ScanState> {
	let state = (await ctx.kv.get<ScanState>(STATE)) ?? (await startScan(ctx));
	const matcher = matcherFor(o);
	const managedPrefixes = [o.prefix, ...o.legacyPrefixes];
	const store = refs(ctx);
	for (let p = 0; p < pages && state.index < state.collections.length; p++) {
		const collection = state.collections[state.index]!;
		const page = await ctx.content!.list(collection, { limit: 100, cursor: state.cursor });
		const found = new Map<string, UsageEntry[]>();
		for (const item of page.items) {
			const keys = keysInValue(item.data, matcher);
			if (!keys.size) continue;
			const entry: UsageEntry = { collection, id: item.id, slug: item.slug, title: titleOf(item.data, item.slug), status: item.status };
			for (const key of keys) found.set(key, [...(found.get(key) ?? []), entry]);
		}
		if (found.size) {
			const existing = await store.getMany([...found.keys()]);
			await store.putMany(
				[...found].map(([key, entries]) => {
					const prev = existing.get(key);
					const kept = prev && prev.scanId === state.scanId ? prev.entries.filter((e) => !entries.some((n) => n.collection === e.collection && n.id === e.id)) : [];
					const all = [...kept, ...entries];
					return { id: key, data: { key, entries: all, count: all.length, managed: managedPrefixes.some((pre) => key.startsWith(pre)), missing: prev?.missing ?? false, scanId: state.scanId } };
				}),
			);
		}
		state = { ...state, entries: state.entries + page.items.length };
		if (page.hasMore && page.cursor) state.cursor = page.cursor;
		else state = { ...state, index: state.index + 1, cursor: undefined };
	}
	if (state.index >= state.collections.length) {
		await finishScan(ctx, o, state);
		state = { ...state, finishedAt: new Date().toISOString() };
		await ctx.kv.set(LAST, state);
		await ctx.kv.delete(STATE);
	} else {
		await ctx.kv.set(STATE, state);
	}
	return state;
}

async function finishScan(ctx: Ctx, o: ResolvedOptions, state: ScanState): Promise<void> {
	const store = refs(ctx);
	const readable = [o.prefix, ...o.legacyPrefixes];
	let bucket: Awaited<ReturnType<typeof getBucket>> | null = null;
	try {
		bucket = await getBucket(o.binding);
	} catch {
		bucket = null;
	}
	let cursor: string | undefined;
	const stale: string[] = [];
	do {
		const page = await store.query({ limit: 100, cursor });
		const updates: Array<{ id: string; data: RefDoc }> = [];
		for (const { id, data } of page.items) {
			if (data.scanId !== state.scanId) {
				stale.push(id);
				continue;
			}
			if (bucket && data.managed && isSafeKey(data.key, readable)) {
				const missing = !(await bucket.head(data.key));
				if (missing !== data.missing) updates.push({ id, data: { ...data, missing } });
			}
		}
		if (updates.length) await store.putMany(updates);
		cursor = page.hasMore ? page.cursor : undefined;
	} while (cursor);
	if (stale.length) await store.deleteMany(stale);
	ctx.log.info("r2-files: usage scan finished", { entries: state.entries, removed: stale.length });
}

export async function usageOf(ctx: Pick<PluginContext, "storage">, keys: string[]): Promise<Map<string, RefDoc>> {
	if (!keys.length) return new Map();
	return refs(ctx).getMany(keys);
}

export async function missingRefs(ctx: Pick<PluginContext, "storage">, limit = 100, cursor?: string) {
	return refs(ctx).query({ where: { missing: true }, orderBy: { count: "desc" }, limit, cursor });
}

export async function topRefs(ctx: Pick<PluginContext, "storage">, limit = 100, cursor?: string) {
	return refs(ctx).query({ orderBy: { count: "desc" }, limit, cursor });
}

export async function markPresent(ctx: Pick<PluginContext, "storage">, key: string): Promise<void> {
	const store = refs(ctx);
	const doc = await store.get(key);
	if (doc?.missing) await store.put(key, { ...doc, missing: false });
}
