/** Every balance parameter of the simulation lives in this file. */
export const CONFIG = {
  time: {
    ticksPerSecond: 30,
    ticksPerYear: 1200,
    ticksPerDay: 600,
    speeds: [1, 5, 20],
  },

  world: {
    /** Side of the square map in tiles. */
    size: 160,
    /** Share of tiles above sea level. */
    landShare: 0.46,
    /** Share of land that is mountain. */
    mountainShare: 0.13,
    /** Share of the remaining land that is forest. */
    forestShare: 0.4,
  },

  climate: {
    /** Temperature offset per season (spring, summer, autumn, winter). */
    seasonTemperature: [0.1, 0.45, 0, -0.5],
    nightTemperature: -0.15,
    /** Rain differs from year to year by up to this share. */
    yearlyRainSpread: 0.25,
    droughtRain: 0.25,
    droughtYears: 3,
  },

  plants: {
    /** The map is updated in this many slices, one per tick. */
    slices: 60,
    /** Grass capacity by biome: water, beach, meadow, forest, mountain. */
    herbCapacity: [0, 0.2, 1, 0.75, 0.12],
    herbGrowthPerYear: 2.6,
    /** Share of the neighbours' grass that seeds a tile each year. */
    herbSpreadPerYear: 0.12,
    treeGrowthPerYear: 0.14,
    treeSpreadPerYear: 0.1,
    /** How strongly tree shade suppresses grass. */
    shade: 0.45,
  },

  fire: {
    burnTicks: 45,
    spreadChance: 0.09,
    damagePerTick: 0.02,
    /** Chance of a lightning strike per tick in a dry summer. */
    lightningPerTick: 0.00012,
  },

  creatures: {
    maxCount: 1600,
    /** Diet range of each founding herd of plant eaters. */
    founderGrazerDiets: [[0.05, 0.15], [0.15, 0.3], [0.3, 0.45]] as [number, number][],
    foundersPerHerd: 80,
    /** Hunters of one stock are spread over all herds, otherwise they would starve at once. */
    founderHunterDiet: [0.7, 0.85] as [number, number],
    huntersPerHerd: 10,
    /** Least speed and vision of the founding hunters. */
    founderHunterSenses: [0.6, 0.8] as [number, number],
    thinkEveryTicks: 6,
    /** A new feeding place must beat the current one by this factor. */
    targetLoyalty: 1.8,
    /** How strongly the diet gene draws towards grazing or hunting. */
    dietPull: 2,

    size: [0.75, 2],
    /** Tiles per tick. */
    speed: [0.02, 0.075],
    /** Tiles. */
    vision: [3, 10],
    maturityYears: [0.7, 1.4],
    lifespanYears: [7, 13],
    lifespanSpread: 0.2,

    /** Energy store of an adult of size 1. */
    energyPerMass: 100,
    /** Meat eaters feast rarely and store more: a pure one holds this much extra. */
    gorging: 2,
    basalCost: 0.115,
    visionCost: 0.45,
    speedCost: 0.35,
    moveCost: 1.5,
    /** Pace of a creature running for its life, and of one running for its dinner. */
    sprint: 1.35,
    chase: 2.1,
    restSaving: 0.55,
    /** A pure meat eater on an empty stomach saves up to this share of its basal cost. */
    fasting: 0.8,
    /** Extra heat loss in the cold, worse for small bodies. */
    coldCost: 0.7,
    mountainSlowdown: 0.5,
    healPerTick: 0.0012,

    herbEnergy: 60,
    biteHerb: 0.014,
    /** Roots that cannot be eaten; meadows recover from them. */
    herbRoots: 0.08,
    /** Sparser grass than this is not worth walking to: better look for new pastures. */
    herbWorthwhile: 0.18,
    /** Grass density at which feeding runs at half speed. */
    herbHalfSpeed: 0.12,
    biteMeat: 1.6,
    meatPerMass: 300,
    meatDecayPerYear: 2.5,
    /** A carcass with less meat than this is only bones and disappears. */
    meatLeftovers: 5,
    attack: 0.08,
    /** Prey larger than own size times this are left alone. */
    preySizeLimit: 1.2,
    /** From this diet value on, others see a creature as dangerous. */
    dangerousDiet: 0.45,
    /** Every kin nearby reduces the damage taken. */
    herdProtection: 0.08,
    /** In woods creatures are noticed only at this share of the usual distance. */
    forestCover: 0.55,

    /** Partners hear each other's call from this far, in tiles, even out of sight. */
    callRange: 30,
    /** The call of a pure meat eater carries this much further: they live far apart. */
    howl: 1.5,
    /** Meat eaters do not breed while more than `rivals` others live within `territory` tiles. */
    territory: 18,
    rivals: 2,
    matingEnergy: 0.55,
    birthCost: 0.3,
    partnerCost: 0.12,
    birthPauseYears: 0.45,
  },

  /** People are a kind of their own. What is not listed here works as in animals. */
  people: {
    founders: 24,
    maxFounders: 60,
    minTribe: 3,
    maxTribes: 6,
    /** Trait ranges of the first people: size, speed, vision, diet, curiosity, social, hue, tone. */
    traits: [[0.4, 0.6], [0.4, 0.6], [0.5, 0.7], [0.45, 0.55], [0.6, 0.85], [0.6, 0.85], [0, 1], [0.2, 0.8]] as [number, number][],
    size: [1, 1.5],
    speed: [0.035, 0.065],
    vision: [6, 12],
    maturityYears: [3, 4],
    lifespanYears: [24, 36],
    /** They eat everything, but neither as well as a specialist. */
    herbSkill: 0.65,
    meatSkill: 0.65,
    /** They pick berries and roots instead of mowing the grass: this share of the plants for the same energy. */
    picking: 0.4,
    birthPauseYears: 1.1,
    /** People do not have children while more than `crowd` others live within `territory` tiles. */
    territory: 26,
    crowd: 14,
    /** Every tribesman in sight reduces the damage taken. */
    defence: 0.4,
    /** Hunters rather pick a loner: each tribesman makes the target look this much further away. */
    deterrence: 0.8,
    /** Share of the sight range that ends up on the map. */
    mapping: 0.4,
  },

  genetics: {
    traitMutationChance: 0.35,
    traitMutationSize: 0.035,
    weightMutationChance: 0.08,
    weightMutationSize: 0.25,
    founderTraitSpread: 0.045,
    founderWeightSpread: 0.15,
    /** Genetic distance to the centre of a species beyond which a newborn starts a new one. */
    speciesDistance: 0.38,
    /** Partners further apart than this cannot have offspring. */
    matingDistance: 0.5,
    /** A lineage is listed as a species once it has had this many living members. */
    speciesMinMembers: 8,
  },

  history: {
    samplesPerYear: 4,
    maxSamples: 2400,
  },
};
