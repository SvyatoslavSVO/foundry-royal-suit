/**
 * Complete 54-card definitions for «Королевская масть» (Royal Suit).
 * Pure data module — zero Foundry globals so it can be unit-tested directly in Node.js.
 */

export const SUITS = {
  spades: { id: "spades", name: "Пики", symbol: "♠", color: "dark" },
  hearts: { id: "hearts", name: "Черви", symbol: "♥", color: "crimson" },
  diamonds: { id: "diamonds", name: "Бубны", symbol: "♦", color: "crimson" },
  clubs: { id: "clubs", name: "Трефы", symbol: "♣", color: "dark" },
  joker: { id: "joker", name: "Джокер", symbol: "★", color: "gold" }
};

export const RANKS = [
  { id: "2", label: "2", name: "Двойка", damage: "1d8" },
  { id: "3", label: "3", name: "Тройка", damage: "1d8" },
  { id: "4", label: "4", name: "Четвёрка", damage: "1d8" },
  { id: "5", label: "5", name: "Пятёрка", damage: "1d8" },
  { id: "6", label: "6", name: "Шестёрка", damage: "2d8" },
  { id: "7", label: "7", name: "Семёрка", damage: "2d8" },
  { id: "8", label: "8", name: "Восьмёрка", damage: "2d8" },
  { id: "9", label: "9", name: "Девятка", damage: "2d8" },
  { id: "10", label: "10", name: "Десятка", damage: "3d8" },
  { id: "J", label: "J", name: "Валет", damage: "3d10" },
  { id: "Q", label: "Q", name: "Дама", damage: "4d10" },
  { id: "K", label: "K", name: "Король", damage: "5d10" },
  { id: "A", label: "A", name: "Туз", damage: null }
];

export const DND_ABILITIES = [
  { key: "str", label: "Сила" },
  { key: "dex", label: "Ловкость" },
  { key: "con", label: "Телосложение" },
  { key: "int", label: "Интеллект" },
  { key: "wis", label: "Мудрость" },
  { key: "cha", label: "Харизма" }
];

export const RED_JOKER_OPTIONS = [
  { id: "direction", label: "Изменить направление атаки" },
  { id: "target", label: "Изменить цель" },
  { id: "trigger", label: "Изменить условие срабатывания эффекта" },
  { id: "amplify", label: "Усилить или изменить эффект карты" }
];

const ACE_DEFINITIONS = {
  spades: {
    specialType: "ace_spades",
    title: "Последний вздох",
    description:
      "Помечает бога. Пока метка активна: цель не может восстанавливать здоровье, не может восстанавливать божественную сущность, а её божественная регенерация прекращается."
  },
  hearts: {
    specialType: "ace_hearts",
    title: "Пожиратель",
    description:
      "Позволяет украсть выбранную характеристику D&D у цели (Сила, Ловкость, Телосложение, Интеллект, Мудрость или Харизма): временно отнимает очки у цели и передаёт их владельцу карты."
  },
  diamonds: {
    specialType: "ace_diamonds",
    title: "Безграничная жадность",
    description:
      "Временно снимает ограничение на накопленную божественную силу и позволяет объединить несколько поглощённых способностей в одном применении."
  },
  clubs: {
    specialType: "ace_clubs",
    title: "Неотвратимая охота",
    description:
      "Помечает выбранную цель. Владелец всегда ощущает направление и расстояние до цели, а карты преследуют её, даже если она скрывается или использует пространственные перемещения."
  }
};

function buildStandardDeck() {
  const cards = [];
  const suitOrder = ["spades", "hearts", "diamonds", "clubs"];

  for (const suitId of suitOrder) {
    const suit = SUITS[suitId];
    for (const rank of RANKS) {
      const id = `${suitId}_${rank.id}`;
      if (rank.id === "A") {
        const ace = ACE_DEFINITIONS[suitId];
        cards.push({
          id,
          suit: suitId,
          suitName: suit.name,
          suitSymbol: suit.symbol,
          color: suit.color,
          rank: rank.id,
          rankLabel: rank.label,
          name: `Туз ${suit.name.toLowerCase()} — «${ace.title}»`,
          shortTitle: ace.title,
          category: "ace",
          specialType: ace.specialType,
          damageFormula: null,
          ignoresDivineDefense: true,
          description: ace.description
        });
      } else {
        cards.push({
          id,
          suit: suitId,
          suitName: suit.name,
          suitSymbol: suit.symbol,
          color: suit.color,
          rank: rank.id,
          rankLabel: rank.label,
          name: `${rank.name} ${suit.name.toLowerCase()}`,
          shortTitle: `${rank.label}${suit.symbol}`,
          category: "combat",
          specialType: null,
          damageFormula: rank.damage,
          ignoresDivineDefense: true,
          description:
            "Божественный удар картой «Королевской масти». Наносит урон богам и игнорирует обычную божественную защиту."
        });
      }
    }
  }

  cards.push({
    id: "joker_red",
    suit: "joker",
    suitName: "Красный Джокер",
    suitSymbol: "✦",
    color: "crimson",
    rank: "JOKER",
    rankLabel: "★",
    name: "Красный Джокер — «Смена правил»",
    shortTitle: "Смена правил",
    category: "joker",
    specialType: "joker_red",
    damageFormula: null,
    ignoresDivineDefense: true,
    description:
      "Не наносит урон. Позволяет изменить один параметр уже использованной карты: направление атаки, цель, условие срабатывания эффекта или усилить/изменить её эффект."
  });

  cards.push({
    id: "joker_black",
    suit: "joker",
    suitName: "Чёрный Джокер",
    suitSymbol: "❖",
    color: "dark",
    rank: "JOKER",
    rankLabel: "❖",
    name: "Чёрный Джокер — «Конец игры»",
    shortTitle: "Конец игры",
    category: "joker",
    specialType: "joker_black",
    damageFormula: null,
    ignoresDivineDefense: true,
    description:
      "Не наносит урон. Временно подавляет одну выбранную божественную способность противника на один раунд."
  });

  return cards;
}

export const ROYAL_SUIT_CARDS = Object.freeze(buildStandardDeck());

export const CARD_BY_ID = Object.freeze(
  Object.fromEntries(ROYAL_SUIT_CARDS.map((card) => [card.id, card]))
);

export function getCardById(cardId) {
  return CARD_BY_ID[cardId] || null;
}
