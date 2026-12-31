/** What a creature senses. Values are roughly within -1..1. */
export const Sense = {
  Energy: 0, FoodHere: 1, FoodSeen: 2, Prey: 3, Threat: 4, Kin: 5, Mate: 6, Ready: 7,
  Night: 8, Injury: 9, Memory: 10, Bias: 11,
} as const;
export const SENSE_COUNT = 12;

export const Action = { Graze: 0, Hunt: 1, Flee: 2, Mate: 3, Rest: 4, Explore: 5, Herd: 6 } as const;
export type ActionId = (typeof Action)[keyof typeof Action];
export const ACTION_COUNT = 7;

const HIDDEN = 5;
/** Direct links sense -> action, then sense -> hidden, then hidden -> action. */
const DIRECT = SENSE_COUNT * ACTION_COUNT;
const TO_HIDDEN = SENSE_COUNT * HIDDEN;
export const WEIGHT_COUNT = DIRECT + TO_HIDDEN + HIDDEN * ACTION_COUNT;

/**
 * Founders are born with weak reflexes instead of pure noise: hunger pulls to food,
 * danger pushes away. These are ordinary weights: mutation and selection may rewrite any of them.
 */
const INSTINCTS: [number, number, number][] = [
  [Sense.Energy, Action.Graze, -0.8],
  [Sense.FoodHere, Action.Graze, 0.5],
  [Sense.FoodSeen, Action.Graze, 0.8],
  [Sense.Bias, Action.Graze, 0.3],
  [Sense.Energy, Action.Hunt, -0.4],
  [Sense.Prey, Action.Hunt, 2],
  [Sense.Bias, Action.Hunt, -0.3],
  [Sense.Threat, Action.Flee, 2],
  [Sense.Bias, Action.Flee, -0.6],
  [Sense.Ready, Action.Mate, 0.8],
  [Sense.Mate, Action.Mate, 0.9],
  [Sense.Bias, Action.Mate, -0.6],
  [Sense.Night, Action.Rest, 0.4],
  [Sense.Energy, Action.Rest, 0.3],
  [Sense.Injury, Action.Rest, 0.6],
  [Sense.Bias, Action.Rest, -0.3],
  [Sense.Kin, Action.Herd, -0.2],
];

export function instinctWeights(): Float32Array {
  const w = new Float32Array(WEIGHT_COUNT);
  for (const [sense, action, value] of INSTINCTS) w[action * SENSE_COUNT + sense] = value;
  return w;
}

const hidden = new Float64Array(HIDDEN);

/** Scores every action. `offset` is where the weights start in the genome. */
export function runBrain(genome: Float32Array, offset: number, senses: Float64Array, scores: Float64Array): void {
  let w = offset + DIRECT;
  for (let h = 0; h < HIDDEN; h++) {
    let sum = 0;
    for (let s = 0; s < SENSE_COUNT; s++) sum += genome[w++]! * senses[s]!;
    // Softsign instead of tanh: exact arithmetic, identical in every browser.
    hidden[h] = sum / (1 + Math.abs(sum));
  }
  let direct = offset;
  for (let a = 0; a < ACTION_COUNT; a++) {
    let sum = 0;
    for (let s = 0; s < SENSE_COUNT; s++) sum += genome[direct++]! * senses[s]!;
    for (let h = 0; h < HIDDEN; h++) sum += genome[w++]! * hidden[h]!;
    scores[a] = sum;
  }
}
