export type SpawnKind = 'grazer' | 'hunter' | 'random' | 'people';

/** Everything a player can do to the world. Plain data, so it can be logged and saved. */
export type Command =
  | { type: 'food'; x: number; y: number; radius: number }
  | { type: 'spawn'; x: number; y: number; count: number; kind: SpawnKind }
  | { type: 'remove'; x: number; y: number; radius: number }
  | { type: 'climate'; warmth: number; wetness: number }
  | { type: 'drought' }
  | { type: 'fire'; x: number; y: number };
