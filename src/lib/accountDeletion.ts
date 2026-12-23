// Settings -> Account -> Delete my account. The database removes the account and everything in it
// (public.delete_my_account in supabase/account_and_ai_limit.sql); this turns its errors into
// plain words.

interface DbError {
  code?: string;
  message?: string;
}

/** What to tell the person when public.delete_my_account() refused or failed. */
export function deleteAccountErrorMessage(error: DbError): string {
  // PostgREST can't find the function (PGRST202), or Postgres doesn't have it (42883).
  if (error.code === "PGRST202" || error.code === "42883") {
    return "Deleting accounts isn't switched on yet. Nothing was deleted.";
  }
  if (error.code === "42501" && /admin/i.test(error.message ?? "")) {
    return "The admin account can't be deleted from the app. Nothing was deleted.";
  }
  if (error.code === "42501") return "Sign in again, then try once more. Nothing was deleted.";
  return "Couldn't delete the account just now. Nothing was deleted, so try again in a moment.";
}
