/**
 * Config-time media provider descriptor. EmDash registers media providers
 * from `emdash({ mediaProviders: [...] })`, not from plugins, so the site
 * adds this next to the plugin with the same options.
 */
import type { MediaProviderDescriptor } from "emdash/media";

import { resolveOptions, type R2FilesOptions } from "./core/types.js";

const ICON = `data:image/svg+xml,${encodeURIComponent(
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
)}`;

export function r2FilesProvider(options: R2FilesOptions): MediaProviderDescriptor<R2FilesOptions> {
	const o = resolveOptions(options);
	return {
		id: o.providerId,
		name: o.providerName,
		icon: ICON,
		entrypoint: "@gatilab/emdash-r2-files/provider-runtime",
		capabilities: { browse: true, search: true, upload: true, delete: true },
		config: options,
	};
}
