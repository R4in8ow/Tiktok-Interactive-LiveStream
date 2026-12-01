// ------------------------------------------------------- UNO card game
// Standard 108-card UNO deck, played INSIDE the TikTok Live Games server
// (not a separate app — Rainbow's call, 2026-11-29).
//
// How it works: the dashboard creates a room (4-letter invite code). Players
// open the invite link on their own phone (/uno/join?room=XXXX) and see
// their OWN hand there — private. The stream overlay shows only the public
// table: top discard, current color, turn, each player's card count.
// 2-4 players per room; the dashboard can add bots to fill empty seats.
// Rules are standard UNO, simplified where it keeps live play friendly:
//   - legal play = same color, same number/symbol, or Wild (any time)
//   - Draw Two / Wild Draw Four: next player draws and loses the turn
//     (no stacking chains — the penalty is applied immediately)
//   - Reverse with 2 players acts as Skip
//   - 1 card left = auto "UNO!" (no forget-penalty)
//   - first to empty their hand wins
//   - after drawing you may play any legal card or pass (pass needs a draw
//     first — you can't pass without drawing)
// No dependencies. Pure functions + room state — the server wires sockets
// to it, the join page / overlay use the shared constants + labels.
(function (root) {
  'use strict';

  const COLORS = ['red', 'yellow', 'green', 'blue'];
  const COLOR_HEX = { red: '#ef4444', yellow: '#eab308', green: '#22c55e', blue: '#3b82f6', wild: '#1f2937' };
  const COLOR_MY = { red: 'အနီ', yellow: 'အဝါ', green: 'အစိမ်း', blue: 'အပြာ' };
  const KIND_MY = { skip: 'ကျော်', reverse: 'ပြောင်း', draw2: '+၂', wild: 'Wild', wild4: 'Wild +၄' };
  const KIND_SHORT = { skip: '⊘', reverse: '⇄', draw2: '+2', wild: 'W', wild4: '+4' };
  const MAX_PLAYERS = 4;
  const HAND_SIZE = 7;

  function buildDeck() {
    const deck = [];
    let id = 0;
    for (const color of COLORS) {
      deck.push({ id: id++, color, kind: 'number', value: 0 });
      for (let v = 1; v <= 9; v++) {
        for (let k = 0; k < 2; k++) deck.push({ id: id++, color, kind: 'number', value: v });
      }
      for (const kind of ['skip', 'reverse', 'draw2']) {
        for (let k = 0; k < 2; k++) deck.push({ id: id++, color, kind, value: null });
      }
    }
    for (let k = 0; k < 4; k++) deck.push({ id: id++, color: 'wild', kind: 'wild', value: null });
    for (let k = 0; k < 4; k++) deck.push({ id: id++, color: 'wild', kind: 'wild4', value: null });
    return deck; // 25 per color x 4 + 8 wilds = 108
  }

  function shuffle(deck) {
    const d = deck.slice();
    for (let i = d.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = d[i]; d[i] = d[j]; d[j] = t;
    }
    return d;
  }

  function isLegal(card, top, currentColor) {
    if (!card || !top) return false;
    if (card.kind === 'wild' || card.kind === 'wild4') return true;
    if (card.color === currentColor) return true;
    if (card.kind === top.kind && card.kind !== 'number') return true;
    if (card.kind === 'number' && top.kind === 'number' && card.value === top.value) return true;
    return false;
  }

  function cardLabel(card) {
    if (!card) return '—';
    if (card.kind === 'wild') return 'Wild';
    if (card.kind === 'wild4') return 'Wild +4';
    const c = COLOR_MY[card.color] || card.color;
    if (card.kind === 'number') return c + ' ' + card.value;
    return c + ' ' + (KIND_MY[card.kind] || card.kind);
  }

  function cardShort(card) {
    if (!card) return '?';
    if (card.kind === 'number') return String(card.value);
    return KIND_SHORT[card.kind] || '?';
  }

  function createRoom(code) {
    return {
      code: String(code || '').toUpperCase(),
      phase: 'lobby', // 'lobby' | 'playing' | 'finished'
      players: [], // { name, isBot, hand, connected, uno, socketId }
      deck: [],
      discard: [],
      currentColor: null,
      turn: 0,
      direction: 1, // 1 = clockwise, -1 = counter-clockwise
      winner: null,
      drewThisTurn: false,
    };
  }

  function addPlayer(room, name, isBot) {
    if (!room || room.phase !== 'lobby') return { ok: false, error: 'room not in lobby' };
    if (room.players.length >= MAX_PLAYERS) return { ok: false, error: 'room full' };
    const clean = String(name || '').trim().slice(0, 16) || 'Player';
    if (room.players.some((p) => p.name === clean)) return { ok: false, error: 'name taken' };
    const p = { name: clean, isBot: !!isBot, hand: [], connected: !isBot, uno: false, socketId: null };
    room.players.push(p);
    return { ok: true, index: room.players.length - 1 };
  }

  function startGame(room) {
    if (!room || room.phase !== 'lobby') return { ok: false, error: 'already started' };
    if (room.players.length < 2) return { ok: false, error: 'need 2+ players' };
    const deck = shuffle(buildDeck());
    room.players.forEach((p) => { p.hand = deck.splice(0, HAND_SIZE); p.uno = false; p.connected = p.isBot ? false : p.connected; });
    // First discard must be a number card (no opening action / wild).
    const idx = deck.findIndex((c) => c.kind === 'number');
    const first = deck.splice(idx, 1)[0];
    room.discard = [first];
    room.currentColor = first.color;
    room.deck = deck;
    room.phase = 'playing';
    room.turn = 0;
    room.direction = 1;
    room.winner = null;
    room.drewThisTurn = false;
    return { ok: true };
  }

  function topCard(room) {
    return room.discard.length ? room.discard[room.discard.length - 1] : null;
  }

  function nextIndex(room, from, steps) {
    const n = room.players.length;
    return (((from + steps * room.direction) % n) + n) % n;
  }

  function ensureDeck(room) {
    if (room.deck.length === 0) {
      const top = room.discard.pop();
      room.deck = shuffle(room.discard);
      room.discard = [top];
    }
  }

  function drawCards(room, playerIdx, n) {
    const p = room.players[playerIdx];
    if (!p) return;
    for (let i = 0; i < n; i++) {
      ensureDeck(room);
      if (!room.deck.length) break;
      p.hand.push(room.deck.pop());
    }
  }

  // Play a card from the current player's hand. `color` is required for
  // Wild / Wild Draw Four (the color the player picks). Returns
  // { ok, error?, played?, won? }.
  function playCard(room, playerIdx, cardId, color) {
    if (!room || room.phase !== 'playing') return { ok: false, error: 'not playing' };
    if (playerIdx !== room.turn) return { ok: false, error: 'not your turn' };
    const p = room.players[playerIdx];
    if (!p) return { ok: false, error: 'no such player' };
    const ci = p.hand.findIndex((c) => c.id === cardId);
    if (ci < 0) return { ok: false, error: 'card not in hand' };
    const card = p.hand[ci];
    if (!isLegal(card, topCard(room), room.currentColor)) return { ok: false, error: 'illegal play' };
    if ((card.kind === 'wild' || card.kind === 'wild4') && !COLORS.includes(color)) {
      return { ok: false, error: 'pick a color' };
    }
    p.hand.splice(ci, 1);
    room.discard.push(card);
    room.currentColor = (card.kind === 'wild' || card.kind === 'wild4') ? color : card.color;
    room.drewThisTurn = false;
    const n = room.players.length;
    let steps = 1;
    if (card.kind === 'skip') steps = 2;
    else if (card.kind === 'reverse') { room.direction *= -1; steps = n === 2 ? 2 : 1; }
    else if (card.kind === 'draw2' || card.kind === 'wild4') {
      const victim = nextIndex(room, room.turn, 1);
      drawCards(room, victim, card.kind === 'draw2' ? 2 : 4);
      steps = 2; // victim draws and loses the turn — no stacking chains
    }
    p.uno = p.hand.length === 1; // auto "UNO!" at 1 card — no forget-penalty
    if (p.hand.length === 0) {
      room.phase = 'finished';
      room.winner = p.name;
      return { ok: true, played: card, won: true };
    }
    room.turn = nextIndex(room, room.turn, steps);
    return { ok: true, played: card, won: false };
  }

  // Draw one card; the turn stays with the player (they may then play a
  // legal card or pass).
  function drawOne(room, playerIdx) {
    if (!room || room.phase !== 'playing') return { ok: false, error: 'not playing' };
    if (playerIdx !== room.turn) return { ok: false, error: 'not your turn' };
    drawCards(room, playerIdx, 1);
    room.drewThisTurn = true;
    const hand = room.players[playerIdx].hand;
    return { ok: true, drawn: hand[hand.length - 1] || null };
  }

  // Pass — only after drawing at least once this turn.
  function passTurn(room, playerIdx) {
    if (!room || room.phase !== 'playing') return { ok: false, error: 'not playing' };
    if (playerIdx !== room.turn) return { ok: false, error: 'not your turn' };
    if (!room.drewThisTurn) return { ok: false, error: 'draw first' };
    room.drewThisTurn = false;
    room.turn = nextIndex(room, room.turn, 1);
    return { ok: true };
  }

  function pickBotColor(p) {
    const counts = { red: 0, yellow: 0, green: 0, blue: 0 };
    (p.hand || []).forEach((c) => { if (counts[c.color] !== undefined) counts[c.color]++; });
    return COLORS.reduce((a, b) => (counts[b] > counts[a] ? b : a), 'red');
  }

  // Bot turn: play the first legal card (numbers first, wilds last), else
  // draw and play the drawn card if legal, else pass.
  function botMove(room, playerIdx) {
    const p = room.players[playerIdx];
    if (!p || room.phase !== 'playing' || playerIdx !== room.turn) return { ok: false, error: 'not bot turn' };
    const top = topCard(room);
    const legal = p.hand.filter((c) => isLegal(c, top, room.currentColor));
    const rank = (c) => (c.kind === 'number' ? 0 : (c.kind === 'wild' || c.kind === 'wild4') ? 2 : 1);
    legal.sort((a, b) => rank(a) - rank(b));
    if (legal.length) {
      const card = legal[0];
      const color = (card.kind === 'wild' || card.kind === 'wild4') ? pickBotColor(p) : undefined;
      return playCard(room, playerIdx, card.id, color);
    }
    const d = drawOne(room, playerIdx);
    if (!d.ok) return d;
    const drawn = d.drawn;
    if (drawn && isLegal(drawn, topCard(room), room.currentColor)) {
      const color = (drawn.kind === 'wild' || drawn.kind === 'wild4') ? pickBotColor(p) : undefined;
      return playCard(room, playerIdx, drawn.id, color);
    }
    return passTurn(room, playerIdx);
  }

  // Public view for the overlay / dashboard — NEVER includes hands.
  function publicView(room) {
    if (!room) return null;
    return {
      code: room.code,
      phase: room.phase,
      players: room.players.map((p) => ({
        name: p.name, isBot: p.isBot, connected: p.connected, cards: p.hand.length, uno: p.uno,
      })),
      topCard: topCard(room),
      currentColor: room.currentColor,
      turn: room.turn,
      turnName: room.players[room.turn] ? room.players[room.turn].name : null,
      direction: room.direction,
      winner: room.winner,
      deckCount: room.deck.length,
    };
  }

  // Private view for one player — their own hand + the public table.
  function playerView(room, playerIdx) {
    const v = publicView(room);
    if (!v) return null;
    const p = room.players[playerIdx];
    v.you = {
      index: playerIdx,
      name: p ? p.name : null,
      hand: p ? p.hand : [],
      isYourTurn: room.phase === 'playing' && room.turn === playerIdx,
      drewThisTurn: room.drewThisTurn,
    };
    return v;
  }

  const api = {
    COLORS, COLOR_HEX, COLOR_MY, KIND_MY, KIND_SHORT, MAX_PLAYERS, HAND_SIZE,
    buildDeck, shuffle, isLegal, cardLabel, cardShort,
    createRoom, addPlayer, startGame, topCard, nextIndex,
    drawCards, playCard, drawOne, passTurn, botMove, pickBotColor,
    publicView, playerView,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.UNO = api;
})(typeof window !== 'undefined' ? window : globalThis);
