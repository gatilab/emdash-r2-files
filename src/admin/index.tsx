/**
 * Admin entry (`@gatilab/emdash-r2-files/admin`). Page keys are paths under
 * /_emdash/admin/plugins/r2-files, matching `admin.pages` in the plugin.
 */
import type { PluginAdminExports } from "emdash";

import { FilesPage } from "./FilesPage.js";

export const pages: PluginAdminExports["pages"] = {
	"/": FilesPage,
};
