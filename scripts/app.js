import { ROYAL_SUIT_CARDS, DND_ABILITIES, RED_JOKER_OPTIONS, getCardById } from "./cards.js";
import { getCardArtDataUri } from "./card-art.js";
import { findCardZone, getDeckCounts, computeTrackingVector } from "./deck-engine.js";
import {
  MODULE_ID,
  loadDeckState,
  subscribeDeckState,
  executeDeckOperation,
  getDeckOwnerId,
  setDeckOwnerId
} from "./sync.js";
import {
  getPrimaryTargetToken,
  getOwnerContext,
  executeCombatCard,
  executeSpecialCard,
  removeTrackedEffect
} from "./effects.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const ZONE_LABELS = {
  deck: "В колоде",
  hand: "В руке",
  discard: "В сбросе",
  removed: "Удалена GM"
};

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function openConfirmationDialog({ title, content, confirmLabel = "Подтвердить" }) {
  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (DialogV2?.wait) {
    return DialogV2.wait({
      window: { title },
      content,
      buttons: [
        {
          action: "confirm",
          label: confirmLabel,
          default: true,
          callback: (_event, button) => new FormData(button.form)
        },
        {
          action: "cancel",
          label: "Отмена",
          callback: () => null
        }
      ],
      rejectClose: false
    });
  }

  return new Promise((resolve) => {
    new Dialog({
      title,
      content: `<form>${content}</form>`,
      buttons: {
        confirm: {
          label: confirmLabel,
          callback: (html) => {
            const form = html[0]?.querySelector("form");
            resolve(form ? new FormData(form) : new FormData());
          }
        },
        cancel: {
          label: "Отмена",
          callback: () => resolve(null)
        }
      },
      default: "confirm",
      close: () => resolve(null)
    }).render(true);
  });
}

/**
 * Main Royal Suit deck management window built on Foundry ApplicationV2 (v12–v14).
 */
