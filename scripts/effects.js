import { DND_ABILITIES, RED_JOKER_OPTIONS } from "./cards.js";
import { getCardArtDataUri } from "./card-art.js";
import {
  MODULE_ID,
  executeDeckOperation,
  requestGmEffectAction,
  loadDeckState
} from "./sync.js";
import { computeTrackingVector } from "./deck-engine.js";

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Returns the first currently targeted token on the scene (or null).
 */
export function getPrimaryTargetToken() {
  const targets = Array.from(game.user?.targets || []);
  return targets[0] || null;
}

/**
 * Returns the player's controlled token or assigned character actor.
 */
export function getOwnerContext() {
  const controlled = canvas?.tokens?.controlled?.[0] || null;
  if (controlled?.actor) {
    return { token: controlled, actor: controlled.actor };
  }
  if (game.user?.character) {
    const activeToken =
      canvas?.tokens?.placeables?.find((t) => t.actor?.id === game.user.character.id) || null;
    return { token: activeToken, actor: game.user.character };
  }
  return { token: null, actor: null };
}

/**
 * Posts a styled Royal Suit card message to Foundry chat.
 */
async function postCardToChat({
  card,
  subtitle = "",
  detailsHtml = "",
  roll = null,
  manualDamage = null
}) {
  const art = getCardArtDataUri(card);
  const manualBtn =
    manualDamage && manualDamage.amount > 0
      ? `<div class="rs-chat-actions">
           <button type="button" class="rs-chat-apply-dmg"
             data-amount="${manualDamage.amount}"
             data-token-id="${escapeHtml(manualDamage.tokenId || "")}"
             data-actor-uuid="${escapeHtml(manualDamage.actorUuid || "")}">
             <i class="fas fa-heart-broken"></i> Применить урон вручную (${manualDamage.amount})
           </button>
         </div>`
      : "";

  const content = `
    <div class="rs-chat-card">
      <div class="rs-chat-header">
        <img class="rs-chat-thumb" src="${art}" alt="${escapeHtml(card.name)}" />
        <div class="rs-chat-title-wrap">
          <div class="rs-chat-kicker">Королевская масть</div>
          <h3 class="rs-chat-title">${escapeHtml(card.name)}</h3>
          ${subtitle ? `<div class="rs-chat-subtitle">${escapeHtml(subtitle)}</div>` : ""}
        </div>
      </div>
      <p class="rs-chat-desc">${escapeHtml(card.description)}</p>
      ${detailsHtml ? `<div class="rs-chat-details">${detailsHtml}</div>` : ""}
      ${manualBtn}
    </div>
  `;

  const messageData = {
    speaker: ChatMessage.getSpeaker(),
    content,
    flags: { [MODULE_ID]: { cardId: card.id } }
  };

  if (roll) {
    messageData.rolls = [roll];
  }

  return ChatMessage.create(messageData);
}

/**
 * Executes a standard combat card (2..K): rolls damage, posts to chat, auto-applies if possible.
 */
