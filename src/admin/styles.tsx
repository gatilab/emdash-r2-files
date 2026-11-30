/**
 * Styles for the Files page. Kumo's CSS variables keep light and dark in
 * step with the admin; the `r2f-` prefix keeps them from colliding.
 */
const CSS = `
.r2f { --r2f-line: var(--color-kumo-line, rgba(127,127,127,.3)); --r2f-subtle: var(--text-color-kumo-subtle, inherit);
  --r2f-surface: var(--color-kumo-base, transparent); --r2f-tint: var(--color-kumo-tint, rgba(127,127,127,.08));
  --r2f-danger: var(--text-color-kumo-danger, #dc2626); --r2f-focus: var(--color-kumo-focus, #2563eb);
  --r2f-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; display: grid; gap: 1.25rem; min-width: 0; }
.r2f :where(h1,h2,h3,p,ul) { margin: 0; }
.r2f-title { font-size: 1.5rem; font-weight: 600; line-height: 1.25; }
.r2f-h2 { font-size: 1rem; font-weight: 600; }
.r2f-h3 { font-size: .9375rem; font-weight: 600; margin-top: 1rem !important; }
.r2f-help { font-size: .875rem; line-height: 1.45; color: var(--r2f-subtle); }
.r2f-empty { padding: 2rem 0; text-align: center; }
.r2f-mono { font-family: var(--r2f-mono); font-size: .8125rem; word-break: break-all; }
.r2f-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; }
.r2f-card { border: 1px solid var(--r2f-line); border-radius: .75rem; background: var(--r2f-surface); padding: 1.25rem; display: grid; gap: 1rem; min-width: 0; }
.r2f-row { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
.r2f-between { justify-content: space-between; }
.r2f-alert { border: 1px solid var(--r2f-danger); color: var(--r2f-danger); border-radius: .5rem; padding: .75rem 1rem; font-size: .875rem; }
.r2f-live:empty { display: none; }
.r2f-live { font-size: .875rem; padding: .5rem .75rem; border-radius: .5rem; background: var(--r2f-tint); }
.r2f-linkbtn, .r2f-name { background: none; border: 0; padding: 0; font: inherit; color: inherit; cursor: pointer; text-align: left; }
.r2f-linkbtn { text-decoration: underline; }
.r2f-name { font-weight: 600; word-break: break-word; }
.r2f-name:hover { text-decoration: underline; }
.r2f-drop { border: 2px dashed var(--r2f-line); border-radius: .75rem; padding: 1.5rem; display: flex; flex-wrap: wrap; gap: 1rem; align-items: center; justify-content: space-between; }
.r2f-drop-on { border-color: var(--r2f-focus); background: var(--r2f-tint); }
.r2f-toolbar { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
.r2f-tabs { display: inline-flex; border: 1px solid var(--r2f-line); border-radius: .5rem; overflow: hidden; margin-right: auto; }
.r2f-tab { background: none; border: 0; padding: .4rem .8rem; font: inherit; font-size: .875rem; cursor: pointer; color: inherit; }
.r2f-tab[aria-selected="true"] { background: var(--r2f-tint); font-weight: 600; }
.r2f-input { font: inherit; font-size: .875rem; padding: .4rem .6rem; border: 1px solid var(--r2f-line); border-radius: .5rem; background: transparent; color: inherit; min-width: 10rem; }
.r2f-input:focus-visible, .r2f-tab:focus-visible, .r2f-name:focus-visible { outline: 2px solid var(--r2f-focus); outline-offset: 2px; }
.r2f-list { list-style: none; padding: 0; display: grid; }
.r2f-item { display: grid; grid-template-columns: 56px minmax(0,1fr) auto; gap: .875rem; align-items: start; padding: .75rem 0; border-top: 1px solid var(--r2f-line); }
.r2f-item:first-child { border-top: 0; }
.r2f-thumb { width: 56px; height: 56px; object-fit: contain; border-radius: .375rem; background: var(--r2f-tint); }
.r2f-meta { display: grid; gap: .2rem; min-width: 0; }
.r2f-sub { font-size: .8125rem; color: var(--r2f-subtle); }
.r2f-actions { display: flex; flex-wrap: wrap; gap: .25rem; justify-content: flex-end; }
.r2f-usage { padding-left: 1.1rem; display: grid; gap: .25rem; font-size: .875rem; }
.r2f-pager { display: flex; align-items: center; justify-content: center; gap: .75rem; }
@media (max-width: 640px) { .r2f-item { grid-template-columns: 44px minmax(0,1fr); } .r2f-thumb { width: 44px; height: 44px; } .r2f-actions { grid-column: 1 / -1; justify-content: flex-start; } }
`;

export function Styles() {
	return <style>{CSS}</style>;
}
