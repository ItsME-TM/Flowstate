/** The belt for an XP total. On its own so the home screen doesn't load all the training data. */
export function getBeltRank(xp: number): { name: string; color: string; nextXp: number } {
  if (xp < 100) return { name: "White Belt · Rookie", color: "#E5E7EB", nextXp: 100 };
  if (xp < 250) return { name: "Yellow Belt · Striker", color: "#FACC15", nextXp: 250 };
  if (xp < 500) return { name: "Orange Belt · Technician", color: "#FB923C", nextXp: 500 };
  if (xp < 900) return { name: "Blue Belt · Tactician", color: "#60A5FA", nextXp: 900 };
  if (xp < 1400) return { name: "Purple Belt · Contender", color: "#C084FC", nextXp: 1400 };
  return { name: "Black Belt · Kru", color: "#E44332", nextXp: 2000 };
}
