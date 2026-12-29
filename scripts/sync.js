import {
  createInitialDeckState,
  normalizeDeckState,
  drawCard,
  useCard,
  returnCardToDeck,
  shuffleDiscardIntoDeck,
  gmMoveCard,
  resetDeckState
} from "./deck-engine.js";

export const MODULE_ID = "foundry-royal-suit";
export const SOCKET_NAME = `module.${MODULE_ID}`;
export const SETTING_DECK_STATE = "deckState";
export const SETTING_OWNER_USER = "ownerUserId";

const stateListeners = new Set();
const ownerListeners = new Set();

export function registerModuleSettings() {
  game.settings.register(MODULE_ID, SETTING_DECK_STATE, {
    name: "Состояние колоды «Королевская масть»",
    scope: "world",
    config: false,
    type: String,
    default: "",
    onChange: () => {
      const state = loadDeckState();
      notifyStateListeners(state);
    }
  });
}

/**
 * Registers the deck owner selector once `game.users` is populated (in `ready` hook).
 */
export function registerOwnerSetting() {
  const choices = { "": "— Не выдана (только мастер) —" };
  for (const user of game.users || []) {
    if (!user.isGM) {
      choices[user.id] = user.name;
    }
  }

  game.settings.register(MODULE_ID, SETTING_OWNER_USER, {
    name: "Владелец колоды «Королевская масть»",
    hint: "Выберите единственного игрока, которому мастер выдал это божественное оружие. Остальные игроки не будут видеть интерфейс колоды.",
    scope: "world",
    config: true,
    type: String,
    choices,
    default: "",
    onChange: (newOwnerId) => {
      for (const cb of ownerListeners) {
        try {
          cb(String(newOwnerId || ""));
        } catch (err) {
          console.error(`${MODULE_ID} | Owner listener error:`, err);
        }
      }
    }
  });
}

export function subscribeOwnerChange(callback) {
  ownerListeners.add(callback);
  return () => ownerListeners.delete(callback);
}

export function getDeckOwnerId() {
  try {
    return String(game.settings.get(MODULE_ID, SETTING_OWNER_USER) || "");
  } catch {
    return "";
  }
}

export async function setDeckOwnerId(userId) {
  if (!game.user?.isGM) {
    throw new Error("Выдавать колоду игроку может только мастер (GM).");
  }
  await game.settings.set(MODULE_ID, SETTING_OWNER_USER, String(userId || ""));
}

export function canUserAccessDeck(user = game.user) {
  if (!user) return false;
  if (user.isGM) return true;
  const ownerId = getDeckOwnerId();
  return Boolean(ownerId && user.id === ownerId);
}

export function subscribeDeckState(callback) {
  stateListeners.add(callback);
  return () => stateListeners.delete(callback);
}

function notifyStateListeners(state) {
  for (const cb of stateListeners) {
    try {
      cb(state);
    } catch (err) {
      console.error(`${MODULE_ID} | Listener error:`, err);
    }
  }
}

export function loadDeckState() {
  const raw = game.settings.get(MODULE_ID, SETTING_DECK_STATE);
  if (typeof raw === "string" && raw.trim()) {
    try {
      return normalizeDeckState(JSON.parse(raw));
    } catch {
      // Fallback to fresh deck
    }
  }
  return createInitialDeckState();
}

export async function saveDeckStateAsGM(state) {
  if (!game.user?.isGM) {
    throw new Error("Сохранять состояние мира может только мастер (GM).");
  }
  const normalized = normalizeDeckState(state);
  await game.settings.set(MODULE_ID, SETTING_DECK_STATE, JSON.stringify(normalized));
  notifyStateListeners(normalized);
  return normalized;
}

function getPrimaryActiveGM() {
  if (game.users?.activeGM) return game.users.activeGM;
  return game.users?.find((u) => u.isGM && u.active) || null;
}

function isPrimaryGM() {
  const primary = getPrimaryActiveGM();
  return Boolean(game.user?.isGM && primary && primary.id === game.user.id);
}

