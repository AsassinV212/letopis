/** Every balance parameter of the simulation lives in this file. */
/** Hidden properties of a material. Poison is not here: it differs from island to island. */
export interface Material {
  /** 0 is a berry, 1 is iron. */
  hardness: number;
  /** A blow splits an edge off it. */
  flakes?: boolean;
  /** Throws sparks when something hard strikes it. */
  sparks?: boolean;
  /** Long and straight enough for a handle. */
  shaft?: boolean;
  /** Nutrition. */
  food?: number;
  /** Heat of the fire it feeds. */
  burn?: number;
  /** Heat at which metal runs out of it. */
  melt?: number;
  /** How many times longer than a stick it burns. */
  bulk?: number;
  /** Long and heavy enough to build with. */
  beam?: boolean;
  /** Rooted in the ground: cannot be carried, a harder edge brings it down. */
  stands?: boolean;
  /** Leaves lines on what is `smooth`. */
  marks?: boolean;
  smooth?: boolean;
}

export const CONFIG = {
  time: {
    ticksPerSecond: 30,
    ticksPerYear: 1200,
    ticksPerDay: 600,
    speeds: [1, 5, 20],
  },

  world: {
    /** Side of the square map in tiles: of a new world, and what the player may choose from. */
    size: 224,
    sizes: [160, 224, 288],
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
    /** The most creatures an island can hold, per tile of its map. */
    maxPerTile: 0.0625,
    /** One founding herd of plant eaters per this many tiles of the map. */
    tilesPerHerd: 8500,
    /** Diet ranges the founding herds take turns in. */
    founderGrazerDiets: [[0.05, 0.15], [0.15, 0.3], [0.3, 0.45]] as [number, number][],
    foundersPerHerd: 80,
    /** Hunters of one stock are spread over all herds, otherwise they would starve at once. */
    founderHunterDiet: [0.7, 0.85] as [number, number],
    huntersPerHerd: 10,
    /** Least speed and vision of the founding hunters. */
    founderHunterSenses: [0.6, 0.8] as [number, number],
    thinkEveryTicks: 6,
    /** How often those who are not alone count again who lives around them. */
    countTicks: 30,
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
    founders: 40,
    maxFounders: 120,
    minTribe: 3,
    maxTribes: 10,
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
    /** Things a person can carry. */
    bag: 5,
    /** Energy of a thing whose nutrition is 1. */
    foodEnergy: 220,
    /** Hungrier than this share a person looks for known food; hungrier than `desperate` tries the unknown. */
    peckish: 0.75,
    desperate: 0.3,
    /** Health lost to a thing whose poison is 1. */
    poisonHarm: 0.55,
    /** Ticks a trial or a piece of handiwork takes, and the rest after a trial in years. */
    workTicks: 50,
    /** Ticks it takes to fell a tree with an edge of hardness 1, and to put logs in place. */
    fellTicks: 80,
    buildTicks: 100,
    /** How much of a tree cover of 0 to 1 one felled tree was. */
    felled: 0.35,
    /** A sharp stick gets this many times more out of the same plants. */
    digging: 1.3,
    /** Logs in a finished house, the least that still give shelter, and those that rot in a quarter of a year. */
    houseLogs: 6,
    houseFrame: 3,
    houseWear: 0.04,
    /** People a house has room for: they do not feel crowded. */
    houseRoom: 5,
    /** But the land within `territory` feeds only so many more, however many houses stand there. */
    houseRoomMost: 30,
    /** A roof keeps the cold away this far, in tiles. */
    houseReach: 1.8,
    /** How far from where they are people go to build. */
    buildReach: 16,
    /** Ticks it takes to eat something out of the hand. */
    eatTicks: 15,
    trialPauseYears: 0.5,
    /** How often, in ticks, people think over what they need and what they could try, whatever they are doing. */
    planTicks: 30,
    /** How often the hungry look around for something better than grass. */
    forageTicks: 12,
    /** Hurt worse than this, people rest instead of getting on with their plans. */
    fitForWork: 0.6,
    /** Chance to make fire by rubbing wood in ordinary weather. */
    rubChance: 0.12,
    /** Weapons: a power of 1 adds this share to a blow and to the defence. */
    weaponBlow: 1.5,
    weaponGuard: 1,
    /** Chance that the weapon breaks with a kill; harder ones last longer. */
    weaponBreak: 0.25,
    /** A lit hearth keeps the cold and the hunters away this far, in tiles. */
    hearthReach: 4.5,
    /** How much further away someone at a hearth looks to a hunter. */
    fireFear: 3,
    /** Burning time in ticks: of a new hearth, of one more piece of wood, and the most it can hold. */
    hearthTicks: 400,
    fuelTicks: 500,
    hearthMax: 1500,
    /** Meat a person cuts off a carcass for later. */
    meatPiece: 60,
    /** Share of a doubt kept per quarter of a year, and the strength below which it is gone: about five years. */
    doubtMemory: 0.9,
    forgotten: 0.12,
    /** Chance per look around to teach someone within `talkRange` tiles; strangers are told less. */
    teachChance: 0.03,
    talkRange: 3,
    /** Share of the sight range that ends up on the map. */
    mapping: 0.4,
    /** A tribe forgets what the land looks like where none of them has been for this long. Up to 60. */
    mapYears: 12,
    /** How far around a place strangers describe it, in tiles. */
    hearsay: 5,
    /** Territory is counted in cells of this many tiles. */
    landCell: 4,
    /** Share of the hold on land kept per quarter of a year, and the hold from which land counts as lived on. */
    landMemory: 0.85,
    landClaim: 25,
    /** How strongly people avoid strolling over the land of others. */
    respect: 0.8,
    /** People within this many tiles of each other, or of one in between, are one band. */
    bandReach: 12,
    /** A band of at least `newTribe` people that has lived apart this long becomes a tribe of its own. */
    apartYears: 3,
    newTribe: 6,
    /** Fewer people than this join the strangers they live among. */
    fewest: 4,
  },

  /** Tribes and their agreements: passage, help, friendship, alliance. The first two are given by word, the others signed. */
  diplomacy: {
    /** Trust of -100 to 100 needed for each step, by number of the pact. */
    trustFor: [0, 10, 25, 45, 70],
    /** An agreement ends when trust falls this far below what it took. */
    slack: 20,
    /** Least time between two steps. */
    patienceYears: 2,
    /** What a talk of people who do not trust each other yet, a common child and a theft seen by its owner change. */
    talk: 2,
    child: 5,
    offence: 2,
    /** How far owners see who takes something on their land, in tiles. */
    watchful: 8,
    /** Share of trust or resentment left after a quarter of a year without news. */
    cooling: 0.985,
    /** How long a signed treaty holds, and how long before its end it can be renewed. */
    termYears: 30,
    renewYears: 10,
    /** Trust between a tribe and the one it split from; of its other acquaintances it takes over a share. */
    kinship: 30,
    inherited: 0.5,
    /** How freely people of two tribes tell each other what they know, by number of the pact; 1 is as among their own. */
    openness: [0.25, 0.35, 0.6, 1, 1],
  },

  /** Enmity between tribes. */
  feud: {
    /** Trust at which neighbours without any agreement become enemies. */
    from: -40,
    /** Trust lost in a quarter of a year when everybody of a tribe is short of room and all their neighbours are strangers of one other tribe. */
    crowding: 10,
    /** Trust lost with every one killed, and the share of it that the friends of the dead one's tribe feel. */
    blood: 8,
    sympathy: 0.25,
    /** Enmity ends when it has worn people down as much as they hate: by the share of a tribe that has been killed, and by every year. */
    weary: 400,
    wearyYear: 2,
    /** Trust after making peace, and how long nobody starts again. */
    peace: -10,
    truceYears: 12,

    /** Chance per idle thought to call for a raid, how far around others hear it, in tiles, and the least number that goes. */
    raidChance: 0.05,
    call: 18,
    party: 4,
    /** How long they wait for each other, in ticks, and how many inhabitants of a place, children included, each of them dares to face. */
    gatherTicks: 500,
    dare: 2.2,
    /** On the way those ahead wait for whoever is so many tiles behind. */
    straggle: 4,
    /** Health and energy of those who go, how full they eat before they set out, and the energy until which they put up with hunger on the way. */
    fit: 0.75,
    fed: 0.6,
    fill: 0.9,
    endurance: 0.3,
    /** How far a raid goes, in tiles, how many years every leg of it may take, and the least time between two against the same tribe. */
    reach: 45,
    raidYears: 2,
    pauseYears: 2,
    /** How long raiders stay at most, how far around they look for a house, and how long it takes to bring one down, in ticks. */
    stayTicks: 300,
    razeReach: 12,
    razeTicks: 40,

    /** Distance in tiles at which enemies who are not on a raid are dealt with: on the own land and elsewhere. */
    watch: 6,
    brush: 3,
    /** How much bolder people are on a raid and on their own land; 1 is to fight only when not weaker. */
    nerve: 1.4,
    /** Hurt worse than this, people run. */
    faint: 0.4,
    /** Pace of those who chase an enemy: slower than somebody running for their life. */
    pursuit: 1.2,
  },

  /** Houses that stand together. */
  settlements: {
    /** Tiles from one house to the next within a settlement, and the least number of houses that make one. */
    reach: 6,
    least: 3,
    /** People within this many tiles of a house live there. */
    living: 8,
    /** A settlement nobody has lived in for this long is deserted. */
    emptyYears: 2,
    /** The land that gives a place its name: within so many tiles, and the share of them by biome (water, beach, meadow, forest, mountain). */
    nameReach: 6,
    nameShare: [0, 0.06, 0, 0.45, 0.15],
  },

  /** Trails come from walking. Wear is counted in steps onto a tile. */
  paths: {
    /** Share of wear left after a quarter of a year. */
    memory: 0.9,
    /** Wear from which a trail can be seen, and at which it is a road, as good as it gets. */
    trail: 6,
    full: 20,
    /** How much faster people walk on a full trail; stones add this share on top. */
    faster: 0.3,
    stoneEase: 0.7,
    /** How far ahead people look for a trail, in tiles, and how much of a detour one is worth. */
    lookAhead: 2.2,
    pull: 0.9,
    /** Shorter ways than this are walked straight. */
    straight: 2.5,
    /** Wear that makes people think of stones, how far around they look for such a place, and how long stones last unused. */
    paveFrom: 20,
    paveReach: 5,
    stoneYears: 25,
  },

  /** Barter: two people swap one thing for another when both are better off. */
  trade: {
    /** Worth of a thing that can be made into something better, as a share of the worth of that. */
    parts: 0.4,
    /** Worth of food whose nutrition is 1, to the well fed and to the starving. */
    foodFull: 0.05,
    foodHungry: 1.2,
    /** Both have to gain at least this much. */
    gain: 0.04,
    /** Who holds more of a grudge than this does not deal. */
    grudge: -20,
    /** How much a deal between tribes adds to their trust. */
    trust: 3,
    /** Deals with strangers a person remembers, how far they go for one in tiles, and how long a trip may take, in years. */
    remembered: 3,
    reach: 45,
    tripYears: 2,
    /** On the way people put up with hunger until this share of their energy is left. */
    endurance: 0.5,
    /** How far around the place they look for somebody to deal with, and how long they stay there, in ticks. */
    market: 9,
    stayTicks: 150,
    /** Chance per idle thought to go and see the people of one of so many nearest settlements. */
    visitChance: 0.045,
    neighbours: 3,
    /** Share of the count of goods exchanged between two tribes that is left after a quarter of a year. */
    memory: 0.95,
  },

  /**
   * What things are made of. People do not see these numbers, they find out by trying.
   * What is not listed is absent: such a thing cannot be eaten, does not burn and so on.
   */
  materials: {
    stone: { hardness: 0.5, flakes: true, smooth: true },
    flint: { hardness: 0.65, flakes: true },
    wood: { hardness: 0.2, shaft: true, burn: 6 },
    bone: { hardness: 0.35, flakes: true, smooth: true },
    coal: { hardness: 0.15, burn: 10, marks: true },
    ore: { hardness: 0.45, sparks: true, melt: 9 },
    iron: { hardness: 1, flakes: true },
    meat: { hardness: 0, food: 0.8 },
    redBerry: { hardness: 0, food: 0.45 },
    blueBerry: { hardness: 0, food: 0.45 },
    whiteBerry: { hardness: 0, food: 0.5 },
    brownMushroom: { hardness: 0, food: 0.55 },
    redMushroom: { hardness: 0, food: 0.55 },
    root: { hardness: 0.05, food: 0.6 },
    log: { hardness: 0.3, burn: 6, bulk: 3, beam: true },
    tree: { hardness: 0.3, stands: true },
  } satisfies Record<string, Material>,

  finds: {
    /** Tiles come in patches of this side; a patch holds one kind of thing. */
    patch: 7,
    /** Share of patches that hold anything, and of their tiles that do. Biomes: water, beach, meadow, forest, mountain. */
    patches: [0, 0.35, 0.45, 0.55, 0.75],
    density: [0, 0.08, 0.1, 0.1, 0.14],
    /** How many of the berries and mushrooms are poisonous; which ones differs from world to world. */
    poisonous: 2,
    /** Cooking multiplies nutrition and poison by this. */
    cookedFood: 1.6,
    cookedPoison: 0.2,
    /** Years until a picked plant bears again. */
    regrowYears: 0.8,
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
    /** Lines kept in the chronicle. */
    maxEntries: 600,
    /** Living members a species must once have had for its end to be written down. */
    commonSpecies: 30,
    /** Enmity is a great event between tribes of so many people each, peace after so many deaths. */
    greatTribe: 25,
    greatLoss: 10,
  },
};
