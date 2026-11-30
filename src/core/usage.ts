/**
 * Find bucket keys referenced in content. Content is Portable Text and
 * HTML sections stored as JSON, so this walks every string in an entry and
 * matches URLs on the public file host (and optional legacy hosts).
 */

export interface UsageMatcher {
	/** Public origins whose paths are bucket keys, e.g. https://r2.gatilab.com */
	hosts: string[];
	/** Root-relative path prefixes that are bucket keys on the site itself, e.g. /wp-content/uploads/ */
	relativePrefixes?: string[];
}

function hostRegex(hosts: string[]): RegExp | null {
	const names = hosts
		.map((h) => {
			try {
				return new URL(h.includes("//") ? h : `https://${h}`).host;
			} catch {
				return "";
			}
		})
		.filter(Boolean)
		.map((h) => h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
	if (!names.length) return null;
	return new RegExp(`(?:https?:)?\\/\\/(?:${names.join("|")})\\/([^\\s"'<>()\\\\]+)`, "gi");
}

function cleanKey(raw: string): string {
	let key = raw.split("#")[0]!.split("?")[0]!;
	key = key.replace(/&amp;$/, "").replace(/[.,;:]+$/, "");
	try {
		key = decodeURIComponent(key);
	} catch {
		/* keep as is */
	}
	return key.replace(/^\/+/, "");
}

/** Keys referenced in one string. */
export function keysInText(text: string, matcher: UsageMatcher): Set<string> {
	const out = new Set<string>();
	if (!text || text.length < 8) return out;
	const unescaped = text.replace(/\\\//g, "/");
	const re = hostRegex(matcher.hosts);
	if (re) for (const m of unescaped.matchAll(re)) {
		const key = cleanKey(m[1]!);
		if (key && key.includes(".")) out.add(key);
	}
	for (const prefix of matcher.relativePrefixes ?? []) {
		const p = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		const rel = new RegExp(`(?<![\\w/.:-])(${p}[^\\s"'<>()\\\\]+)`, "g");
		for (const m of unescaped.matchAll(rel)) {
			const key = cleanKey(m[1]!);
			if (key && key.includes(".")) out.add(key);
		}
	}
	return out;
}

/** Keys referenced anywhere in a JSON-like value. */
export function keysInValue(value: unknown, matcher: UsageMatcher, out = new Set<string>(), depth = 0): Set<string> {
	if (depth > 40 || value == null) return out;
	if (typeof value === "string") {
		for (const k of keysInText(value, matcher)) out.add(k);
	} else if (Array.isArray(value)) {
		for (const v of value) keysInValue(v, matcher, out, depth + 1);
	} else if (typeof value === "object") {
		for (const v of Object.values(value as Record<string, unknown>)) keysInValue(v, matcher, out, depth + 1);
	}
	return out;
}
