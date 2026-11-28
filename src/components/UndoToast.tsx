"use client";

import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { RotateCcw, X } from "lucide-react";
import { IOS_EASE, SPRING_BOUNCE } from "@/lib/animations";

export interface UndoToastItem {
  id: string;
  message: string;
  onUndo: () => void;
}

interface UndoToastProps {
  toast: UndoToastItem | null;
  onDismiss: () => void;
}

export function UndoToast({ toast, onDismiss }: UndoToastProps) {
  return (
    <AnimatePresence>
      {toast && (
        <motion.div
          key={toast.id}
          initial={{ opacity: 0, y: 20, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.96 }}
          transition={{ duration: 0.22, ease: IOS_EASE }}
          className="fixed left-1/2 -translate-x-1/2 bottom-[calc(5.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-8 z-40 w-[calc(100%-2rem)] max-w-sm pointer-events-auto"
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-neutral-900/95 border border-neutral-800 glass shadow-2xl">
            <span className="text-xs font-medium text-neutral-200 truncate">
              {toast.message}
            </span>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                transition={SPRING_BOUNCE}
                onClick={() => {
                  toast.onUndo();
                  onDismiss();
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-500/15 border border-red-500/30 text-red-400 hover:bg-red-500/25 text-xs font-semibold transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Undo</span>
              </motion.button>
              <button
                type="button"
                onClick={onDismiss}
                className="p-1 rounded-full text-neutral-500 hover:text-white transition-colors"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