const pendingRequests = new Map();

/**
 * Applies a deck mutation locally if GM, or delegates via socket to the active GM.
 * @param {string} op
 * @param {object} [payload]
 * @returns {Promise<object>}
 */
export async function executeDeckOperation(op, payload = {}) {
  if (game.user?.isGM) {
    return applyOperationAsGM(op, payload);
  }

  const activeGM = getPrimaryActiveGM();
  if (!activeGM) {
    throw new Error("Для синхронизации колоды мастер (GM) должен находиться в сети.");
  }

  const requestId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pendingRequests.delete(requestId);
      reject(new Error("Превышено время ожидания ответа от мастера (GM)."));
    }, 8000);

    pendingRequests.set(requestId, { resolve, reject, timer });

    game.socket.emit(SOCKET_NAME, {
      type: "requestOp",
      requestId,
      requesterId: game.user.id,
      op,
      payload
    });
  });
}

/**
 * Requests GM to apply D&D 5e damage or ActiveEffects on actors the player does not own.
 */
export async function requestGmEffectAction(action, payload) {
  if (game.user?.isGM) {
    return handleGmEffectAction(action, payload);
  }

  const activeGM = getPrimaryActiveGM();
  if (!activeGM) {
    return { applied: false, reason: "GM не в сети" };
  }

  const requestId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      pendingRequests.delete(requestId);
      resolve({ applied: false, reason: "Таймаут ответа GM" });
    }, 8000);

    pendingRequests.set(requestId, { resolve, reject: () => resolve({ applied: false }), timer });

    game.socket.emit(SOCKET_NAME, {
      type: "requestEffect",
      requestId,
      requesterId: game.user.id,
      action,
      payload
    });
  });
}

async function applyOperationAsGM(op, payload = {}) {
  const current = loadDeckState();
  let nextState = current;
  let resultMeta = {};

  switch (op) {
    case "draw": {
      const res = drawCard(current);
      nextState = res.state;
      resultMeta = { cardId: res.cardId };
      break;
    }
    case "use": {
      nextState = useCard(current, payload.cardId, payload.meta || {}, {
        allowAnyZone: Boolean(payload.allowAnyZone)
      });
      break;
    }
    case "returnToDeck": {
      nextState = returnCardToDeck(current, payload.cardId);
      break;
    }
    case "shuffleDiscard": {
      nextState = shuffleDiscardIntoDeck(current);
      break;
    }
    case "gmMove": {
      nextState = gmMoveCard(current, payload.cardId, payload.targetZone);
      break;
    }
    case "reset": {
      nextState = resetDeckState();
      break;
    }
    case "addActiveEffect": {
      const effectEntry = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        ...payload.effect,
        createdAt: new Date().toISOString()
      };
      nextState = {
        ...current,
        activeEffects: [effectEntry, ...current.activeEffects]
      };
      resultMeta = { effect: effectEntry };
      break;
    }
    case "removeActiveEffect": {
      nextState = {
        ...current,
        activeEffects: current.activeEffects.filter((e) => e.id !== payload.effectId)
      };
      break;
    }
    case "updateActiveEffect": {
      nextState = {
        ...current,
        activeEffects: current.activeEffects.map((e) =>
          e.id === payload.effectId ? { ...e, ...payload.updates } : e
        )
      };
      break;
    }
    default:
      throw new Error(`Неизвестная операция колоды: ${op}`);
  }

  const saved = await saveDeckStateAsGM(nextState);
  return { state: saved, ...resultMeta };
}

async function resolveActorByUuidOrToken({ actorUuid, tokenId }) {
  if (tokenId && canvas?.tokens) {
    const token = canvas.tokens.get(tokenId);
    if (token?.actor) return token.actor;
  }
  if (actorUuid && typeof fromUuid === "function") {
    const doc = await fromUuid(actorUuid);
    if (doc?.actor) return doc.actor;
    if (doc?.documentName === "Actor") return doc;
  }
  return null;
}

