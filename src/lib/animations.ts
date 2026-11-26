// Fluid Apple iOS animation presets & timing curves for FlowState

// The iconic Apple iOS fluid curve: fast start, luxurious gentle deceleration
export const IOS_EASE = [0.32, 0.72, 0, 1] as const;

// Smooth physics-based spring for mobile sheets and dialogs
export const SPRING_SHEET = {
  type: "spring",
  damping: 32,
  stiffness: 240,
  mass: 1,
} as const;

// Gentle spring for micro-interactions (buttons, checkboxes, chips)
export const SPRING_BOUNCE = {
  type: "spring",
  damping: 24,
  stiffness: 280,
  mass: 0.8,
} as const;

// Slightly slow, deliberate page/tab transition -> snappier, non-blocking crossfade
export const TAB_TRANSITION = {
  duration: 0.22,
  ease: IOS_EASE,
} as const;

// Staggered list variants for tasks
export const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.03,
      delayChildren: 0.02,
    },
  },
};

export const itemVariants = {
  hidden: { opacity: 0, y: 10, scale: 0.985 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      duration: 0.26,
      ease: IOS_EASE,
    },
  },
  exit: {
    opacity: 0,
    scale: 0.96,
    transition: {
      duration: 0.18,
      ease: IOS_EASE,
    },
  },
};

// Sheet slide up variants
export const sheetVariants = {
  hidden: { y: "100%", opacity: 0.5 },
  visible: {
    y: 0,
    opacity: 1,
    transition: SPRING_SHEET,
  },
  exit: {
    y: "100%",
    opacity: 0,
    transition: {
      duration: 0.26,
      ease: IOS_EASE,
    },
  },
};

// Modal scale variants
export const modalVariants = {
  hidden: { opacity: 0, scale: 0.96, y: 8 },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: {
      duration: 0.24,
      ease: IOS_EASE,
    },
  },
  exit: {
    opacity: 0,
    scale: 0.96,
    y: 6,
    transition: {
      duration: 0.18,
      ease: IOS_EASE,
    },
  },
};
