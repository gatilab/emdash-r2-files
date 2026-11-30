/**
 * Image dimensions from the first bytes of a PNG, GIF, JPEG or WebP file,
 * so picked images carry width and height without decoding them.
 */

export function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
	const b = bytes;
	const u16be = (i: number) => (b[i]! << 8) | b[i + 1]!;
	const u16le = (i: number) => b[i]! | (b[i + 1]! << 8);
	const u24le = (i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);
	const u32be = (i: number) => ((b[i]! << 24) >>> 0) + (b[i + 1]! << 16) + (b[i + 2]! << 8) + b[i + 3]!;
	if (b.length < 24) return null;
	// PNG
	if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
		return { width: u32be(16), height: u32be(20) };
	}
	// GIF
	if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
		return { width: u16le(6), height: u16le(8) };
	}
	// WebP
	if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
		const chunk = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!);
		if (chunk === "VP8X" && b.length >= 30) return { width: u24le(24) + 1, height: u24le(27) + 1 };
		if (chunk === "VP8 " && b.length >= 30) return { width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff };
		if (chunk === "VP8L" && b.length >= 25) {
			const v = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24);
			return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 };
		}
		return null;
	}
	// JPEG: walk segments to a start-of-frame marker.
	if (b[0] === 0xff && b[1] === 0xd8) {
		let i = 2;
		while (i + 9 < b.length) {
			if (b[i] !== 0xff) {
				i++;
				continue;
			}
			const marker = b[i + 1]!;
			if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
				return { width: u16be(i + 7), height: u16be(i + 5) };
			}
			if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
				i += 2;
				continue;
			}
			i += 2 + u16be(i + 2);
		}
	}
	return null;
}
