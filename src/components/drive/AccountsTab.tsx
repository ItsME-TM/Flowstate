"use client";

import { Link2, Loader2, ShieldCheck, Unlink } from "lucide-react";
import { CardSkeleton, CombinedStorage, StorageBar } from "@/components/drive/DriveBits";
import { SCOPE_EXPLAINERS } from "@/lib/masterDrive";
import { cn } from "@/lib/utils";
import type { MasterDrive } from "@/components/drive/useMasterDrive";

/** The linked Google accounts and their storage. */
export function AccountsTab({ drive }: { drive: MasterDrive }) {
  const { accounts, redirectUri, setupError, accountsError, busy, accountsById, linkedCount, connect, disconnect, forgetAll } = drive;

  return (
    <div className="space-y-3">
      {accountsError && <p className="text-xs text-red-300">{accountsError}</p>}
      {accounts === null && [0, 1, 2].map((i) => <CardSkeleton key={i} />)}
      {linkedCount > 1 && <CombinedStorage accounts={accounts} dots={accountsById} />}
      {(accounts ?? []).map((a) => (
        <div key={a.id} className="p-4 rounded-2xl bg-neutral-900/75 border border-neutral-800">
          <div className="flex items-start gap-2">
            <span className={cn("mt-1.5 w-2.5 h-2.5 rounded-full flex-shrink-0", accountsById.get(a.id)?.dot)} />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold truncate">{a.email}</p>
              {a.name && <p className="text-[11px] text-neutral-400 truncate">{a.name}</p>}
              {a.status === "reconnect" ? (
                <p className="mt-1 text-[11px] text-amber-300">{a.statusDetail ?? "Reconnect this account."}</p>
              ) : a.error ? (
                <p className="mt-1 text-[11px] text-red-300">{a.error}</p>
              ) : (
                <>
                  <StorageBar account={a} />
                  {!a.canManage && (
                    <p className="mt-1.5 text-[11px] text-amber-300">Reconnect to turn on rename, move and delete. Google will ask for full Drive access once.</p>
                  )}
                </>
              )}
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void connect(a.email)}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold disabled:opacity-50",
                a.status === "reconnect" || !a.canManage ? "bg-amber-500 text-neutral-950" : "bg-neutral-800 text-neutral-200"
              )}
            >
              {busy === `reconnect:${a.email}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />} Reconnect
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void disconnect(a)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-neutral-800 text-xs font-semibold text-red-300 disabled:opacity-50"
            >
              {busy === `unlink:${a.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Unlink className="w-3.5 h-3.5" />} Unlink
            </button>
          </div>
        </div>
      ))}

      <button
        type="button"
        disabled={!!busy || !!setupError}
        onClick={() => void connect()}
        className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-sm font-bold"
      >
        {busy === "connect" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />} Connect Google account
      </button>

      <div className="p-4 rounded-2xl bg-neutral-900/50 border border-neutral-800">
        <p className="text-xs font-semibold text-neutral-200 flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-emerald-400" /> What Master Drive asks Google for
        </p>
        <ul className="mt-2 space-y-1.5">
          {SCOPE_EXPLAINERS.map((s) => (
            <li key={s.scope} className="text-[11px] text-neutral-400">
              <span className="text-neutral-200 font-semibold">{s.label}.</span> {s.allows}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[11px] text-neutral-500">
          Sign-ins are kept encrypted on the server and never reach this phone. Only your Flow State account can open Master Drive. In Google&apos;s testing mode a sign-in
          lasts 7 days, then shows Reconnect here.
        </p>
        {redirectUri && <p className="mt-2 text-[11px] text-neutral-500 break-all">Redirect address for Google Cloud: {redirectUri}</p>}
      </div>

      {(accounts?.length ?? 0) > 0 && (
        <button type="button" disabled={!!busy} onClick={() => void forgetAll()} className="text-[11px] text-neutral-500 hover:text-red-300 disabled:opacity-50">
          Changed MASTER_DRIVE_KEY? Forget all accounts
        </button>
      )}
    </div>
  );
}
