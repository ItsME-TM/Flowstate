// Run: node --experimental-strip-types --test src/lib/authLinks.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MIN_PASSWORD_LENGTH,
  checkNewPassword,
  friendlyAuthError,
  hasAuthLinkDetails,
  readAuthLink,
  stripAuthLinkDetails,
} from "./authLinks.ts";

const SITE = "https://flowstate.example.app";

test("a reset email link is recognised", () => {
  const href = `${SITE}/#access_token=abc&expires_in=3600&refresh_token=def&token_type=bearer&type=recovery`;
  assert.deepEqual(readAuthLink(href), { kind: "recovery" });
});

test("a sign-up confirmation link is not a reset", () => {
  const href = `${SITE}/#access_token=abc&refresh_token=def&type=signup`;
  assert.deepEqual(readAuthLink(href), { kind: "none" });
});

test("a plain visit is nothing", () => {
  assert.deepEqual(readAuthLink(`${SITE}/books`), { kind: "none" });
  assert.deepEqual(readAuthLink("not a url"), { kind: "none" });
});

test("an expired link in the hash gives a friendly message", () => {
  const href = `${SITE}/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`;
  const link = readAuthLink(href);
  assert.equal(link.kind, "error");
  if (link.kind === "error") {
    assert.equal(link.code, "otp_expired");
    assert.match(link.message, /expired or was already used/);
  }
});

test("an expired reset link says reset link", () => {
  const link = readAuthLink(`${SITE}/?error=access_denied&error_code=otp_expired&type=recovery`);
  assert.equal(link.kind, "error");
  if (link.kind === "error") assert.match(link.message, /reset link/);
});

test("an unknown link error still gets plain words", () => {
  const link = readAuthLink(`${SITE}/#error=server_error`);
  assert.equal(link.kind, "error");
  if (link.kind === "error") assert.match(link.message, /didn't work/);
});

test("link details are spotted and removed, the page is kept", () => {
  const href = `${SITE}/kickboxing?error=access_denied&error_code=otp_expired&keep=1#error_description=x`;
  assert.equal(hasAuthLinkDetails(href), true);
  assert.equal(stripAuthLinkDetails(href), "/kickboxing?keep=1");
  assert.equal(hasAuthLinkDetails(`${SITE}/games?mode=list`), false);
});

test("new passwords need the minimum length and a matching repeat", () => {
  assert.equal(MIN_PASSWORD_LENGTH, 8);
  assert.match(checkNewPassword("short", "short") ?? "", /at least 8/);
  assert.match(checkNewPassword("        ", "        ") ?? "", /only spaces/);
  assert.match(checkNewPassword("longenough1", "longenough2") ?? "", /don't match/);
  assert.equal(checkNewPassword("longenough1", "longenough1"), null);
});

test("Supabase errors become plain words", () => {
  assert.equal(friendlyAuthError("Invalid login credentials"), "Wrong email or password.");
  assert.match(friendlyAuthError("Email not confirmed"), /Confirm your email/);
  assert.match(friendlyAuthError("User already registered"), /already has an account/);
  assert.match(friendlyAuthError("Email address not authorized", "email_address_not_authorized"), /email setup/);
  assert.match(friendlyAuthError("email rate limit exceeded", "over_email_send_rate_limit"), /in an hour/);
  assert.equal(
    friendlyAuthError("For security purposes, you can only request this after 42 seconds."),
    "Please wait 42 seconds, then try again."
  );
  assert.match(
    friendlyAuthError("New password should be different from the old password.", "same_password"),
    /current password/
  );
  assert.match(friendlyAuthError("Password is known to be weak", "weak_password"), /too easy/);
  assert.match(friendlyAuthError("Auth session missing!"), /run out/);
  assert.match(friendlyAuthError("Password update requires reauthentication", "reauthentication_needed"), /sign back in/);
  assert.match(friendlyAuthError("Failed to fetch"), /Can't reach/);
  assert.equal(friendlyAuthError("Something new"), "Something new");
});
