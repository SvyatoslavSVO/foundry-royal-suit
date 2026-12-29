/**
 * Generates crisp dark-divine SVG playing card artwork (data URI) for all 54 cards.
 * Zero external image dependencies — works offline in Foundry VTT and chat cards.
 */

const artCache = new Map();

function escapeXml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getAccentColor(card) {
  if (card.id === "joker_red") return "#d94b5b";
  if (card.id === "joker_black") return "#c9a653";
  return card.color === "crimson" ? "#d94b5b" : "#dce4f0";
}

function getCenterEmblem(card, accent) {
  if (card.category === "joker") {
    const crown =
      card.id === "joker_red"
        ? `<polygon points="60,48 70,66 86,54 80,82 40,82 34,54 50,66" fill="none" stroke="${accent}" stroke-width="2.2"/>`
        : `<circle cx="60" cy="68" r="20" fill="none" stroke="${accent}" stroke-width="2"/><line x1="42" y1="50" x2="78" y2="86" stroke="${accent}" stroke-width="2.2"/><line x1="78" y1="50" x2="42" y2="86" stroke="${accent}" stroke-width="2.2"/>`;
    return `
      <circle cx="60" cy="70" r="30" fill="none" stroke="rgba(201,166,83,0.45)" stroke-width="1" stroke-dasharray="3 3"/>
      ${crown}
      <text x="60" y="112" text-anchor="middle" fill="#e5cb85" font-size="9.5" font-family="Georgia, serif" letter-spacing="1.2">JOKER</text>
    `;
  }

  if (card.category === "ace") {
    return `
      <circle cx="60" cy="74" r="29" fill="rgba(201,166,83,0.08)" stroke="#c9a653" stroke-width="1.3"/>
      <polygon points="60,42 88,74 60,106 32,74" fill="none" stroke="rgba(229,203,133,0.38)" stroke-width="1"/>
      <text x="60" y="84" text-anchor="middle" fill="${accent}" font-size="34" font-family="Georgia, serif">${card.suitSymbol}</text>
      <text x="60" y="122" text-anchor="middle" fill="#e5cb85" font-size="8" font-family="Georgia, serif">${escapeXml(card.shortTitle)}</text>
    `;
  }

  const isRoyal = ["J", "Q", "K"].includes(card.rank);
  if (isRoyal) {
    return `
      <rect x="28" y="38" width="64" height="74" rx="5" fill="rgba(201,166,83,0.06)" stroke="rgba(201,166,83,0.45)" stroke-width="1"/>
      <polygon points="44,54 52,44 60,52 68,44 76,54 73,60 47,60" fill="none" stroke="#e5cb85" stroke-width="1.4"/>
      <text x="60" y="92" text-anchor="middle" fill="${accent}" font-size="30" font-family="Georgia, serif">${card.suitSymbol}</text>
    `;
  }

  return `
    <circle cx="60" cy="75" r="24" fill="none" stroke="rgba(201,166,83,0.28)" stroke-width="1"/>
    <text x="60" y="86" text-anchor="middle" fill="${accent}" font-size="34" font-family="Georgia, serif">${card.suitSymbol}</text>
  `;
}

/**
 * Returns an SVG data URI for the given card object.
 * @param {object} card
 * @returns {string}
 */
export function getCardArtDataUri(card) {
  if (!card?.id) return "";
  if (artCache.has(card.id)) return artCache.get(card.id);

  const accent = getAccentColor(card);
  const cornerRank = card.category === "joker" ? card.rankLabel : card.rankLabel;
  const cornerSuit = card.category === "joker" ? "" : card.suitSymbol;
  const emblem = getCenterEmblem(card, accent);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 168">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#141a2b"/>
        <stop offset="100%" stop-color="#070a12"/>
      </linearGradient>
      <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#f0d998"/>
        <stop offset="50%" stop-color="#c9a653"/>
        <stop offset="100%" stop-color="#7c5e22"/>
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="116" height="164" rx="10" fill="url(#bg)" stroke="url(#gold)" stroke-width="2.2"/>
    <rect x="7" y="7" width="106" height="154" rx="7" fill="none" stroke="rgba(201,166,83,0.3)" stroke-width="0.9"/>
    <text x="16" y="25" fill="${accent}" font-size="14" font-weight="700" font-family="Georgia, serif">${escapeXml(cornerRank)}</text>
    <text x="16" y="39" fill="${accent}" font-size="13" font-family="Georgia, serif">${escapeXml(cornerSuit)}</text>
    <g transform="rotate(180 60 84)">
      <text x="16" y="25" fill="${accent}" font-size="14" font-weight="700" font-family="Georgia, serif">${escapeXml(cornerRank)}</text>
      <text x="16" y="39" fill="${accent}" font-size="13" font-family="Georgia, serif">${escapeXml(cornerSuit)}</text>
    </g>
    ${emblem}
  </svg>`;

  const uri = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  artCache.set(card.id, uri);
  return uri;
}
