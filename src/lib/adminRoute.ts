// Where the Admin app opens. Admin (only for the admin account) holds three sections:
// Users (which apps each account may use), Requests (apps people asked for, to approve or
// reject) and Automations (how the automated jobs ran).
// They used to be two separate screens at ?mode=users and ?mode=automations; those old
// links and bookmarks now open the matching section of Admin.

export type AdminTab = "users" | "requests" | "automations";

export const ADMIN_TABS: AdminTab[] = ["users", "requests", "automations"];

export function isAdminTab(value: unknown): value is AdminTab {
  return value === "users" || value === "requests" || value === "automations";
}

/**
 * The Admin section an address asks for, or null when it doesn't ask for Admin.
 * `?mode=admin&tab=automations` opens Automations, `?mode=admin` opens Users,
 * and the old `?mode=users` / `?mode=automations` open those sections.
 */
export function adminTabFromParams(mode: string | null, tab: string | null): AdminTab | null {
  if (mode === "users" || mode === "automations") return mode;
  if (mode === "admin") return isAdminTab(tab) ? tab : "users";
  return null;
}

/** Address of an Admin section. */
export function adminHref(tab: AdminTab): string {
  return `/?mode=admin&tab=${tab}`;
}