export async function executeCombatCard(card, { formulaOverride = "", autoApply = true } = {}) {
  const targetToken = getPrimaryTargetToken();
  const formula = (formulaOverride || card.damageFormula || "1d8").trim();

  const roll = new Roll(formula);
  await roll.evaluate();
  const total = Math.max(0, Number(roll.total) || 0);

  let applied = false;
  let applyNote = "";

  if (autoApply && targetToken?.actor) {
    const res = await requestGmEffectAction("applyDamage", {
      tokenId: targetToken.id,
      actorUuid: targetToken.actor.uuid,
      amount: total
    });
    applied = Boolean(res?.applied);
    applyNote = applied
      ? `Урон <strong>${total}</strong> автоматически применён к цели <strong>${escapeHtml(targetToken.name)}</strong> (игнорирует обычную божественную защиту).`
      : `Автоматическое применение не выполнено (${escapeHtml(res?.reason || "используйте кнопку ниже")}).`;
  } else if (!targetToken) {
    applyNote = "Цель на сцене не выбрана — выделите токен и примените урон вручную.";
  } else {
    applyNote = "Автоматическое применение отключено — используйте кнопку ниже.";
  }

  const rollHtml = await roll.render();
  const detailsHtml = `
    <div class="rs-chat-meta">
      <span><strong>Цель:</strong> ${escapeHtml(targetToken?.name || "Не выбрана")}</span>
      <span><strong>Божественное пробитие:</strong> Игнорирует обычную божественную защиту</span>
    </div>
    <div class="rs-chat-roll">${rollHtml}</div>
    <div class="rs-chat-status">${applyNote}</div>
  `;

  await postCardToChat({
    card,
    subtitle: `Божественный урон (${formula})`,
    detailsHtml,
    roll,
    manualDamage: applied
      ? null
      : {
          amount: total,
          tokenId: targetToken?.id || "",
          actorUuid: targetToken?.actor?.uuid || ""
        }
  });

  await executeDeckOperation("use", {
    cardId: card.id,
    allowAnyZone: Boolean(game.user?.isGM),
    meta: {
      userName: game.user?.name || "",
      targetName: targetToken?.name || "Без цели",
      summary: `Урон: ${total} (${formula})`
    }
  });
}

/**
 * Executes one of the 4 Aces or 2 Jokers with strict adherence to card rules.
 */
