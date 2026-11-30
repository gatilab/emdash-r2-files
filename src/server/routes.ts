/**
 * Plugin routes (`/_emdash/api/plugins/r2-files/<route>`), all private.
 *
 * Uploads don't go through here: the admin and scripts post to the media
 * provider route (`/_emdash/api/media/providers/<id>`), which needs only
 * `media:upload` and works with an API token scoped `media:write`.
 */
import { PluginRouteError } from "emdash";
import type { PluginContext, RouteContext } from "emdash";

import { isSafeKey } from "../core/files.js";
import type { ResolvedOptions } from "../core/types.js";
import { BucketMissingError, getBucket, listFiles, storeFile, toRecord, UploadRejectedError, type ListQuery } from "./bucket.js";
import { markPresent, missingRefs, scanStatus, scanStep, startScan, topRefs, usageOf } from "./usage.js";

type Ctx = RouteContext<unknown>;

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

async function bucketOr400(o: ResolvedOptions) {
	try {
		return await getBucket(o.binding);
	} catch (err) {
		if (err instanceof BucketMissingError) throw new PluginRouteError("BUCKET_MISSING", err.message, 500);
		throw err;
	}
}

function keyFrom(input: unknown, o: ResolvedOptions): string {
	const key = str(obj(input).key);
	if (!isSafeKey(key, [o.prefix, ...o.legacyPrefixes])) throw new PluginRouteError("BAD_KEY", "Not a key in a managed prefix", 400);
	return key;
}

/** The legacy origin from settings, as an origin URL, or null. */
async function legacyOrigin(ctx: Pick<PluginContext, "settings">): Promise<string | null> {
	const raw = str(await ctx.settings.get<string>("legacy_origin"));
	if (!raw) return null;
	try {
		const u = new URL(raw);
		return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
	} catch {
		return null;
	}
}

async function fetchLegacy(ctx: Ctx, origin: string, key: string): Promise<Uint8Array> {
	const url = `${origin}/${key.split("/").map(encodeURIComponent).join("/")}`;
	const res = ctx.http ? await ctx.http.fetch(url) : await fetch(url);
	if (!res.ok) throw new PluginRouteError("FETCH_FAILED", `${res.status} from ${url}`, 502);
	return new Uint8Array(await res.arrayBuffer());
}

/** Schedule the background usage scan once per deployment of this version. */
export async function ensureCron(ctx: Pick<PluginContext, "kv" | "cron">): Promise<void> {
	if (!ctx.cron || (await ctx.kv.get<boolean>("state:cron:v1"))) return;
	await ctx.cron.schedule("usage-scan", { schedule: "*/15 * * * *" });
	await ctx.kv.set("state:cron:v1", true);
}

/** Cron: continue a running scan, or start one when the last finished over a day ago. */
export async function cronScan(ctx: PluginContext, o: ResolvedOptions): Promise<void> {
	const { active, last } = await scanStatus(ctx);
	if (!active) {
		const age = last?.finishedAt ? Date.now() - Date.parse(last.finishedAt) : Infinity;
		if (age < 24 * 3600 * 1000) return;
		await startScan(ctx);
	}
	await scanStep(ctx, o, 5);
}

