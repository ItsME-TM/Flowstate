"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { isAuthRetryableFetchError, type User } from "@supabase/supabase-js";
import { initialAuthLink, isCloudConfigured, supabase } from "@/lib/supabase";
import { friendlyAuthError, hasAuthLinkDetails, stripAuthLinkDetails } from "@/lib/authLinks";
import { deleteAccountErrorMessage } from "@/lib/accountDeletion";
import { StorageService } from "@/lib/storage";
import { hasUnsyncedData } from "@/lib/unsyncedData";

/**
 * One Supabase session for the whole app (Tasks, Kickboxing Dojo, every route).
 *
 * Auto-login: supabase-js keeps the session (access + refresh token) in localStorage and refreshes it
 * in the background, so a returning user is signed straight in, even offline, without seeing the
 * sign-in screen. We also remember the last signed-in email so the sign-in form is pre-filled.
 *
 * Offline with an expired access token, supabase-js can't refresh it and reports no session, but it
 * keeps the saved session for later. Then the saved account is used "provisionally": the app opens
 * with this device's data, and cloud sync waits (sessionLive is false) until the token is refreshed
 * once the connection is back.
 */

export interface AuthResult {
  ok: boolean;
  message?: string;
}

/** Runs before sign-out, e.g. to upload unsaved changes and clear this account's local data. */
export interface SignOutHandler {
  /** Upload what's waiting. Throws when it couldn't. */
  upload: () => Promise<void> | void;
  /** Forget this account's data on the screen, once signing out is certain. */
  clear?: () => void;
}