export async function executeSpecialCard(card, options = {}) {
  const targetToken = getPrimaryTargetToken();
  const owner = getOwnerContext();

  switch (card.specialType) {
    case "ace_spades": {
      if (!targetToken?.actor) {
        throw new Error("Выберите цель (токен бога) на сцене для метки «Последний вздох».");
      }

      const effectRes = await requestGmEffectAction("createActorEffect", {
        tokenId: targetToken.id,
        actorUuid: targetToken.actor.uuid,
        effectData: {
          name: "Последний вздох (Туз пик)",
          img: "icons/svg/skull.svg",
          description:
            "Цель не может восстанавливать здоровье и божественную сущность. Божественная регенерация прекращена.",
          flags: { [MODULE_ID]: { specialType: "ace_spades" } }
        }
      });

      await executeDeckOperation("addActiveEffect", {
        effect: {
          cardId: card.id,
          specialType: "ace_spades",
          title: "Последний вздох",
          targetName: targetToken.name,
          targetTokenId: targetToken.id,
          targetActorUuid: targetToken.actor.uuid,
          targetEffectUuid: effectRes?.effectUuid || "",
          details:
            "Блокирует восстановление ХП, восстановление божественной сущности и божественную регенерацию."
        }
      });

      await postCardToChat({
        card,
        subtitle: `Метка наложена на: ${targetToken.name}`,
        detailsHtml: `
          <ul>
            <li>Цель не может восстанавливать здоровье.</li>
            <li>Цель не может восстанавливать божественную сущность.</li>
            <li>Божественная регенерация цели прекращается.</li>
          </ul>
        `
      });

      await executeDeckOperation("use", {
        cardId: card.id,
        allowAnyZone: Boolean(game.user?.isGM),
        meta: {
          userName: game.user?.name || "",
          targetName: targetToken.name,
          summary: "Метка «Последний вздох»"
        }
      });
      return;
    }

    case "ace_hearts": {
      if (!targetToken?.actor) {
        throw new Error("Выберите цель на сцене для карты «Пожиратель».");
      }
      const abilityKey = options.abilityKey;
      const abilityObj = DND_ABILITIES.find((a) => a.key === abilityKey);
      if (!abilityObj) {
        throw new Error("Выберите одну из 6 характеристик D&D.");
      }
      const amount = Math.max(1, Math.min(20, Math.floor(Number(options.amount) || 2)));
      const applyChanges = Boolean(options.confirmApply);

      let targetEffectUuid = "";
      let ownerEffectUuid = "";
      let statusLine =
        "Изменение характеристик не применялось автоматически (требуется подтверждение мастера/игрока).";

      if (applyChanges) {
        const modeAdd = globalThis.CONST?.ACTIVE_EFFECT_MODES?.ADD ?? 2;
        const targetRes = await requestGmEffectAction("createActorEffect", {
          tokenId: targetToken.id,
          actorUuid: targetToken.actor.uuid,
          effectData: {
            name: `Пожиратель: −${amount} ${abilityObj.label}`,
            img: "icons/svg/blood.svg",
            changes: [
              {
                key: `system.abilities.${abilityKey}.value`,
                mode: modeAdd,
                value: String(-amount)
              }
            ],
            flags: { [MODULE_ID]: { specialType: "ace_hearts", role: "victim" } }
          }
        });
        targetEffectUuid = targetRes?.effectUuid || "";

        if (owner.actor) {
          const ownerRes = await requestGmEffectAction("createActorEffect", {
            tokenId: owner.token?.id || "",
            actorUuid: owner.actor.uuid,
            effectData: {
              name: `Пожиратель: +${amount} ${abilityObj.label}`,
              img: "icons/svg/upgrade.svg",
              changes: [
                {
                  key: `system.abilities.${abilityKey}.value`,
                  mode: modeAdd,
                  value: String(amount)
                }
              ],
              flags: { [MODULE_ID]: { specialType: "ace_hearts", role: "owner" } }
            }
          });
          ownerEffectUuid = ownerRes?.effectUuid || "";
        }

        statusLine = targetRes?.applied
          ? `Временный эффект применён: −${amount} ${abilityObj.label} у ${escapeHtml(targetToken.name)}${owner.actor ? ` и +${amount} ${abilityObj.label} для ${escapeHtml(owner.actor.name)}` : ""}.`
          : "Не удалось автоматически применить эффект (проверьте, что GM в сети).";
      }

      await executeDeckOperation("addActiveEffect", {
        effect: {
          cardId: card.id,
          specialType: "ace_hearts",
          title: `Пожиратель (${abilityObj.label} ±${amount})`,
          targetName: targetToken.name,
          ownerName: owner.actor?.name || game.user?.name || "",
          targetEffectUuid,
          ownerEffectUuid,
          abilityKey,
          amount,
          details: `Временная кража характеристики «${abilityObj.label}» (${amount} очк.) без изменения иных параметров.`
        }
      });

      await postCardToChat({
        card,
        subtitle: `Украдена характеристика: ${abilityObj.label} (${amount})`,
        detailsHtml: `
          <div class="rs-chat-meta">
            <span><strong>Цель:</strong> ${escapeHtml(targetToken.name)}</span>
            <span><strong>Владелец карты:</strong> ${escapeHtml(owner.actor?.name || game.user?.name || "")}</span>
          </div>
          <div class="rs-chat-status">${statusLine}</div>
        `
      });

      await executeDeckOperation("use", {
        cardId: card.id,
        allowAnyZone: Boolean(game.user?.isGM),
        meta: {
          userName: game.user?.name || "",
          targetName: targetToken.name,
          summary: `Пожиратель: ${abilityObj.label} (${amount})`
        }
      });
      return;
    }

    case "ace_diamonds": {
      const note = (options.note || "").trim();
      let ownerEffectUuid = "";

      if (owner.actor) {
        const res = await requestGmEffectAction("createActorEffect", {
          tokenId: owner.token?.id || "",
          actorUuid: owner.actor.uuid,
          effectData: {
            name: "Безграничная жадность (Туз бубен)",
            img: "icons/svg/aura.svg",
            description:
              "Снято ограничение на накопленную божественную силу; можно объединить несколько поглощённых способностей в одном применении.",
            flags: { [MODULE_ID]: { specialType: "ace_diamonds" } }
          }
        });
        ownerEffectUuid = res?.effectUuid || "";
      }

      await executeDeckOperation("addActiveEffect", {
        effect: {
          cardId: card.id,
          specialType: "ace_diamonds",
          title: "Безграничная жадность",
          targetName: owner.actor?.name || game.user?.name || "Владелец колоды",
          ownerEffectUuid,
          details:
            note ||
            "Ограничение на накопленную божественную силу временно снято (объединение поглощённых способностей)."
        }
      });

      await postCardToChat({
        card,
        subtitle: `Активировано: ${owner.actor?.name || game.user?.name || ""}`,
        detailsHtml: note ? `<div class="rs-chat-status">${escapeHtml(note)}</div>` : ""
      });

      await executeDeckOperation("use", {
        cardId: card.id,
        allowAnyZone: Boolean(game.user?.isGM),
        meta: {
          userName: game.user?.name || "",
          targetName: owner.actor?.name || "",
          summary: "Безграничная жадность"
        }
      });
      return;
    }

    case "ace_clubs": {
      if (!targetToken?.actor) {
        throw new Error("Выберите цель на сцене для метки «Неотвратимая охота».");
      }

      const effectRes = await requestGmEffectAction("createActorEffect", {
        tokenId: targetToken.id,
        actorUuid: targetToken.actor.uuid,
        effectData: {
          name: "Неотвратимая охота (Туз треф)",
          img: "icons/svg/target.svg",
          description:
            "Владелец «Королевской масти» всегда ощущает направление и расстояние до цели; карты преследуют её даже сквозь скрытность и пространственные перемещения.",
          flags: { [MODULE_ID]: { specialType: "ace_clubs" } }
        }
      });

      let trackingInfo = "";
      if (owner.token && canvas?.scene) {
        const vec = computeTrackingVector(
          owner.token.center || owner.token,
          targetToken.center || targetToken,
          canvas.scene.grid?.size || 100,
          canvas.scene.grid?.distance || 5
        );
        const units = canvas.scene.grid?.units || "фт.";
        trackingInfo = `Текущий пеленг: <strong>${vec.direction}</strong>, дистанция <strong>${vec.distance} ${escapeHtml(units)}</strong>.`;
      }

      await executeDeckOperation("addActiveEffect", {
        effect: {
          cardId: card.id,
          specialType: "ace_clubs",
          title: "Неотвратимая охота",
          targetName: targetToken.name,
          targetTokenId: targetToken.id,
          ownerTokenId: owner.token?.id || "",
          targetEffectUuid: effectRes?.effectUuid || "",
          details:
            "Постоянное ощущение направления и дистанции. Карты преследуют цель сквозь скрытность и телепортацию."
        }
      });

      await postCardToChat({
        card,
        subtitle: `Цель охоты: ${targetToken.name}`,
        detailsHtml: trackingInfo ? `<div class="rs-chat-status">${trackingInfo}</div>` : ""
      });

      await executeDeckOperation("use", {
        cardId: card.id,
        allowAnyZone: Boolean(game.user?.isGM),
        meta: {
          userName: game.user?.name || "",
          targetName: targetToken.name,
          summary: "Метка «Неотвратимая охота»"
        }
      });
      return;
    }

    case "joker_red": {
      const state = loadDeckState();
      const option = RED_JOKER_OPTIONS.find((o) => o.id === options.parameterId) || RED_JOKER_OPTIONS[0];
      const historyItem = state.usedHistory.find((h) => h.id === options.targetHistoryId) || null;
      const note = (options.note || "").trim();

      await postCardToChat({
        card,
        subtitle: option.label,
        detailsHtml: `
          <div class="rs-chat-meta">
            <span><strong>Изменяемая карта:</strong> ${escapeHtml(historyItem?.cardName || "Последняя использованная карта")}</span>
            <span><strong>Параметр:</strong> ${escapeHtml(option.label)}</span>
          </div>
          ${note ? `<div class="rs-chat-status">${escapeHtml(note)}</div>` : ""}
        `
      });

      await executeDeckOperation("use", {
        cardId: card.id,
        allowAnyZone: Boolean(game.user?.isGM),
        meta: {
          userName: game.user?.name || "",
          targetName: historyItem?.cardName || "",
          summary: `Смена правил: ${option.label}`
        }
      });
      return;
    }

    case "joker_black": {
      const abilityName = (options.abilityName || "").trim() || "Выбранная божественная способность";
      let targetEffectUuid = "";

      if (targetToken?.actor) {
        const res = await requestGmEffectAction("createActorEffect", {
          tokenId: targetToken.id,
          actorUuid: targetToken.actor.uuid,
          effectData: {
            name: `Конец игры: подавление (${abilityName})`,
            img: "icons/svg/cancel.svg",
            duration: { rounds: 1 },
            description: `Божественная способность «${abilityName}» подавлена на 1 раунд.`,
            flags: { [MODULE_ID]: { specialType: "joker_black" } }
          }
        });
        targetEffectUuid = res?.effectUuid || "";
      }

      await executeDeckOperation("addActiveEffect", {
        effect: {
          cardId: card.id,
          specialType: "joker_black",
          title: `Конец игры (${abilityName})`,
          targetName: targetToken?.name || "Противник",
          targetEffectUuid,
          details: `Божественная способность «${abilityName}» временно подавлена на 1 раунд.`
        }
      });

      await postCardToChat({
        card,
        subtitle: `Подавление на 1 раунд: ${abilityName}`,
        detailsHtml: `
          <div class="rs-chat-meta">
            <span><strong>Цель:</strong> ${escapeHtml(targetToken?.name || "Не выбрана")}</span>
            <span><strong>Длительность:</strong> 1 раунд</span>
          </div>
        `
      });

      await executeDeckOperation("use", {
        cardId: card.id,
        allowAnyZone: Boolean(game.user?.isGM),
        meta: {
          userName: game.user?.name || "",
          targetName: targetToken?.name || "",
          summary: `Подавление: ${abilityName} (1 раунд)`
        }
      });
      return;
    }
  }
}

