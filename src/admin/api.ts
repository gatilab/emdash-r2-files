/**
 * Admin client. Plugin routes are JSON POSTs; uploads go to the media
 * provider route as multipart. `apiFetch` adds the `X-EmDash-Request`
 * header private routes need; `parseApiResponse` unwraps `{ success, data }`.
 */
import { apiFetch, parseApiResponse } from "emdash/plugin-utils";

import type { FileRecord } from "../core/types.js";

export const PLUGIN_ID = "r2-files";
const API = "/_emdash/api";

async function call<T>(route: string, body: unknown, fallback: string): Promise<T> {
	const res = await apiFetch(`${API}/plugins/${PLUGIN_ID}/${route}`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body ?? {}),
	});
	return parseApiResponse<T>(res, fallback);
}

export interface Config {
	providerId: string;
	providerName: string;
	publicBase: string;
	prefix: string;
	legacyPrefixes: string[];
	allowSvg: boolean;
	maxUploadBytes: number;
	legacyOrigin: string | null;
}

export type ListedFile = FileRecord & { usage: number };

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
	managed: boolean;
	missing: boolean;
}

export interface ScanState {
	scanId: string;
	startedAt: string;
	collections: string[];
	index: number;
	entries: number;
	finishedAt?: string;
}

export const api = {
	config: () => call<Config>("config", {}, "Couldn't load the files settings"),
	list: (q: { scope: "uploads" | "legacy"; query?: string; type?: string; offset?: number; limit?: number }) =>
		call<{ items: ListedFile[]; total: number; truncated: boolean }>("files/list", q, "Couldn't list files"),
	get: (key: string) => call<{ file: FileRecord | null; entries: UsageEntry[]; missing: boolean }>("files/get", { key }, "Couldn't load the file"),
	remove: (key: string, force = false) => call<{ deleted: string }>("files/delete", { key, force }, "Couldn't delete the file"),
	status: () => call<{ active: ScanState | null; last: ScanState | null; referenced: number; missing: number }>("usage/status", {}, "Couldn't load the usage index"),
	scan: (restart = false) => call<ScanState>("usage/scan", { restart }, "The usage scan failed"),
	missing: () => call<{ items: RefDoc[] }>("usage/missing", {}, "Couldn't list missing files"),
	rescue: () => call<{ results: Array<{ key: string; ok: boolean; error?: string }>; more: boolean }>("rescue/run", {}, "Rescue failed"),
	async upload(providerId: string, file: File, alt?: string): Promise<{ id: string; filename: string }> {
		const form = new FormData();
		form.append("file", file, file.name);
		if (alt) form.append("alt", alt);
		const res = await apiFetch(`${API}/media/providers/${encodeURIComponent(providerId)}`, { method: "POST", body: form });
		const data = await parseApiResponse<{ item: { id: string; filename: string } }>(res, `Couldn't upload ${file.name}`);
		return data.item;
	},
};

export function errorMessage(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}
