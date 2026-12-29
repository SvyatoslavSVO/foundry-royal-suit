import { ROYAL_SUIT_CARDS, CARD_BY_ID } from "./cards.js";

export const VALID_ZONES = ["deck", "hand", "discard", "removed"];

/**
 * Fisher-Yates shuffle returning a new array.
 * @param {string[]} items
 * @param {() => number} [rng=Math.random]
 * @returns {string[]}
 */
export function shuffleArray(items, rng = Math.random) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Creates a fresh 54-card deck state with all cards shuffled in `deck`.
 * @param {() => number} [rng=Math.random]
 */
export function createInitialDeckState(rng = Math.random) {
  return {
    version: 1,
    zones: {
      deck: shuffleArray(
        ROYAL_SUIT_CARDS.map((c) => c.id),
        rng
      ),
      hand: [],
      discard: [],
      removed: []
    },
    activeEffects: [],
    usedHistory: []
  };
}

/**
 * Guarantees every one of the 54 cards exists in exactly one zone (no duplicates, no missing cards).
 * @param {object} rawState
 */
export function normalizeDeckState(rawState) {
  if (!rawState || typeof rawState !== "object" || !rawState.zones) {
    return createInitialDeckState();
  }

  const seen = new Set();
  const zones = { deck: [], hand: [], discard: [], removed: [] };

  for (const zone of VALID_ZONES) {
    const list = Array.isArray(rawState.zones[zone]) ? rawState.zones[zone] : [];
    for (const id of list) {
      if (CARD_BY_ID[id] && !seen.has(id)) {
        seen.add(id);
        zones[zone].push(id);
      }
    }
  }

  // Restore any missing card IDs into deck
  for (const card of ROYAL_SUIT_CARDS) {
    if (!seen.has(card.id)) {
      zones.deck.push(card.id);
    }
  }

  return {
    version: 1,
    zones,
    activeEffects: Array.isArray(rawState.activeEffects) ? [...rawState.activeEffects] : [],
    usedHistory: Array.isArray(rawState.usedHistory) ? [...rawState.usedHistory] : []
  };
}

function removeFromAllZones(zones, cardId) {
  return {
    deck: zones.deck.filter((id) => id !== cardId),
    hand: zones.hand.filter((id) => id !== cardId),
    discard: zones.discard.filter((id) => id !== cardId),
    removed: zones.removed.filter((id) => id !== cardId)
  };
}

/**
 * Finds which zone currently holds `cardId`.
 * @param {object} state
 * @param {string} cardId
 */
export function findCardZone(state, cardId) {
  for (const zone of VALID_ZONES) {
    if (state.zones[zone]?.includes(cardId)) return zone;
  }
  return null;
}

/**
 * Draws the top card from `deck` into `hand`.
 * Never duplicates cards; throws if deck is empty.
 * @param {object} state
 * @returns {{ state: object, cardId: string }}
 */
export function drawCard(state) {
  const normalized = normalizeDeckState(state);
  if (normalized.zones.deck.length === 0) {
    throw new Error("В колоде не осталось карт. Перемешайте сброс обратно в колоду.");
  }

  const [cardId, ...restDeck] = normalized.zones.deck;
  const cleaned = removeFromAllZones(normalized.zones, cardId);
  cleaned.deck = restDeck;
  cleaned.hand = [...cleaned.hand, cardId];

  return {
    cardId,
    state: {
      ...normalized,
      zones: cleaned
    }
  };
}

/**
 * Uses a card (moves it into `discard` and records it in `usedHistory`).
 * By default requires the card to be in `hand` (unless `allowAnyZone` is set for GM).
 * @param {object} state
 * @param {string} cardId
 * @param {object} [meta]
 * @param {{ allowAnyZone?: boolean }} [options]
 */
export function useCard(state, cardId, meta = {}, { allowAnyZone = false } = {}) {
  if (!CARD_BY_ID[cardId]) {
    throw new Error(`Неизвестная карта: ${cardId}`);
  }
  const normalized = normalizeDeckState(state);
  const currentZone = findCardZone(normalized, cardId);

  if (!allowAnyZone && currentZone !== "hand") {
    throw new Error("Использовать можно только карту из руки.");
  }

  const cleaned = removeFromAllZones(normalized.zones, cardId);
  cleaned.discard = [cardId, ...cleaned.discard];

  const historyEntry = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    cardId,
    cardName: CARD_BY_ID[cardId].name,
    userName: meta.userName || "",
    targetName: meta.targetName || "",
    summary: meta.summary || "",
    usedAt: new Date().toISOString()
  };

  return {
    ...normalized,
    zones: cleaned,
    usedHistory: [historyEntry, ...normalized.usedHistory].slice(0, 50)
  };
}

