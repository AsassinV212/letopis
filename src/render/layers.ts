/** What the player wants to see on the map. */
export interface Layers {
  animals: 'all' | 'hunters' | 'none';
  borders: boolean;
  treaties: boolean;
  /** Parties on a raid and where people fight. */
  war: boolean;
  trails: boolean;
  names: boolean;
  /** Places of great events. */
  marks: boolean;
}

/** Agreements are off at first: their lines are easily taken for roads. */
export const USUAL_LAYERS: Layers = { animals: 'all', borders: true, treaties: false, war: true, trails: true, names: true, marks: true };