export async function handleGmEffectAction(action, payload = {}) {
  switch (action) {
    case "applyDamage": {
      const actor = await resolveActorByUuidOrToken(payload);
      if (!actor) return { applied: false, reason: "Цель не найдена" };

      const amount = Math.max(0, Math.floor(Number(payload.amount) || 0));
      try {
        if (typeof actor.applyDamage === "function") {
          await actor.applyDamage(amount, { ignore: true });
        } else {
          const currentHp = Number(actor.system?.attributes?.hp?.value ?? 0);
          await actor.update({ "system.attributes.hp.value": Math.max(0, currentHp - amount) });
        }
        return { applied: true, actorName: actor.name, amount };
      } catch (err) {
        console.error(`${MODULE_ID} | Failed to apply damage:`, err);
        return { applied: false, reason: err.message };
      }
    }

    case "createActorEffect": {
      const actor = await resolveActorByUuidOrToken(payload);
      if (!actor) return { applied: false, reason: "Актёр не найден" };
      try {
        const created = await actor.createEmbeddedDocuments("ActiveEffect", [payload.effectData]);
        return { applied: true, effectUuid: created?.[0]?.uuid || "" };
      } catch (err) {
        console.error(`${MODULE_ID} | Failed to create ActiveEffect:`, err);
        return { applied: false, reason: err.message };
      }
    }

    case "deleteActorEffect": {
      if (!payload.effectUuid || typeof fromUuid !== "function") {
        return { applied: false };
      }
      try {
        const doc = await fromUuid(payload.effectUuid);
        if (doc) await doc.delete();
        return { applied: true };
      } catch (err) {
        console.warn(`${MODULE_ID} | Failed to delete ActiveEffect:`, err);
        return { applied: false };
      }
    }

    default:
      return { applied: false, reason: "Неизвестное действие" };
  }
}

export function registerSocketHandler() {
  if (!game.socket) return;

  game.socket.on(SOCKET_NAME, async (msg) => {
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "responseOp" && msg.targetUserId === game.user?.id) {
      const pending = pendingRequests.get(msg.requestId);
      if (!pending) return;
      window.clearTimeout(pending.timer);
      pendingRequests.delete(msg.requestId);
      if (msg.ok) pending.resolve(msg.result);
      else pending.reject(new Error(msg.error || "Ошибка операции колоды"));
      return;
    }

    if (msg.type === "requestOp" && isPrimaryGM()) {
      const ownerId = getDeckOwnerId();
      if (!ownerId || msg.requesterId !== ownerId) {
        game.socket.emit(SOCKET_NAME, {
          type: "responseOp",
          requestId: msg.requestId,
          targetUserId: msg.requesterId,
          ok: false,
          error: "Колода «Королевская масть» вам не выдана."
        });
        return;
      }
      try {
        const result = await applyOperationAsGM(msg.op, msg.payload);
        game.socket.emit(SOCKET_NAME, {
          type: "responseOp",
          requestId: msg.requestId,
          targetUserId: msg.requesterId,
          ok: true,
          result
        });
      } catch (err) {
        game.socket.emit(SOCKET_NAME, {
          type: "responseOp",
          requestId: msg.requestId,
          targetUserId: msg.requesterId,
          ok: false,
          error: err.message
        });
      }
      return;
    }

    if (msg.type === "requestEffect" && isPrimaryGM()) {
      const ownerId = getDeckOwnerId();
      if (!ownerId || msg.requesterId !== ownerId) {
        game.socket.emit(SOCKET_NAME, {
          type: "responseOp",
          requestId: msg.requestId,
          targetUserId: msg.requesterId,
          ok: true,
          result: { applied: false, reason: "Нет прав владельца колоды" }
        });
        return;
      }
      const result = await handleGmEffectAction(msg.action, msg.payload);
      game.socket.emit(SOCKET_NAME, {
        type: "responseOp",
        requestId: msg.requestId,
        targetUserId: msg.requesterId,
        ok: true,
        result
      });
    }
  });
}
