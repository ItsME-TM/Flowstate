import { test } from "node:test";
import assert from "node:assert/strict";
import { adminHref, adminTabFromParams, isAdminTab } from "./adminRoute.ts";

test("old Users and Automations links open those Admin sections", () => {
  assert.equal(adminTabFromParams("users", null), "users");
  assert.equal(adminTabFromParams("automations", null), "automations");
  // A stray tab on an old link doesn't change where it goes.
  assert.equal(adminTabFromParams("automations", "users"), "automations");
});

test("?mode=admin opens Users unless it names a known section", () => {
  assert.equal(adminTabFromParams("admin", null), "users");
  assert.equal(adminTabFromParams("admin", "automations"), "automations");
  assert.equal(adminTabFromParams("admin", "users"), "users");
  assert.equal(adminTabFromParams("admin", "requests"), "requests");
  assert.equal(adminTabFromParams("admin", "drive"), "users");
});

test("other addresses don't open Admin", () => {
  assert.equal(adminTabFromParams(null, null), null);
  assert.equal(adminTabFromParams("tasks", "automations"), null);
  assert.equal(adminTabFromParams("home", null), null);
});

test("section addresses", () => {
  assert.equal(adminHref("users"), "/?mode=admin&tab=users");
  assert.equal(adminHref("automations"), "/?mode=admin&tab=automations");
  assert.equal(adminTabFromParams("admin", new URLSearchParams(adminHref("automations").slice(2)).get("tab")), "automations");
  assert.ok(isAdminTab("users") && isAdminTab("automations") && !isAdminTab("admin"));
});
