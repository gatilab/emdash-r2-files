/**
 * SVG sanitizer.
 *
 * EmDash keeps SVG out of the core library because nothing checks it at
 * upload and a script inside an SVG runs when the file is opened directly.
 * This removes everything that can execute or load something else, and
 * rejects what it can't make safe. Workers have no DOM, so it works on the
 * markup with an allowlist of elements and a denylist of attributes; it
 * errs on the side of removing too much.
 */

export class SvgRejectedError extends Error {}

const MAX_BYTES = 2 * 1024 * 1024;

/** Elements kept. Anything else is removed with its content. */
const ALLOWED_ELEMENTS = new Set([
	"svg", "g", "defs", "symbol", "use", "title", "desc", "metadata",
	"path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
	"text", "tspan", "textpath",
	"lineargradient", "radialgradient", "stop", "pattern", "clippath", "mask", "marker",
	"filter", "feblend", "fecolormatrix", "fecomponenttransfer", "fecomposite", "feconvolvematrix",
	"fediffuselighting", "fedisplacementmap", "fedistantlight", "fedropshadow", "feflood",
	"fefunca", "fefuncb", "fefuncg", "fefuncr", "fegaussianblur", "feimage", "femerge", "femergenode",
	"femorphology", "feoffset", "fepointlight", "fespecularlighting", "fespotlight", "fetile", "feturbulence",
	"image", "style", "switch", "view",
]);

/** Animation elements can rewrite href to javascript:, so they go entirely. */
const DROP_WITH_CONTENT = new Set(["script", "foreignobject", "iframe", "embed", "object", "audio", "video", "canvas", "handler", "listener", "animate", "animatemotion", "animatetransform", "set", "discard", "a"]);

export interface SanitizeResult {
	svg: string;
	removed: string[];
}

function removeElementBlock(input: string, tag: string, removed: string[]): string {
	// Paired and self-closing forms, case-insensitive, including namespaced (svg:script).
	const name = `(?:[a-z][\\w.-]*:)?${tag}`;
	const paired = new RegExp(`<${name}\\b[^>]*>[\\s\\S]*?<\\/${name}\\s*>`, "gi");
	const single = new RegExp(`<${name}\\b[^>]*\\/?>`, "gi");
	const closer = new RegExp(`<\\/${name}\\s*>`, "gi");
	let out = input.replace(paired, () => {
		removed.push(tag);
		return "";
	});
	out = out.replace(single, () => {
		removed.push(tag);
		return "";
	});
	return out.replace(closer, "");
}

function cleanUrl(value: string): string | null {
	const v = value.replace(/[\u0000- ]+/g, "").toLowerCase();
	if (v.startsWith("#")) return value;
	if (/^data:image\/(png|jpe?g|gif|webp|avif);base64,/.test(v)) return value;
	return null;
}

function cleanStyle(css: string, removed: string[]): string {
	let out = css;
	if (/@import/i.test(out)) {
		removed.push("@import");
		out = out.replace(/@import[^;]*;?/gi, "");
	}
	out = out.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (m, _q: string, url: string) => {
		if (cleanUrl(url) !== null) return m;
		removed.push("style url()");
		return "none";
	});
	if (/expression\s*\(|javascript:|behavior\s*:|-moz-binding/i.test(out)) {
		removed.push("style script");
		out = out.replace(/expression\s*\([^)]*\)|javascript:[^;"']*|behavior\s*:[^;"']*|-moz-binding\s*:[^;"']*/gi, "");
	}
	return out;
}

function cleanAttributes(attrs: string, removed: string[]): string {
	const out: string[] = [];
	const re = /([^\s=/>]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
	let m: RegExpExecArray | null;
	while ((m = re.exec(attrs))) {
		const name = m[1]!;
		const lower = name.toLowerCase();
		const value = m[3] ?? m[4] ?? m[5] ?? "";
		if (lower.startsWith("on")) {
			removed.push(name);
			continue;
		}
		if (lower === "href" || lower === "xlink:href" || lower === "src" || lower.endsWith(":href")) {
			const kept = cleanUrl(value);
			if (kept === null) {
				removed.push(`${name}=${value.slice(0, 40)}`);
				continue;
			}
		}
		if (lower === "style") {
			out.push(`${name}="${cleanStyle(value, removed).replace(/"/g, "&quot;")}"`);
			continue;
		}
		if (/javascript:|data:text\/html|vbscript:/i.test(value.replace(/\s+/g, ""))) {
			removed.push(name);
			continue;
		}
		if (m[2] === undefined) out.push(name);
		else out.push(`${name}="${value.replace(/"/g, "&quot;")}"`);
	}
	return out.length ? ` ${out.join(" ")}` : "";
}

/** Sanitize SVG markup. Throws SvgRejectedError when the input isn't a usable SVG. */
export function sanitizeSvg(input: string): SanitizeResult {
	if (input.length > MAX_BYTES) throw new SvgRejectedError("SVG is larger than 2 MB");
	const removed: string[] = [];
	let s = input.replace(/^﻿/, "");
	if (/<!ENTITY/i.test(s)) throw new SvgRejectedError("SVG declares XML entities, which aren't allowed");
	s = s.replace(/<!DOCTYPE[^>]*>/gi, () => {
		removed.push("doctype");
		return "";
	});
	s = s.replace(/<\?(?!xml\s)[\s\S]*?\?>/gi, () => {
		removed.push("processing instruction");
		return "";
	});
	s = s.replace(/<!--[\s\S]*?-->/g, "");
	s = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_m, inner: string) => inner.replace(/</g, "&lt;"));
	for (const tag of DROP_WITH_CONTENT) s = removeElementBlock(s, tag, removed);

	// Walk the remaining tags: drop unknown elements (keeping their children), clean attributes.
	s = s.replace(/<(\/?)([a-zA-Z][\w.:-]*)([^>]*?)(\/?)>/g, (_m, close: string, rawName: string, attrs: string, self: string) => {
		const local = rawName.toLowerCase().replace(/^[a-z][\w.-]*:/, "");
		if (!ALLOWED_ELEMENTS.has(local)) {
			removed.push(rawName);
			return "";
		}
		if (close) return `</${rawName}>`;
		return `<${rawName}${cleanAttributes(attrs, removed)}${self ? "/" : ""}>`;
	});

	// <style> contents.
	s = s.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi, (_m, open: string, css: string, end: string) => `${open}${cleanStyle(css, removed)}${end}`);

	const trimmed = s.trim();
	if (!/^(<\?xml[^>]*\?>\s*)?<svg[\s>]/i.test(trimmed) || !/<\/svg\s*>\s*$/i.test(trimmed)) {
		throw new SvgRejectedError("Not an SVG document");
	}
	return { svg: trimmed, removed: [...new Set(removed)] };
}

/** Width and height from the root element: width/height attributes, else the viewBox. */
export function svgSize(svg: string): { width?: number; height?: number } {
	const root = svg.match(/<svg\b([^>]*)>/i)?.[1] ?? "";
	const num = (name: string) => {
		const v = root.match(new RegExp(`\\b${name}\\s*=\\s*["']?\\s*([\\d.]+)(px)?\\s*["']?`, "i"));
		return v ? Math.round(Number(v[1])) : undefined;
	};
	let width = num("width");
	let height = num("height");
	if (!width || !height) {
		const vb = root.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
		if (vb) {
			width = width ?? Math.round(Number(vb[1]));
			height = height ?? Math.round(Number(vb[2]));
		}
	}
	return { width, height };
}