/**
 * Returns a card from hand/discard/removed back into `deck` and shuffles `deck`.
 * @param {object} state
 * @param {string} cardId
 * @param {() => number} [rng=Math.random]
 */
export function returnCardToDeck(state, cardId, rng = Math.random) {
  if (!CARD_BY_ID[cardId]) {
    throw new Error(`Неизвестная карта: ${cardId}`);
  }
  const normalized = normalizeDeckState(state);
  const cleaned = removeFromAllZones(normalized.zones, cardId);
  cleaned.deck = shuffleArray([...cleaned.deck, cardId], rng);
  return {
    ...normalized,
    zones: cleaned
  };
}

/**
 * Moves all discarded cards back into `deck` and shuffles `deck`.
 * Cards currently in `hand` or `removed` stay where they are.
 * @param {object} state
 * @param {() => number} [rng=Math.random]
 */
export function shuffleDiscardIntoDeck(state, rng = Math.random) {
  const normalized = normalizeDeckState(state);
  const combinedDeck = shuffleArray([...normalized.zones.deck, ...normalized.zones.discard], rng);
  return {
    ...normalized,
    zones: {
      ...normalized.zones,
      deck: combinedDeck,
      discard: []
    }
  };
}

/**
 * GM action: moves a card directly to any valid zone (`deck`, `hand`, `discard`, `removed`).
 * @param {object} state
 * @param {string} cardId
 * @param {"deck"|"hand"|"discard"|"removed"} targetZone
 * @param {() => number} [rng=Math.random]
 */
export function gmMoveCard(state, cardId, targetZone, rng = Math.random) {
  if (!CARD_BY_ID[cardId]) {
    throw new Error(`Неизвестная карта: ${cardId}`);
  }
  if (!VALID_ZONES.includes(targetZone)) {
    throw new Error(`Недопустимая зона: ${targetZone}`);
  }
  const normalized = normalizeDeckState(state);
  const cleaned = removeFromAllZones(normalized.zones, cardId);

  if (targetZone === "deck") {
    cleaned.deck = shuffleArray([...cleaned.deck, cardId], rng);
  } else {
    cleaned[targetZone] = [cardId, ...cleaned[targetZone]];
  }

  return {
    ...normalized,
    zones: cleaned
  };
}

/**
 * Resets the entire deck back to 54 cards in `deck` and clears active effects/history.
 * @param {() => number} [rng=Math.random]
 */
export function resetDeckState(rng = Math.random) {
  return createInitialDeckState(rng);
}

/**
 * Counts cards in each zone.
 * @param {object} state
 */
export function getDeckCounts(state) {
  const normalized = normalizeDeckState(state);
  return {
    deck: normalized.zones.deck.length,
    hand: normalized.zones.hand.length,
    discard: normalized.zones.discard.length,
    removed: normalized.zones.removed.length,
    total:
      normalized.zones.deck.length +
      normalized.zones.hand.length +
      normalized.zones.discard.length +
      normalized.zones.removed.length
  };
}

/**
 * Computes distance (in grid units) and compass direction between two 2D points.
 * Used by «Туз треф — Неотвратимая охота».
 */
export function computeTrackingVector(origin, target, gridSize = 100, gridDistance = 5) {
  const dx = (target.x || 0) - (origin.x || 0);
  const dy = (target.y || 0) - (origin.y || 0);
  const pixels = Math.hypot(dx, dy);
  const units = Math.round((pixels / Math.max(1, gridSize)) * gridDistance);

  // Screen coordinates: +x is East, +y is South
  const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
  const directions = [
    "Восток",
    "Юго-Восток",
    "Юг",
    "Юго-Запад",
    "Запад",
    "Северо-Запад",
    "Север",
    "Северо-Восток"
  ];
  const index = Math.round(deg / 45) % 8;

  return {
    distance: units,
    direction: directions[index]
  };
}
