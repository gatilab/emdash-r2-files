import { describe, expect, it } from "vitest";

import { buildKey, contentDisposition, extOf, fileType, isSafeKey, nextKey, publicUrl, safeFilename } from "../src/core/files.js";
import { imageSize } from "../src/core/dims.js";
import { sanitizeSvg, svgSize, SvgRejectedError } from "../src/core/svg.js";
import { keysInText, keysInValue } from "../src/core/usage.js";

describe("files", () => {
	it("slugs file names and keeps the extension", () => {
		expect(safeFilename("Client Rate Card (v2).DOCX")).toBe("client-rate-card-v2.docx");
		expect(safeFilename("../../etc/passwd")).toBe("passwd");
		expect(safeFilename("Résumé.pdf")).toBe("resume.pdf");
	});
	it("builds dated keys and next free keys", () => {
		expect(buildKey("static/files", "A B.zip", new Date(Date.UTC(2026, 10, 30)))).toBe("static/files/2026/11/a-b.zip");
		expect(nextKey("static/files/2026/11/a.zip")).toBe("static/files/2026/11/a-2.zip");
		expect(nextKey("static/files/2026/11/a-2.zip")).toBe("static/files/2026/11/a-3.zip");
	});
	it("only accepts keys inside managed prefixes", () => {
		const p = ["static/files/", "wp-content/uploads/"];
		expect(isSafeKey("static/files/2026/11/a.zip", p)).toBe(true);
		expect(isSafeKey("wp-content/uploads/2026/07/x.docx", p)).toBe(true);
		expect(isSafeKey("static/files/../secret", p)).toBe(false);
		expect(isSafeKey("/static/files/a.zip", p)).toBe(false);
		expect(isSafeKey("other/a.zip", p)).toBe(false);
	});
	it("knows types, dispositions and URLs", () => {
		expect(extOf("https://x.test/a/b.XLSX?v=1")).toBe("xlsx");
		expect(fileType("a.docx")?.kind).toBe("document");
		expect(fileType("a.exe")).toBeNull();
		expect(contentDisposition("Rate Card.docx")).toBe('attachment; filename="rate-card.docx"');
		expect(contentDisposition("chart.png")).toMatch(/^inline/);
		expect(publicUrl("https://r2.example.com/", "static/files/a b.zip")).toBe("https://r2.example.com/static/files/a%20b.zip");
	});
});

describe("svg sanitizer", () => {
	it("removes scripts, handlers, foreignObject and javascript links", () => {
		const dirty = `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" onload="alert(1)">
			<script>alert(1)</script><svg:script>x</svg:script>
			<a href="javascript:alert(1)"><rect width="5" height="5"/></a>
			<foreignObject><iframe src="https://evil.test"></iframe></foreignObject>
			<image href="https://evil.test/x.png"/><use xlink:href="#ok"/>
			<set attributeName="href" to="javascript:alert(1)"/>
			<rect style="fill:url(javascript:alert(1))" onclick="x()" width="1" height="1"/></svg>`;
		const { svg, removed } = sanitizeSvg(dirty);
		expect(svg).not.toMatch(/script|onload|onclick|foreignObject|iframe|javascript|evil\.test|<set/i);
		expect(svg).toContain('xlink:href="#ok"');
		expect(svg.startsWith("<?xml")).toBe(true);
		expect(removed.length).toBeGreaterThan(3);
	});
	it("rejects entities and non-SVG input", () => {
		expect(() => sanitizeSvg(`<!DOCTYPE svg [<!ENTITY x "y">]><svg></svg>`)).toThrow(SvgRejectedError);
		expect(() => sanitizeSvg("<html><body>hi</body></html>")).toThrow(SvgRejectedError);
	});
	it("keeps ordinary drawings intact", () => {
		const clean = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60"><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs><path d="M0 0h10" fill="url(#g)"/><text x="1" y="2">Hi &amp; bye</text></svg>`;
		const { svg, removed } = sanitizeSvg(clean);
		expect(svg).toBe(clean);
		expect(removed).toEqual([]);
		expect(svgSize(svg)).toEqual({ width: 120, height: 60 });
	});
});

describe("image size", () => {
	it("reads PNG and GIF headers", () => {
		const png = new Uint8Array(32);
		png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x01, 0x2c, 0, 0, 0, 0xc8]);
		expect(imageSize(png)).toEqual({ width: 300, height: 200 });
		const gif = new Uint8Array(32);
		gif.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x40, 0x01, 0xf0, 0x00]);
		expect(imageSize(gif)).toEqual({ width: 320, height: 240 });
	});
});

describe("usage extraction", () => {
	const matcher = { hosts: ["https://r2.gatilab.com", "https://gatilab.com"], relativePrefixes: ["/wp-content/uploads/"] };
	it("finds keys on the file host, legacy host and relative paths", () => {
		const keys = keysInText(
			'<a href="https://r2.gatilab.com/static/files/2026/11/a.zip">A</a> <img src="/wp-content/uploads/2026/07/b.webp"> https://gatilab.com/wp-content/uploads/2026/05/c.csv?x=1 https://r2.gauravtiwari.org/wp-content/uploads/d.png',
			matcher,
		);
		expect([...keys].sort()).toEqual(["static/files/2026/11/a.zip", "wp-content/uploads/2026/05/c.csv", "wp-content/uploads/2026/07/b.webp"]);
	});
	it("walks Portable Text JSON", () => {
		const value = { content: [{ _type: "buttons", buttons: [{ url: "https:\\/\\/r2.gatilab.com\\/wp-content\\/uploads\\/2026\\/08\\/x.docx" }] }, { _type: "leadCapture", deliverableUrl: "https://r2.gatilab.com/wp-content/uploads/2026/07/y.zip" }] };
		expect([...keysInValue(value, matcher)].sort()).toEqual(["wp-content/uploads/2026/07/y.zip", "wp-content/uploads/2026/08/x.docx"]);
	});
});