interface AuthContextValue {
  cloudConfigured: boolean;
  user: User | null;
  /**
   * True when the server will accept requests for `user` (a real, refreshed session). False while the
   * app runs offline on a saved account whose token couldn't be refreshed yet: don't sync then.
   */
  sessionLive: boolean;
  /** False until the cached session has been read (show a splash, not the sign-in screen). */
  authReady: boolean;
  /** User chose "Continue offline" for this browser session. */
  offlineMode: boolean;
  lastEmail: string;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (email: string, password: string) => Promise<AuthResult>;
  sendPasswordReset: (email: string) => Promise<AuthResult>;
  /** Sends the sign-up confirmation email again. */
  resendConfirmation: (email: string) => Promise<AuthResult>;
  /** True after a "reset your password" link signed the user in: ask for a new password first. */
  passwordRecovery: boolean;
  /** Sets a new password for the signed-in account and signs out its other devices. */
  updatePassword: (password: string) => Promise<AuthResult>;
  /**
   * Deletes the signed-in account and everything in it, after checking its password again, then
   * clears this device. The admin account can't be deleted this way.
   */
  deleteAccount: (password: string) => Promise<AuthResult>;
  /** An email link that didn't work (expired or already used), in plain words. */
  linkError: string | null;
  dismissLinkError: () => void;
  signOut: () => Promise<void>;
  continueOffline: () => void;
  /** Leave offline mode and show the sign-in screen. */
  requestSignIn: () => void;
  registerSignOutHandler: (handler: SignOutHandler) => () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

// sessionStorage: "continue offline" lasts until the tab/app is closed, then the sign-in screen
// shows again (the old localStorage flag hid sign-in forever, so most devices never synced).
const OFFLINE_KEY = "flowstate_offline_session_v1";
const LAST_EMAIL_KEY = "flowstate_last_email_v1";

function readSessionFlag(key: string): boolean {
  try {
    return sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function readLocal(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage full or blocked: not critical */
  }
}

/**
 * The device cache (tasks, pages, Dojo progress) is shared by everyone who uses this browser.
 * Before a signed-in account is shown, make sure the cache is theirs: if another account left
 * data here, wipe it so it is neither shown to nor uploaded into the new account.
 * Data made offline before any sign-in (no owner yet) is kept and joins the first account.
 */
function claimLocalCache(userId: string) {
  const owner = StorageService.getCacheOwner();
  if (owner && owner !== userId) StorageService.clearAllLocalData();
  StorageService.setCacheOwner(userId);
}

/** The account of the session supabase-js saved on this device, even if its token has expired. */
function readStoredSessionUser(): User | null {
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !/^sb-.+-auth-token$/.test(key)) continue;
      const parsed = JSON.parse(localStorage.getItem(key) ?? "null") as { user?: User; refresh_token?: string } | null;
      if (parsed?.user?.id && parsed.refresh_token) return parsed.user;
    }
  } catch {
    /* unreadable: treat as signed out */
  }
  return null;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  // Saved account used while offline before its token could be refreshed (see the note above).
  const [provisionalUser, setProvisionalUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!isCloudConfigured);
  const [offlineMode, setOfflineMode] = useState(false);
  const [lastEmail, setLastEmail] = useState("");
  const [passwordRecovery, setPasswordRecovery] = useState(initialAuthLink.kind === "recovery");
  const [linkError, setLinkError] = useState<string | null>(
    initialAuthLink.kind === "error" ? initialAuthLink.message : null
  );
  const signOutHandlers = useRef(new Set<SignOutHandler>());

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setOfflineMode(readSessionFlag(OFFLINE_KEY));
      setLastEmail(readLocal(LAST_EMAIL_KEY));
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // An email link that failed leaves its error in the address bar: clean it so a reload or a
  // bookmark doesn't show the message again.
  useEffect(() => {
    if (initialAuthLink.kind !== "error" || !hasAuthLinkDetails(window.location.href)) return;
    window.history.replaceState(window.history.state, "", stripAuthLinkDetails(window.location.href));
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (cancelled) return;
        const sessionUser = data.session?.user ?? null;
        if (sessionUser) claimLocalCache(sessionUser.id);
        setUser(sessionUser);
        if (!sessionUser && initialAuthLink.kind === "recovery") {
          // The reset link didn't sign anyone in (expired or already used).
          setPasswordRecovery(false);
          setLinkError("That reset link has expired or was already used. Ask for a new one below.");
        }
        if (!sessionUser && error && isAuthRetryableFetchError(error)) {
          // No connection to refresh an expired token: open on the saved account anyway.
          const saved = readStoredSessionUser();
          if (saved) {
            claimLocalCache(saved.id);
            setProvisionalUser(saved);
          }
        }
      })
      .catch((error) => console.error("Reading the saved session failed:", error))
      .finally(() => {
        if (!cancelled) setAuthReady(true);
      });

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      const nextUser = session?.user ?? null;
      if (event === "PASSWORD_RECOVERY") setPasswordRecovery(true);
      if (event === "SIGNED_OUT") setPasswordRecovery(false);
      if (nextUser) claimLocalCache(nextUser.id);
      if (nextUser || event === "SIGNED_OUT") setProvisionalUser(null);
      // Keep the same object while the account doesn't change, so token refreshes don't
      // restart every effect that depends on the user.
      setUser((previous) => (previous?.id === nextUser?.id && previous ? previous : nextUser));
      if (nextUser?.email) {
        writeLocal(LAST_EMAIL_KEY, nextUser.email);
        setLastEmail(nextUser.email);
      }
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  // Back online while running on a saved account: refresh its token so cloud sync can start.
  useEffect(() => {
    if (!supabase || !provisionalUser || user) return;
    const client = supabase;
    let busy = false;
    const retry = async () => {
      if (busy || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
      busy = true;
      try {
        const { data, error } = await client.auth.getSession();
        if (data.session?.user) {
          setUser(data.session.user);
          setProvisionalUser(null);
        } else if (error && !isAuthRetryableFetchError(error)) {
          // The server refused the saved session (signed out elsewhere, password changed): sign in again.
          setProvisionalUser(null);
        }
      } catch (error) {
        console.error("Refreshing the saved session failed:", error);
      } finally {
        busy = false;
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void retry();
    };
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => void retry(), 30_000);
    return () => {
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [provisionalUser, user]);

  const signIn = useCallback(async (email: string, password: string): Promise<AuthResult> => {
    if (!supabase) return { ok: false, message: "Cloud sync is not configured." };
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      return error ? { ok: false, message: friendlyAuthError(error.message, error.code) } : { ok: true };
    } catch (error) {
      return { ok: false, message: friendlyAuthError(error instanceof Error ? error.message : String(error)) };
    }
  }, []);

  const signUp = useCallback(async (email: string, password: string): Promise<AuthResult> => {
    if (!supabase) return { ok: false, message: "Cloud sync is not configured." };
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        // Send the confirmation link back to the site the user signed up on (must be allowed in Supabase)
        options: { emailRedirectTo: window.location.origin },
      });
      if (error) return { ok: false, message: friendlyAuthError(error.message, error.code) };
      if (!data.session) {
        // Supabase gives the same answer when the email already has an account, so don't claim one was made.
        return { ok: true, message: "Check your email for a link to confirm your account (look in spam too), then sign in." };
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, message: friendlyAuthError(error instanceof Error ? error.message : String(error)) };
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string): Promise<AuthResult> => {
    if (!supabase) return { ok: false, message: "Cloud sync is not configured." };
    if (!email.trim()) return { ok: false, message: "Type your email first." };
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin,
      });
      if (error) return { ok: false, message: friendlyAuthError(error.message, error.code) };
    } catch (error) {
      return { ok: false, message: friendlyAuthError(error instanceof Error ? error.message : String(error)) };
    }
    // Same words whether or not the email has an account, so nobody can use this to check who signed up.
    return { ok: true, message: "If that email has an account, a reset link is on its way. Check your inbox and spam." };
  }, []);

  const resendConfirmation = useCallback(async (email: string): Promise<AuthResult> => {
    if (!supabase) return { ok: false, message: "Cloud sync is not configured." };
    if (!email.trim()) return { ok: false, message: "Type your email first." };
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: email.trim(),
        options: { emailRedirectTo: window.location.origin },
      });
      if (error) return { ok: false, message: friendlyAuthError(error.message, error.code) };
      return { ok: true, message: "Confirmation email sent again. Check your inbox and spam." };
    } catch (error) {
      return { ok: false, message: friendlyAuthError(error instanceof Error ? error.message : String(error)) };
    }
  }, []);

  const updatePassword = useCallback(async (password: string): Promise<AuthResult> => {
    if (!supabase) return { ok: false, message: "Cloud sync is not configured." };
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) return { ok: false, message: friendlyAuthError(error.message, error.code) };
    } catch (error) {
      return { ok: false, message: friendlyAuthError(error instanceof Error ? error.message : String(error)) };
    }
    // Anyone still signed in elsewhere with the old password is signed out. This device stays in.
    try {
      await supabase.auth.signOut({ scope: "others" });
    } catch (error) {
      console.error("Signing out other devices failed:", error);
    }
    setPasswordRecovery(false);
    return { ok: true, message: "Password changed. Other devices were signed out." };
  }, []);

  const accountEmail = (user ?? provisionalUser)?.email ?? "";
  const deleteAccount = useCallback(
    async (password: string): Promise<AuthResult> => {
      if (!supabase) return { ok: false, message: "Cloud sync is not configured." };
      if (!accountEmail) return { ok: false, message: "Sign in first." };
      if (!password) return { ok: false, message: "Type your password to confirm." };
      try {
        // Ask for the password again, so a phone left signed in can't delete the account.
        const { error: checkError } = await supabase.auth.signInWithPassword({ email: accountEmail, password });
        if (checkError) {
          return {
            ok: false,
            message:
              checkError.code === "invalid_credentials"
                ? "That password isn't right. Nothing was deleted."
                : friendlyAuthError(checkError.message, checkError.code),
          };
        }
        const { error } = await supabase.rpc("delete_my_account");
        if (error) return { ok: false, message: deleteAccountErrorMessage(error) };
      } catch (error) {
        return { ok: false, message: friendlyAuthError(error instanceof Error ? error.message : String(error)) };
      }
      // The account is gone: clear this device without uploading anything first.
      signOutHandlers.current.forEach((handler) => handler.clear?.());
      try {
        await supabase.auth.signOut({ scope: "local" });
      } catch (error) {
        console.error("Signing out after deleting the account failed:", error);
      }
      StorageService.clearAllLocalData();
      setUser(null);
      setProvisionalUser(null);
      return { ok: true, message: "Your account and everything in it were deleted." };
    },
    [accountEmail]
  );

  const dismissLinkError = useCallback(() => setLinkError(null), []);

  const accountId = (user ?? provisionalUser)?.id ?? null;
  const signOut = useCallback(async () => {
    const handlers = [...signOutHandlers.current];
    let uploadFailed = false;
    for (const handler of handlers) {
      try {
        await handler.upload();
      } catch (error) {
        uploadFailed = true;
        console.error("Upload before sign-out failed:", error);
      }
    }
    // Signing out clears this device, so say so while there's still something only this device has.
    if (accountId && (uploadFailed || hasUnsyncedData(accountId))) {
      const leave = window.confirm(
        "Some changes on this device haven't been uploaded yet. If you sign out now, they will be lost.\n\nTo keep them, tap Cancel, connect to the internet and wait for the sync to finish.\n\nSign out anyway?"
      );
      if (!leave) return;
    }
    handlers.forEach((handler) => handler.clear?.());
    if (supabase) await supabase.auth.signOut();
    // Don't leave this account's tasks, pages or training data on the device for the next person.
    StorageService.clearAllLocalData();
    setUser(null);
    setProvisionalUser(null);
  }, [accountId]);

  const continueOffline = useCallback(() => {
    try {
      sessionStorage.setItem(OFFLINE_KEY, "1");
    } catch {
      /* ignore */
    }
    setOfflineMode(true);
  }, []);

  const requestSignIn = useCallback(() => {
    try {
      sessionStorage.removeItem(OFFLINE_KEY);
    } catch {
      /* ignore */
    }
    setOfflineMode(false);
  }, []);

  const registerSignOutHandler = useCallback((handler: SignOutHandler) => {
    signOutHandlers.current.add(handler);
    return () => {
      signOutHandlers.current.delete(handler);
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      cloudConfigured: isCloudConfigured,
      user: user ?? provisionalUser,
      sessionLive: !!user,
      authReady,
      offlineMode,
      lastEmail,
      signIn,
      signUp,
      sendPasswordReset,
      resendConfirmation,
      passwordRecovery,
      updatePassword,
      deleteAccount,
      linkError,
      dismissLinkError,
      signOut,
      continueOffline,
      requestSignIn,
      registerSignOutHandler,
    }),
    [
      user,
      provisionalUser,
      authReady,
      offlineMode,
      lastEmail,
      signIn,
      signUp,
      sendPasswordReset,
      resendConfirmation,
      passwordRecovery,
      updatePassword,
      deleteAccount,
      linkError,
      dismissLinkError,
      signOut,
      continueOffline,
      requestSignIn,
      registerSignOutHandler,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
}
