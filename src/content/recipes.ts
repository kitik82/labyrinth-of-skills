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
];
