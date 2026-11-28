export type StanceMode = "orthodox" | "southpaw";

export type MoveCategory = "stance" | "punch" | "defense" | "kick" | "conditioning";

export type AnimPoseKey =
  | "guard"
  | "jab"
  | "cross"
  | "lead-hook"
  | "rear-hook"
  | "lead-uppercut"
  | "rear-uppercut"
  | "slip-left"
  | "slip-right"
  | "weave"
  | "parry-check"
  | "teep"
  | "roundhouse"
  | "switch-kick"
  | "knee"
  | "squat-kick"
  | "plank-tap"
  | "pivot-step"
  | "hip-turn"
  | "lean-off-line";

export interface MoveDefinition {
  id: string;
  code?: string; // e.g. "1", "2", "3", "4", "5", "6", "TK", "RK"
  name: string;
  category: MoveCategory;
  animKey: AnimPoseKey;
  shortDesc: string;
  cues: string[];
  commonMistake: string;
}

export interface QuizQuestion {
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface Lesson {
  id: string;
  unitId: string;
  title: string;
  subtitle: string;
  xpReward: number;
  durationLabel: string;
  sequence: AnimPoseKey[]; // animated sequence shown in FighterCanvas
  moveIds: string[]; // referenced moves shown in cues
  quiz: QuizQuestion;
  drillPrompt: string;
  drillSeconds: number;
}

export interface CurriculumUnit {
  id: string;
  order: number;
  title: string;
  subtitle: string;
  accentColor: string;
  lessons: Lesson[];
}

export interface WorkoutProgram {
  id: string;
  title: string;
  subtitle: string;
  focusTag: "Cardio HIIT" | "Technique" | "Strength & Core" | "Full Body";
  equipment: "No Equipment";
  rounds: number;
  roundSeconds: number;
  restSeconds: number;
  combos: Array<{
    callout: string;
    spoken: string;
    sequence: AnimPoseKey[];
  }>;
  finisherNote: string;
}

export interface KickboxingProgress {
  xp: number;
  dailyXp: number;
  dailyGoalXp: number;
  lastActiveDate: string; // YYYY-MM-DD
  streakDays: number;
  completedLessonIds: string[];
  workoutsCompleted: number;
  roundsLogged: number;
  minutesTrained: number;
  stance: StanceMode;
}
