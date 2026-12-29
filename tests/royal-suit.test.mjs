import test from "node:test";
import assert from "node:assert/strict";

import { ROYAL_SUIT_CARDS, DND_ABILITIES, getCardById } from "../scripts/cards.js";
import { getCardArtDataUri } from "../scripts/card-art.js";
import {
  createInitialDeckState,
  normalizeDeckState,
  drawCard,
  useCard,
  returnCardToDeck,
  shuffleDiscardIntoDeck,
  gmMoveCard,
  resetDeckState,
  getDeckCounts,
  findCardZone,
  computeTrackingVector
} from "../scripts/deck-engine.js";

test("deck contains exactly 54 unique cards (4x13 + 2 Jokers)", () => {
  assert.equal(ROYAL_SUIT_CARDS.length, 54);
  const ids = new Set(ROYAL_SUIT_CARDS.map((c) => c.id));
  assert.equal(ids.size, 54);

  for (const suit of ["spades", "hearts", "diamonds", "clubs"]) {
    const suitCards = ROYAL_SUIT_CARDS.filter((c) => c.suit === suit);
    assert.equal(suitCards.length, 13);
  }
  assert.equal(ROYAL_SUIT_CARDS.filter((c) => c.category === "joker").length, 2);
});

test("Aces and Jokers deal no damage; combat cards (2..K) have damage formulas", () => {
  const aces = ROYAL_SUIT_CARDS.filter((c) => c.category === "ace");
  const jokers = ROYAL_SUIT_CARDS.filter((c) => c.category === "joker");
  const combat = ROYAL_SUIT_CARDS.filter((c) => c.category === "combat");

  assert.equal(aces.length, 4);
  assert.equal(jokers.length, 2);
  assert.equal(combat.length, 48);

  for (const card of [...aces, ...jokers]) {
    assert.equal(card.damageFormula, null);
  }
  for (const card of combat) {
    assert.ok(typeof card.damageFormula === "string" && card.damageFormula.includes("d"));
  }
  assert.equal(DND_ABILITIES.length, 6);
});

test("every card generates valid SVG data URI artwork", () => {
  for (const card of ROYAL_SUIT_CARDS) {
    const uri = getCardArtDataUri(card);
    assert.ok(uri.startsWith("data:image/svg+xml;utf8,"));
  }
});

test("drawing all 54 cards produces zero duplicates and throws when empty", () => {
  let state = createInitialDeckState();
  const drawn = new Set();

  for (let i = 0; i < 54; i++) {
    const res = drawCard(state);
    assert.ok(!drawn.has(res.cardId), `Duplicate card drawn: ${res.cardId}`);
    drawn.add(res.cardId);
    state = res.state;
  }

  assert.equal(drawn.size, 54);
  assert.deepEqual(getDeckCounts(state), {
    deck: 0,
    hand: 54,
    discard: 0,
    removed: 0,
    total: 54
  });
  assert.throws(() => drawCard(state), /В колоде не осталось карт/);
});

test("useCard moves card to discard and prevents redraw until shuffled", () => {
  let state = createInitialDeckState();
  const { state: afterDraw, cardId } = drawCard(state);
  state = useCard(afterDraw, cardId, { userName: "Hero", targetName: "God" });

  assert.equal(findCardZone(state, cardId), "discard");
  assert.equal(getDeckCounts(state).discard, 1);
  assert.equal(state.usedHistory.length, 1);
  assert.equal(state.usedHistory[0].cardId, cardId);

  // Shuffling discard returns it to deck
  state = shuffleDiscardIntoDeck(state);
  assert.equal(findCardZone(state, cardId), "deck");
  assert.equal(getDeckCounts(state).discard, 0);
  assert.equal(getDeckCounts(state).deck, 54);
});

test("returnCardToDeck, gmMoveCard, normalizeDeckState, and resetDeckState preserve 54-card invariant", () => {
  let state = createInitialDeckState();
  const drawn = drawCard(state);
  state = returnCardToDeck(drawn.state, drawn.cardId);
  assert.equal(findCardZone(state, drawn.cardId), "deck");

  state = gmMoveCard(state, "spades_A", "removed");
  assert.equal(findCardZone(state, "spades_A"), "removed");
  assert.equal(getDeckCounts(state).total, 54);

  // Corrupt state with duplicates and missing cards -> normalize restores 54 unique cards
  const corrupted = normalizeDeckState({
    zones: { deck: ["spades_A", "spades_A"], hand: ["spades_A"], discard: [], removed: [] }
  });
  assert.equal(getDeckCounts(corrupted).total, 54);

  const reset = resetDeckState();
  assert.equal(getDeckCounts(reset).deck, 54);
  assert.equal(getDeckCounts(reset).hand, 0);
  assert.equal(getDeckCounts(reset).discard, 0);
  assert.equal(getCardById("joker_red")?.shortTitle, "Смена правил");
  assert.equal(getCardById("joker_black")?.shortTitle, "Конец игры");
});

test("computeTrackingVector calculates distance and compass direction for Ace of Clubs", () => {
  const east = computeTrackingVector({ x: 0, y: 0 }, { x: 300, y: 0 }, 100, 5);
  assert.deepEqual(east, { distance: 15, direction: "Восток" });

  const north = computeTrackingVector({ x: 100, y: 400 }, { x: 100, y: 200 }, 100, 5);
  assert.deepEqual(north, { distance: 10, direction: "Север" });
});
