"use client";

import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Award,
  Play,
  Flame,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Lesson, StanceMode } from "@/types/kickboxing";
import { MOVES } from "@/lib/kickboxingData";
import { FighterCanvas } from "./FighterCanvas";
import { playBoxingBell, playLessonCompleteChime, speakCoachCallout, stopCoachSpeech } from "@/lib/boxingAudio";
import { IOS_EASE, modalVariants, SPRING_BOUNCE } from "@/lib/animations";
import { cn } from "@/lib/utils";

interface LessonModalProps {
  lesson: Lesson | null;
  stance: StanceMode;
  onStanceChange: (s: StanceMode) => void;
  isAlreadyCompleted: boolean;
  onClose: () => void;
  onComplete: (lesson: Lesson) => void;
}

type LessonStep = "learn" | "quiz" | "drill" | "done";

export function LessonModal({
  lesson,
  stance,
  onStanceChange,
  isAlreadyCompleted,
  onClose,
  onComplete,
}: LessonModalProps) {
  const [step, setStep] = useState<LessonStep>("learn");
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [quizChecked, setQuizChecked] = useState(false);
  const [drillRunning, setDrillRunning] = useState(false);
  const [drillRemaining, setDrillRemaining] = useState(25);
  const [soundEnabled, setSoundEnabled] = useState(true);

  useEffect(() => {
    if (!lesson) return;
    const frame = window.requestAnimationFrame(() => {
      setStep("learn");
      setSelectedOption(null);
      setQuizChecked(false);
      setDrillRunning(false);
      setDrillRemaining(lesson.drillSeconds);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      stopCoachSpeech();
    };
  }, [lesson]);

  useEffect(() => {
    if (!drillRunning || !lesson) return;
    const timer = window.setInterval(() => {
      setDrillRemaining((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          setDrillRunning(false);
          playLessonCompleteChime(soundEnabled);
          setStep("done");
          onComplete(lesson);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [drillRunning, lesson, soundEnabled, onComplete]);

  if (!lesson) return null;

  const moves = lesson.moveIds.map((id) => MOVES[id]).filter(Boolean);
  const stepIndex = step === "learn" ? 1 : step === "quiz" ? 2 : 3;
  const quizCorrect = selectedOption === lesson.quiz.correctIndex;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.25, ease: IOS_EASE }}
        className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-center justify-center p-0 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] sm:p-4 backdrop-blur-md"
        onClick={onClose}
      >
        <motion.div
          variants={modalVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-neutral-900 border border-neutral-800 shadow-2xl flex flex-col max-h-full sm:max-h-[90dvh] overflow-hidden"
        >
          {/* Top Lesson Progress Bar */}
          <div className="flex items-center justify-between gap-3 px-4 sm:px-5 pt-4 pb-3 border-b border-neutral-800/80 flex-shrink-0">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 mb-1.5">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className={cn(
                      "h-1.5 flex-1 rounded-full transition-colors duration-300",
                      step === "done" || n <= stepIndex ? "bg-red-500" : "bg-neutral-800"
                    )}
                  />
                ))}
              </div>
              <p className="text-sm font-bold text-white truncate">{lesson.title}</p>
            </div>

            <div className="flex items-center gap-1 flex-shrink-0">
              <button
                type="button"
                onClick={() => setSoundEnabled((v) => !v)}
                className="p-2 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800"
                aria-label="Toggle audio"
              >
                {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800"
                aria-label="Close lesson"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
            {step === "learn" && (
              <>
                <FighterCanvas
                  sequence={lesson.sequence}
                  stance={stance}
                  onStanceChange={onStanceChange}
                />

                {moves.map((move) => (
                  <div
                    key={move.id}
                    className="p-3.5 rounded-2xl bg-neutral-950/60 border border-neutral-800 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-white">{move.name}</h3>
                      {move.code && (
                        <span className="px-2 py-0.5 rounded-full bg-red-500/15 border border-red-500/30 text-red-300 text-[10px] font-mono font-bold">
                          #{move.code}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-neutral-400 leading-relaxed">{move.shortDesc}</p>

                    <div className="space-y-1.5 pt-1">
                      {move.cues.map((cue, idx) => (
                        <div key={idx} className="flex items-start gap-2 text-xs text-neutral-200">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0 mt-0.5" />
                          <span>{cue}</span>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-200">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0 mt-0.5" />
                      <span>
                        <strong className="font-semibold">Avoid:</strong> {move.commonMistake}
                      </span>
                    </div>
                  </div>
                ))}
              </>
            )}

            {step === "quiz" && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-neutral-950/70 border border-neutral-800">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-red-400 mb-1.5">
                    Form Check Quiz
                  </p>
                  <p className="text-base font-bold text-white leading-snug">
                    {lesson.quiz.prompt}
                  </p>
                </div>

                <div className="space-y-2">
                  {lesson.quiz.options.map((opt, idx) => {
                    const isPicked = selectedOption === idx;
                    const isCorrect = idx === lesson.quiz.correctIndex;
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={quizChecked}
                        onClick={() => setSelectedOption(idx)}
                        className={cn(
                          "w-full text-left p-3.5 rounded-2xl border text-xs font-medium transition-all",
                          quizChecked && isCorrect
                            ? "bg-emerald-500/15 border-emerald-500/60 text-emerald-200"
                            : quizChecked && isPicked && !isCorrect
                            ? "bg-red-500/15 border-red-500/60 text-red-200"
                            : isPicked
                            ? "bg-neutral-800 border-red-500 text-white"
                            : "bg-neutral-950/60 border-neutral-800 text-neutral-300 hover:border-neutral-700"
                        )}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>

                {quizChecked && (
                  <div
                    className={cn(
                      "p-3.5 rounded-2xl border text-xs leading-relaxed",
                      quizCorrect
                        ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
                        : "bg-amber-500/10 border-amber-500/30 text-amber-200"
                    )}
                  >
                    <p className="font-bold mb-1">
                      {quizCorrect ? "Clean form! Nice catch." : "Coach Tip:"}
                    </p>
                    <p>{lesson.quiz.explanation}</p>
                  </div>
                )}
              </div>
            )}

            {step === "drill" && (
              <div className="space-y-4">
                <FighterCanvas
                  sequence={lesson.sequence}
                  stance={stance}
                  onStanceChange={onStanceChange}
                  compact
                />

                <div className="p-4 rounded-2xl bg-neutral-950/80 border border-neutral-800 text-center space-y-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-red-400">
                    Guided Shadowbox Drill
                  </p>
                  <p className="text-sm font-medium text-neutral-200">{lesson.drillPrompt}</p>

                  <div className="text-4xl font-extrabold font-mono text-white tracking-tight py-1">
                    00:{String(drillRemaining).padStart(2, "0")}
                  </div>

                  {!drillRunning ? (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      transition={SPRING_BOUNCE}
                      onClick={() => {
                        playBoxingBell(1, soundEnabled);
                        speakCoachCallout("Hands up! Begin!", soundEnabled);
                        setDrillRunning(true);
                      }}
                      className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-red-500 hover:bg-red-400 text-white text-sm font-bold shadow-lg shadow-red-500/30"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>Start {lesson.drillSeconds}s Drill</span>
                    </motion.button>
                  ) : (
                    <p className="text-xs text-emerald-400 font-semibold fs-shimmer-text">
                      Keep moving — snap punches back to your guard!
                    </p>
                  )}
                </div>
              </div>
            )}

            {step === "done" && (
              <div className="py-6 text-center space-y-4">
                <div className="w-16 h-16 rounded-full bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center mx-auto text-emerald-400">
                  <Award className="w-8 h-8" />
                </div>
                <div>
                  <h3 className="text-xl font-extrabold text-white">Lesson Complete!</h3>
                  <p className="text-xs text-neutral-400 mt-1">{lesson.title}</p>
                </div>
                <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-sm font-bold">
                  <Flame className="w-4 h-4 fill-current" />
                  <span>+{isAlreadyCompleted ? Math.round(lesson.xpReward / 2) : lesson.xpReward} XP Earned</span>
                </div>
              </div>
            )}
          </div>

          {/* Footer Action */}
          <div className="flex-shrink-0 px-4 sm:px-5 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] border-t border-neutral-800/80 bg-neutral-900">
            {step === "learn" && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={SPRING_BOUNCE}
                onClick={() => setStep("quiz")}
                className="w-full py-3.5 rounded-2xl bg-red-500 hover:bg-red-400 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-red-500/25"
              >
                <span>Form Check Quiz</span>
                <ArrowRight className="w-4 h-4" />
              </motion.button>
            )}

            {step === "quiz" && !quizChecked && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={SPRING_BOUNCE}
                disabled={selectedOption === null}
                onClick={() => setQuizChecked(true)}
                className="w-full py-3.5 rounded-2xl bg-red-500 hover:bg-red-400 disabled:opacity-40 text-white text-sm font-bold"
              >
                Check Answer
              </motion.button>
            )}

            {step === "quiz" && quizChecked && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={SPRING_BOUNCE}
                onClick={() => setStep("drill")}
                className="w-full py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-white text-sm font-bold flex items-center justify-center gap-2"
              >
                <span>Continue to {lesson.drillSeconds}s Drill</span>
                <ArrowRight className="w-4 h-4" />
              </motion.button>
            )}

            {step === "drill" && (
              <button
                type="button"
                onClick={() => {
                  setDrillRunning(false);
                  playLessonCompleteChime(soundEnabled);
                  setStep("done");
                  onComplete(lesson);
                }}
                className="w-full py-3 rounded-2xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs font-semibold"
              >
                Mark Drill Complete Early
              </button>
            )}

            {step === "done" && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={SPRING_BOUNCE}
                onClick={onClose}
                className="w-full py-3.5 rounded-2xl bg-red-500 hover:bg-red-400 text-white text-sm font-bold"
              >
                Back to Skill Path
              </motion.button>
            )}
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