export function createRoutes(o: ResolvedOptions) {
	const reader = {
		config: async (ctx: Ctx) => ({
			providerId: o.providerId,
			providerName: o.providerName,
			publicBase: o.publicBase,
			prefix: o.prefix,
			legacyPrefixes: o.legacyPrefixes,
			allowSvg: o.allowSvg,
			maxUploadBytes: o.maxUploadBytes,
			legacyOrigin: await legacyOrigin(ctx),
		}),

		"files/list": async (ctx: Ctx) => {
			const i = obj(ctx.input);
			const q: ListQuery = {
				scope: i.scope === "legacy" ? "legacy" : "uploads",
				query: str(i.query) || undefined,
				type: str(i.type) || undefined,
				offset: num(i.offset),
				limit: num(i.limit),
			};
			const result = await listFiles(await bucketOr400(o), o, q);
			const usage = await usageOf(ctx, result.items.map((r) => r.key));
			return { ...result, items: result.items.map((r) => ({ ...r, usage: usage.get(r.key)?.count ?? 0 })) };
		},

		"files/get": async (ctx: Ctx) => {
			const key = keyFrom(ctx.input, o);
			const head = await (await bucketOr400(o)).head(key);
			const usage = (await usageOf(ctx, [key])).get(key);
			return { file: head ? toRecord(head, o) : null, entries: usage?.entries ?? [], missing: !head };
		},

		"usage/status": async (ctx: Ctx) => {
			const { active, last } = await scanStatus(ctx);
			const store = ctx.storage.refs!;
			return {
				active,
				last,
				referenced: await store.count({ managed: true }),
				missing: await store.count({ missing: true }),
			};
		},

		"usage/missing": async (ctx: Ctx) => {
			const page = await missingRefs(ctx, 100, str(obj(ctx.input).cursor) || undefined);
			return { items: page.items.map((x) => x.data), cursor: page.hasMore ? page.cursor : undefined };
		},

		"usage/top": async (ctx: Ctx) => {
			const page = await topRefs(ctx, 100, str(obj(ctx.input).cursor) || undefined);
			return { items: page.items.map((x) => x.data), cursor: page.hasMore ? page.cursor : undefined };
		},
	};

	const editor = {
		"files/delete": async (ctx: Ctx) => {
			const key = keyFrom(ctx.input, o);
			const force = obj(ctx.input).force === true;
			const usage = (await usageOf(ctx, [key])).get(key);
			if (usage?.count && !force) {
				throw new PluginRouteError("IN_USE", `Used in ${usage.count} ${usage.count === 1 ? "entry" : "entries"}. Remove the links first, or delete anyway.`, 409, { entries: usage.entries });
			}
			await (await bucketOr400(o)).delete(key);
			return { deleted: key };
		},
	};

	const manager = {
		"usage/scan": async (ctx: Ctx) => {
			if (obj(ctx.input).restart === true) await startScan(ctx);
			return scanStep(ctx, o, 3);
		},

		/** Copy referenced files that are missing from the bucket from the legacy origin, up to 10 per call. */
		"rescue/run": async (ctx: Ctx) => {
			const origin = await legacyOrigin(ctx);
			if (!origin) throw new PluginRouteError("NO_ORIGIN", "Set the legacy origin in the plugin settings first.", 400);
			const bucket = await bucketOr400(o);
			const page = await missingRefs(ctx, 10);
			const results: Array<{ key: string; ok: boolean; error?: string }> = [];
			for (const { data } of page.items) {
				if (!data.managed) continue;
				try {
					const bytes = await fetchLegacy(ctx, origin, data.key);
					await storeFile(bucket, o, { filename: data.key.split("/").pop() ?? data.key, bytes, key: data.key, overwrite: true });
					await markPresent(ctx, data.key);
					results.push({ key: data.key, ok: true });
				} catch (err) {
					results.push({ key: data.key, ok: false, error: err instanceof Error ? err.message : String(err) });
				}
			}
			return { results, more: page.hasMore };
		},

		/** Store one file from the legacy origin at its original key. */
		"files/import": async (ctx: Ctx) => {
			const origin = await legacyOrigin(ctx);
			if (!origin) throw new PluginRouteError("NO_ORIGIN", "Set the legacy origin in the plugin settings first.", 400);
			const key = keyFrom(ctx.input, o);
			try {
				const bytes = await fetchLegacy(ctx, origin, key);
				const { record } = await storeFile(await bucketOr400(o), o, { filename: key.split("/").pop() ?? key, bytes, key, overwrite: true });
				await markPresent(ctx, key);
				return { file: record };
			} catch (err) {
				if (err instanceof UploadRejectedError) throw new PluginRouteError("REJECTED", err.message, 400);
				throw err;
			}
		},
	};

	return { reader, editor, manager };
}
