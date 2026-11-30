/**
 * Files page (`/_emdash/admin/plugins/r2-files`).
 *
 * Upload (drop or pick, several at once), browse new uploads or legacy
 * files, search, copy the public URL or a Markdown link, see where a file
 * is used, delete safely. The Usage card runs the content scan and lists
 * referenced files missing from the bucket, with Rescue when a legacy
 * origin is set.
 */
import { Button } from "@cloudflare/kumo";
import * as React from "react";

import { FILE_TYPES, fileType, formatBytes, iconDataUri, isImageLike, isRaster } from "../core/files.js";
import { api, errorMessage, type Config, type ListedFile, type RefDoc, type ScanState, type UsageEntry } from "./api.js";
import { Styles } from "./styles.js";

const PAGE = 40;
const TYPES: Array<[string, string]> = [
	["", "All types"],
	["image/", "Images"],
	["vector", "SVG"],
	["document", "Documents"],
	["spreadsheet", "Spreadsheets"],
	["data", "CSV and data"],
	["presentation", "Presentations"],
	["archive", "ZIP"],
];

function preview(f: ListedFile): string {
	if (isRaster(f.key)) return `${f.url}?w=160`;
	if (isImageLike(f.key)) return f.url;
	return iconDataUri(f.key);
}

function fmtDate(iso: string): string {
	const d = new Date(iso);
	return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

async function copy(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		return false;
	}
}