/**
 * Removes a tracked active effect from both the module state and linked Foundry ActiveEffects.
 */
export async function removeTrackedEffect(effect) {
  if (effect.targetEffectUuid) {
    await requestGmEffectAction("deleteActorEffect", { effectUuid: effect.targetEffectUuid });
  }
  if (effect.ownerEffectUuid) {
    await requestGmEffectAction("deleteActorEffect", { effectUuid: effect.ownerEffectUuid });
  }
  await executeDeckOperation("removeActiveEffect", { effectId: effect.id });
}

/**
 * Wires manual damage application buttons inside Foundry chat cards (v12/v13/v14).
 */
export function bindChatCardActions(html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;

  const btn = root.querySelector(".rs-chat-apply-dmg");
  if (!btn || btn.dataset.rsBound) return;
  btn.dataset.rsBound = "1";

  btn.addEventListener("click", async () => {
    const amount = Number(btn.dataset.amount) || 0;
    let tokenId = btn.dataset.tokenId || "";
    let actorUuid = btn.dataset.actorUuid || "";

    // If no target was stored on the card, use currently controlled or targeted token
    if (!tokenId && !actorUuid) {
      const selected = canvas?.tokens?.controlled?.[0] || getPrimaryTargetToken();
      if (selected?.actor) {
        tokenId = selected.id;
        actorUuid = selected.actor.uuid;
      }
    }

    if (!tokenId && !actorUuid) {
      ui.notifications?.warn("Выберите токен цели на сцене для ручного применения урона.");
      return;
    }

    btn.disabled = true;
    const res = await requestGmEffectAction("applyDamage", { tokenId, actorUuid, amount });
    if (res?.applied) {
      btn.textContent = `Применено (${amount}) → ${res.actorName || "цель"}`;
      ui.notifications?.info(`Урон ${amount} применён к ${res.actorName || "цели"}.`);
    } else {
      btn.disabled = false;
      ui.notifications?.error(`Не удалось применить урон: ${res?.reason || "нет прав"}`);
    }
  });
}
