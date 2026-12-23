"use client";

import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Mic,
  MicOff,
  Sparkles,
  X,
  Check,
  Clock,
  Calendar,
  Plus,
} from "lucide-react";
import { Priority, Project } from "@/types/flowstate";
import { getFormattedDate } from "@/lib/storage";
import { useVisualViewportStyle, scrollFocusedIntoView } from "@/lib/useVisualViewport";
import { IOS_EASE, modalVariants, SPRING_BOUNCE } from "@/lib/animations";
import { callAi } from "@/lib/aiClient";

interface ExtractedTaskItem {
  id: string;
  title: string;
  durationMinutes: number;
  dueDate: string;
  priority: Priority;
  selected: boolean;
}

interface RambleModalProps {
  isOpen: boolean;
  onClose: () => void;
  projects: Project[];
  onBatchAdd: (
    tasks: Array<{
      title: string;
      durationMinutes?: number;
      dueDate?: string;
      priority?: Priority;
      projectId?: string;
    }>
  ) => void;
}

/** The parts of the browser's speech recognition used here (TypeScript has no types for it). */
interface SpeechRecognizer {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function RambleModal({
  isOpen,
  onClose,
  onBatchAdd,
}: RambleModalProps) {
  const vvStyle = useVisualViewportStyle(isOpen);
  const [isRecording, setIsRecording] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [isParsing, setIsParsing] = useState(false);
  const [extractedTasks, setExtractedTasks] = useState<ExtractedTaskItem[]>([]);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognizer | null>(null);

  // Initialize Web Speech API
  useEffect(() => {
    if (typeof window !== "undefined") {
      const speechWindow = window as unknown as Record<string, (new () => SpeechRecognizer) | undefined>;
      const SpeechRecognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;

      if (SpeechRecognition) {
        const recognition = new SpeechRecognition();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = "en-US";

        recognition.onresult = (event) => {
          let currentTranscript = "";
          for (let i = 0; i < event.results.length; i++) {
            currentTranscript += event.results[i][0].transcript + " ";
          }
          setTranscript(currentTranscript.trim());
        };

        recognition.onerror = (err) => {
          console.warn("Speech recognition error:", err);
          setIsRecording(false);
        };

        recognition.onend = () => {
          setIsRecording(false);
        };

        recognitionRef.current = recognition;
      }
    }
  }, []);

  const toggleRecording = () => {
    if (!recognitionRef.current) {
      alert("Speech recognition is not supported in this browser. You can type or paste your brain dump directly!");
      return;
    }

    if (isRecording) {
      recognitionRef.current.stop();
      setIsRecording(false);
    } else {
      try {
        recognitionRef.current.start();
        setIsRecording(true);
      } catch (e) {
        console.error("Failed to start speech recognition:", e);
      }
    }
  };

  // Smart AI + client-side NLP fallback parser for brain dump text
  const parseActionItems = async () => {
    if (!transcript.trim()) return;
    setIsParsing(true);

    type AiTask = { title?: string; durationMinutes?: number; dueDateOffsetDays?: number; priority?: number };
    setAiNote(null);
    const ai = await callAi<{ tasks?: AiTask[] }>({ action: "ramble", text: transcript }, { onLimit: setAiNote });
    if (ai && Array.isArray(ai.tasks) && ai.tasks.length > 0) {
      const mapped: ExtractedTaskItem[] = ai.tasks.map((t, idx) => ({
        id: "ai-extracted-" + idx + "-" + Date.now(),
        title: t.title || `Action item ${idx + 1}`,
        durationMinutes: typeof t.durationMinutes === "number" ? Math.max(5, t.durationMinutes) : 25,
        dueDate: getFormattedDate(typeof t.dueDateOffsetDays === "number" ? t.dueDateOffsetDays : 0),
        priority: (t.priority && [1, 2, 3, 4].includes(t.priority) ? t.priority : 3) as Priority,
        selected: true,
      }));
      setExtractedTasks(mapped);
      setIsParsing(false);
      return;
    }

    // Client-side heuristic fallback
    const sentences = transcript
      .split(/(?:\. |\n| and then |; | also )/i)
      .map((s) => s.trim())
      .filter((s) => s.length > 5);

    const parsed: ExtractedTaskItem[] = sentences.map((sentence, idx) => {
      const lower = sentence.toLowerCase();

      // Extract duration
      let duration = 25;
      const durMatch = lower.match(/(\d+)\s*(?:min|minute|mins|m)\b/);
      const hourMatch = lower.match(/(\d+)\s*(?:hour|hours|hr|hrs|h)\b/);
      if (durMatch) {
        duration = parseInt(durMatch[1], 10);
      } else if (hourMatch) {
        duration = parseInt(hourMatch[1], 10) * 60;
      }

      // Extract date
      let dueDate = getFormattedDate(0);
      if (lower.includes("tomorrow")) {
        dueDate = getFormattedDate(1);
      } else if (lower.includes("next week")) {
        dueDate = getFormattedDate(7);
      }

      // Extract priority
      let priority: Priority = 3;
      if (
        lower.includes("urgent") ||
        lower.includes("asap") ||
        lower.includes("critical") ||
        lower.includes("priority 1") ||
        lower.includes("first thing")
      ) {
        priority = 1;
      } else if (lower.includes("important") || lower.includes("need to")) {
        priority = 2;
      }

      // Clean up title
      let cleanTitle = sentence
        .replace(/^(i need to|i have to|we must|please|remember to|don't forget to|gonna|need to|want to)\s+/i, "")
        .replace(/\s*(for \d+\s*(?:mins|minutes|hours|m|h))\b/i, "")
        .replace(/\s*(tomorrow|today|next week)\b/i, "")
        .trim();

      if (cleanTitle.length > 0) {
        cleanTitle = cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1);
      }

      return {
        id: "extracted-" + idx + "-" + Date.now(),
        title: cleanTitle || sentence,
        durationMinutes: duration,
        dueDate,
        priority,
        selected: true,
      };
    });

    setExtractedTasks(parsed);
    setIsParsing(false);
  };

  const toggleTaskSelection = (id: string) => {
    setExtractedTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, selected: !t.selected } : t))
    );
  };

  const handleCommitTasks = () => {
    const toAdd = extractedTasks
      .filter((t) => t.selected)
      .map((t) => ({
        title: t.title,
        durationMinutes: t.durationMinutes,
        dueDate: t.dueDate,
        priority: t.priority,
        projectId: "proj-inbox",
      }));

    if (toAdd.length > 0) {
      onBatchAdd(toAdd);
      onClose();
      setTranscript("");
      setExtractedTasks([]);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35, ease: IOS_EASE }}
          className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-0 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] sm:p-4 backdrop-blur-md"
          style={vvStyle}
          onClick={onClose}
        >
          <motion.div
            variants={modalVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-neutral-900 border border-neutral-800 p-4 sm:p-6 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] glass shadow-2xl flex flex-col max-h-full gpu-accelerated"
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-red-500/20 text-red-500 flex items-center justify-center">
                  <Mic className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Ramble Brain Dump</h3>
                  <p className="text-[11px] text-neutral-400">
                    Speak or type freely — FlowState will extract your tasks automatically
                  </p>
                </div>
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                transition={SPRING_BOUNCE}
                onClick={onClose}
                className="p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800"
              >
                <X className="w-4 h-4" />
              </motion.button>
            </div>

            {/* Transcript / Input Area */}
            <div
              onFocusCapture={scrollFocusedIntoView}
              className="py-4 flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4"
            >
              <div className="relative">
                <textarea
                  rows={4}
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  placeholder={
                    isRecording
                      ? "Listening... Speak your mind..."
                      : "Tap the microphone to speak, or type/paste your unfiltered thoughts here (e.g. 'I need to call Alex about Q4 metrics for 30 minutes tomorrow, then draft the contract asap')..."
                  }
                  className="w-full bg-neutral-950/70 border border-neutral-800 rounded-2xl p-4 text-sm text-white placeholder-neutral-500 outline-none focus:border-red-500/60 leading-relaxed resize-none transition-colors"
                />

                {/* Recording Pulse visualizer */}
                {isRecording && (
                  <div className="absolute top-3 right-3 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
                    <span className="text-[10px] font-bold text-red-400 uppercase tracking-wider">
                      Recording
                    </span>
                  </div>
                )}
              </div>

              {/* Actions: Record & Parse */}
              <div className="flex items-center justify-between gap-3">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.04 }}
                  whileTap={{ scale: 0.94 }}
                  transition={SPRING_BOUNCE}
                  onClick={toggleRecording}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-semibold transition-colors ${
                    isRecording
                      ? "bg-red-500 text-white animate-pulse"
                      : "bg-neutral-800 hover:bg-neutral-700 text-white"
                  }`}
                >
                  {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-red-400" />}
                  <span>{isRecording ? "Stop Listening" : "Start Speaking"}</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileHover={{ scale: 1.04 }}
                  whileTap={{ scale: 0.94 }}
                  transition={SPRING_BOUNCE}
                  onClick={parseActionItems}
                  disabled={!transcript.trim() || isParsing}
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-gradient-to-r from-red-500 to-amber-500 text-white text-xs font-semibold disabled:opacity-50 hover:brightness-110 transition-all shadow-md shadow-red-500/20"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{isParsing ? "Extracting..." : "Parse Action Items"}</span>
                </motion.button>
              </div>

              {aiNote && <p className="mt-3 text-[11px] leading-snug text-amber-400/90">{aiNote}</p>}

              {/* Extracted Tasks Preview */}
              {extractedTasks.length > 0 && (
                <div className="mt-4 pt-3 border-t border-neutral-800">
                  <div className="flex items-center justify-between text-xs mb-2">
                    <span className="font-semibold text-white">
                      Extracted Action Items ({extractedTasks.filter((t) => t.selected).length}/{extractedTasks.length})
                    </span>
                    <span className="text-neutral-500 text-[11px]">
                      Select to import
                    </span>
                  </div>

                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {extractedTasks.map((task) => (
                      <motion.div
                        key={task.id}
                        layout
                        transition={{ duration: 0.35, ease: IOS_EASE }}
                        onClick={() => toggleTaskSelection(task.id)}
                        className={`p-3 rounded-2xl border transition-colors cursor-pointer flex items-center justify-between gap-2.5 ${
                          task.selected
                            ? "bg-neutral-900 border-neutral-700 text-white"
                            : "bg-neutral-950/40 border-neutral-800/60 text-neutral-500 opacity-60"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <motion.div
                            whileTap={{ scale: 0.8 }}
                            transition={SPRING_BOUNCE}
                            className={`w-4 h-4 rounded-full border flex items-center justify-center flex-shrink-0 transition-colors ${
                              task.selected
                                ? "bg-red-500 border-red-500 text-white"
                                : "border-neutral-600"
                            }`}
                          >
                            {task.selected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                          </motion.div>
                          <span className="text-xs font-medium truncate">{task.title}</span>
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0 text-[10px] font-mono text-neutral-400">
                          <span className="flex items-center gap-0.5">
                            <Clock className="w-3 h-3 text-neutral-500" />
                            {task.durationMinutes}m
                          </span>
                          <span className="flex items-center gap-0.5 text-neutral-400">
                            <Calendar className="w-3 h-3 text-neutral-500" />
                            {task.dueDate}
                          </span>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Bottom commit button */}
            {extractedTasks.length > 0 && (
              <div className="pt-3 border-t border-neutral-800">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_BOUNCE}
                  onClick={handleCommitTasks}
                  className="w-full py-3 rounded-2xl bg-red-500 hover:bg-red-400 text-white text-xs font-bold shadow-lg shadow-red-500/25 flex items-center justify-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    Add {extractedTasks.filter((t) => t.selected).length} Tasks to Inbox
                  </span>
                </motion.button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