export class RoyalSuitApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "foundry-royal-suit-app",
    classes: ["foundry-royal-suit"],
    tag: "section",
    window: {
      title: "Королевская масть — Божественная колода",
      icon: "fas fa-crown",
      resizable: true,
      minimizable: true
    },
    position: {
      width: 980,
      height: 740
    },
    actions: {
      switchTab: RoyalSuitApp._onSwitchTab,
      filterSuit: RoyalSuitApp._onFilterSuit,
      drawCard: RoyalSuitApp._onDrawCard,
      useCard: RoyalSuitApp._onUseCard,
      returnCard: RoyalSuitApp._onReturnCard,
      shuffleDeck: RoyalSuitApp._onShuffleDeck,
      resetDeck: RoyalSuitApp._onResetDeck,
      gmMoveCard: RoyalSuitApp._onGmMoveCard,
      removeEffect: RoyalSuitApp._onRemoveEffect
    }
  };

  static PARTS = {
    main: {
      template: `modules/${MODULE_ID}/templates/royal-suit-app.hbs`,
      scrollable: [".rs-body"]
    }
  };

  constructor(options = {}) {
    super(options);
    this.activeTab = "hand";
    this.suitFilter = "all";
    this._unsubscribe = null;
    this._targetHookId = null;
  }

  async _prepareContext() {
    const state = loadDeckState();
    const counts = getDeckCounts(state);
    const isGM = Boolean(game.user?.isGM);
    const targetToken = getPrimaryTargetToken();
    const owner = getOwnerContext();

    const decorateCard = (card) => {
      const zone = findCardZone(state, card.id) || "deck";
      return {
        ...card,
        artUri: getCardArtDataUri(card),
        zone,
        zoneLabel: ZONE_LABELS[zone] || zone,
        inHand: zone === "hand",
        inDeck: zone === "deck",
        inDiscard: zone === "discard",
        isRemoved: zone === "removed",
        canUse: zone === "hand" || isGM,
        canReturn: zone !== "deck"
      };
    };

    const handCards = state.zones.hand.map((id) => getCardById(id)).filter(Boolean).map(decorateCard);
    const discardCards = state.zones.discard
      .map((id) => getCardById(id))
      .filter(Boolean)
      .map(decorateCard);

    const allCards = ROYAL_SUIT_CARDS.filter(
      (c) => this.suitFilter === "all" || c.suit === this.suitFilter
    ).map(decorateCard);

    const activeEffects = state.activeEffects.map((eff) => {
      let trackingLabel = "";
      if (eff.specialType === "ace_clubs" && eff.targetTokenId && canvas?.tokens && canvas?.scene) {
        const trackedToken = canvas.tokens.get(eff.targetTokenId);
        const originToken =
          (eff.ownerTokenId && canvas.tokens.get(eff.ownerTokenId)) || owner.token;
        if (trackedToken && originToken) {
          const vec = computeTrackingVector(
            originToken.center || originToken,
            trackedToken.center || trackedToken,
            canvas.scene.grid?.size || 100,
            canvas.scene.grid?.distance || 5
          );
          const units = canvas.scene.grid?.units || "фт.";
          trackingLabel = `${vec.direction} · ${vec.distance} ${units}`;
        }
      }
      return {
        ...eff,
        trackingLabel
      };
    });

    const ownerId = getDeckOwnerId();
    const players = Array.from(game.users || [])
      .filter((u) => !u.isGM)
      .map((u) => ({
        id: u.id,
        name: u.name,
        selected: u.id === ownerId
      }));

    return {
      isGM,
      ownerId,
      players,
      activeTab: this.activeTab,
      suitFilter: this.suitFilter,
      counts,
      targetName: targetToken?.name || "",
      handCards,
      discardCards,
      allCards,
      activeEffects
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    if (!this._unsubscribe) {
      this._unsubscribe = subscribeDeckState(() => this.render());
    }
    if (!this._targetHookId) {
      this._targetHookId = Hooks.on("targetToken", () => {
        if (this.rendered) this.render();
      });
    }

    const ownerSelect = this.element?.querySelector(".rs-owner-select");
    if (ownerSelect && !ownerSelect.dataset.rsBound) {
      ownerSelect.dataset.rsBound = "1";
      ownerSelect.addEventListener("change", async (e) => {
        try {
          const newId = e.target.value;
          await setDeckOwnerId(newId);
          const chosen = game.users?.get(newId);
          ui.notifications.info(
            chosen
              ? `Колода «Королевская масть» выдана игроку: ${chosen.name}`
              : "Колода «Королевская масть» отозвана (доступна только мастеру)."
          );
        } catch (err) {
          ui.notifications.error(err.message);
        }
      });
    }
  }

  async _onClose(options) {
    this._unsubscribe?.();
    this._unsubscribe = null;
    if (this._targetHookId) {
      Hooks.off("targetToken", this._targetHookId);
      this._targetHookId = null;
    }
    return super._onClose(options);
  }

  static _onSwitchTab(_event, target) {
    const tab = target.dataset.tab;
    if (!tab) return;
    this.activeTab = tab;
    this.render();
  }

  static _onFilterSuit(_event, target) {
    const suit = target.dataset.suit;
    if (!suit) return;
    this.suitFilter = suit;
    this.render();
  }

  static async _onDrawCard() {
    try {
      const res = await executeDeckOperation("draw");
      const drawn = getCardById(res.cardId);
      if (drawn) {
        ui.notifications.info(`Вытянута карта: ${drawn.name}`);
      }
      this.activeTab = "hand";
      this.render();
    } catch (err) {
      ui.notifications.warn(err.message);
    }
  }

  static async _onUseCard(_event, target) {
    const cardId = target.dataset.cardId;
    const card = getCardById(cardId);
    if (!card) return;

    const targetToken = getPrimaryTargetToken();
    const state = loadDeckState();
    const targetBadge = targetToken
      ? `<strong>${escapeHtml(targetToken.name)}</strong>`
      : `<em>не выбрана (нажмите T на токене)</em>`;

    let extraFields = "";
    if (card.category === "combat") {
      extraFields = `
        <div class="form-group">
          <label>Формула божественного урона:</label>
          <input type="text" name="formula" value="${escapeHtml(card.damageFormula)}" />
        </div>
        <div class="form-group">
          <label>
            <input type="checkbox" name="autoApply" value="1" checked />
            Автоматически применить урон к выбранной цели (D&amp;D 5e)
          </label>
        </div>
      `;
    } else if (card.specialType === "ace_hearts") {
      const opts = DND_ABILITIES.map(
        (a) => `<option value="${a.key}">${escapeHtml(a.label)}</option>`
      ).join("");
      extraFields = `
        <div class="form-group">
          <label>Характеристика D&amp;D для кражи:</label>
          <select name="abilityKey">${opts}</select>
        </div>
        <div class="form-group">
          <label>Количество очков характеристики:</label>
          <input type="number" name="amount" min="1" max="20" value="2" />
        </div>
        <div class="form-group">
          <label>
            <input type="checkbox" name="confirmApply" value="1" />
            Подтверждаю временное изменение характеристики у цели и владельца
          </label>
        </div>
      `;
    } else if (card.specialType === "ace_diamonds") {
      extraFields = `
        <div class="form-group">
          <label>Объединяемые поглощённые способности (заметка):</label>
          <input type="text" name="note" placeholder="Укажите способности для объединения..." />
        </div>
      `;
    } else if (card.specialType === "joker_red") {
      const paramOpts = RED_JOKER_OPTIONS.map(
        (o) => `<option value="${o.id}">${escapeHtml(o.label)}</option>`
      ).join("");
      const histOpts =
        state.usedHistory.length > 0
          ? state.usedHistory
              .slice(0, 15)
              .map(
                (h) =>
                  `<option value="${escapeHtml(h.id)}">${escapeHtml(h.cardName)}${h.targetName ? ` (${escapeHtml(h.targetName)})` : ""}</option>`
              )
              .join("")
          : `<option value="">Последняя использованная карта</option>`;

      extraFields = `
        <div class="form-group">
          <label>Использованная карта:</label>
          <select name="targetHistoryId">${histOpts}</select>
        </div>
        <div class="form-group">
          <label>Изменяемый параметр:</label>
          <select name="parameterId">${paramOpts}</select>
        </div>
        <div class="form-group">
          <label>Описание изменения:</label>
          <input type="text" name="note" placeholder="Новая цель, направление или эффект..." />
        </div>
      `;
    } else if (card.specialType === "joker_black") {
      extraFields = `
        <div class="form-group">
          <label>Подавляемая божественная способность (на 1 раунд):</label>
          <input type="text" name="abilityName" placeholder="Название божественной способности..." />
        </div>
      `;
    }

    const content = `
      <div class="rs-dialog-body">
        <div class="rs-dialog-card-preview">
          <img src="${getCardArtDataUri(card)}" alt="${escapeHtml(card.name)}" />
          <div>
            <h4>${escapeHtml(card.name)}</h4>
            <p>${escapeHtml(card.description)}</p>
            <p class="rs-dialog-target">Цель: ${targetBadge}</p>
          </div>
        </div>
        ${extraFields}
      </div>
    `;

    const formData = await openConfirmationDialog({
      title: `Использовать карту: ${card.name}`,
      content,
      confirmLabel: "Использовать карту"
    });
    if (!formData) return;

    try {
      if (card.category === "combat") {
        await executeCombatCard(card, {
          formulaOverride: String(formData.get("formula") || card.damageFormula),
          autoApply: formData.get("autoApply") === "1"
        });
      } else {
        await executeSpecialCard(card, {
          abilityKey: String(formData.get("abilityKey") || "str"),
          amount: Number(formData.get("amount") || 2),
          confirmApply: formData.get("confirmApply") === "1",
          note: String(formData.get("note") || ""),
          parameterId: String(formData.get("parameterId") || "direction"),
          targetHistoryId: String(formData.get("targetHistoryId") || ""),
          abilityName: String(formData.get("abilityName") || "")
        });
      }
      this.render();
    } catch (err) {
      ui.notifications.error(err.message);
    }
  }

  static async _onReturnCard(_event, target) {
    const cardId = target.dataset.cardId;
    if (!cardId) return;
    try {
      await executeDeckOperation("returnToDeck", { cardId });
      ui.notifications.info("Карта возвращена в колоду и перемешана.");
      this.render();
    } catch (err) {
      ui.notifications.error(err.message);
    }
  }

  static async _onShuffleDeck() {
    try {
      await executeDeckOperation("shuffleDiscard");
      ui.notifications.info("Сброшенные карты перемешаны обратно в колоду.");
      this.render();
    } catch (err) {
      ui.notifications.error(err.message);
    }
  }

  static async _onResetDeck() {
    const confirmed = await openConfirmationDialog({
      title: "Сбросить состояние колоды?",
      content:
        "<p>Все 54 карты вернутся в колоду, рука и сброс очистятся, а список активных меток модуля будет сброшен.</p>",
      confirmLabel: "Сбросить колоду"
    });
    if (!confirmed) return;

    try {
      await executeDeckOperation("reset");
      ui.notifications.info("Колода «Королевская масть» полностью сброшена (54 карты в колоде).");
      this.render();
    } catch (err) {
      ui.notifications.error(err.message);
    }
  }

  static async _onGmMoveCard(_event, target) {
    if (!game.user?.isGM) return;
    const { cardId, zone } = target.dataset;
    if (!cardId || !zone) return;
    try {
      await executeDeckOperation("gmMove", { cardId, targetZone: zone });
      this.render();
    } catch (err) {
      ui.notifications.error(err.message);
    }
  }

  static async _onRemoveEffect(_event, target) {
    if (!game.user?.isGM) return;
    const effectId = target.dataset.effectId;
    const state = loadDeckState();
    const effect = state.activeEffects.find((e) => e.id === effectId);
    if (!effect) return;
    try {
      await removeTrackedEffect(effect);
      ui.notifications.info(`Эффект «${effect.title}» снят.`);
      this.render();
    } catch (err) {
      ui.notifications.error(err.message);
    }
  }
}
