export interface CraftIngredient {
  itemId: string;
  count: number;
}

export interface CraftRecipe {
  id: string;
  name: string;
  description: string;
  outputItemId: string;
  outputCount: number;
  goldCost: number;
  ingredients: CraftIngredient[];
  altIngredients?: CraftIngredient[];
}

export const BLACKSMITH_RECIPES: CraftRecipe[] = [
  {
    id: 'brigandine_rat',
    name: 'Бригантина из крысиных шкур',
    description: 'Тяжёлая куртка, усиленная хитином и шкурами 1-го этажа. Можно выковать из 3 шкур Большой крысы и 1 хитиновой пластины либо из 1 шкуры Гигантской крысы.',
    outputItemId: 'rat_hide_brigandine',
    outputCount: 1,
    goldCost: 180,
    ingredients: [
      { itemId: 'big_rat_hide', count: 3 },
      { itemId: 'chitin_plate', count: 1 },
    ],
    altIngredients: [{ itemId: 'giant_rat_hide', count: 1 }],
  },
  {
    id: 'clawed_spear',
    name: 'Копьё с когтями гиганта',
    description: 'Охотничье копьё с костяным наконечником из когтей хранителя 1-го этажа.',
    outputItemId: 'clawed_spear',
    outputCount: 1,
    goldCost: 220,
    ingredients: [{ itemId: 'giant_rat_claws', count: 1 }],
  },
  {
    id: 'claw_gauntlets',
    name: 'Когтистые рукавицы',
    description: 'Боевые перчатки, окованные клыком вожака и обтянутые плотной шкурой.',
    outputItemId: 'claw_gauntlets',
    outputCount: 1,
    goldCost: 160,
    ingredients: [
      { itemId: 'big_rat_hide', count: 2 },
      { itemId: 'alpha_fang', count: 1 },
    ],
  },
  {
    id: 'quiver_paralysis',
    name: 'Колчан парализующих стрел',
    description: 'Пять стрел, пропитанных вытяжкой из ядовитой железы чумной крысы.',
    outputItemId: 'arrow_paralysis',
    outputCount: 5,
    goldCost: 120,
    ingredients: [{ itemId: 'plague_gland', count: 1 }],
  },
  {
    id: 'mine_shield',
    name: 'Укреплённый рудничный щит',
    description: 'Клёпаный щит, собранный из двух панцирных хитиновых пластин.',
    outputItemId: 'mine_shield',
    outputCount: 1,
    goldCost: 200,
    ingredients: [{ itemId: 'chitin_plate', count: 2 }],
  },
  {
    id: 'orc_battle_mail',
    name: 'Кольчуга пепельной стражи',
    description: 'Плотная кольчуга из пепельно-железных слитков и толстых шкур орков, выдерживающая тяжёлые рубящие удары.',
    outputItemId: 'orc_battle_mail',
    outputCount: 1,
    goldCost: 380,
    ingredients: [
      { itemId: 'orc_trophy_hide', count: 3 },
      { itemId: 'ash_iron_ingot', count: 2 },
    ],
  },
  {
    id: 'orc_war_spear',
    name: 'Боевое копьё орков',
    description: 'Тяжёлое боевое копьё с пробивным пепельно-железным наконечником и укреплённой обмоткой древка.',
    outputItemId: 'orc_war_spear',
    outputCount: 1,
    goldCost: 280,
    ingredients: [
      { itemId: 'ash_iron_ingot', count: 2 },
      { itemId: 'orc_trophy_hide', count: 1 },
    ],
  },
  {
    id: 'ashen_salve_batch',
    name: 'Пепельная мазь (×2)',
    description: 'Две баночки густой охлаждающей мази от ожогов, боли и раскалённой золы.',
    outputItemId: 'ashen_salve',
    outputCount: 2,
    goldCost: 110,
    ingredients: [{ itemId: 'orc_trophy_hide', count: 1 }],
  },
  {
    id: 'orc_iron_gauntlets',
    name: 'Кованые рукавицы Твердыни',
    description: 'Тяжёлые латные рукавицы из кровавой руды вождя и плотных шкур орков.',
    outputItemId: 'orc_iron_gauntlets',
    outputCount: 1,
    goldCost: 420,
    ingredients: [
      { itemId: 'warlord_blood_iron', count: 2 },
      { itemId: 'orc_trophy_hide', count: 2 },
    ],
  },
  {
    id: 'phalanx_war_shield',
    name: 'Щит фаланги',
    description: 'Осадный щит из кровавой руды и пепельно-железных слитков, сдерживающий сталь и чары.',
    outputItemId: 'phalanx_war_shield',
    outputCount: 1,
    goldCost: 480,
    ingredients: [
      { itemId: 'warlord_blood_iron', count: 3 },
      { itemId: 'ash_iron_ingot', count: 2 },
    ],
  },
  {
    id: 'plague_ward_tonic_batch',
    name: 'Настой очищения (×2)',
    description: 'Две склянки горького настоя против чумной порчи, кровавых проклятий и тяжести разума.',
    outputItemId: 'plague_ward_tonic',
    outputCount: 2,
    goldCost: 140,
    ingredients: [{ itemId: 'warlord_blood_iron', count: 1 }],
  },
];
