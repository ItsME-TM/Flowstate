import { test } from "node:test";
import assert from "node:assert/strict";
import { deleteAccountErrorMessage } from "./accountDeletion.ts";

test("before the database file is run, nothing is deleted and it says so", () => {
  assert.match(deleteAccountErrorMessage({ code: "PGRST202" }), /isn't switched on yet/);
  assert.match(deleteAccountErrorMessage({ code: "42883" }), /isn't switched on yet/);
});

test("the admin is told it can't delete its own account here", () => {
  const message = deleteAccountErrorMessage({ code: "42501", message: "The admin account can't be deleted from the app" });
  assert.match(message, /admin account can't be deleted/);
});

test("a signed-out request asks to sign in again", () => {
  assert.match(deleteAccountErrorMessage({ code: "42501", message: "Sign in first" }), /Sign in again/);
});

test("anything else says nothing was deleted", () => {
  for (const error of [{ code: "08006" }, {}]) {
    assert.match(deleteAccountErrorMessage(error), /Nothing was deleted/);
  }
});
