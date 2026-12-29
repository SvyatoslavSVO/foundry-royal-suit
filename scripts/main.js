import { RoyalSuitApp } from "./app.js";
import {
  MODULE_ID,
  registerModuleSettings,
  registerOwnerSetting,
  registerSocketHandler,
  subscribeOwnerChange,
  canUserAccessDeck,
  loadDeckState,
  saveDeckStateAsGM
} from "./sync.js";
import { bindChatCardActions } from "./effects.js";

let appInstance = null;

export function openRoyalSuitDeck() {
  if (!canUserAccessDeck()) {
    ui.notifications?.warn("Колода «Королевская масть» не выдана вашему персонажу.");
    return;
  }
  if (!appInstance) {
    appInstance = new RoyalSuitApp();
  }
  appInstance.render({ force: true });
}

Hooks.once("init", () => {
  registerModuleSettings();
});

Hooks.once("ready", async () => {
  registerOwnerSetting();
  registerSocketHandler();

  // Initialize fresh 54-card deck in world settings on first launch (GM only)
  if (game.user?.isGM) {
    const raw = game.settings.get(MODULE_ID, "deckState");
    if (!raw) {
      await saveDeckStateAsGM(loadDeckState());
    }
  }

  subscribeOwnerChange(() => {
    if (!canUserAccessDeck() && appInstance?.rendered) {
      appInstance.close();
    } else if (appInstance?.rendered) {
      appInstance.render();
    }
    ui.actors?.render();
    ui.controls?.render();
  });

  // Refresh controls once owner setting is registered
  ui.actors?.render();
  ui.controls?.render();

  const mod = game.modules.get(MODULE_ID);
  if (mod) {
    mod.api = {
      open: openRoyalSuitDeck,
      getState: loadDeckState
    };
  }
});

// Add button to Foundry VTT left scene controls (visible only to GM and assigned owner)
Hooks.on("getSceneControlButtons", (controls) => {
  if (!controls || !canUserAccessDeck()) return;

  const toolDef = {
    name: "royal-suit-deck",
    title: "Королевская масть — Божественная колода",
    icon: "fas fa-crown",
    button: true,
    onClick: () => openRoyalSuitDeck(),
    onChange: () => openRoyalSuitDeck()
  };

  if (Array.isArray(controls)) {
    const tokens = controls.find((c) => c?.name === "tokens" || c?.name === "token");
    if (tokens && Array.isArray(tokens.tools)) {
      tokens.tools.push(toolDef);
    }
  } else if (typeof controls === "object") {
    const target = controls.tokens || controls.token || controls.notes;
    if (target?.tools && typeof target.tools === "object") {
      target.tools["royal-suit-deck"] = toolDef;
    }
  }
});

// Also add a convenient button to the Actor Directory sidebar (visible only to GM and assigned owner)
Hooks.on("renderActorDirectory", (_app, html) => {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;

  const existing = root.querySelector(".rs-sidebar-open-btn");
  if (!canUserAccessDeck()) {
    existing?.remove();
    return;
  }
  if (existing) return;

  const actions = root.querySelector(".header-actions") || root.querySelector(".directory-header");
  if (!actions) return;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "rs-sidebar-open-btn";
  btn.innerHTML = `<i class="fas fa-crown"></i> Королевская масть`;
  btn.addEventListener("click", () => openRoyalSuitDeck());
  actions.appendChild(btn);
});

// Bind manual damage buttons inside Foundry chat cards (v12 and v13/v14 hooks)
Hooks.on("renderChatMessage", (_msg, html) => bindChatCardActions(html));
Hooks.on("renderChatMessageHTML", (_msg, html) => bindChatCardActions(html));
