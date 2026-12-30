export const PITCH = { L: 105, W: 68, HL: 52.5, HW: 34, GOAL_HW: 3.66, GOAL_H: 2.44, NET: 2.2, BOX_D: 16.5, BOX_HW: 20.16, SIX_D: 5.5, SIX_HW: 9.16, SPOT: 11, CIRCLE: 9.15 };
export const DIFFICULTIES = {
  beginner:     { label: 'Beginner',     reaction: 0.75, error: 2.2, pressers: 1, speed: 0.86, awareness: 0.25, tackle: 0.55, keeper: 0.72 },
  amateur:      { label: 'Amateur',      reaction: 0.48, error: 1.5, pressers: 1, speed: 0.93, awareness: 0.5,  tackle: 0.78, keeper: 0.86 },
  professional: { label: 'Professional', reaction: 0.28, error: 1.0, pressers: 1, speed: 1.0,  awareness: 0.75, tackle: 1.0,  keeper: 1.0 },
  worldclass:   { label: 'World Class',  reaction: 0.13, error: 0.6, pressers: 2, speed: 1.04, awareness: 1.0,  tackle: 1.2,  keeper: 1.1 },
};
export const DURATIONS = [2, 4, 6, 10];