export function FilesPage() {
	const [cfg, setCfg] = React.useState<Config | null>(null);
	const [error, setError] = React.useState<string | null>(null);
	const [notice, setNotice] = React.useState<string | null>(null);
	const [scope, setScope] = React.useState<"uploads" | "legacy">("uploads");
	const [query, setQuery] = React.useState("");
	const [type, setType] = React.useState("");
	const [offset, setOffset] = React.useState(0);
	const [data, setData] = React.useState<{ items: ListedFile[]; total: number; truncated: boolean } | null>(null);
	const [busy, setBusy] = React.useState(false);
	const [open, setOpen] = React.useState<string | null>(null);
	const [tick, setTick] = React.useState(0);

	React.useEffect(() => {
		api.config().then(setCfg, (e) => setError(errorMessage(e)));
	}, []);

	React.useEffect(() => {
		let live = true;
		setBusy(true);
		const t = setTimeout(() => {
			api
				.list({ scope, query: query || undefined, type: type || undefined, offset, limit: PAGE })
				.then((d) => live && setData(d), (e) => live && setError(errorMessage(e)))
				.finally(() => live && setBusy(false));
		}, query ? 250 : 0);
		return () => {
			live = false;
			clearTimeout(t);
		};
	}, [scope, query, type, offset, tick]);

	const flash = (text: string) => {
		setNotice(text);
		setTimeout(() => setNotice((n) => (n === text ? null : n)), 4000);
	};

	return (
		<div className="r2f">
			<Styles />
			<header className="r2f-head">
				<div>
					<h1 className="r2f-title">Files</h1>
					<p className="r2f-help">
						Downloads and graphics the media library doesn't take: ZIP, DOCX, XLSX, PPTX, CSV{cfg?.allowSvg ? ", SVG (sanitized)" : ""} and images.
						{cfg ? <> Served from <span className="r2f-mono">{cfg.publicBase}</span>.</> : null}
					</p>
				</div>
			</header>

			{error ? (
				<div className="r2f-alert" role="alert">
					{error} <button className="r2f-linkbtn" onClick={() => setError(null)}>Dismiss</button>
				</div>
			) : null}
			<div className="r2f-live" role="status" aria-live="polite">
				{notice}
			</div>

			{cfg ? <Uploader cfg={cfg} onDone={(n) => { flash(`${n} uploaded`); setScope("uploads"); setOffset(0); setTick((t) => t + 1); }} onError={setError} /> : null}

			<section className="r2f-card">
				<div className="r2f-toolbar">
					<div className="r2f-tabs" role="tablist" aria-label="Which files">
						<button role="tab" aria-selected={scope === "uploads"} className="r2f-tab" onClick={() => { setScope("uploads"); setOffset(0); }}>
							Uploads
						</button>
						{cfg?.legacyPrefixes.length ? (
							<button role="tab" aria-selected={scope === "legacy"} className="r2f-tab" onClick={() => { setScope("legacy"); setOffset(0); }}>
								Legacy files
							</button>
						) : null}
					</div>
					<label className="r2f-sr" htmlFor="r2f-q">Search files</label>
					<input id="r2f-q" className="r2f-input" type="search" placeholder="Search by name" value={query} onChange={(e) => { setQuery(e.target.value); setOffset(0); }} />
					<label className="r2f-sr" htmlFor="r2f-type">File type</label>
					<select id="r2f-type" className="r2f-input" value={type} onChange={(e) => { setType(e.target.value); setOffset(0); }}>
						{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
					</select>
				</div>

				{busy && !data ? <p className="r2f-help">Loading…</p> : null}
				{data && !data.items.length ? <p className="r2f-help r2f-empty">{query || type ? "No files match." : scope === "uploads" ? "No uploads yet. Drop files above." : "No legacy files."}</p> : null}
				{data && data.items.length && cfg ? (
					<ul className="r2f-list" aria-busy={busy}>
						{data.items.map((f) => (
							<li key={f.key} className="r2f-item">
								<img className="r2f-thumb" src={preview(f)} alt="" loading="lazy" width={56} height={56} />
								<div className="r2f-meta">
									<button className="r2f-name" onClick={() => setOpen(open === f.key ? null : f.key)} aria-expanded={open === f.key}>
										{f.filename}
									</button>
									<span className="r2f-sub r2f-mono">{f.key}</span>
									<span className="r2f-sub">
										{formatBytes(f.size)} · {fmtDate(f.uploaded)}
										{f.width && f.height ? ` · ${f.width}×${f.height}` : ""} · {f.usage ? `used in ${f.usage}` : "not linked"}
									</span>
									{open === f.key ? <Usage fileKey={f.key} /> : null}
								</div>
								<div className="r2f-actions">
									<Button size="sm" variant="secondary" onClick={async () => flash((await copy(f.url)) ? "URL copied" : f.url)}>
										Copy URL
									</Button>
									<Button size="sm" variant="ghost" onClick={async () => flash((await copy(`[${f.filename}](${f.url})`)) ? "Markdown link copied" : f.url)}>
										Markdown
									</Button>
									<Button
										size="sm"
										variant="ghost"
										onClick={async () => {
											const force = f.usage > 0;
											if (!confirm(force ? `${f.filename} is linked from ${f.usage} entr${f.usage === 1 ? "y" : "ies"}. Those links will break. Delete anyway?` : `Delete ${f.filename}? This can't be undone.`)) return;
											try {
												await api.remove(f.key, force);
												flash(`Deleted ${f.filename}`);
												setTick((t) => t + 1);
											} catch (e) {
												setError(errorMessage(e));
											}
										}}
									>
										Delete
									</Button>
								</div>
							</li>
						))}
					</ul>
				) : null}
				{data && data.total > PAGE ? (
					<nav className="r2f-pager" aria-label="Pages">
						<Button size="sm" variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Newer</Button>
						<span className="r2f-help">
							{offset + 1}–{Math.min(offset + PAGE, data.total)} of {data.total}
							{data.truncated ? "+" : ""}
						</span>
						<Button size="sm" variant="secondary" disabled={offset + PAGE >= data.total} onClick={() => setOffset(offset + PAGE)}>Older</Button>
					</nav>
				) : null}
			</section>

			{cfg ? <UsageCard cfg={cfg} onError={setError} onRescued={() => setTick((t) => t + 1)} /> : null}
		</div>
	);
}

function Uploader({ cfg, onDone, onError }: { cfg: Config; onDone: (n: number) => void; onError: (m: string) => void }) {
	const [drag, setDrag] = React.useState(false);
	const [progress, setProgress] = React.useState<string | null>(null);
	const input = React.useRef<HTMLInputElement>(null);
	const accept = Object.keys(FILE_TYPES)
		.filter((ext) => ext !== "svg" || cfg.allowSvg)
		.map((ext) => `.${ext}`)
		.join(",");

	/** The provider route reports every failure as a generic 500, so check what we can first. */
	const problem = (file: File): string | null => {
		const t = fileType(file.name);
		if (!t) return `${file.name}: this file type isn't allowed.`;
		if (t.kind === "vector" && !cfg.allowSvg) return `${file.name}: SVG uploads are turned off.`;
		if (file.size > cfg.maxUploadBytes) return `${file.name} is larger than ${Math.round(cfg.maxUploadBytes / 1024 / 1024)} MB.`;
		if (!file.size) return `${file.name} is empty.`;
		return null;
	};

	const run = async (files: FileList | File[]) => {
		const list = [...files];
		let ok = 0;
		for (const [i, file] of list.entries()) {
			setProgress(`Uploading ${i + 1} of ${list.length}: ${file.name}`);
			const bad = problem(file);
			if (bad) {
				onError(bad);
				continue;
			}
			try {
				await api.upload(cfg.providerId, file);
				ok++;
			} catch (e) {
				onError(errorMessage(e));
			}
		}
		setProgress(null);
		if (ok) onDone(ok);
	};

	return (
		<section
			className={`r2f-drop${drag ? " r2f-drop-on" : ""}`}
			onDragOver={(e) => {
				e.preventDefault();
				setDrag(true);
			}}
			onDragLeave={() => setDrag(false)}
			onDrop={(e) => {
				e.preventDefault();
				setDrag(false);
				if (e.dataTransfer.files.length) void run(e.dataTransfer.files);
			}}
		>
			<p className="r2f-help">{progress ?? `Drop files here, up to ${Math.round(cfg.maxUploadBytes / 1024 / 1024)} MB each. New files go to ${cfg.prefix}YYYY/MM/.`}</p>
			<input ref={input} className="r2f-sr" type="file" multiple accept={accept} onChange={(e) => e.target.files && void run(e.target.files)} />
			<Button variant="primary" onClick={() => input.current?.click()} disabled={!!progress}>
				Choose files
			</Button>
		</section>
	);
}

function Usage({ fileKey }: { fileKey: string }) {
	const [entries, setEntries] = React.useState<UsageEntry[] | null>(null);
	React.useEffect(() => {
		api.get(fileKey).then((r) => setEntries(r.entries), () => setEntries([]));
	}, [fileKey]);
	if (!entries) return <span className="r2f-sub">Loading usage…</span>;
	if (!entries.length) return <span className="r2f-sub">No content links to this file (as of the last scan).</span>;
	return (
		<ul className="r2f-usage">
			{entries.map((e) => (
				<li key={`${e.collection}:${e.id}`}>
					<a href={`/_emdash/admin/content/${encodeURIComponent(e.collection)}/${encodeURIComponent(e.id)}`}>{e.title || e.slug || e.id}</a>{" "}
					<span className="r2f-sub">
						{e.collection} · {e.status}
					</span>
				</li>
			))}
		</ul>
	);
}

function UsageCard({ cfg, onError, onRescued }: { cfg: Config; onError: (m: string) => void; onRescued: () => void }) {
	const [status, setStatus] = React.useState<{ active: ScanState | null; last: ScanState | null; referenced: number; missing: number } | null>(null);
	const [missing, setMissing] = React.useState<RefDoc[] | null>(null);
	const [working, setWorking] = React.useState<string | null>(null);

	const refresh = React.useCallback(async () => {
		try {
			setStatus(await api.status());
			setMissing((await api.missing()).items);
		} catch (e) {
			onError(errorMessage(e));
		}
	}, [onError]);
	React.useEffect(() => void refresh(), [refresh]);

	const scan = async () => {
		setWorking("Scanning content…");
		try {
			let s = await api.scan(true);
			while (!s.finishedAt) {
				setWorking(`Scanning ${s.collections[s.index] ?? ""} (${s.entries} entries so far)…`);
				s = await api.scan(false);
			}
		} catch (e) {
			onError(errorMessage(e));
		}
		setWorking(null);
		await refresh();
	};

	const rescue = async () => {
		setWorking("Fetching missing files…");
		try {
			let more = true;
			let fixed = 0;
			let failed = 0;
			while (more) {
				const r = await api.rescue();
				fixed += r.results.filter((x) => x.ok).length;
				failed += r.results.filter((x) => !x.ok).length;
				more = r.more && r.results.some((x) => x.ok);
				setWorking(`Fetched ${fixed}${failed ? `, ${failed} failed` : ""}…`);
			}
		} catch (e) {
			onError(errorMessage(e));
		}
		setWorking(null);
		onRescued();
		await refresh();
	};

	const last = status?.last?.finishedAt ? new Date(status.last.finishedAt).toLocaleString() : null;
	return (
		<section className="r2f-card">
			<div className="r2f-row r2f-between">
				<div>
					<h2 className="r2f-h2">Where files are used</h2>
					<p className="r2f-help">
						{status ? `${status.referenced} files linked from content, ${status.missing} missing from the bucket. ` : ""}
						{last ? `Last scan ${last}.` : "Not scanned yet."} A scan also runs daily.
					</p>
				</div>
				<div className="r2f-row">
					<Button variant="secondary" onClick={scan} disabled={!!working}>Scan content now</Button>
					{cfg.legacyOrigin && status?.missing ? <Button variant="primary" onClick={rescue} disabled={!!working}>Rescue missing</Button> : null}
				</div>
			</div>
			{working ? <p className="r2f-help" role="status">{working}</p> : null}
			{missing && missing.length ? (
				<>
					<h3 className="r2f-h3">Missing</h3>
					{!cfg.legacyOrigin ? <p className="r2f-help">Set a legacy origin in this plugin's settings to fetch these, or upload them again under the same name.</p> : null}
					<ul className="r2f-usage">
						{missing.map((m) => (
							<li key={m.key}>
								<span className="r2f-mono">{m.key}</span> <span className="r2f-sub">
									linked from {m.entries.slice(0, 3).map((e) => e.title || e.slug).join(", ")}
									{m.entries.length > 3 ? ` and ${m.entries.length - 3} more` : ""}
								</span>
							</li>
						))}
					</ul>
				</>
			) : null}
		</section>
	);
}
