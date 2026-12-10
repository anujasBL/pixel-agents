// Pixel HQ webview: renders the office + lounge and the agents, talks to the extension.
//
// Busy agents work at their desk in the office (left room). Agents waiting for you
// (turn finished, or freshly launched) relax in the lounge (right room) until called.
(function () {
  'use strict';

  const S = window.Sprites;
  const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : { postMessage() {}, getState() {}, setState() {} };

  // ------------------------------------------------------------------ world layout

  const T = 16;
  const DESK_ROWS = 3; // desks per department column
  /** Leads table: session leads sit together at a long table below the department desks. */
  const LEAD_TABLE = document.body.dataset.leadTable !== 'off';
  const LEAD_ROWS = LEAD_TABLE ? 3 : 0; // seats, table, aisle in front
  // wall (3) + a seat/desk/aisle triple per desk row + the leads table + a bottom aisle
  const ROWS = 4 + 3 * DESK_ROWS + LEAD_ROWS;
  const STRIP_GAP = 6; // between the rooms when stacked

  /**
   * Room widths follow the pane's shape. At their narrowest both rooms are 22 columns wide (office 0..21,
   * partition 22, lounge 23..44). When the pane is wider than that picture, each room gets extra columns:
   * the department columns spread apart and the lounge's furniture groups move apart, so the office fills
   * the pane instead of leaving bars at the sides. The width is fixed when the page loads; a resize that
   * calls for a different width reloads the page (see checkRoomPlan).
   */
  const BASE_COLS = 45;
  const BASE_PART = 22;
  const MAX_EXTRA = 12; // per room
  function roomPlan(w, h, orient) {
    if (!(w > 0 && h > 0)) return { view: 'wide', ox: 0, lx: 0 };
    const stackedH = 2 * ROWS * T + STRIP_GAP;
    const wideFit = Math.min(w / (BASE_COLS * T), h / (ROWS * T));
    const stackFit = Math.min(w / ((BASE_PART + 1) * T), h / stackedH);
    // Auto: stack the rooms when that shows the office clearly bigger (a tall, narrow pane).
    const view = orient === 'wide' || orient === 'stacked' ? orient : stackFit > wideFit * 1.15 ? 'stacked' : 'wide';
    const clamp = (v, max) => Math.max(0, Math.min(max, v));
    if (view === 'stacked') {
      const e = clamp(Math.floor(((w / h) * stackedH) / T) - (BASE_PART + 1), MAX_EXTRA);
      return { view, ox: e, lx: e };
    }
    const e = clamp(Math.floor((w / h) * ROWS) - BASE_COLS, 2 * MAX_EXTRA);
    return { view, ox: Math.floor(e / 2), lx: e - Math.floor(e / 2) };
  }
  const stageEl = document.getElementById('stage');
  const PLAN = roomPlan(stageEl ? stageEl.clientWidth : 0, stageEl ? stageEl.clientHeight : 0, document.body.dataset.orientation);
  const OX = PLAN.ox; // extra office columns
  const LX = PLAN.lx; // extra lounge columns

  const COLS = BASE_COLS + OX + LX;
  const WORLD_W = COLS * T;
  const WORLD_H = ROWS * T;
  const WALL_H = 3 * T;

  const PART_X = BASE_PART + OX; // partition column between the office and the lounge
  /** Office things centred in the room (leads table, outbox, sign) move by half the extra width. */
  const MID = Math.floor(OX / 2);
  /** Lounge furniture groups, left to right, and how far each moves right in a wider lounge. */
  const SH_L = OX; // sofas, kitchen, water cooler
  const SH_BAR = OX + Math.round(LX * 0.25); // door and coffee bar
  const SH_GAME = OX + Math.round(LX * 0.5); // TV and bean bags
  const SH_POOL = OX + Math.round(LX * 0.7); // pool table
  const SH_R = OX + LX; // vending machine and arcades against the right wall
  const DOORWAY_ROWS = [6, 7];
  const DOOR_TILE = [29 + SH_BAR, 3];
  const DOOR_POS = { x: (29 + SH_BAR) * T + 8, y: 50 };
  /** Exit in the office's left wall: a lead whose session was closed waves goodbye and leaves this way. */
  const EXIT_ROWS = [6, 7];
  const EXIT_TILE = [0, 6];
  const EXIT_POS = { x: -12, y: 6 * T + 13 }; // just outside the wall

  /** Office layout, chosen with the Layout button: one desk each, or shared team tables. */
  const LAYOUT_IDS = ['teamTables', 'bullpen', 'desks', 'cubicles'];
  const LAYOUT = LAYOUT_IDS.includes(document.body.dataset.layout) ? document.body.dataset.layout : 'teamTables';
  const DESKY = LAYOUT === 'desks' || LAYOUT === 'cubicles'; // one desk per person (same seats either way)
  const DESK_COLS = 5; // one department per column
  /** Department columns: 4 tiles apart, more in a wider office, centred in the room. */
  const PITCH = 4 + Math.floor(OX / DESK_COLS);
  const MARGIN = 1 + Math.floor((OX - (PITCH - 4) * DESK_COLS) / 2);
  const colTile = (c) => MARGIN + c * PITCH;
  const colX = (c) => colTile(c) * T; // left edge of a column's furniture

  /**
   * Seats in the office. Each has a column, a rank (the order seats fill within a column), the way its
   * sitter faces, where its name tag goes and the tiles its furniture blocks.
   */
  const STATIONS = [];
  /** Team tables (teamTables layout): two 4-seat tables per column. */
  const PODS = [];
  if (DESKY) {
    for (let r = 0; r < DESK_ROWS; r++) {
      for (let c = 0; c < DESK_COLS; c++) {
        const sx = colTile(c);
        const sy = 3 + r * 3;
        const deskX = sx * T;
        const deskTopY = (sy + 1) * T - 4;
        STATIONS.push({
          index: STATIONS.length,
          col: c,
          rank: r,
          face: 'down',
          sx,
          sy,
          deskX,
          deskTopY,
          approach: [sx, sy],
          seat: { x: deskX + 16, y: deskTopY + 8 },
          helperSpot: [sx + 2, sy],
          label: { x: deskX + 16, y: deskTopY + 23, anchor: 'center' },
          hit: { x0: deskX, x1: deskX + 32, y1: deskTopY + 22 },
          blocks: [[sx, sy + 1], [sx + 1, sy + 1]],
        });
      }
    }
  } else {
    // Two tables per column (table rows 4 and 9), three in the bullpen. Two sit behind each table facing
    // you, two in front with their backs to you. Seats fill front-facing first, top table first.
    const TABLE_ROWS = LAYOUT === 'bullpen' ? [4, 7, 10] : [4, 9];
    for (let c = 0; c < DESK_COLS; c++) {
      const sx = colTile(c);
      const pods = TABLE_ROWS.map((tr) => {
        const pod = { col: c, tr, x: sx * T - 6, top: tr * T - 6, seats: [], blocks: [[sx, tr], [sx + 1, tr]] };
        PODS.push(pod);
        return pod;
      });
      let rank = 0;
      for (const face of ['down', 'up']) {
        for (const pod of pods) {
          for (const k of [0, 1]) {
            const x = (sx + k) * T + 8;
            const front = face === 'down';
            const st = {
              index: STATIONS.length,
              col: c,
              rank: rank++,
              face,
              pod,
              side: k,
              approach: [sx + k, front ? pod.tr - 1 : pod.tr + 1],
              seat: { x, y: front ? pod.top + 8 : pod.top + 36 },
              clipY: pod.top + 2,
              helperSpot: [sx + 2, front ? pod.tr - 1 : pod.tr + 1],
              // Name tags sit on the table (front row) or under the chair (back row), pushed outwards.
              label: { x: k ? x - 5 : x + 5, y: front ? pod.top + 1 : pod.top + 37, anchor: k ? 'left' : 'right' },
              hit: front ? { x0: x - 8, x1: x + 8, y0: pod.top - 18, y1: pod.top + 8 } : { x0: x - 8, x1: x + 8, y0: pod.top + 12, y1: pod.top + 36 },
              blocks: [],
            };
            pod.seats.push(st);
            STATIONS.push(st);
          }
        }
      }
    }
  }

  /**
   * The leads table: one long table, leads seated behind it facing you, every other tile. Seats fill from
   * the middle out. They come after the department seats, so remembered seat numbers stay valid.
   */
  const LEAD = LEAD_TABLE
    ? { seatRow: 3 + 3 * DESK_ROWS, tableRow: 4 + 3 * DESK_ROWS, x: (2 + MID) * T, w: 17 * T, cols: [9, 11, 7, 13, 5, 15, 3, 17].map((c) => c + MID) }
    : null;
  const LEAD_SEATS = [];
  if (LEAD) {
    LEAD.top = LEAD.tableRow * T - 6;
    LEAD.cols.forEach((c, rank) => {
      const x = c * T + 8;
      const st = {
        index: STATIONS.length,
        col: -1, // no department column
        rank,
        lead: true,
        face: 'down',
        side: 0,
        approach: [c, LEAD.seatRow],
        seat: { x, y: LEAD.top + 8 },
        clipY: LEAD.top + 2,
        helperSpot: [c + 1, LEAD.seatRow],
        // name tags: on the table top, every other one below the table (the plate on its front stays clear)
        label: { x, y: ((c - MID - 3) / 2) % 2 === 1 ? LEAD.top + 23 : LEAD.top + 6, anchor: 'lead' },
        hit: { x0: x - 8, x1: x + 8, y0: LEAD.top - 18, y1: LEAD.top + 8 },
        blocks: [],
      };
      STATIONS.push(st);
      LEAD_SEATS.push(st);
    });
  }

  // Lounge furniture (world px). Sofas sit around a coffee table, a kitchen runs along the bottom.
  const SOFA_TOP = { x: (25 + SH_L) * T, y: 5 * T - 22 }; // faces the viewer
  const SOFA_BOTTOM = { x: (25 + SH_L) * T, y: 9 * T - 20 }; // faces away
  const ARM_LEFT = { x: (24 + SH_L) * T, y: 6 * T - 6 }; // faces right
  const ARM_RIGHT = { x: (28 + SH_L) * T, y: 6 * T - 6 }; // faces left
  const TABLE = { x: (25 + SH_L) * T, y: 6 * T + 1 };
  const KITCHEN = { x: (28 + SH_L) * T, y: ROWS * T - 34 };
  const COOLER = { x: (23 + SH_L) * T + 2, y: ROWS * T - 30 };

  // Games & snacks (right half of the lounge).
  const COFFEE_BAR = { x: (30 + SH_BAR) * T + 2, y: 4 * T - 30, tiles: [30, 31, 32].map((x) => [x + SH_BAR, 3]) };
  const TV_POS = { x: (35 + SH_GAME) * T + 2, y: 12 };
  const TV_STAND = { x: (35 + SH_GAME) * T, y: 4 * T - 14, tiles: [35, 36, 37].map((x) => [x + SH_GAME, 3]) };
  const VENDING = { x: (40 + SH_R) * T + 2, y: 4 * T - 40, tiles: [40, 41].map((x) => [x + SH_R, 3]) };
  const ARCADES = [
    { x: (42 + SH_R) * T, y: 4 * T - 34, tile: [42 + SH_R, 3], color: '#e5584f' },
    { x: (43 + SH_R) * T + 1, y: 4 * T - 34, tile: [43 + SH_R, 3], color: '#36b979' },
  ];
  const POOL = { x: (38 + SH_POOL) * T, y: 7 * T + 1, w: 48, h: 30, tiles: [[38, 7], [39, 7], [40, 7], [38, 8], [39, 8], [40, 8]].map(([x, y]) => [x + SH_POOL, y]) };

  // Lounge games: ping-pong along the bottom of the pool corner, a dart board above the coffee bar, a chess table by the sofas.
  const PINGPONG = { x: (35 + SH_POOL) * T, y: 11 * T + 2, w: 48, h: 26, tiles: [35, 36, 37].flatMap((x) => [11, 12].map((y) => [x + SH_POOL, y])) };
  const DARTBOARD = { x: (31 + SH_BAR) * T + 1, y: 9, w: 14, h: 14, cx: (31 + SH_BAR) * T + 8, cy: 16 };
  const CHESS = { x: (25 + SH_L) * T + 1, y: 11 * T + 1, w: 30, h: 30, tiles: [25, 26].flatMap((x) => [11, 12].map((y) => [x + SH_L, y])) };
  const CHESS_SEAT_Y = 11 * T + 26;

  /** Places in the lounge. Seats are preferred over standing spots. */
  const LOUNGE = [
    ...[0, 1, 2].map((i) => ({ approach: [25 + SH_L + i, 5], pos: { x: (25 + SH_L + i) * T + 8, y: SOFA_TOP.y + 22 }, pose: 'sofa', dir: 'down', sortY: SOFA_TOP.y + 22.5, seat: true })),
    ...[0, 1, 2].map((i) => ({ approach: [25 + SH_L + i, 7], pos: { x: (25 + SH_L + i) * T + 8, y: SOFA_BOTTOM.y + 12 }, pose: 'sofa', dir: 'up', sortY: SOFA_BOTTOM.y + 12, seat: true })),
    { approach: [24 + SH_L, 5], pos: { x: (24 + SH_L) * T + 8, y: ARM_LEFT.y + 19 }, pose: 'sit', dir: 'right', sortY: ARM_LEFT.y + 19, seat: true },
    { approach: [28 + SH_L, 5], pos: { x: (28 + SH_L) * T + 8, y: ARM_RIGHT.y + 19 }, pose: 'sit', dir: 'left', sortY: ARM_RIGHT.y + 19, seat: true },
  ];

  /** Activity spots: idle agents wander over now and then. They are never used as plain resting places. */
  const ACTIVITY_SPOTS = [
    { act: 'coffee', approach: [30 + SH_BAR, 4], dir: 'up', machine: 'bar' },
    { act: 'coffee', approach: [31 + SH_BAR, 4], dir: 'up', machine: 'bar' },
    { act: 'coffee', approach: [28 + SH_L, ROWS - 2], dir: 'down', machine: 'kitchen' },
    { act: 'game', approach: [35 + SH_GAME, 5], pos: { x: (35 + SH_GAME) * T + 8, y: 5 * T + 11 }, pose: 'sofa', dir: 'up', sortY: 5 * T + 11, bag: '#7b5ea7' },
    { act: 'game', approach: [37 + SH_GAME, 5], pos: { x: (37 + SH_GAME) * T + 8, y: 5 * T + 11 }, pose: 'sofa', dir: 'up', sortY: 5 * T + 11, bag: '#3f8fb0' },
    { act: 'pool', approach: [37 + SH_POOL, 7], dir: 'right' },
    { act: 'pool', approach: [41 + SH_POOL, 8], dir: 'left' },
    { act: 'pool', approach: [39 + SH_POOL, 9], dir: 'up' },
    { act: 'snack', approach: [40 + SH_R, 4], dir: 'up' },
    { act: 'arcade', approach: [42 + SH_R, 4], dir: 'up', cabinet: 0 },
    { act: 'arcade', approach: [43 + SH_R, 4], dir: 'up', cabinet: 1 },
    { act: 'darts', approach: [30 + SH_BAR, 6], dir: 'up', side: 0 },
    { act: 'darts', approach: [32 + SH_BAR, 6], dir: 'up', side: 1 },
    { act: 'pingpong', approach: [34 + SH_POOL, 11], dir: 'right', side: 0 },
    { act: 'pingpong', approach: [38 + SH_POOL, 11], dir: 'left', side: 1 },
    { act: 'chess', approach: [24 + SH_L, 11], pos: { x: (24 + SH_L) * T + 9, y: CHESS_SEAT_Y }, pose: 'sit', dir: 'right', sortY: CHESS_SEAT_Y + 4, stool: true, side: 0 },
    { act: 'chess', approach: [27 + SH_L, 11], pos: { x: (27 + SH_L) * T + 7, y: CHESS_SEAT_Y }, pose: 'sit', dir: 'left', sortY: CHESS_SEAT_Y + 4, stool: true, side: 1 },
  ];
  for (const a of ACTIVITY_SPOTS) LOUNGE.push(a);
  const ACT_MS = { coffee: [6000, 9000], snack: [4000, 6500], game: [25_000, 50_000], pool: [30_000, 70_000], arcade: [15_000, 35_000], darts: [20_000, 45_000], pingpong: [25_000, 60_000], chess: [40_000, 90_000] };
  /** Activities for two: a lone player waits for company, so these are joined more often. */
  const TWO_PLAYER = ['pool', 'game', 'darts', 'pingpong', 'chess'];

  /** Office nameplate on the back wall, between the whiteboard and the clock. */
  const SIGN = { x: 116 + MID * T, y: 7, w: S.SIGN_W, h: S.SIGN_H };
  let officeName = '';

  /** Shared MCP server rack in the office, against the partition. */
  const RACK = { tiles: [[PART_X - 1, 9], [PART_X - 1, 10]], x: (PART_X - 1) * T + 1, y: 11 * T - 32, w: 14, h: 32 };

  /**
   * Shared office equipment. An agent walks to the approach tile, faces it, uses it and goes back to its seat.
   * Back-right corner: a filing cabinet of rules and a bookcase of skill manuals (fetched, then read at the seat).
   * Front wall: a printer for docs the agent writes, a web globe for browsing, the "Ship it" outbox for commits.
   * Back wall: the whiteboard, where long thinks get worked out. One user at a time each.
   */
  const RESOURCES = {
    rule: { tile: [PART_X - 1, 3], approach: [PART_X - 1, 4], face: 'up', x: (PART_X - 1) * T + 1, y: 4 * T - 30, w: 14, h: 28, user: null },
    skill: { tile: [PART_X - 2, 3], approach: [PART_X - 2, 4], face: 'up', x: (PART_X - 2) * T, y: 4 * T - 32, w: 16, h: 30, user: null },
    printer: { tile: [0, ROWS - 1], approach: [0, ROWS - 2], face: 'down', x: 2, y: ROWS * T - 24, w: 16, h: 22, user: null },
    outbox: { tile: [11 + MID, ROWS - 1], approach: [11 + MID, ROWS - 2], face: 'down', x: (11 + MID) * T, y: ROWS * T - 15, w: 16, h: 13, user: null },
    web: { tile: [PART_X - 2, ROWS - 1], approach: [PART_X - 2, ROWS - 2], face: 'down', x: (PART_X - 2) * T + 1, y: ROWS * T - 30, w: 14, h: 28, user: null },
    board: { tile: null, approach: [4, 3], face: 'up', x: 64, y: 4, w: 46, h: 24, user: null, notes: null },
  };
  /** Thinking this long without a break sends an agent to the whiteboard (or pacing, if it's taken). */
  const TUNE = { longThinkMs: 20_000 };
  const DOC_FILE = /\.(md|mdx|markdown|txt|rst|adoc)$/i;

  // Office-wide happenings: printed docs, parcels waiting to ship, rockets, paper planes.
  const printLog = []; // { name, who, at }
  const outbox = { parcels: [], shipped: 0, lastPush: null };
  const pushes = []; // pushes waiting for a rocket: { who, at }
  const rockets = [];
  const planes = [];
  let hourOverride = null; // preview hook: pretend it's this hour
  /** Seasonal theme: 'none' (off), spring, summer, autumn, winter, halloween or christmas. */
  let season = 'none';
  let seasonSetting = 'auto'; // pixelOffice.season: auto follows the calendar
  let seasonDate = null; // preview hook: pretend it's this date

  const PLANTS = [
    { tile: [PART_X - 1, ROWS - 1], kind: 0 },
    { tile: [23 + SH_L, 3], kind: 0 },
    { tile: [44 + SH_R, 3], kind: 1 },
    { tile: [44 + SH_R, ROWS - 1], kind: 0 },
  ];

  const blocked = [];
  for (let y = 0; y < ROWS; y++) blocked.push(new Array(COLS).fill(y < 3));
  const block = (x, y) => {
    if (x >= 0 && y >= 0 && x < COLS && y < ROWS) blocked[y][x] = true;
  };
  for (let y = 3; y < ROWS; y++) if (!DOORWAY_ROWS.includes(y)) block(PART_X, y);
  for (const st of STATIONS) for (const [x, y] of st.blocks) block(x, y);
  for (const p of PODS) for (const [x, y] of p.blocks) block(x, y);
  if (LEAD) for (let x = LEAD.x / T; x < (LEAD.x + LEAD.w) / T; x++) block(x, LEAD.tableRow);
  for (const p of PLANTS) block(p.tile[0], p.tile[1]);
  for (const [x, y] of RACK.tiles) block(x, y);
  for (const r of Object.values(RESOURCES)) if (r.tile) block(r.tile[0], r.tile[1]);
  for (const thing of [COFFEE_BAR, TV_STAND, VENDING, POOL, PINGPONG, CHESS]) for (const [x, y] of thing.tiles) block(x, y);
  for (const a of ARCADES) block(a.tile[0], a.tile[1]);
  for (let x = 25 + SH_L; x <= 27 + SH_L; x++) {
    block(x, 4); // top sofa
    block(x, 6); // table
    block(x, 8); // bottom sofa
  }
  block(24 + SH_L, 6);
  block(28 + SH_L, 6);
  for (let x = 28 + SH_L; x <= 31 + SH_L; x++) block(x, ROWS - 1); // kitchen counter
  block(23 + SH_L, ROWS - 1); // water cooler

  const tileFeet = (tx, ty) => ({ x: tx * T + 8, y: ty * T + 13 });

  // Standing spots: every free lounge tile, facing the coffee table. Tier 1 is a checkerboard
  // (room to breathe), tier 2 fills the gaps when the agent roster is large.
  {
    const reserved = new Set(LOUNGE.map((l) => l.approach.join(',')));
    reserved.add(DOOR_TILE.join(','));
    for (const y of DOORWAY_ROWS) reserved.add(`${PART_X + 1},${y}`);
    // Not in front of the bottom sofa (it would hide the people sitting on it), and not on
    // the bottom row (their name tags would fall off the edge).
    for (let x = 25 + SH_L; x <= 27 + SH_L; x++) reserved.add(`${x},9`);
    for (const [x, y] of [[35, 4], [36, 4], [37, 4], [36, 5]]) reserved.add(`${x + SH_GAME},${y}`); // TV and bean bags
    for (const [x, y] of [[37, 8], [41, 7], [39, 6]]) reserved.add(`${x + SH_POOL},${y}`); // round the pool table
    const sights = [[26 + SH_L, 6], [36 + SH_GAME, 3], [39 + SH_POOL, 8], [31 + SH_BAR, 3], [42 + SH_R, 3]];
    for (let y = 3; y < ROWS - 1; y++) {
      for (let x = PART_X + 1; x < COLS; x++) {
        if (blocked[y][x] || reserved.has(`${x},${y}`)) continue;
        const [sx, sy] = sights.reduce((b, q) => (Math.hypot(q[0] - x, q[1] - y) < Math.hypot(b[0] - x, b[1] - y) ? q : b));
        const dx = sx - x, dy = sy - y;
        const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
        LOUNGE.push({ approach: [x, y], dir, tier: (x + y) % 2 === 0 ? 1 : 2 });
      }
    }
  }
  const loungeTier = (i) => (LOUNGE[i].act ? 3 : LOUNGE[i].seat ? 0 : LOUNGE[i].tier || 1);

  function findPath(from, to) {
    const key = (x, y) => y * COLS + x;
    const prev = new Map();
    const q = [from];
    prev.set(key(from[0], from[1]), null);
    while (q.length) {
      const [x, y] = q.shift();
      if (x === to[0] && y === to[1]) break;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
        if (blocked[ny][nx] && !(nx === to[0] && ny === to[1])) continue;
        const k = key(nx, ny);
        if (prev.has(k)) continue;
        prev.set(k, [x, y]);
        q.push([nx, ny]);
      }
    }
    if (!prev.has(key(to[0], to[1]))) return [to];
    const out = [];
    for (let p = to; p; p = prev.get(key(p[0], p[1]))) out.unshift(p);
    return out.slice(1);
  }

  // ------------------------------------------------------------------ static background

  function renderBackground() {
    const c = document.createElement('canvas');
    c.width = WORLD_W;
    c.height = WORLD_H;
    const g = c.getContext('2d');
    const R = (x, y, w, h, col) => {
      g.fillStyle = col;
      g.fillRect(x, y, w, h);
    };
    const officeW = PART_X * T;
    const loungeX = (PART_X + 1) * T;

    // office: wood planks
    for (let y = WALL_H; y < WORLD_H; y += 4) {
      const row = (y - WALL_H) / 4;
      R(0, y, officeW, 4, row % 2 ? '#c99b6d' : '#c4956a');
      R(0, y + 3, officeW, 1, '#b5865b');
      const off = (row * 37) % 48;
      for (let x = off; x < officeW; x += 48) R(x, y, 1, 3, '#b0815a');
    }
    // leads table rug: deep red with a gold border, under the seats, table and the aisle in front
    if (LEAD) {
      const rx = LEAD.x - 10;
      const ry = LEAD.seatRow * T - 4;
      const rw = LEAD.w + 20;
      const rh = 3 * T + 2;
      R(rx, ry, rw, rh, '#c9a44c');
      R(rx + 1, ry + 1, rw - 2, rh - 2, '#6e2f3d');
      R(rx + 3, ry + 3, rw - 6, rh - 6, '#7d3a4a');
      for (let x = rx + 6; x < rx + rw - 6; x += 6) {
        R(x, ry + 3, 2, 1, '#9a5263');
        R(x, ry + rh - 4, 2, 1, '#9a5263');
      }
    }
    // lounge: blue carpet wall to wall, kitchen corner included
    R(loungeX, WALL_H, WORLD_W - loungeX, WORLD_H - WALL_H, '#4f6594');
    for (let y = WALL_H; y < WORLD_H; y += 4) {
      for (let x = loungeX + ((y / 4) % 2) * 2; x < WORLD_W; x += 4) R(x, y, 1, 1, '#5a70a0');
    }

    // office back wall (cream)
    R(0, 0, officeW, WALL_H, '#e6dac4');
    R(0, 0, officeW, 3, '#b9a98c');
    R(0, 28, officeW, 1, '#cdbd9f');
    R(0, 29, officeW, 15, '#d8c9ac');
    for (let x = 6; x < officeW; x += 12) R(x, 30, 1, 13, '#cdbd9f');
    R(0, 44, officeW, 4, '#7a5a40');
    R(0, 44, officeW, 1, '#94704f');
    // lounge back wall (navy)
    R(loungeX, 0, WORLD_W - loungeX, WALL_H, '#2f3d5c');
    R(loungeX, 0, WORLD_W - loungeX, 3, '#24304a');
    R(loungeX, 30, WORLD_W - loungeX, 14, '#283552');
    R(loungeX, 44, WORLD_W - loungeX, 4, '#1d263b');
    R(loungeX, 44, WORLD_W - loungeX, 1, '#3a4a6e');

    const draw = (spr, x, y) => g.drawImage(spr, x - 1, y - 1);
    draw(S.windowSprite(), 18, 5);
    draw(S.whiteboard(), 64, 4);
    draw(S.officeSign(), SIGN.x, SIGN.y);
    draw(S.clockSprite(), 197 + OX * T, 8);
    draw(S.wallShelf(1), 216 + OX * T, 14);
    draw(S.wallShelf(0), 258 + OX * T, 14);
    draw(S.windowSprite(), 304 + OX * T, 5);
    draw(S.frame('a'), (24 + SH_L) * T + 2, 10);
    draw(S.frame('wide'), (25 + SH_L) * T + 6, 8);
    draw(S.frame('b'), (27 + SH_L) * T + 8, 10);
    draw(S.door(), DOOR_TILE[0] * T - 2, WALL_H - 31);
    draw(S.tv(), TV_POS.x, TV_POS.y);
    // rug in the game corner
    const gx = SH_GAME * T;
    R(gx + 34 * T + 4, 4 * T + 2, 4 * T + 8, 2 * T + 6, '#5b3f7a');
    R(gx + 34 * T + 6, 4 * T + 4, 4 * T + 4, 2 * T + 2, '#6c4d8f');
    for (let x = gx + 34 * T + 8; x < gx + 38 * T + 10; x += 6) R(x, 4 * T + 5, 2, 1, '#8b6bb0');

    // partition wall with a doorway
    const px = PART_X * T;
    const top = DOORWAY_ROWS[0] * T;
    const bottom = (DOORWAY_ROWS[DOORWAY_ROWS.length - 1] + 1) * T;
    R(px, 0, T, top, '#2a2838');
    R(px + 2, 0, T - 4, top - 6, '#353247');
    R(px, top - 6, T, 6, '#4a4560');
    R(px, top, T, bottom - top, '#8c7a62'); // threshold
    R(px, top, T, 1, '#6f604c');
    R(px, bottom, T, WORLD_H - bottom, '#2a2838');
    R(px + 2, bottom, T - 4, WORLD_H - bottom, '#353247');

    // outer frame
    R(0, 0, 2, WORLD_H, '#2a2838');
    R(WORLD_W - 2, 0, 2, WORLD_H, '#2a2838');
    R(0, WORLD_H - 2, WORLD_W, 2, '#2a2838');

    // exit in the office's left wall: an opening with jambs, a threshold, a doormat and a green sign
    const ey = EXIT_ROWS[0] * T;
    const eh = EXIT_ROWS.length * T;
    R(0, ey, 2, eh, '#0f0e16'); // the way out
    R(2, ey, 2, eh, '#8c7a62'); // threshold
    R(2, ey, 2, 1, '#6f604c');
    R(0, ey - 3, 5, 3, '#4a4560'); // jambs
    R(0, ey + eh, 5, 3, '#4a4560');
    R(0, ey - 3, 5, 1, '#5d5775');
    R(5, ey + 3, 9, eh - 6, '#2f6b45'); // mat
    R(6, ey + 4, 7, eh - 8, '#3f8a5a');
    for (let y = ey + 6; y < ey + eh - 5; y += 3) R(7, y, 5, 1, '#52a16d');
    R(3, ey - 12, 11, 7, '#1e5e36'); // sign
    R(4, ey - 11, 9, 5, '#33b35f');
    R(7, ey - 9, 5, 1, '#f4fff6'); // ← arrow
    R(6, ey - 10, 1, 3, '#f4fff6');
    R(5, ey - 9, 1, 1, '#f4fff6');
    drawSeasonWalls(g, R);
    return c;
  }

  // ------------------------------------------------------------------ seasons

  const SEASONS = ['spring', 'summer', 'autumn', 'winter', 'halloween', 'christmas'];
  const BULBS = {
    christmas: ['#ff5252', '#ffd23f', '#4fc3f7', '#7bdc6f'],
    halloween: ['#ff9a2e', '#b36bff', '#ff9a2e', '#8ae65c'],
  };

  /** The season for a date: Christmas runs Dec 1 to Jan 2, Halloween Oct 20 to Nov 1, the rest follow the calendar. */
  function seasonFor(d) {
    const m = d.getMonth() + 1;
    const day = d.getDate();
    if (m === 12 || (m === 1 && day <= 2)) return 'christmas';
    if ((m === 10 && day >= 20) || (m === 11 && day === 1)) return 'halloween';
    if (m >= 3 && m <= 5) return 'spring';
    if (m >= 6 && m <= 8) return 'summer';
    if (m >= 9 && m <= 11) return 'autumn';
    return 'winter';
  }

  /** The wall strands: cord sag at x within a span, and the bulb positions along it. */
  function strandSpans() {
    return [[2, PART_X * T - 2], [(PART_X + 1) * T + 2, WORLD_W - 2]];
  }
  const sag = (x, x0) => 3 + Math.round(2.5 * Math.sin((((x - x0) % 32) / 32) * Math.PI));
  function bulbPoints() {
    const pts = [];
    for (const [x0, x1] of strandSpans()) for (let x = x0 + 4; x < x1; x += 8) pts.push({ x, y: sag(x, x0) + 1 });
    return pts;
  }

  /** Static wall decorations for the season, painted into the background. */
  function drawSeasonWalls(g, R) {
    if (season === 'none') return;
    const spans = strandSpans();
    const draw = (spr, x, y) => g.drawImage(spr, x - 1, y - 1);
    if (BULBS[season]) {
      for (const [x0, x1] of spans) for (let x = x0; x < x1; x++) R(x, sag(x, x0), 1, 1, season === 'christmas' ? '#2f5a3a' : '#3a2a4a');
    }
    if (season === 'christmas') {
      draw(S.wreath(), DOOR_TILE[0] * T + 2, 30);
    } else if (season === 'halloween') {
      draw(S.cobweb(), 3, 3);
      draw(S.cobweb(), (PART_X + 1) * T + 3, 3);
      for (const [x, y] of [[140 + MID * T, 36], [(26 + SH_L) * T, 34], [(41 + SH_R) * T - 20, 8]]) {
        R(x, y, 1, 3, '#4a4560'); // hanging spiders
        R(x - 1, y + 3, 3, 2, '#1b1a26');
      }
    } else if (season === 'winter') {
      for (const [x0, x1] of spans) {
        for (let x = x0, i = 0; x < x1; x += 5, i++) {
          R(x, 3, 3, 1, '#f5f9ff');
          R(x, 4, 2, 1 + ((i * 7) % 4), '#dff3ff');
        }
      }
    } else if (season === 'autumn') {
      const cols = ['#e8861f', '#c0392b', '#f2c14e', '#a85a1c'];
      for (const [x0, x1] of spans) {
        for (let x = x0, i = 0; x < x1; x += 6, i++) {
          R(x, 3, 6, 1, '#6b4a32');
          R(x, 4 + (i % 2), 3, 2, cols[i % cols.length]);
        }
      }
    } else if (season === 'spring') {
      for (const [x0, x1] of spans) {
        for (let x = x0; x < x1; x++) R(x, 3 + (x % 4 === 0 ? 1 : 0), 1, 1, '#4f9a52');
        for (let x = x0 + 3, i = 0; x < x1; x += 7, i++) {
          R(x, 4, 3, 3, ['#ff8fb8', '#ffffff', '#ffd45c', '#c9a0ff'][i % 4]);
          R(x + 1, 5, 1, 1, '#ffd45c');
        }
      }
    } else if (season === 'summer') {
      const cols = ['#e5584f', '#f2c14e', '#2fb3c4', '#ffffff'];
      for (const [x0, x1] of spans) {
        for (let x = x0; x < x1; x++) R(x, sag(x, x0) - 1, 1, 1, '#d8c9ac');
        for (let x = x0 + 2, i = 0; x < x1 - 4; x += 8, i++) {
          const y = sag(x, x0);
          R(x, y, 5, 1, cols[i % 4]);
          R(x + 1, y + 1, 3, 1, cols[i % 4]);
          R(x + 2, y + 2, 1, 1, cols[i % 4]);
        }
      }
    }
  }

  const skyBits = [[], []]; // one list of drifting bits per window pane
  const WEATHER = { christmas: 'snow', winter: 'snow', autumn: 'leaf', spring: 'petal', halloween: 'bat' };
  const LEAF_COLORS = ['#e8861f', '#c0392b', '#f2c14e'];

  /** Pick the season from the setting and the calendar; repaint the background when it changes. */
  function refreshSeason() {
    let next = 'none';
    if (features.seasons) next = SEASONS.includes(seasonSetting) ? seasonSetting : seasonFor(seasonDate || new Date());
    if (next === season) return;
    season = next;
    background = renderBackground();
    skyKey = '';
    for (const b of skyBits) b.length = 0;
  }

  function newSkyBit(kind, fresh) {
    const x = rand(0, 32);
    const y = fresh ? rand(-2, 18) : rand(-6, -1);
    if (kind === 'snow') return { x, y, vx: rand(-2, 2), vy: rand(6, 13), ph: rand(0, 6), big: Math.random() < 0.25 };
    if (kind === 'leaf') return { x, y, vx: rand(1, 4), vy: rand(5, 9), ph: rand(0, 6), c: LEAF_COLORS[Math.floor(Math.random() * LEAF_COLORS.length)] };
    if (kind === 'petal') return { x, y, vx: rand(1, 3), vy: rand(4, 7), ph: rand(0, 6), c: Math.random() < 0.6 ? '#ff8fb8' : '#ffffff' };
    return { x: fresh ? rand(0, 32) : -6, y: rand(3, 11), vx: rand(10, 16), vy: 0, ph: rand(0, 6) }; // bat
  }

  /** Snow, leaves, petals or bats drifting past the windows, and the blinking string lights. */
  function drawSeasonLive(t, dt) {
    if (season === 'none') return;
    const kind = WEATHER[season];
    if (kind) {
      const night = nightLevel(hourNow());
      PANES.forEach((p, idx) => {
        const bits = skyBits[idx];
        const want = kind === 'bat' ? 2 : 11;
        while (bits.length < want) bits.push(newSkyBit(kind, true));
        wctx.save();
        wctx.beginPath();
        wctx.rect(p.x, p.y, 32, 18);
        wctx.clip();
        for (let i = 0; i < bits.length; i++) {
          const b = bits[i];
          b.ph += dt * 2;
          b.x += (b.vx + (kind === 'bat' ? 0 : Math.sin(b.ph) * 3)) * dt;
          b.y += (kind === 'bat' ? Math.sin(b.ph * 1.5) * 6 : b.vy) * dt;
          if (b.y > 18 || b.x > 34) {
            bits[i] = newSkyBit(kind, false);
            continue;
          }
          const x = Math.round(p.x + b.x), y = Math.round(p.y + b.y);
          if (kind === 'snow') {
            wctx.fillStyle = night > 0.5 ? '#dfe8ff' : '#ffffff';
            wctx.fillRect(x, y, b.big ? 2 : 1, b.big ? 2 : 1);
          } else if (kind === 'bat') {
            wctx.fillStyle = '#15121f';
            const up = Math.floor(t / 140 + b.ph) % 2;
            wctx.fillRect(x + 2, y + 1, 1, 1);
            wctx.fillRect(x, y + (up ? 0 : 1), 2, 1);
            wctx.fillRect(x + 3, y + (up ? 0 : 1), 2, 1);
          } else {
            wctx.fillStyle = b.c;
            wctx.fillRect(x, y, kind === 'leaf' ? 2 : 1, 1);
            if (kind === 'leaf') wctx.fillRect(x + 1, y + 1, 1, 1);
          }
        }
        wctx.restore();
      });
    }
    const colors = BULBS[season];
    if (colors) {
      const night = nightLevel(hourNow());
      bulbPoints().forEach((b, i) => {
        const lit = (i + Math.floor(t / 450)) % 3 !== 0;
        const c = colors[(i + Math.floor(t / 1800)) % colors.length];
        if (lit && night > 0.2) {
          wctx.globalAlpha = 0.22 * night;
          wctx.fillStyle = c;
          wctx.fillRect(b.x - 1, b.y - 1, 4, 4);
          wctx.globalAlpha = 1;
        }
        wctx.fillStyle = lit ? c : S.mix(c, '#1d1b2b', 0.55);
        wctx.fillRect(b.x, b.y, 2, 2);
        wctx.fillStyle = '#2a2a33';
        wctx.fillRect(b.x, b.y - 1, 2, 1);
      });
    }
  }

  /** Hat (or crown for a lead) for a character whose sprite is drawn at (x - 8, y - 24). */
  function drawHeadgear(actor, x, y, alpha) {
    if (isLead(actor)) {
      sprite(S.crown(), x - 3, y - 28, alpha);
      return;
    }
    const hat = season === 'none' ? null : S.hatFor(season);
    if (hat) sprite(hat, x - Math.floor((hat.width - 2) / 2), y - 24 - (hat.height - 2) + 1, alpha);
  }

  // ------------------------------------------------------------------ state

  const saved = vscode.getState() || {};
  const MEMORY_KEY = DESKY ? 'desks' : 'desks:' + LAYOUT; // seat numbers differ per layout
  const deskMemory = saved[MEMORY_KEY] || {};
  let userZoom = saved.zoom || 0; // 0 = fit
  let pan = { x: 0, y: 0 };

  let folders = [];
  /** Switches in the settings menu; each is the VS Code setting pixelOffice.<key>, sent with 'init'. */
  const features = {
    muted: false,
    sound: true,
    actionTones: true,
    music: false,
    speechBubbles: true,
    leadTable: LEAD_TABLE,
    dayNight: true,
    effects: true,
    showExternalSessions: true,
    approveFromOffice: false,
    pet: true,
    hoops: true,
    seasons: true,
    games: true,
    showOnSessionStart: false,
  };
  /** Claude Code has the /pixel-hq command from this extension. */
  let slashCommand = false;
  /** Number settings (pixelOffice.<key>), sent with 'init': volume 0-100, minutes a lead waits at its desk for work. */
  const numbers = { volume: 70, leadWaitMinutes: 5 };
  let agents = [];
  let roster = []; // custom agents from .claude/agents: [{ name, label, description, scope, folder, dept }]
  let departments = []; // [{ id, name, color, members }], one per desk column, left to right
  const deptColumn = new Map(); // dept id -> desk column
  let plaqueHover = null;
  let firstSync = true;
  const bootAt = performance.now();
  const actors = new Map(); // id -> Actor
  const deskOwner = new Array(STATIONS.length).fill(null);
  const loungeOwner = new Array(LOUNGE.length).fill(null);

  function persist() {
    vscode.setState({ ...(vscode.getState() || {}), [MEMORY_KEY]: deskMemory, zoom: userZoom });
  }

  /** A session that went home gives up its seat in every layout, not just this one. */
  function forgetDesk(id) {
    delete deskMemory[id];
    const st = vscode.getState() || {};
    for (const k of Object.keys(st)) {
      if ((k === 'desks' || k.startsWith('desks:')) && st[k] && typeof st[k] === 'object') delete st[k][id];
    }
    vscode.setState({ ...st, [MEMORY_KEY]: deskMemory, zoom: userZoom });
  }

  const now = () => performance.now();
  const rand = (a, b) => a + Math.random() * (b - a);

  // ------------------------------------------------------------------ actors

  const STROLL_SPEED = 46; // px / s
  const HURRY_SPEED = 84; // called to work
  const TO_LOUNGE_AFTER = 3500; // ms at the desk after finishing (wave + ✓) before heading to the lounge
  const DONE_BUBBLE_MS = 20_000;
  const FLASH_MS = 2600;

  const BUSY = new Set(['tool', 'thinking', 'permission', 'question']);

  class Actor {
    constructor(id, palette, isSub) {
      this.id = id;
      this.palette = palette;
      this.isSub = isSub;
      this.view = null;
      this.parentId = null;
      this.desk = null;
      this.lounge = null;
      this.x = DOOR_POS.x;
      this.y = DOOR_POS.y;
      this.tile = DOOR_TILE.slice();
      this.dir = 'down';
      this.mode = 'walk'; // walk | desk | lounge | stand
      this.path = [];
      this.goal = null;
      this.speed = STROLL_SPEED;
      this.alpha = 0;
      this.leaving = false;
      this.walked = 0;
      this.idleSince = now();
      this.doneUntil = 0;
      this.waveUntil = 0;
      this.nextShuffleAt = now() + rand(5_000, 30_000);
      this.actStart = 0;
      this.actUntil = 0;
      this.carry = null; // { kind: 'mug' | 'snack', until }
      this.blinkAt = now() + rand(1500, 4000);
      this.lastStatus = null;
      this.flash = null;
      this.flashQueue = [];
      this.speech = null; // { text, kind, start, until }: a speech bubble beside the head
      this.speechQueue = []; // { text, kind, at }
      this.testKey = undefined;
      this.pendingRules = []; // rule / skill names to fetch from the resource corner
      this.pendingSkills = [];
      this.errand = null; // { kind, res, items, phase: 'go' | 'use' | 'back', start, until, tile, face }
      this.errandAfter = 0;
      this.readUntil = 0;
      this.readKind = null;
      this.chores = []; // { kind: 'print' | 'archive' | 'ship', name }
      this.statusSince = now();
      this.lastWebAt = 0;
      this.lastDoc = '';
      this.lastDocAt = 0;
      this.paperUntil = 0; // a printed copy lies on the desk until then
      this.yawnAt = now() + rand(3000, 8000);
      this.lastEventAt = Date.now() - 5000;
    }

    get wantsDesk() {
      if (this.isSub) return true;
      if (this.isRoster) return BUSY.has(this.view ? this.view.status : 'idle');
      return BUSY.has(this.view ? this.view.status : 'starting');
    }

    placeAtDesk() {
      const st = STATIONS[this.desk];
      Object.assign(this, { x: st.seat.x, y: st.seat.y, tile: st.approach.slice(), mode: 'desk', dir: st.face, alpha: 1, path: [] });
      this.goal = { kind: 'desk' };
    }

    placeInLounge(i) {
      const l = LOUNGE[i];
      const p = l.pos || tileFeet(l.approach[0], l.approach[1]);
      Object.assign(this, { x: p.x, y: p.y, tile: l.approach.slice(), mode: 'lounge', dir: l.dir, alpha: 1, path: [], lounge: i });
      this.goal = { kind: 'lounge' };
    }

    go(goal, speed) {
      this.goal = goal;
      this.speed = speed || STROLL_SPEED;
      const target = goalTile(this, goal);
      if (!target) return;
      const tiles = findPath(this.tile, target);
      this.path = tiles.map(([x, y]) => ({ ...tileFeet(x, y), tile: [x, y] }));
      // Get up from a seat by stepping back onto its approach tile first.
      if (this.mode === 'desk' || this.mode === 'lounge') {
        this.path.unshift({ ...tileFeet(this.tile[0], this.tile[1]), tile: this.tile.slice() });
      }
      const final = goalPoint(this, goal);
      if (final) this.path.push({ ...final, tile: target });
      this.mode = 'walk';
    }

    update(dt) {
      if (this.alpha < 1 && !this.leaving) this.alpha = Math.min(1, this.alpha + dt * 2.5);
      if (this.mode !== 'walk') return;
      const wp = this.path[0];
      if (!wp) {
        this.arrive();
        return;
      }
      const dx = wp.x - this.x;
      const dy = wp.y - this.y;
      const dist = Math.hypot(dx, dy);
      const step = this.speed * dt;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        this.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
      }
      if (dist <= step) {
        this.x = wp.x;
        this.y = wp.y;
        if (wp.tile) this.tile = wp.tile.slice();
        this.path.shift();
      } else {
        this.x += (dx / dist) * step;
        this.y += (dy / dist) * step;
      }
      this.walked += Math.min(step, dist);
      if (this.leaving && this.path.length <= 1) this.alpha = Math.max(0, this.alpha - dt * 2.5);
    }

    arrive() {
      const g = this.goal;
      if (!g) {
        this.mode = 'stand';
      } else if (g.kind === 'door' || g.kind === 'exit') {
        this.gone = true;
      } else if (g.kind === 'desk') {
        this.mode = 'desk';
        this.dir = this.desk != null ? STATIONS[this.desk].face : 'down';
      } else if (g.kind === 'lounge') {
        this.mode = 'lounge';
        this.dir = LOUNGE[this.lounge].dir;
        if (this.isRoster) releaseDesk(this); // roster agents only borrow a desk while working
        const act = LOUNGE[this.lounge].act;
        if (act) {
          this.actStart = now();
          this.actUntil = this.actStart + rand(ACT_MS[act][0], ACT_MS[act][1]);
        }
      } else {
        this.mode = 'stand';
        this.dir = g.face || 'down';
      }
    }
  }

  function goalTile(actor, goal) {
    if (goal.kind === 'desk') return STATIONS[actor.desk].approach;
    if (goal.kind === 'lounge') return LOUNGE[actor.lounge].approach;
    if (goal.kind === 'door') return DOOR_TILE;
    if (goal.kind === 'exit') return EXIT_TILE;
    if (goal.kind === 'tile') return goal.tile;
    return null;
  }

  function goalPoint(actor, goal) {
    if (goal.kind === 'desk') return STATIONS[actor.desk].seat;
    if (goal.kind === 'lounge') return LOUNGE[actor.lounge].pos || null;
    if (goal.kind === 'door') return DOOR_POS;
    if (goal.kind === 'exit') return EXIT_POS;
    return null;
  }

  /** A free work seat (never one at the leads table), the preferred one if free, else nearest / first in fill order. */
  function freeDesk(preferred, near) {
    if (preferred != null && preferred < STATIONS.length && !STATIONS[preferred].lead && deskOwner[preferred] == null) return preferred;
    let best = null;
    let bestD = Infinity;
    for (let i = 0; i < STATIONS.length; i++) {
      if (deskOwner[i] != null || STATIONS[i].lead) continue;
      const a = STATIONS[i];
      let d = a.rank * DESK_COLS + a.col; // no anchor: fill row by row across the office
      if (near != null) {
        const b = STATIONS[near];
        d = Math.abs(a.approach[0] - b.approach[0]) / 4 + Math.abs(a.approach[1] - b.approach[1]) / 3;
      }
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  const colSeats = (col) => STATIONS.filter((s) => s.col === col).sort((a, b) => a.rank - b.rank);
  const freeIn = (col) => {
    const s = colSeats(col).find((x) => deskOwner[x.index] == null);
    return s ? s.index : null;
  };

  function setDepartments(list) {
    departments = (Array.isArray(list) ? list : []).slice(0, DESK_COLS);
    deptColumn.clear();
    departments.forEach((d, i) => deptColumn.set(d.id, i));
  }
  const deptById = (id) => departments.find((d) => d.id === id) || null;
  const deptOfType = (agentType) => {
    const r = agentType && roster.find((x) => x.name === agentType);
    return r && r.dept ? deptById(r.dept) : null;
  };
  const openColumns = () => [...Array(DESK_COLS).keys()].filter((c) => ![...deptColumn.values()].includes(c));

  /** A seat in the agent's department column (in fill order), else a column no department uses, else the nearest. */
  function deptDesk(deptId, near, preferred) {
    const col = deptId != null ? deptColumn.get(deptId) : undefined;
    if (col == null) return freeDesk(preferred, near);
    if (preferred != null && STATIONS[preferred] && STATIONS[preferred].col === col && deskOwner[preferred] == null) return preferred;
    let i = freeIn(col);
    if (i != null) return i;
    for (const c of openColumns()) if ((i = freeIn(c)) != null) return i;
    const seats = colSeats(col);
    return freeDesk(null, seats[Math.floor(seats.length / 2)].index); // full: as close to the department as possible
  }

  /**
   * Session leads sit at the leads table (their old seat there if free). Without one, or when it is full,
   * they keep their seat or take an open column, then the last seats, leaving the first for departments.
   */
  function leadDesk(preferred) {
    if (LEAD_SEATS.length) {
      if (preferred != null && STATIONS[preferred] && STATIONS[preferred].lead && deskOwner[preferred] == null) return preferred;
      const free = LEAD_SEATS.find((s) => deskOwner[s.index] == null);
      if (free) return free.index;
    }
    if (!departments.length) return freeDesk(preferred, null);
    if (preferred != null && preferred < STATIONS.length && !STATIONS[preferred].lead && deskOwner[preferred] == null) return preferred;
    let i;
    for (const c of openColumns()) if ((i = freeIn(c)) != null) return i;
    const last = STATIONS.filter((s) => !s.lead).sort((a, b) => b.rank - a.rank || b.col - a.col).find((s) => deskOwner[s.index] == null);
    return last ? last.index : null;
  }

  function releaseLounge(actor) {
    if (actor.lounge != null && loungeOwner[actor.lounge] === actor.id) loungeOwner[actor.lounge] = null;
    actor.lounge = null;
  }

  /** Reserve a free lounge place (seats first). Returns its index or null. */
  function claimLounge(actor, exclude) {
    for (const tier of [0, 1, 2]) {
      const pool = LOUNGE.map((_, i) => i).filter((i) => loungeOwner[i] == null && i !== exclude && loungeTier(i) === tier);
      if (!pool.length) continue;
      const i = pool[Math.floor(Math.random() * pool.length)];
      releaseLounge(actor);
      loungeOwner[i] = actor.id;
      actor.lounge = i;
      return i;
    }
    return null;
  }

  function claimSpot(actor, i) {
    releaseLounge(actor);
    loungeOwner[i] = actor.id;
    actor.lounge = i;
    return i;
  }

  /** Pick a free activity; an ongoing pool game or video game draws a second player. */
  function claimActivity(actor) {
    const free = LOUNGE.map((_, i) => i).filter((i) => LOUNGE[i].act && loungeOwner[i] == null);
    if (!free.length) return null;
    const joinable = free.filter((i) => TWO_PLAYER.includes(LOUNGE[i].act) && playersAt(LOUNGE[i].act).length === 1);
    const pool = joinable.length && Math.random() < 0.6 ? joinable : free;
    return claimSpot(actor, pool[Math.floor(Math.random() * pool.length)]);
  }

  /** Actors settled at an activity of this kind. */
  function playersAt(act) {
    const out = [];
    for (const a of actors.values()) if (!a.leaving && a.mode === 'lounge' && a.lounge != null && LOUNGE[a.lounge].act === act) out.push(a);
    return out;
  }

  function releaseDesk(actor) {
    if (actor.desk != null && deskOwner[actor.desk] === actor.id) deskOwner[actor.desk] = null;
    actor.desk = null;
  }

  /** Roster agents get a desk when called, near the session that called them. */
  function claimDeskNearParent(actor) {
    if (actor.desk != null) return;
    const parent = actor.parentId && actors.get(actor.parentId);
    const desk = deptDesk(actor.dept, parent && parent.desk != null ? parent.desk : 0);
    if (desk != null) {
      deskOwner[desk] = actor.id;
      actor.desk = desk;
    }
  }

  function goToDesk(actor) {
    actor.actUntil = 0;
    if (actor.isRoster) claimDeskNearParent(actor);
    if (actor.desk != null) {
      releaseLounge(actor);
      actor.go({ kind: 'desk' }, HURRY_SPEED);
      return;
    }
    // Helpers without a free desk stand beside their parent's desk (or stay put if it has none).
    const parent = actor.parentId && actors.get(actor.parentId);
    if (parent && parent.desk != null) {
      releaseLounge(actor);
      actor.go({ kind: 'tile', tile: STATIONS[parent.desk].helperSpot, face: 'left' }, HURRY_SPEED);
    }
  }

  /**
   * Lead waiting for work: the end time is kept (as wall-clock time) in the webview state, so a
   * reload of the office does not send a waiting lead off to the lounge early.
   */
  const leadWaits = saved.leadWait && typeof saved.leadWait === 'object' ? saved.leadWait : {};
  function saveLeadWaits() {
    const wall = Date.now();
    for (const [id, until] of Object.entries(leadWaits)) if (!(until > wall)) delete leadWaits[id];
    vscode.setState({ ...(vscode.getState() || {}), leadWait: leadWaits });
  }
  function startLeadWait(actor, t) {
    const ms = Math.max(TO_LOUNGE_AFTER, numbers.leadWaitMinutes * 60_000);
    actor.awaitUntil = t + ms;
    actor.nextNudgeAt = t + rand(20_000, 35_000);
    actor.nudges = 0;
    if (ms > TO_LOUNGE_AFTER) {
      leadWaits[actor.id] = Date.now() + ms;
      saveLeadWaits();
    }
  }
  function endLeadWait(actor) {
    actor.awaitUntil = 0;
    if (actor.id in leadWaits) {
      delete leadWaits[actor.id];
      saveLeadWaits();
    }
  }
  /** After a reload: a lead that was still waiting for work goes back to waiting at its desk. */
  function resumeLeadWait(actor) {
    const left = (leadWaits[actor.id] || 0) - Date.now();
    if (left <= 0 || actor.desk == null) return false;
    actor.awaitUntil = now() + left;
    actor.nextNudgeAt = now() + rand(8000, 20_000);
    actor.nudges = 1;
    return true;
  }
  /** Off to a coffee machine (the bar first) for a break. False when both are taken. */
  function coffeeBreak(actor) {
    const free = LOUNGE.map((_, i) => i).filter((i) => LOUNGE[i].act === 'coffee' && loungeOwner[i] == null);
    if (!free.length) return false;
    const bar = free.filter((i) => LOUNGE[i].machine === 'bar');
    claimSpot(actor, (bar.length ? bar : free)[Math.floor(Math.random() * (bar.length || free.length))]);
    actor.go({ kind: 'lounge' }, STROLL_SPEED);
    say(actor, 'Coffee break ☕', 'reply');
    return true;
  }

  function think(actor, t) {
    if (actor.leaving) {
      // A lead going home: after the wave, get up and walk out of the exit.
      if (actor.exitAt && t >= actor.exitAt) {
        actor.exitAt = 0;
        releaseDesk(actor);
        releaseLounge(actor);
        actor.go({ kind: 'exit' }, STROLL_SPEED);
      }
      return;
    }
    const status = actor.view ? actor.view.status : 'starting';
    if (status !== actor.lastStatus) {
      if ((status === 'idle' || status === 'starting') && BUSY.has(actor.lastStatus)) {
        actor.waveUntil = t + 1600;
        actor.doneUntil = t + DONE_BUBBLE_MS;
        if (isLead(actor)) {
          say(actor, pickLine(DONE_LINES, actor), 'done');
          startLeadWait(actor, t);
        }
      }
      if (BUSY.has(status) && actor.awaitUntil) endLeadWait(actor); // more work came in
      if (isLead(actor) && status === 'permission') {
        const ap = actor.view && actor.view.approval;
        say(actor, ap ? `May I use ${ap.tool}${ap.detail ? ': ' + trunc(ap.detail, 40) : ''}?` : 'I need your approval!', 'alert');
      }
      if (isLead(actor) && status === 'question') say(actor, 'I have a question for you', 'alert');
      if (!BUSY.has(status)) actor.idleSince = t;
      actor.lastStatus = status;
      actor.statusSince = t;
    }

    let goal = actor.goal ? actor.goal.kind : null;
    if (actor.wantsDesk) {
      if (runErrand(actor, t)) return;
      if (goal !== 'desk' && goal !== 'tile') goToDesk(actor);
      return;
    }
    // Done working: a committed parcel still goes to the outbox on the way out; other errands are dropped.
    if (actor.errand && (actor.errand.kind !== 'ship' || actor.errand.phase === 'back')) endErrand(actor);
    actor.pendingRules.length = 0;
    actor.pendingSkills.length = 0;
    if (actor.chores.length) actor.chores = actor.chores.filter((c) => c.kind === 'ship');
    if (actor.errand || (actor.chores.length && actor.mode !== 'walk')) {
      if (runErrand(actor, t, true)) return;
      goal = actor.goal ? actor.goal.kind : null;
    }

    // A lead that just finished stays at its desk a while, waving for more work; then a coffee break.
    if (actor.awaitUntil) {
      if (t < actor.awaitUntil && actor.desk != null) {
        if (goal !== 'desk') {
          releaseLounge(actor);
          actor.go({ kind: 'desk' }, STROLL_SPEED);
        } else if (actor.mode === 'desk' && t >= actor.nextNudgeAt) {
          actor.nextNudgeAt = t + rand(50_000, 80_000);
          actor.waveUntil = t + 2200;
          say(actor, WAIT_LINES[actor.nudges++ % WAIT_LINES.length], 'reply');
        }
        return;
      }
      endLeadWait(actor);
      if (actor.mode === 'desk' && coffeeBreak(actor)) return;
    }

    // Waiting for a call: relax in the lounge, now and then grab a coffee, a snack, a game.
    if (goal === 'lounge') {
      if (actor.mode !== 'lounge') return;
      const place = LOUNGE[actor.lounge];
      if (place.act) {
        if (t < actor.actUntil) return;
        if (place.act === 'coffee') actor.carry = { kind: 'mug', until: t + rand(60_000, 120_000) };
        if (place.act === 'snack') actor.carry = { kind: 'snack', until: t + rand(30_000, 60_000) };
        actor.actUntil = 0;
        actor.nextShuffleAt = t + rand(15_000, 40_000);
        if (claimLounge(actor, null) != null) actor.go({ kind: 'lounge' }, STROLL_SPEED);
        return;
      }
      if (t > actor.nextShuffleAt) {
        actor.nextShuffleAt = t + (actor.isRoster ? rand(18_000, 50_000) : rand(15_000, 40_000));
        const r = Math.random();
        if (r < 0.5 && claimActivity(actor) != null) actor.go({ kind: 'lounge' }, STROLL_SPEED);
        else if (r < 0.62 && claimLounge(actor, actor.lounge) != null) actor.go({ kind: 'lounge' }, STROLL_SPEED);
      }
      return;
    }
    if (actor.mode === 'desk' && t - actor.idleSince < TO_LOUNGE_AFTER) return;
    if (claimLounge(actor, null) != null) actor.go({ kind: 'lounge' }, STROLL_SPEED);
    else if (goal !== 'desk' && actor.desk != null) actor.go({ kind: 'desk' }, STROLL_SPEED); // lounge is full
  }

  /**
   * Trips away from the seat, most urgent first:
   *   ship    - a commit: carry a parcel to the "Ship it" outbox (done even if the agent has finished working)
   *   archive - the conversation was compacted: file a box of old context in the cabinet
   *   rule / skill - fetch a folder or manual, then read it at the seat (several loaded together: one trip)
   *   print   - a doc was written: collect the printout, it then lies on the desk
   *   web     - browsing: stand at the globe while it lasts
   *   board   - a long think: work it out on the whiteboard, or pace beside the desk if someone has it
   */
  function errandCandidates(actor, t, idle) {
    const v = actor.view || {};
    const out = [];
    const chore = (kind, res) => {
      const i = actor.chores.findIndex((c) => c.kind === kind);
      if (i >= 0) out.push({ kind, res, take: () => actor.chores.splice(i, 1).map((c) => c.name) });
    };
    chore('ship', 'outbox');
    if (idle) return out;
    chore('archive', 'rule');
    if (actor.pendingRules.length) out.push({ kind: 'rule', res: 'rule', take: () => actor.pendingRules.splice(0) });
    if (actor.pendingSkills.length) out.push({ kind: 'skill', res: 'skill', take: () => actor.pendingSkills.splice(0) });
    chore('print', 'printer');
    if (v.status === 'tool' && v.icon === 'web') out.push({ kind: 'web', res: 'web', take: () => [v.detail || ''] });
    if (v.status === 'thinking' && t - actor.statusSince > TUNE.longThinkMs) out.push({ kind: 'board', res: 'board', take: () => [] });
    return out;
  }

  function resourceFree(key, actor) {
    const u = RESOURCES[key].user && actors.get(RESOURCES[key].user);
    return !u || u === actor || u.leaving || !u.errand || u.errand.res !== key;
  }

  function startErrand(actor, t, idle) {
    for (const c of errandCandidates(actor, t, idle)) {
      let kind = c.kind;
      let res = c.res;
      if (!resourceFree(res, actor)) {
        if (kind !== 'board' || actor.desk == null) continue; // someone's at it: wait your turn
        kind = 'pace';
        res = null;
      }
      const r = res ? RESOURCES[res] : null;
      if (r) r.user = actor.id;
      const tile = r ? r.approach : STATIONS[actor.desk].helperSpot;
      const face = r ? r.face : 'left';
      actor.errand = { kind, res, items: c.take(), phase: 'go', start: 0, until: 0, tile, face, idle };
      if (kind === 'archive') actor.carry = { kind: 'box', until: Infinity };
      if (kind === 'ship') actor.carry = { kind: 'parcel', until: Infinity };
      actor.go({ kind: 'tile', tile, face }, idle ? STROLL_SPEED : HURRY_SPEED);
      return true;
    }
    return false;
  }

  function useTime(e) {
    switch (e.kind) {
      case 'rule':
      case 'skill':
        return 1500 + 450 * Math.min(4, e.items.length);
      case 'archive':
        return 2200;
      case 'print':
        return 2600;
      case 'ship':
        return 1300;
      case 'web':
        return 2500;
      case 'board':
        return 5000;
      default:
        return 1400; // pace
    }
  }

  /** Web and whiteboard trips last as long as the browsing or thinking does. */
  function stillUsing(actor, e, t) {
    const v = actor.view || {};
    if (e.kind === 'web') return t - e.start < 40_000 && ((v.status === 'tool' && v.icon === 'web') || t - actor.lastWebAt < 3000);
    if (e.kind === 'board') return t - e.start < 90_000 && v.status === 'thinking';
    return false;
  }

  /** Returns true while the actor is busy with a trip. idle: the agent has finished working. */
  function runErrand(actor, t, idle) {
    const e = actor.errand;
    if (!e) {
      if (idle ? actor.mode === 'walk' : actor.mode !== 'desk' || actor.desk == null || t < actor.errandAfter) return false;
      return startErrand(actor, t, idle);
    }
    if (idle) e.idle = true;
    if (e.phase === 'go') {
      if (actor.mode === 'stand') {
        e.phase = 'use';
        e.start = t;
        e.until = t + useTime(e);
        const who = actor.view ? actor.view.name : '';
        if (e.kind === 'ship') {
          actor.carry = null;
          outbox.parcels.push({ msg: e.items[0] || '', who, at: Date.now() });
        }
        if (e.kind === 'archive') actor.carry = null;
        if (e.kind === 'print') {
          printLog.unshift({ name: e.items[0] || '', who, at: Date.now() });
          printLog.length = Math.min(printLog.length, 8);
        }
      } else if (actor.mode !== 'walk') {
        actor.go({ kind: 'tile', tile: e.tile, face: e.face }, HURRY_SPEED);
      }
      return true;
    }
    if (e.phase === 'use') {
      if (t < e.until || stillUsing(actor, e, t)) return true;
      if (e.res && RESOURCES[e.res].user === actor.id) RESOURCES[e.res].user = null;
      if (e.kind === 'rule') actor.carry = { kind: 'folder', until: Infinity };
      if (e.kind === 'skill') actor.carry = { kind: 'manual', until: Infinity };
      if (e.kind === 'print') actor.carry = { kind: 'pages', until: Infinity };
      if (e.idle || actor.desk == null) {
        // Finished working meanwhile: no need to go back to the desk.
        actor.errand = null;
        actor.goal = null;
        return false;
      }
      e.phase = 'back';
      actor.go({ kind: 'desk' }, HURRY_SPEED);
      return true;
    }
    // back
    if (actor.mode === 'desk') {
      actor.carry = null;
      if (e.kind === 'rule' || e.kind === 'skill') {
        actor.readUntil = t + 2600 + 400 * Math.min(4, e.items.length);
        actor.readKind = e.kind;
      }
      if (e.kind === 'print') actor.paperUntil = t + 45_000;
      actor.errand = null;
      actor.errandAfter = t + (e.kind === 'pace' ? 2500 : 5000);
    } else if (actor.mode !== 'walk') {
      actor.go({ kind: 'desk' }, HURRY_SPEED);
    }
    return true;
  }

  const ERRAND_CARRY = new Set(['folder', 'manual', 'pages', 'box', 'parcel']);

  function endErrand(actor) {
    const e = actor.errand;
    if (e && e.res && RESOURCES[e.res].user === actor.id) RESOURCES[e.res].user = null;
    if (actor.carry && ERRAND_CARRY.has(actor.carry.kind)) actor.carry = null;
    actor.errand = null;
  }

  /**
   * A lead whose session was closed: drop what it was doing (unshipped commits go in the outbox anyway),
   * wave goodbye where it is, then walk out of the exit in the office's left wall. Its seat is forgotten.
   */
  function sendHome(actor) {
    const t = now();
    const e = actor.errand;
    const parcels = actor.chores.filter((c) => c.kind === 'ship').map((c) => c.name);
    if (e && e.kind === 'ship' && e.phase === 'go') parcels.unshift(e.items[0] || '');
    for (const msg of parcels) outbox.parcels.push({ msg, who: actor.view ? actor.view.name : '', at: Date.now() });
    endErrand(actor);
    actor.chores = [];
    actor.pendingRules.length = 0;
    actor.pendingSkills.length = 0;
    actor.carry = null;
    actor.readUntil = 0;
    actor.flashQueue.length = 0;
    if (features.speechBubbles) say(actor, 'Bye! Going home 👋', 'bye');
    else actor.flash = { kind: 'bye', name: 'going home', until: t + 2600 };
    tone('bye');
    actor.waveUntil = t + 1800;
    actor.exitAt = t + 1800;
    forgetDesk(actor.id);
    if (actor.mode === 'walk') {
      actor.path = [];
      actor.mode = 'stand';
      actor.dir = 'down';
    }
  }

  /** Doc writes queue a print run; browsing is timed so the globe visit lasts as long as it does. */
  function noteWork(actor, v) {
    if (v.status !== 'tool') return;
    const t = now();
    if (v.icon === 'web') actor.lastWebAt = t;
    if (v.icon !== 'edit' || !v.detail || !DOC_FILE.test(v.detail)) return;
    if (v.detail === actor.lastDoc && t - actor.lastDocAt < 120_000) return;
    actor.lastDoc = v.detail;
    actor.lastDocAt = t;
    if (actor.chores.length < 6 && !actor.chores.some((c) => c.kind === 'print' && c.name === v.detail)) actor.chores.push({ kind: 'print', name: v.detail });
  }

  /** A paper plane from one agent to another: a call for help, or a report back. */
  function sendPlane(from, to, report) {
    if (!from || !to || firstSync || !features.effects) return;
    planes.push({ from: { x: from.x, y: from.y - 18 }, to, start: now(), report });
  }

  function subPalette(parentPalette, id) {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
    const n = S.PALETTES.length;
    const p = Math.abs(h) % n;
    return p === parentPalette ? (p + 1) % n : p;
  }

  /** Queue skill/rule flashes for events newer than the last one this actor showed. */
  function queueEvents(actor, view) {
    const evs = view.events || [];
    const cutoff = Date.now() - 15_000;
    for (const e of evs) {
      if (!(e.at > actor.lastEventAt && e.at > cutoff)) continue;
      actor.flashQueue.push(e);
      const pending = e.kind === 'rule' ? actor.pendingRules : e.kind === 'skill' ? actor.pendingSkills : null;
      if (pending && !pending.includes(e.name) && pending.length < 6) pending.push(e.name);
      const count = (kind) => actor.chores.filter((c) => c.kind === kind).length;
      if (e.kind === 'compact' && count('archive') < 1) actor.chores.push({ kind: 'archive', name: e.name });
      if (e.kind === 'commit' && count('ship') < 4) actor.chores.push({ kind: 'ship', name: e.name });
      if (e.kind === 'push') pushes.push({ who: view.name, at: now() });
      if (e.kind === 'commit' || e.kind === 'push' || e.kind === 'compact') tone(e.kind);
    }
    for (const e of evs) actor.lastEventAt = Math.max(actor.lastEventAt, e.at);
    if (actor.flashQueue.length > 4) actor.flashQueue.splice(0, actor.flashQueue.length - 4);
  }

  /** Distinct look per roster agent: 8 base characters × 4 outfits, in roster order. */
  const rosterPalette = (i) => ((i % S.PALETTES.length) + S.PALETTES.length * (Math.floor(i / S.PALETTES.length) % S.VARIANTS) + 3) % (S.PALETTES.length * S.VARIANTS);

  function rosterIdleView(r) {
    return { id: r.name, name: r.label, agentType: r.name, description: r.description, scope: r.scope, folder: r.folder, status: 'idle', activity: 'idle', icon: 'done', label: 'Waiting for a call' };
  }

  function syncActors(list) {
    const wanted = new Map();
    for (const a of list) wanted.set(a.id, { view: a, palette: a.palette, isSub: false });

    // A subagent whose type is on the roster is played by that roster character;
    // anything else (built-in agents, a second concurrent call) gets a helper.
    const rosterDefs = new Map(roster.map((r, i) => [r.name, { ...r, palette: rosterPalette(i) }]));
    const asSession = new Set(list.map((a) => a.agentType).filter(Boolean)); // launched with --agent: the session is the character
    const busy = new Set();
    for (const a of list) {
      for (const s of a.subagents || []) {
        const r = s.agentType && rosterDefs.get(s.agentType);
        if (r && !busy.has(r.name) && !asSession.has(r.name)) {
          busy.add(r.name);
          wanted.set('roster:' + r.name, {
            view: { ...s, name: r.label, description: r.description, scope: r.scope, folder: r.folder },
            palette: r.palette,
            dept: r.dept,
            isRoster: true,
            parentId: a.id,
            parentName: a.name,
          });
        } else {
          wanted.set(a.id + '/' + s.id, { view: s, palette: subPalette(a.palette, s.id), isSub: true, parentId: a.id, parentName: a.name });
        }
      }
    }
    for (const r of rosterDefs.values()) {
      if (busy.has(r.name) || asSession.has(r.name)) continue;
      wanted.set('roster:' + r.name, { view: rosterIdleView(r), palette: r.palette, dept: r.dept, isRoster: true, parentId: null, parentName: null });
    }

    for (const [id, actor] of actors) {
      if (!wanted.has(id) && !actor.leaving) {
        if (actor.parentId) {
          sendPlane(actor, actors.get(actor.parentId), true); // a helper hands in its work
          reportBack(actor, actors.get(actor.parentId));
        }
        actor.leaving = true;
        if (isLead(actor)) {
          sendHome(actor);
          continue;
        }
        if (actor.desk != null && deskOwner[actor.desk] === actor.id) deskOwner[actor.desk] = null;
        actor.desk = null;
        releaseLounge(actor);
        actor.go({ kind: 'door' }, STROLL_SPEED);
      }
    }

    for (const [id, w] of wanted) {
      let actor = actors.get(id);
      if (!actor || actor.leaving) {
        if (actor) actors.delete(id);
        actor = new Actor(id, w.palette, w.isSub);
        actor.isRoster = !!w.isRoster;
        actor.dept = w.dept || null;
        actor.parentId = w.parentId || null;
        actor.view = w.view;
        const parent = w.parentId ? actors.get(w.parentId) : null;
        let desk = null;
        if (w.isRoster) {
          if (actor.wantsDesk) desk = deptDesk(actor.dept, parent && parent.desk != null ? parent.desk : 0);
        } else if (w.isSub) {
          desk = freeDesk(null, parent && parent.desk != null ? parent.desk : 0);
        } else {
          // A session started as a roster agent (--agent) sits with its department.
          const d = deptOfType(w.view.agentType);
          desk = d ? deptDesk(d.id, null, deskMemory[id]) : leadDesk(deskMemory[id]);
        }
        if (desk != null) {
          deskOwner[desk] = id;
          actor.desk = desk;
          if (!w.isSub && !w.isRoster) {
            deskMemory[id] = desk;
            persist();
          }
        }
        actors.set(id, actor);
        if (parent && desk != null && w.isSub) sendPlane(parent, STATIONS[desk].seat, false);
        else if (parent && w.isRoster) sendPlane(parent, actor, false);
        if (parent && w.isSub) callOver(parent, actor, w.view);
        if (!w.isSub && !w.isRoster && !firstSync) {
          say(actor, 'Hi! Ready when you are', 'reply', 600);
          tone('arrive');
        }
        if (firstSync || (w.isRoster && now() - bootAt < 4000)) {
          // Reload: put everyone where they belong without a parade.
          if (actor.wantsDesk && actor.desk != null) actor.placeAtDesk();
          else if (!w.isSub && !w.isRoster && resumeLeadWait(actor)) actor.placeAtDesk();
          else if (claimLounge(actor, null) != null) actor.placeInLounge(actor.lounge);
          else if (actor.desk != null) actor.placeAtDesk();
          for (const e of w.view.events || []) actor.lastEventAt = Math.max(actor.lastEventAt, e.at);
        } else if (parent && !w.isRoster) {
          Object.assign(actor, { x: parent.x, y: parent.y, tile: parent.tile.slice(), alpha: 0 });
        }
        actor.lastStatus = w.view.status;
      }
      actor.view = w.view;
      actor.palette = w.palette;
      if (w.isRoster) actor.dept = w.dept || null;
      // A roster agent being called gets a paper plane from its lead; when done it flies one back.
      const was = actor.parentId;
      const next = w.parentId || null;
      if (w.isRoster && was !== next) {
        if (was) {
          sendPlane(actor, actors.get(was), true);
          reportBack(actor, actors.get(was));
        }
        if (next) {
          sendPlane(actors.get(next), actor, false);
          callOver(actors.get(next), actor, w.view);
        }
      }
      actor.parentId = next;
      actor.parentName = w.parentName;
      if (!w.isSub && !w.isRoster) {
        noteTests(actor, w.view);
        noteReceipt(actor, w.view);
      }
      if (!w.isSub) {
        queueEvents(actor, w.view);
        noteWork(actor, w.view);
      }
    }
    firstSync = false;
  }

  // ------------------------------------------------------------------ drawing

  const canvas = document.getElementById('office');
  const ctx = canvas.getContext('2d');
  const world = document.createElement('canvas');
  world.width = WORLD_W;
  world.height = WORLD_H;
  const wctx = world.getContext('2d');
  let background = renderBackground();
  const uiFont = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
  const armchairRight = S.armchair();
  const armchairLeft = (() => {
    const c = document.createElement('canvas');
    c.width = armchairRight.width;
    c.height = armchairRight.height;
    const g = c.getContext('2d');
    g.translate(c.width, 0);
    g.scale(-1, 1);
    g.drawImage(armchairRight, 0, 0);
    return c;
  })();

  let zoom = 1;
  let offX = 0;
  let offY = 0;

  /**
   * How the world is shown. Wide: office and lounge side by side, as built. Stacked: the office on top and
   * the lounge underneath, for a tall, narrow pane (Pixel HQ beside the Claude Code chat). Only the
   * picture is rearranged: each strip is a slice of the same world, so walking and seating don't change.
   * The partition column belongs to both strips (the office's right wall, the lounge's left wall).
   */
  const ORIENTATIONS = ['auto', 'wide', 'stacked'];
  const LOUNGE_SX = PART_X * T;
  const OFFICE_SW = (PART_X + 1) * T;
  const VIEWS = {
    wide: { id: 'wide', w: WORLD_W, h: WORLD_H, segs: [{ sx: 0, sw: WORLD_W, dx: 0, dy: 0 }] },
    stacked: {
      id: 'stacked',
      w: OFFICE_SW,
      h: WORLD_H * 2 + STRIP_GAP,
      segs: [
        { sx: 0, sw: OFFICE_SW, dx: 0, dy: 0 },
        { sx: LOUNGE_SX, sw: WORLD_W - LOUNGE_SX, dx: Math.round((OFFICE_SW - (WORLD_W - LOUNGE_SX)) / 2), dy: WORLD_H + STRIP_GAP },
      ],
    },
  };
  let orientation = ORIENTATIONS.includes(document.body.dataset.orientation) ? document.body.dataset.orientation : 'auto';
  let view = VIEWS.wide;

  /** Which strip shows this world x (the partition's middle splits office from lounge). */
  const segFor = (wx) => (view.segs.length === 1 || wx < PART_X * T + T / 2 ? view.segs[0] : view.segs[1]);
  let dpr = 1;

  function sprite(img, x, y, alpha) {
    if (alpha != null && alpha < 1) wctx.globalAlpha = Math.max(0, alpha);
    wctx.drawImage(img, Math.round(x) - 1, Math.round(y) - 1);
    wctx.globalAlpha = 1;
  }

  function poseFor(actor, t) {
    const v = actor.view || {};
    const blinking = t > actor.blinkAt;
    if (t > actor.blinkAt + 140) actor.blinkAt = t + rand(2200, 5200);
    let eyes = blinking ? 'blink' : 'open';
    // Context window nearly full: a big yawn every few seconds.
    if (!blinking && isLead(actor) && v.contextMax && v.contextUsed / v.contextMax >= 0.85 && actor.mode !== 'walk') {
      if (t > actor.yawnAt + 1400) actor.yawnAt = t + rand(5000, 10_000);
      else if (t > actor.yawnAt) eyes = 'yawn';
    }
    if (actor.mode === 'walk') {
      const stepLen = actor.speed > STROLL_SPEED ? 6 : 5;
      return { dir: actor.dir, pose: 'walk', frame: Math.floor(actor.walked / stepLen) % 4, arms: 'side', eyes };
    }
    if (actor.mode === 'desk') {
      let arms = 'rest';
      if (t < actor.waveUntil || v.status === 'permission' || v.status === 'question') arms = 'wave'; // hand up
      else if (t < actor.readUntil) {
        arms = actor.readKind === 'skill' ? 'manual' : 'folder';
        if (eyes === 'open') eyes = 'down';
      } else if (v.activity === 'type') arms = Math.floor(t / 160) % 2 ? 'typeA' : 'typeB';
      else if (v.activity === 'read') {
        arms = 'read';
        if (eyes === 'open') eyes = 'down';
      }
      return { dir: actor.desk != null ? STATIONS[actor.desk].face : 'down', pose: 'sit', frame: 0, arms, eyes };
    }
    if (actor.mode === 'lounge' && actor.lounge != null) {
      const l = LOUNGE[actor.lounge];
      return { dir: l.dir, pose: l.pose || 'stand', frame: 0, arms: t < actor.waveUntil ? 'wave' : 'side', eyes };
    }
    let arms = t < actor.waveUntil ? 'wave' : 'side';
    const e = actor.errand;
    if (e && e.phase === 'use') {
      if (e.kind === 'board') arms = 'wave'; // marker up at the whiteboard
      else if (e.kind === 'web' || e.kind === 'print') arms = Math.floor(t / 220) % 2 ? 'typeA' : 'typeB';
    }
    return { dir: actor.dir, pose: 'stand', frame: 0, arms, eyes };
  }

  // ------------------------------------------------------------------ models

  const MODELS = [
    { re: /opus/i, name: 'Opus', color: '#a56ee8', letter: 'O' },
    { re: /sonnet/i, name: 'Sonnet', color: '#4f86f7', letter: 'S' },
    { re: /haiku/i, name: 'Haiku', color: '#36b979', letter: 'H' },
    { re: /fable/i, name: 'Fable', color: '#f2a33c', letter: 'F' },
  ];
  /** 3 x 3 pixel letters for the model nameplates. */
  const GLYPHS = { O: ['###', '#.#', '###'], S: ['.##', '.#.', '##.'], H: ['#.#', '###', '#.#'], F: ['###', '##.', '#..'], '?': ['##.', '.#.', '.#.'] };

  function modelInfo(id) {
    if (!id) return null;
    const m = MODELS.find((x) => x.re.test(id));
    const ver = (id.match(/(\d+)[-.](\d+)/) || []).slice(1).join('.');
    if (!m) return { name: id, label: id, color: '#9aa3b4', letter: '?' };
    return { ...m, label: m.name + (ver ? ' ' + ver : '') };
  }

  function drawGlyph(ch, x, y, color) {
    wctx.fillStyle = color;
    (GLYPHS[ch] || GLYPHS['?']).forEach((row, j) => {
      for (let i = 0; i < 3; i++) if (row[i] === '#') wctx.fillRect(x + i, y + j, 1, 1);
    });
  }

  // ------------------------------------------------------------------ MCP servers

  const KNOWN_SERVER_COLORS = {
    'azure-devops': '#3b8eea',
    'chrome-devtools': '#f2c14e',
    github: '#a371f7',
    gitlab: '#fc6d26',
    'claude-design': '#e07a5f',
    'claude-artifacts': '#e07a5f',
    'claude-vscode': '#3fa7d6',
    slack: '#e01e5a',
    atlassian: '#2684ff',
    jira: '#2684ff',
    linear: '#7b83eb',
    notion: '#d9d9d9',
    figma: '#a259ff',
    postgres: '#4b8bbe',
    'Claude Docs': '#d97757',
    'Microsoft 365': '#2f7bd9',
  };
  const SERVER_COLORS = ['#3b8eea', '#f2c14e', '#36b979', '#e5584f', '#a56ee8', '#2fb3c4', '#f78c6b', '#ee6fa0'];

  function serverColor(name) {
    if (!name) return '#9aa3b4';
    if (KNOWN_SERVER_COLORS[name]) return KNOWN_SERVER_COLORS[name];
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
    return SERVER_COLORS[Math.abs(h) % SERVER_COLORS.length];
  }

  /** MCP calls running right now, across all agents and subagents. */
  function activeMcpCalls() {
    const calls = [];
    for (const actor of actors.values()) {
      const v = actor.view;
      if (!actor.leaving && v && v.status === 'tool' && v.server) {
        calls.push({ server: v.server, tool: v.detail || '', who: actor.parentName ? `${actor.parentName} ↳ ${v.name}` : v.name });
      }
    }
    return calls;
  }

  /** Every MCP server used by any agent in this office, with totals. */
  function officeMcpUsage() {
    const totals = new Map();
    for (const a of agents) {
      for (const m of a.mcp || []) {
        const e = totals.get(m.server) || { server: m.server, count: 0, who: [] };
        e.count += m.count;
        e.who.push(a.name);
        totals.set(m.server, e);
      }
    }
    return [...totals.values()].sort((x, y) => y.count - x.count);
  }

  function bubbleFor(actor, t) {
    const v = actor.view;
    if (!v) return null;
    if (v.status === 'permission') return { icon: 'alert', bounce: true };
    // At the cabinet or bookcase the open drawer / sparkles say what's going on; keep the view clear.
    if (actor.errand && actor.errand.res && actor.errand.phase === 'use') return null;
    if (v.status === 'question') return { icon: 'question', bounce: true };
    if (actor.flash) return { icon: actor.flash.kind, bounce: true };
    switch (v.status) {
      case 'thinking':
      case 'starting':
        return { icon: 'think' };
      case 'tool':
        if (v.icon === 'mcp') return { icon: 'mcp', tint: serverColor(v.server) };
        return { icon: v.icon || 'tool' };
      case 'idle':
        return t < actor.doneUntil && !actor.isSub ? { icon: 'done' } : null;
    }
    return null;
  }

  /** Sessions are the leads; roster agents and helpers work for them. */
  const isLead = (actor) => !actor.isSub && !actor.isRoster;

  function headTop(actor) {
    return { x: Math.round(actor.x), y: Math.round(actor.y) - 24 - (isLead(actor) ? 5 : 0) };
  }

  /** The team currently working for a lead: called roster agents and helpers. */
  const teamOf = (lead) => [...actors.values()].filter((a) => !a.leaving && a.parentId === lead.id);

  function drawBubble(actor, t) {
    const b = bubbleFor(actor, t);
    if (!b) return;
    const h = headTop(actor);
    const dots = 1 + (Math.floor(t / 350) % 3);
    const bob = b.bounce ? Math.round(Math.abs(Math.sin(t / 180)) * 3) : Math.round(Math.sin(t / 500));
    sprite(S.bubble(b.icon, dots, b.tint), h.x - 6, h.y - 16 - bob, actor.alpha);
  }

  function stickerColor(name) {
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 33 + name.charCodeAt(i)) | 0;
    return ['#ffd166', '#ef476f', '#06d6a0', '#4cc9f0', '#b388eb', '#f78c6b'][Math.abs(h) % 6];
  }

  function bookCount(rules) {
    const n = rules ? rules.length : 0;
    return n >= 10 ? 4 : n >= 6 ? 3 : n >= 3 ? 2 : n >= 1 ? 1 : 0;
  }

  // ---- desk props: test lamp, terminal glow, search magnifier, permission bell, printed pages

  const TEST_SHOW_MS = 90_000; // a finished run's lamp stays lit this long

  function testRun(v) {
    const r = v && v.test;
    if (!r) return null;
    const age = Date.now() - r.at;
    if (r.state === 'running') return age < 15 * 60_000 ? r : null;
    return age < TEST_SHOW_MS ? r : null;
  }

  /** A little dome light: amber blinking while tests run, green when they pass, red and smoking when they fail. */
  function drawTestLamp(x, y, v, t) {
    const r = testRun(v);
    if (!r) return;
    const running = r.state === 'running';
    const passed = r.state === 'passed';
    wctx.fillStyle = running ? 'rgba(255,196,64,0.28)' : passed ? 'rgba(93,240,138,0.25)' : 'rgba(255,90,79,0.32)';
    wctx.fillRect(x - 2, y - 3, 7, 7);
    wctx.fillStyle = '#2b2f3a';
    wctx.fillRect(x, y + 2, 3, 1);
    wctx.fillStyle = running ? (Math.floor(t / 300) % 2 ? '#ffc440' : '#b07a16') : passed ? '#5df08a' : '#ff5a4f';
    wctx.fillRect(x, y, 3, 2);
    wctx.fillRect(x + 1, y - 1, 1, 1);
    wctx.fillStyle = 'rgba(255,255,255,0.75)';
    wctx.fillRect(x, y, 1, 1);
    if (r.state === 'failed' && Date.now() - r.at < 6000) {
      for (let i = 0; i < 3; i++) {
        const k = (t / 900 + i / 3) % 1;
        wctx.fillStyle = `rgba(110,110,120,${0.85 * (1 - k)})`;
        wctx.fillRect(Math.round(x + Math.sin(k * 5 + i) * 2), Math.round(y - 3 - k * 12), 2, 2);
      }
    }
  }

  const onTerminal = (v) => v && v.status === 'tool' && v.icon === 'terminal';

  /** Magnifier sweeping over a page while the agent searches. towards: which way a back-row sitter holds it. */
  function drawMagnifier(actor, t, back, towards) {
    const sweep = Math.round(Math.sin(t / 260) * 3);
    const x = Math.round(back ? actor.x + (towards > 0 ? 4 : -10) : actor.x - 3 + sweep);
    const y = Math.round(actor.y - (back ? 21 : 16));
    wctx.fillStyle = 'rgba(200,232,255,0.55)';
    wctx.fillRect(x + 1, y + 1, 3, 3);
    wctx.fillStyle = '#3a3e4c';
    wctx.fillRect(x + 1, y, 3, 1);
    wctx.fillRect(x + 1, y + 4, 3, 1);
    wctx.fillRect(x, y + 1, 1, 3);
    wctx.fillRect(x + 4, y + 1, 1, 3);
    wctx.fillStyle = '#ffffff';
    wctx.fillRect(x + 1, y + 1, 1, 1);
    wctx.fillStyle = '#8a5a2b';
    wctx.fillRect(x + 4, y + 4, 1, 1);
    wctx.fillRect(x + 5, y + 5, 1, 2);
  }

  /** Waiting for approval: the raised hand rings a bell. */
  function drawHandbell(actor, t) {
    const swing = Math.round(Math.sin(t / 90));
    const x = Math.round(actor.x) + 3 + swing;
    const y = Math.round(actor.y) - 16;
    wctx.fillStyle = '#6b4a32';
    wctx.fillRect(x + 1, y, 1, 1);
    wctx.fillStyle = '#f2c14e';
    wctx.fillRect(x, y + 1, 3, 1);
    wctx.fillRect(x - 1, y + 2, 5, 2);
    wctx.fillStyle = '#c9962a';
    wctx.fillRect(x - 1, y + 3, 5, 1);
    wctx.fillStyle = '#4a3500';
    wctx.fillRect(x + 1 - swing, y + 4, 1, 1);
    if (Math.floor(t / 180) % 2) {
      wctx.fillStyle = 'rgba(255,246,214,0.9)';
      wctx.fillRect(x + 5, y, 1, 2);
      wctx.fillRect(x + 7, y - 1, 1, 3);
      wctx.fillRect(x - 3, y, 1, 2);
    }
  }

  /** A printed copy of the doc the agent just wrote, lying in front of it. */
  function drawPrintout(x, y) {
    wctx.fillStyle = '#d8d4c8';
    wctx.fillRect(x + 1, y + 1, 6, 4);
    wctx.fillStyle = '#fbfaf5';
    wctx.fillRect(x, y, 6, 4);
    wctx.fillStyle = '#a9b4c9';
    wctx.fillRect(x + 1, y + 1, 4, 1);
    wctx.fillRect(x + 1, y + 2, 3, 1);
  }

  /** Things in an agent's hands while it works at its seat. */
  function drawSeatProps(actor, t, back, towards) {
    const v = actor.view;
    if (!v) return;
    if (v.status === 'permission') drawHandbell(actor, t);
    else if (v.status === 'tool' && v.icon === 'search' && t >= actor.readUntil) drawMagnifier(actor, t, back, towards);
  }

  function drawStation(st, t) {
    const owner = deskOwner[st.index] != null ? actors.get(deskOwner[st.index]) : null;
    const seated = owner && owner.mode === 'desk' && owner.desk === st.index ? owner : null;
    const v = owner && owner.view;

    if (seated && v && (v.status === 'permission' || v.status === 'question')) {
      const a = 0.25 + 0.2 * Math.sin(t / 200);
      wctx.fillStyle = v.status === 'permission' ? `rgba(255,196,64,${a})` : `rgba(120,200,255,${a})`;
      wctx.fillRect(st.deskX - 3, st.sy * T - 10, 38, 44);
    }

    if (LAYOUT === 'cubicles') drawCubicleBack(st);
    sprite(S.chair(), st.deskX + 8, st.deskTopY - 7);
    sprite(S.desk(), st.deskX, st.deskTopY);
    sprite(S.keyboard(), st.deskX + 10, st.deskTopY + 2);

    // Rule books pile up as the agent loads more rules; otherwise a mug.
    const books = owner && v && !owner.isSub ? bookCount(v.rules) : 0;
    if (books) sprite(S.bookStack(books), st.deskX + 1, st.deskTopY + 2 - books * 3);
    else sprite(S.mug(['#f5f1e6', '#4f86f7', '#e5584f', '#36b979'][st.index % 4]), st.deskX + 3, st.deskTopY - 1);

    if (seated) {
      wctx.save();
      wctx.beginPath();
      wctx.rect(0, 0, WORLD_W, st.deskTopY + 2);
      wctx.clip();
      sprite(S.character(seated.palette, poseFor(seated, t)), seated.x - 8, seated.y - 24, seated.alpha);
      drawHeadgear(seated, seated.x, seated.y, seated.alpha);
      wctx.restore();
    }
    if (owner && t < owner.paperUntil) drawPrintout(st.deskX + 12, st.deskTopY - 1);
    if (seated) drawSeatProps(seated, t, false, 0);

    // Running a command: the screen's green glow spills round the monitor.
    if (seated && onTerminal(v)) {
      wctx.fillStyle = Math.floor(t / 400) % 2 ? 'rgba(93,240,138,0.45)' : 'rgba(93,240,138,0.3)';
      wctx.fillRect(st.deskX + 19, st.deskTopY - 11, 15, 11);
    }
    sprite(S.monitorBack(), st.deskX + 21, st.deskTopY - 9);
    drawTestLamp(st.deskX + 25, st.deskTopY - 12, owner && !owner.isSub ? v : null, t);
    // One sticker per skill used, on the back of the monitor.
    if (owner && v && v.skills && !owner.isSub) {
      const spots = [[23, -7], [26, -7], [23, -4], [26, -4]];
      v.skills.slice(0, 4).forEach((s, i) => {
        wctx.fillStyle = stickerColor(s.name);
        wctx.fillRect(st.deskX + spots[i][0], st.deskTopY + spots[i][1], 2, 2);
      });
    }
    let led = '#4a5063';
    if (owner && v) {
      if (v.status === 'permission' || v.status === 'question') led = Math.floor(t / 250) % 2 ? '#ffc440' : '#6b5520';
      else if (!BUSY.has(v.status)) led = '#7fb2ff';
      else led = Math.floor(t / 700) % 2 ? '#5df08a' : '#3cc46a';
    }
    wctx.fillStyle = led;
    wctx.fillRect(st.deskX + 29, st.deskTopY - 3, 1, 1);

    // MCP hub: a little box in front of the monitor with one light per server used.
    if (owner && v && v.mcp && v.mcp.length && !owner.isSub) {
      const hx = st.deskX + 22;
      const hy = st.deskTopY + 3;
      wctx.fillStyle = '#1d1b2b';
      wctx.fillRect(hx - 1, hy - 1, 11, 5);
      wctx.fillStyle = '#2c2f3a';
      wctx.fillRect(hx, hy, 9, 3);
      wctx.fillStyle = '#3d4150';
      wctx.fillRect(hx, hy, 9, 1);
      v.mcp.slice(0, 4).forEach((m, i) => {
        const col = serverColor(m.server);
        const calling = v.status === 'tool' && v.server === m.server;
        const on = !calling || Math.floor(t / 110 + i) % 2 === 0;
        wctx.fillStyle = on ? col : S.shade(col, -0.6);
        wctx.fillRect(hx + 1 + i * 2, hy + 1, 1, 1);
      });
    }
    // Nameplate on the desk front: the model in its colour (Opus purple, Sonnet blue, Haiku green), else the owner's shirt.
    const model = owner && v && !owner.isSub ? modelInfo(v.model) : null;
    if (model) {
      wctx.fillStyle = S.shade(model.color, -0.35);
      wctx.fillRect(st.deskX + 4, st.deskTopY + 8, 12, 6);
      wctx.fillStyle = model.color;
      wctx.fillRect(st.deskX + 5, st.deskTopY + 9, 10, 4);
      drawGlyph(model.letter, st.deskX + 9, st.deskTopY + 9, '#ffffff');
    } else if (owner) {
      const p = S.paletteFor(owner.palette);
      wctx.fillStyle = S.shade(p.shirt, -0.25);
      wctx.fillRect(st.deskX + 4, st.deskTopY + 9, 12, 4);
      wctx.fillStyle = p.shirt;
      wctx.fillRect(st.deskX + 5, st.deskTopY + 10, 10, 2);
    }
    if (LAYOUT === 'cubicles') drawCubicleSides(st);
  }

  function seatState(st) {
    const owner = deskOwner[st.index] != null ? actors.get(deskOwner[st.index]) : null;
    const seated = owner && owner.mode === 'desk' && owner.desk === st.index ? owner : null;
    return { st, owner, seated, v: owner && owner.view };
  }

  function statusLed(v, t) {
    if (!v) return '#4a5063';
    if (v.status === 'permission' || v.status === 'question') return Math.floor(t / 250) % 2 ? '#ffc440' : '#6b5520';
    if (!BUSY.has(v.status)) return '#7fb2ff';
    return Math.floor(t / 700) % 2 ? '#5df08a' : '#3cc46a';
  }

  /** A back-row sitter's laptop screen faces you: it shows what the agent is up to. */
  function drawLaptopScreen(x, y, s, t) {
    const v = s.v;
    const model = s.owner && !s.owner.isSub && v ? modelInfo(v.model) : null;
    wctx.fillStyle = model ? S.shade(model.color, -0.45) : '#2c2f3a';
    wctx.fillRect(x, y, 10, 7);
    if (v && s.seated && onTerminal(v)) {
      // A terminal: prompt, a growing command and a blinking cursor.
      wctx.fillStyle = '#0f1512';
      wctx.fillRect(x + 1, y + 1, 8, 5);
      wctx.fillStyle = '#5df08a';
      wctx.fillRect(x + 2, y + 2, 1, 1);
      const typed = Math.floor(t / 250) % 6;
      wctx.fillStyle = '#c9f7d6';
      wctx.fillRect(x + 4, y + 2, Math.min(4, typed), 1);
      if (Math.floor(t / 400) % 2) {
        wctx.fillStyle = '#5df08a';
        wctx.fillRect(x + 2, y + 4, 2, 1);
      }
      return;
    }
    let bg = '#3a4052';
    if (v && s.seated) {
      if (v.status === 'permission') bg = Math.floor(t / 250) % 2 ? '#ffc440' : '#8a6a1c';
      else if (v.status === 'question') bg = Math.floor(t / 250) % 2 ? '#78c8ff' : '#2f5f86';
      else if (BUSY.has(v.status)) bg = '#1f3b4a';
      else bg = '#33507e';
    }
    wctx.fillStyle = bg;
    wctx.fillRect(x + 1, y + 1, 8, 5);
    if (v && s.seated && BUSY.has(v.status) && v.status !== 'permission' && v.status !== 'question') {
      const scroll = Math.floor(t / 300);
      for (let i = 0; i < 3; i++) {
        const w = 2 + ((scroll + i * 3 + s.st.index) % 5);
        wctx.fillStyle = i === 1 ? '#5df08a' : '#a9d6ff';
        wctx.fillRect(x + 2, y + 2 + i * 1.5, Math.min(6, w), 1);
      }
    }
  }

  /** Seen from behind, a reader holds the folder or manual up beside the head, towards the table's middle. */
  function drawHeldUp(actor, towards) {
    const x = Math.round(actor.x + (towards > 0 ? 4 : -10));
    const y = Math.round(actor.y - 22);
    const skill = actor.readKind === 'skill';
    wctx.fillStyle = skill ? '#e0a92a' : '#d9a94e';
    wctx.fillRect(x, y, 6, 8);
    wctx.fillStyle = skill ? '#ffd166' : '#f2d184';
    wctx.fillRect(x + 1, y + 1, 4, 6);
    if (skill) {
      wctx.fillStyle = '#fff6d6';
      wctx.fillRect(x + 2, y + 3, 2, 1);
    } else {
      wctx.fillStyle = '#b8893a';
      wctx.fillRect(x + 1, y + 2, 4, 1);
      wctx.fillRect(x + 1, y + 4, 3, 1);
    }
    wctx.fillStyle = S.paletteFor(actor.palette).skin;
    wctx.fillRect(x + (towards > 0 ? 0 : 4), y + 7, 2, 2); // hand
  }

  /** A team table with its four seats: front row (facing you), table, laptops, back row (backs to you). */
  function drawPod(pod, t) {
    const seats = pod.seats.map(seatState);
    const front = seats.filter((s) => s.st.face === 'down');
    const back = seats.filter((s) => s.st.face === 'up');
    const dept = departments.find((d) => deptColumn.get(d.id) === pod.col);

    for (const s of seats) {
      if (s.seated && s.v && (s.v.status === 'permission' || s.v.status === 'question')) {
        const a = 0.25 + 0.2 * Math.sin(t / 200);
        wctx.fillStyle = s.v.status === 'permission' ? `rgba(255,196,64,${a})` : `rgba(120,200,255,${a})`;
        wctx.fillRect(s.st.seat.x - 9, s.st.seat.y - 27, 18, 30);
      }
    }

    for (const s of front) sprite(S.chair(), s.st.seat.x - 8, s.st.seat.y - 15);
    for (const s of front) {
      if (!s.seated) continue;
      wctx.save();
      wctx.beginPath();
      wctx.rect(0, 0, WORLD_W, s.st.clipY);
      wctx.clip();
      sprite(S.character(s.seated.palette, poseFor(s.seated, t)), s.seated.x - 8, s.seated.y - 24, s.seated.alpha);
      drawHeadgear(s.seated, s.seated.x, s.seated.y, s.seated.alpha);
      wctx.restore();
    }

    sprite(S.teamTable(), pod.x, pod.top);
    // Divider down the middle in the department's colour.
    wctx.fillStyle = dept ? dept.color : '#8a6a4a';
    wctx.fillRect(pod.x + 3, pod.top + 5, 38, 1);
    wctx.fillStyle = 'rgba(0,0,0,0.18)';
    wctx.fillRect(pod.x + 3, pod.top + 6, 38, 1);

    for (const s of front) {
      const lx = s.st.seat.x - 5;
      const ly = pod.top;
      if (s.seated && onTerminal(s.v)) {
        wctx.fillStyle = Math.floor(t / 400) % 2 ? 'rgba(93,240,138,0.45)' : 'rgba(93,240,138,0.3)';
        wctx.fillRect(lx - 2, ly - 2, 14, 7);
      }
      sprite(S.laptopBack(), lx, ly);
      const model = s.owner && s.v && !s.owner.isSub ? modelInfo(s.v.model) : null;
      if (model) {
        wctx.fillStyle = model.color; // the logo on the lid
        wctx.fillRect(lx + 3, ly + 1, 4, 2);
      }
      if (s.owner && s.v && s.v.skills && !s.owner.isSub) {
        s.v.skills.slice(0, 3).forEach((k, i) => {
          wctx.fillStyle = stickerColor(k.name);
          wctx.fillRect(lx + 1 + i * 3, ly + 1, 2, 1);
        });
      }
      wctx.fillStyle = statusLed(s.v, t);
      wctx.fillRect(lx + 8, ly + 2, 1, 1);
      drawTestLamp(lx + 3, ly - 3, s.owner && !s.owner.isSub ? s.v : null, t);
    }
    for (const s of back) {
      drawLaptopScreen(s.st.seat.x - 5, pod.top + 7, s, t);
      // In the gap between the two screens, side by side.
      drawTestLamp(s.st.side ? s.st.seat.x - 8 : s.st.seat.x + 5, pod.top + 9, s.owner && !s.owner.isSub ? s.v : null, t);
    }
    // Printouts lie beside the laptop, on the outer side.
    for (const s of seats) {
      if (!s.owner || t >= s.owner.paperUntil) continue;
      drawPrintout(s.st.side ? s.st.seat.x + 6 : s.st.seat.x - 12, s.st.face === 'down' ? pod.top + 1 : pod.top + 9);
    }
    for (const s of front) if (s.seated) drawSeatProps(s.seated, t, false, 0);

    // MCP lights: one per server, on the divider in front of the seat.
    for (const s of seats) {
      const v = s.v;
      if (!s.owner || !v || !v.mcp || !v.mcp.length || s.owner.isSub) continue;
      v.mcp.slice(0, 4).forEach((m, i) => {
        const col = serverColor(m.server);
        const calling = v.status === 'tool' && v.server === m.server;
        const on = !calling || Math.floor(t / 110 + i) % 2 === 0;
        wctx.fillStyle = on ? col : S.shade(col, -0.6);
        wctx.fillRect(s.st.seat.x - 4 + i * 2, pod.top + (s.st.face === 'down' ? 5 : 6), 1, 1);
      });
    }

    // Rule books pile up at the table's outer corners.
    for (const s of seats) {
      const books = s.owner && s.v && !s.owner.isSub ? bookCount(s.v.rules) : 0;
      if (!books) continue;
      const bx = s.st.side ? pod.x + 36 : pod.x;
      const by = (s.st.face === 'down' ? pod.top + 4 : pod.top + 12) - books * 3;
      sprite(S.bookStack(books), bx, by);
    }

    for (const s of back) {
      if (s.seated) {
        sprite(S.character(s.seated.palette, poseFor(s.seated, t)), s.seated.x - 8, s.seated.y - 24, s.seated.alpha);
        drawHeadgear(s.seated, s.seated.x, s.seated.y, s.seated.alpha);
        if (t < s.seated.readUntil) drawHeldUp(s.seated, s.st.side ? -1 : 1);
        drawSeatProps(s.seated, t, true, s.st.side ? -1 : 1);
      }
      // Empty chairs are tucked under the table; an occupied one is pulled out behind its sitter.
      sprite(S.chairBack(), s.st.seat.x - 6, s.seated ? s.st.seat.y - 8 : pod.top + 19);
    }
  }

  /**
   * The leads table: chairs and seated leads behind it, the long table with a gold trim, a laptop per
   * seat (model logo, skill stickers, status light, test lamp), printouts, MCP lights and rule books.
   */
  function drawLeadTable(t) {
    const seats = LEAD_SEATS.map(seatState);
    const x0 = LEAD.x - 4;
    const w = LEAD.w + 8;
    const y = LEAD.top;

    for (const s of seats) {
      if (s.seated && s.v && (s.v.status === 'permission' || s.v.status === 'question')) {
        const a = 0.25 + 0.2 * Math.sin(t / 200);
        wctx.fillStyle = s.v.status === 'permission' ? `rgba(255,196,64,${a})` : `rgba(120,200,255,${a})`;
        wctx.fillRect(s.st.seat.x - 9, s.st.seat.y - 27, 18, 30);
      }
    }
    for (const s of seats) sprite(S.chair(), s.st.seat.x - 8, s.st.seat.y - 15);
    for (const s of seats) {
      if (!s.seated) continue;
      wctx.save();
      wctx.beginPath();
      wctx.rect(0, 0, WORLD_W, s.st.clipY);
      wctx.clip();
      sprite(S.character(s.seated.palette, poseFor(s.seated, t)), s.seated.x - 8, s.seated.y - 24, s.seated.alpha);
      sprite(S.crown(), s.seated.x - 3, s.seated.y - 28, s.seated.alpha);
      wctx.restore();
    }

    // the table: shadow, legs, wooden top, front panel with a gold trim and a centre plate
    wctx.fillStyle = 'rgba(0,0,0,0.22)';
    wctx.fillRect(x0 + 2, y + 22, w - 2, 2);
    wctx.fillStyle = '#4f3019';
    for (const lx of [x0 + 2, x0 + w - 5]) wctx.fillRect(lx, y + 19, 3, 4);
    wctx.fillStyle = '#7a4f2c';
    wctx.fillRect(x0, y + 2, w, 12);
    wctx.fillStyle = '#9a6a3e';
    wctx.fillRect(x0 + 1, y + 2, w - 2, 10);
    wctx.fillStyle = '#b07c4a';
    wctx.fillRect(x0 + 1, y + 2, w - 2, 1);
    wctx.fillStyle = '#6e4526';
    wctx.fillRect(x0 + 1, y + 13, w - 2, 7);
    wctx.fillStyle = '#d4a94e';
    wctx.fillRect(x0 + 1, y + 14, w - 2, 1);
    const plate = { x: LEAD.x + LEAD.w / 2 - 22, y: y + 15, w: 44, h: 5 };
    wctx.fillStyle = '#3a2a1a';
    wctx.fillRect(plate.x - 1, plate.y - 1, plate.w + 2, plate.h + 1);
    wctx.fillStyle = '#d4a94e';
    wctx.fillRect(plate.x, plate.y, plate.w, plate.h - 1);
    LEAD.plate = plate;

    for (const s of seats) {
      const lx = s.st.seat.x - 5;
      const ly = y;
      if (s.seated && onTerminal(s.v)) {
        wctx.fillStyle = Math.floor(t / 400) % 2 ? 'rgba(93,240,138,0.45)' : 'rgba(93,240,138,0.3)';
        wctx.fillRect(lx - 2, ly - 2, 14, 7);
      }
      sprite(S.laptopBack(), lx, ly);
      const model = s.owner && s.v ? modelInfo(s.v.model) : null;
      if (model) {
        wctx.fillStyle = model.color;
        wctx.fillRect(lx + 3, ly + 1, 4, 2);
      }
      if (s.owner && s.v && s.v.skills) {
        s.v.skills.slice(0, 3).forEach((k, i) => {
          wctx.fillStyle = stickerColor(k.name);
          wctx.fillRect(lx + 1 + i * 3, ly + 1, 2, 1);
        });
      }
      wctx.fillStyle = statusLed(s.v, t);
      wctx.fillRect(lx + 8, ly + 2, 1, 1);
      drawTestLamp(lx + 3, ly - 3, s.owner ? s.v : null, t);
      if (s.owner && t < s.owner.paperUntil) drawPrintout(s.st.seat.x + 7, y + 3);
      const books = s.owner && s.v ? bookCount(s.v.rules) : 0;
      if (books) sprite(S.bookStack(books), s.st.seat.x - 15, y + 5 - books * 3);
      if (s.owner && s.v && s.v.mcp) {
        s.v.mcp.slice(0, 4).forEach((m, i) => {
          const col = serverColor(m.server);
          const calling = s.v.status === 'tool' && s.v.server === m.server;
          wctx.fillStyle = !calling || Math.floor(t / 110 + i) % 2 === 0 ? col : S.shade(col, -0.6);
          wctx.fillRect(s.st.seat.x - 4 + i * 2, y + 9, 1, 1);
        });
      }
    }
    for (const s of seats) if (s.seated) drawSeatProps(s.seated, t, false, 0);
  }

  /** "★ LEADS" on the table's centre plate, crisp in screen space. */
  function drawLeadPlate() {
    const p = LEAD && LEAD.plate;
    if (!p) return;
    const a = screenOf(p.x + 1, p.y);
    const b = screenOf(p.x + p.w - 1, p.y + p.h - 1);
    const size = Math.max(5 * dpr, Math.floor((b.y - a.y) * 0.95));
    if (size < 5 * dpr) return;
    ctx.font = `800 ${size}px ${uiFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3a2a1a';
    ctx.fillText('★ LEADS', (a.x + b.x) / 2, (a.y + b.y) / 2 + size * 0.08);
  }

  // ---- cubicles: fabric partition walls around each desk, trimmed in the department colour

  const CUBE = { fabric: '#8b93a7', fabricD: '#737b90', frame: '#5d6479', cap: '#c3c8d4' };
  const cubeTrim = (st) => {
    const d = departments.find((x) => deptColumn.get(x.id) === st.col);
    return d ? d.color : CUBE.cap;
  };

  /** Back wall, behind the sitter: shoulder height, so heads show above it. */
  function drawCubicleBack(st) {
    const x = st.deskX - 5;
    const y = st.sy * T - 2;
    const w = 42;
    const h = st.deskTopY - y + 2;
    wctx.fillStyle = CUBE.frame;
    wctx.fillRect(x, y, w, h);
    wctx.fillStyle = CUBE.fabric;
    wctx.fillRect(x + 1, y + 2, w - 2, h - 2);
    wctx.fillStyle = CUBE.fabricD;
    for (let i = x + 3; i < x + w - 1; i += 4) wctx.fillRect(i, y + 3, 1, h - 4);
    wctx.fillStyle = cubeTrim(st);
    wctx.fillRect(x, y, w, 2);
  }

  /** Side walls, drawn over the desk's ends. */
  function drawCubicleSides(st) {
    const y = st.sy * T - 2;
    const bottom = st.deskTopY + 20;
    for (const x of [st.deskX - 5, st.deskX + 34]) {
      wctx.fillStyle = CUBE.frame;
      wctx.fillRect(x, y, 3, bottom - y);
      wctx.fillStyle = CUBE.fabricD;
      wctx.fillRect(x + 1, y + 2, 1, bottom - y - 3);
      wctx.fillStyle = cubeTrim(st);
      wctx.fillRect(x, y, 3, 2);
    }
  }

  /** The rack idles with a slow green pulse and blinks in server colours while MCP calls run. */
  function drawRack(t) {
    sprite(S.serverRack(), RACK.x, RACK.y);
    const calls = activeMcpCalls();
    S.RACK_LIGHTS.forEach(([lx, ly], i) => {
      let col;
      if (calls.length) {
        const c = calls[(i + Math.floor(t / 400)) % calls.length];
        const on = (Math.floor(t / 90) + i * 7) % 3 !== 0;
        col = on ? serverColor(c.server) : '#1a1c22';
      } else {
        col = Math.floor(t / 1400 + i * 0.37) % 2 ? '#2f8f55' : '#1f5c39';
      }
      wctx.fillStyle = col;
      wctx.fillRect(RACK.x + lx, RACK.y + ly, 2, 1);
      wctx.fillRect(RACK.x + lx + 3, RACK.y + ly, 1, 1);
    });
  }

  // ---- lounge activities: TV game, pool, coffee steam, carried mugs

  function drawTvScreen(t) {
    const x = TV_POS.x + 2, y = TV_POS.y + 2, w = 40, h = 20;
    const gamers = playersAt('game');
    if (!gamers.length) {
      wctx.fillStyle = '#0f1626';
      wctx.fillRect(x, y, w, h);
      wctx.fillStyle = '#e5584f';
      wctx.fillRect(x + w - 3, y + h - 2, 1, 1);
      return;
    }
    // A little racing game: sky, scrolling hills and road, one car per player.
    wctx.save();
    wctx.beginPath();
    wctx.rect(x, y, w, h);
    wctx.clip();
    wctx.fillStyle = '#3b6fd8';
    wctx.fillRect(x, y, w, h);
    wctx.fillStyle = '#8fc7ff';
    wctx.fillRect(x, y, w, 4);
    const hill = (t / 90) % 20;
    wctx.fillStyle = '#2f8f55';
    for (let i = -1; i < 4; i++) wctx.fillRect(Math.round(x + i * 20 - hill), y + 9, 12, 3);
    wctx.fillStyle = '#36a062';
    wctx.fillRect(x, y + 12, w, 8);
    wctx.fillStyle = '#4a4f5c';
    wctx.fillRect(x, y + 14, w, 5);
    wctx.fillStyle = '#f2c14e';
    const dash = (t / 30) % 8;
    for (let i = 0; i < 6; i++) wctx.fillRect(Math.round(x + i * 8 - dash), y + 16, 4, 1);
    gamers.forEach((g, i) => {
      const cx = x + 8 + i * 14 + Math.round(4 * Math.sin(t / 700 + i * 2));
      wctx.fillStyle = S.paletteFor(g.palette).shirt;
      wctx.fillRect(cx, y + 14 + (i % 2) * 2, 6, 2);
      wctx.fillStyle = '#1a1c22';
      wctx.fillRect(cx + 1, y + 16 + (i % 2) * 2, 1, 1);
      wctx.fillRect(cx + 4, y + 16 + (i % 2) * 2, 1, 1);
    });
    wctx.fillStyle = 'rgba(255,255,255,0.08)';
    wctx.fillRect(x, y, w, 1);
    wctx.restore();
  }

  // Pool: a tiny physics toy. Players take turns; balls roll, bounce, drop into pockets.
  const FELT = { x: POOL.x + S.POOL_FELT.x, y: POOL.y + S.POOL_FELT.y, w: S.POOL_FELT.w, h: S.POOL_FELT.h };
  const BALL_COLORS = ['#f2c14e', '#4f86f7', '#e5584f', '#a56ee8', '#f2a33c', '#1a1c22'];
  const POCKETS = [[0, 0], [0.5, 0], [1, 0], [0, 1], [0.5, 1], [1, 1]].map(([fx, fy]) => [FELT.x + fx * FELT.w, FELT.y + fy * FELT.h]);
  const pool = { balls: [], cue: null, turn: 0, nextShotAt: 0, lastT: 0 };
  function rackBalls() {
    const cy = FELT.y + FELT.h / 2;
    pool.balls = [{ x: FELT.x + 8, y: cy, vx: 0, vy: 0, c: '#f5f1e6', cueBall: true }];
    let k = 0;
    for (let col = 0; col < 3; col++) {
      for (let r = 0; r <= col; r++) pool.balls.push({ x: FELT.x + 26 + col * 2.4, y: cy + (r - col / 2) * 2.6, vx: 0, vy: 0, c: BALL_COLORS[k++] });
    }
  }
  rackBalls();

  function poolStep(t) {
    const dt = Math.min(0.05, pool.lastT ? (t - pool.lastT) / 1000 : 0);
    pool.lastT = t;
    const balls = pool.balls;
    const decay = Math.pow(0.3, dt);
    for (const b of balls) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vx *= decay;
      b.vy *= decay;
      if (Math.hypot(b.vx, b.vy) < 2) b.vx = b.vy = 0;
      if (b.x < FELT.x + 1) (b.x = FELT.x + 1), (b.vx = Math.abs(b.vx) * 0.8);
      if (b.x > FELT.x + FELT.w - 1) (b.x = FELT.x + FELT.w - 1), (b.vx = -Math.abs(b.vx) * 0.8);
      if (b.y < FELT.y + 1) (b.y = FELT.y + 1), (b.vy = Math.abs(b.vy) * 0.8);
      if (b.y > FELT.y + FELT.h - 1) (b.y = FELT.y + FELT.h - 1), (b.vy = -Math.abs(b.vy) * 0.8);
    }
    for (let i = 0; i < balls.length; i++) {
      for (let j = i + 1; j < balls.length; j++) {
        const a = balls[i], b = balls[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d > 0 && d < 2.4) {
          const nx = dx / d, ny = dy / d;
          const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
          if (rel > 0) {
            a.vx -= rel * nx; a.vy -= rel * ny;
            b.vx += rel * nx; b.vy += rel * ny;
          }
          const push = (2.4 - d) / 2;
          a.x -= nx * push; a.y -= ny * push;
          b.x += nx * push; b.y += ny * push;
        }
      }
    }
    pool.balls = balls.filter((b) => {
      if (!POCKETS.some(([px, py]) => Math.hypot(b.x - px, b.y - py) < 2.6)) return true;
      poolPocketed(b);
      if (b.cueBall) Object.assign(b, { x: FELT.x + 8, y: FELT.y + FELT.h / 2, vx: 0, vy: 0 });
      return !!b.cueBall;
    });
    if (pool.balls.length <= 1) {
      poolCleared(t);
      rackBalls();
    }

    const players = playersAt('pool');
    const moving = pool.balls.some((b) => b.vx || b.vy);
    if (pool.cue) {
      if (t >= pool.cue.end) {
        const cb = pool.balls.find((b) => b.cueBall);
        if (cb) {
          const speed = rand(70, 130);
          cb.vx = pool.cue.dx * speed;
          cb.vy = pool.cue.dy * speed;
        }
        pool.cue = null;
        pool.nextShotAt = t + rand(1800, 3500);
      }
    } else if (players.length && !moving && t > pool.nextShotAt && !(pool.user && t - pool.user.lastAt < 45_000)) {
      const cb = pool.balls.find((b) => b.cueBall);
      const targets = pool.balls.filter((b) => !b.cueBall);
      if (cb && targets.length) {
        const tg = targets[Math.floor(Math.random() * targets.length)];
        const d = Math.hypot(tg.x - cb.x, tg.y - cb.y) || 1;
        pool.cue = { shooter: players[pool.turn++ % players.length], dx: (tg.x - cb.x) / d, dy: (tg.y - cb.y) / d, start: t, end: t + 800 };
      }
    }
  }

  function drawPool(t) {
    poolStep(t);
    sprite(S.poolTable(), POOL.x, POOL.y);
    for (const b of pool.balls) {
      wctx.fillStyle = b.c;
      wctx.fillRect(Math.round(b.x) - 1, Math.round(b.y) - 1, 2, 2);
    }
    drawCueAim();
    const cue = pool.cue;
    const cb = pool.balls.find((b) => b.cueBall);
    if (cue && cb) {
      const phase = (t - cue.start) / (cue.end - cue.start);
      const pull = phase < 0.75 ? (phase / 0.75) * 5 : (1 - phase) * 20;
      for (let i = 0; i < 16; i++) {
        const d = 2 + pull + i;
        wctx.fillStyle = i < 2 ? '#f5f1e6' : i < 12 ? '#c9a36a' : '#5a3d29';
        wctx.fillRect(Math.round(cb.x - cue.dx * d), Math.round(cb.y - cue.dy * d), 1, 1);
      }
    }
  }

  /** Arcade cabinet: attract mode when nobody plays, a little shooter game when someone does. */
  function drawArcade(cab, i, t) {
    sprite(S.arcadeCabinet(cab.color), cab.x, cab.y);
    const sc = S.ARCADE_SCREEN;
    const x = cab.x + sc.x, y = cab.y + sc.y;
    const player = playersAt('arcade').find((a) => LOUNGE[a.lounge].cabinet === i);
    if (!player) {
      const hue = ['#3b2a6b', '#2a3f6b', '#2a6b55', '#6b2a4a'][Math.floor(t / 900 + i) % 4];
      wctx.fillStyle = hue;
      wctx.fillRect(x, y, sc.w, sc.h);
      wctx.fillStyle = '#f2c14e';
      if (Math.floor(t / 500) % 2) wctx.fillRect(x + 3, y + 3, 4, 1);
      return;
    }
    wctx.fillStyle = '#0b0e18';
    wctx.fillRect(x, y, sc.w, sc.h);
    // falling invaders and a ship that follows them
    for (let k = 0; k < 4; k++) {
      const ix = x + ((k * 3 + Math.floor(t / 400)) % sc.w);
      const iy = y + ((Math.floor(t / 250) + k * 2) % (sc.h - 2));
      wctx.fillStyle = ['#36b979', '#ee6fa0', '#f2c14e', '#4f86f7'][k];
      wctx.fillRect(ix, iy, 1, 1);
    }
    const ship = x + Math.round((Math.sin(t / 300 + i) + 1) * 0.5 * (sc.w - 3));
    wctx.fillStyle = '#e9edf2';
    wctx.fillRect(ship, y + sc.h - 1, 3, 1);
    wctx.fillRect(ship + 1, y + sc.h - 2, 1, 1);
    if (Math.floor(t / 180) % 3 === 0) {
      wctx.fillStyle = '#ffd66b';
      wctx.fillRect(ship + 1, y + sc.h - 4, 1, 1);
    }
  }

  // ---- lounge games: darts, ping-pong, chess

  const sideActor = (act, side) => playersAt(act).find((a) => LOUNGE[a.lounge].side === side);
  const lastSeasonT = { v: 0, check: 0 };
  function seasonDt(t) {
    const dt = Math.min(0.1, lastSeasonT.v ? (t - lastSeasonT.v) / 1000 : 0);
    lastSeasonT.v = t;
    if (t - lastSeasonT.check > 60_000) {
      lastSeasonT.check = t;
      refreshSeason(); // the date may have rolled over
    }
    return dt;
  }

  function gameSound(kind) {
    if (features.muted || firstSync || !features.actionTones) return;
    const ac = audioCtx();
    if (!ac) return;
    const t0 = ac.currentTime + 0.005;
    const N = (f, at, len, type, gain, glide) => note(ac, master, f, t0 + at, len, type, gain, glide);
    if (kind === 'dart') (N(240, 0, 0.05, 'square', 0.01), N(120, 0, 0.08, 'sine', 0.03));
    else if (kind === 'bull') N(1320, 0.02, 0.2, 'triangle', 0.022);
    else if (kind === 'tock') N(950, 0, 0.035, 'square', 0.006);
    else if (kind === 'move') N(320, 0, 0.06, 'sine', 0.025, 220);
  }

  // Darts: each player throws every few seconds at the board above the coffee bar; the darts stay in until six are in.
  const dartGame = { stuck: [], flying: [], clearAt: 0, spark: null };

  function dartsStep(t) {
    const g = dartGame;
    if (lg.darts) {
      g.stuck = [];
      g.flying = [];
      g.clearAt = 0;
      return;
    }
    for (const a of playersAt('darts')) {
      if (!a.dartAt) a.dartAt = t + rand(700, 1600);
      if (t < a.dartAt || g.stuck.length + g.flying.length >= 6) continue;
      a.dartAt = t + rand(1500, 3200);
      a.waveUntil = t + 380; // throwing arm up
      const r = Math.random() < 0.25 ? rand(3.5, 6) : Math.abs(Math.random() + Math.random() + Math.random() - 1.5) * 4;
      const ang = rand(0, Math.PI * 2);
      g.flying.push({ x0: a.x, y0: a.y - 14, tx: DARTBOARD.cx + Math.cos(ang) * r, ty: DARTBOARD.cy + Math.sin(ang) * r, start: t, dur: 520, color: S.paletteFor(a.palette).shirt, r });
    }
    for (const f of g.flying.slice()) {
      if (t < f.start + f.dur) continue;
      g.flying.splice(g.flying.indexOf(f), 1);
      g.stuck.push({ x: f.tx, y: f.ty, color: f.color });
      const bull = f.r < 1.3;
      if (bull) g.spark = { x: f.tx, y: f.ty, at: t };
      gameSound(bull ? 'bull' : 'dart');
    }
    if (g.stuck.length >= 6 && !g.flying.length && !g.clearAt) g.clearAt = t + 2500;
    if (g.clearAt && t >= g.clearAt) {
      g.stuck = [];
      g.clearAt = 0;
    }
  }

  function drawDartBoard(t) {
    dartsStep(t);
    sprite(S.dartBoard(), DARTBOARD.x, DARTBOARD.y);
    for (const d of dartGame.stuck) {
      wctx.fillStyle = d.color;
      wctx.fillRect(Math.round(d.x) - 1, Math.round(d.y) - 1, 2, 2);
      wctx.fillStyle = '#f5f1e6';
      wctx.fillRect(Math.round(d.x), Math.round(d.y), 1, 1);
    }
    const sp = dartGame.spark;
    if (sp && t - sp.at < 500) {
      wctx.fillStyle = '#ffd66b';
      for (const [dx, dy] of [[-3, 0], [3, 0], [0, -3], [0, 3]]) wctx.fillRect(Math.round(sp.x + dx * (1 + (t - sp.at) / 400)), Math.round(sp.y + dy * (1 + (t - sp.at) / 400)), 1, 1);
    }
    userDartsStep(t);
    if (lg.darts) {
      for (const d of lg.darts.stuck) {
        wctx.fillStyle = '#ffd66b';
        wctx.fillRect(Math.round(d.x) - 1, Math.round(d.y) - 1, 2, 2);
        wctx.fillStyle = '#ffffff';
        wctx.fillRect(Math.round(d.x), Math.round(d.y), 1, 1);
      }
    }
    renderGameHud(t);
  }

  /** Darts in the air go on the overlay pass, above the coffee bar and anyone standing near it. */
  function drawDartFlights(t) {
    drawUserDartsOverlay(t);
    for (const f of dartGame.flying) {
      const s = Math.min(1, (t - f.start) / f.dur);
      const e = 1 - (1 - s) * (1 - s);
      const x = Math.round(f.x0 + (f.tx - f.x0) * e);
      const y = Math.round(f.y0 + (f.ty - f.y0) * e - Math.sin(Math.PI * s) * 8);
      wctx.fillStyle = f.color;
      wctx.fillRect(x - 1, y, 2, s < 0.8 ? 3 : 2);
      wctx.fillStyle = '#e9edf2';
      wctx.fillRect(x, y - 1, 1, 1);
    }
  }

  // Ping-pong: the ball goes back and forth with a bounce on each half; now and then a rally ends and one side serves again.
  const PP_X = { l: 4, r: 43 };
  const pong = { from: 0, start: 0, dur: 640, y0: 0, y1: 0, rally: 0, limit: 6, pauseUntil: 0 };

  function pongStep(t) {
    const left = sideActor('pingpong', 0);
    const right = sideActor('pingpong', 1);
    if (!left && !right) {
      pong.start = 0;
      return;
    }
    const top = PINGPONG.y + S.PINGPONG_TOP.y;
    if (!pong.start) {
      Object.assign(pong, { start: t, from: 0, y0: top + 10, y1: top + rand(5, 16), dur: 640, pauseUntil: 0, rally: 0 });
    }
    if (pong.pauseUntil) {
      if (t < pong.pauseUntil) return;
      Object.assign(pong, { pauseUntil: 0, start: t, y0: top + rand(5, 16), y1: top + rand(5, 16), dur: 640 });
      return;
    }
    if (t < pong.start + pong.dur) return;
    const hitter = pong.from === 0 ? right : left;
    if (hitter) hitter.waveUntil = t + 260; // the receiving player swings
    gameSound('tock');
    pong.rally++;
    if (pong.rally >= pong.limit) {
      Object.assign(pong, { rally: 0, limit: Math.round(rand(4, 12)), pauseUntil: t + 1500, from: Math.random() < 0.5 ? 0 : 1, y0: pong.y1 });
      return;
    }
    Object.assign(pong, { from: 1 - pong.from, start: t, y0: pong.y1, y1: top + rand(5, 16), dur: rand(520, 720) });
  }

  function drawPingPong(t) {
    if (lg.pong) {
      drawPongGame(t);
      return;
    }
    pongStep(t);
    sprite(S.pingPongTable(), PINGPONG.x, PINGPONG.y);
    const left = sideActor('pingpong', 0);
    const right = sideActor('pingpong', 1);
    const top = PINGPONG.y + S.PINGPONG_TOP.y;
    if (!left && !right) {
      wctx.fillStyle = '#fff7e0'; // a ball waiting on the table
      wctx.fillRect(PINGPONG.x + 10, top + 12, 2, 2);
      return;
    }
    const endY = (side) => (pong.from === side ? pong.y0 : pong.y1);
    for (const [who, side] of [[left, 0], [right, 1]]) {
      if (!who) continue;
      wctx.fillStyle = '#d93a3a'; // paddle at the end of the table
      wctx.fillRect(PINGPONG.x + (side ? 46 : 0), Math.round(endY(side)) - 2, 2, 4);
      wctx.fillStyle = '#7a4a1e';
      wctx.fillRect(PINGPONG.x + (side ? 48 : -1), Math.round(endY(side)), 1, 2);
    }
    if (pong.pauseUntil || !pong.start) return;
    const s = Math.min(1, (t - pong.start) / pong.dur);
    const xa = pong.from === 0 ? PP_X.l : PP_X.r;
    const xb = pong.from === 0 ? PP_X.r : PP_X.l;
    const x = Math.round(PINGPONG.x + xa + (xb - xa) * s);
    const gy = pong.y0 + (pong.y1 - pong.y0) * s;
    const z = s < 0.7 ? 9 * Math.sin((Math.PI * s) / 0.7) : 3 * Math.sin((Math.PI * (s - 0.7)) / 0.3);
    wctx.fillStyle = 'rgba(0,0,0,0.25)';
    wctx.fillRect(x, Math.round(gy), 2, 1);
    wctx.fillStyle = '#fff7e0';
    wctx.fillRect(x, Math.round(gy - z - 1), 2, 2);
  }

  // Chess: two players take turns; pieces slide about the board, now and then one is taken, and a game ends after a king falls.
  const chess = { cells: [], turn: 1, moves: 0, nextAt: 0, last: null, resetAt: 0 };

  function chessReset() {
    const back = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
    chess.cells = new Array(64).fill(null);
    for (let c = 0; c < 8; c++) {
      chess.cells[c] = { w: 0, k: back[c] };
      chess.cells[8 + c] = { w: 0, k: 'p' };
      chess.cells[48 + c] = { w: 1, k: 'p' };
      chess.cells[56 + c] = { w: 1, k: back[c] };
    }
    Object.assign(chess, { turn: 1, moves: 0, last: null, resetAt: 0 });
  }
  chessReset();

  function chessMoves(side) {
    const moves = [];
    chess.cells.forEach((p, i) => {
      if (!p || p.w !== side) return;
      const r = Math.floor(i / 8), c = i % 8;
      const fwd = side ? -1 : 1;
      const dirs = p.k === 'p' ? [[fwd, 0], [fwd, -1], [fwd, 1]] : p.k === 'r' ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : p.k === 'b' ? [[1, 1], [1, -1], [-1, 1], [-1, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
      const reach = p.k === 'p' || p.k === 'k' ? 1 : 3;
      for (const [dr, dc] of dirs) {
        for (let k = 1; k <= reach; k++) {
          const nr = r + dr * k, nc = c + dc * k;
          if (nr < 0 || nr > 7 || nc < 0 || nc > 7) break;
          const tgt = chess.cells[nr * 8 + nc];
          if (p.k === 'p' ? (dc === 0 ? tgt : !tgt || tgt.w === side) : tgt && tgt.w === side) break;
          moves.push({ from: i, to: nr * 8 + nc, cap: !!tgt });
          if (tgt) break;
        }
      }
    });
    return moves;
  }

  function chessStep(t) {
    const white = sideActor('chess', 0);
    const black = sideActor('chess', 1);
    if (chess.resetAt && t >= chess.resetAt) chessReset();
    if (!white || !black || chess.resetAt || t < chess.nextAt) return;
    chess.nextAt = t + rand(2200, 4800);
    const moves = chessMoves(chess.turn);
    if (!moves.length) {
      chess.resetAt = t + 2000;
      return;
    }
    const caps = moves.filter((m) => m.cap);
    const pool = caps.length && Math.random() < 0.35 ? caps : moves;
    const m = pool[Math.floor(Math.random() * pool.length)];
    const taken = chess.cells[m.to];
    chess.cells[m.to] = chess.cells[m.from];
    chess.cells[m.from] = null;
    chess.last = { from: m.from, to: m.to, at: t };
    chess.moves++;
    (chess.turn ? white : black).waveUntil = t + 350; // reaches out to move
    gameSound('move');
    chess.turn = 1 - chess.turn;
    if ((taken && taken.k === 'k') || chess.moves >= 36) chess.resetAt = t + 2500;
  }

  function drawChess(t) {
    chessStep(t);
    sprite(S.chessTable(), CHESS.x, CHESS.y);
    const B = S.CHESS_BOARD;
    const last = chess.last && t - chess.last.at < 900 ? chess.last : null;
    if (last) {
      wctx.fillStyle = 'rgba(255,214,107,0.7)';
      for (const i of [last.from, last.to]) wctx.fillRect(CHESS.x + B.x + (i % 8) * B.cell, CHESS.y + B.y + Math.floor(i / 8) * B.cell, B.cell, B.cell);
    }
    chess.cells.forEach((p, i) => {
      if (!p) return;
      const x = CHESS.x + B.x + (i % 8) * B.cell, y = CHESS.y + B.y + Math.floor(i / 8) * B.cell;
      wctx.fillStyle = p.w ? '#f7f3e8' : '#23222b';
      wctx.fillRect(x, y, 2, 2);
      if (p.k !== 'p') {
        wctx.fillStyle = p.k === 'k' || p.k === 'q' ? '#ffd66b' : p.w ? '#b8b2a0' : '#6b6b80';
        wctx.fillRect(x, y, 1, 1);
      }
    });
  }

  /** Steam and a blinking light while someone is making coffee. */
  function drawCoffeeSteam(machine, x, y, t) {
    const brewing = playersAt('coffee').some((a) => LOUNGE[a.lounge].machine === machine && t - a.actStart < 5000);
    wctx.fillStyle = brewing && Math.floor(t / 250) % 2 ? '#7dff9a' : '#2f6b44';
    wctx.fillRect(x + 6, y + 5, 2, 1);
    if (!brewing) return;
    wctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (let i = 0; i < 3; i++) {
      const k = ((t / 400 + i / 3) % 1);
      wctx.fillRect(Math.round(x + 7 + Math.sin(k * 6 + i) * 1.5), Math.round(y - 2 - k * 8), 1, 1);
    }
  }

  function drawCarry(actor, t) {
    const c = actor.carry;
    if (!c || t > c.until || actor.mode === 'desk') return;
    const pose = poseFor(actor, t);
    if (pose.dir === 'up') return;
    const hx = pose.dir === 'left' ? actor.x - 7 : actor.x + 4;
    const hy = actor.y - 10;
    if (c.kind === 'folder') {
      wctx.fillStyle = '#d9a94e';
      wctx.fillRect(Math.round(hx) - 1, Math.round(hy) - 1, 5, 4);
      wctx.fillStyle = '#f2d184';
      wctx.fillRect(Math.round(hx), Math.round(hy), 4, 3);
      wctx.fillStyle = '#d9a94e';
      wctx.fillRect(Math.round(hx) - 1, Math.round(hy) - 2, 2, 1); // tab
    } else if (c.kind === 'manual') {
      wctx.fillStyle = '#e0a92a';
      wctx.fillRect(Math.round(hx), Math.round(hy) - 1, 4, 5);
      wctx.fillStyle = '#fff6d6';
      wctx.fillRect(Math.round(hx) + 1, Math.round(hy) + 1, 2, 1);
      if (Math.floor(t / 200) % 3 === 0) {
        wctx.fillStyle = '#fff6d6';
        wctx.fillRect(Math.round(hx) + 5, Math.round(hy) - 3, 1, 1); // sparkle
      }
    } else if (c.kind === 'pages') {
      wctx.fillStyle = '#d8d4c8';
      wctx.fillRect(Math.round(hx), Math.round(hy) - 1, 5, 5);
      wctx.fillStyle = '#fbfaf5';
      wctx.fillRect(Math.round(hx) - 1, Math.round(hy) - 2, 5, 5);
      wctx.fillStyle = '#a9b4c9';
      wctx.fillRect(Math.round(hx), Math.round(hy) - 1, 3, 1);
      wctx.fillRect(Math.round(hx), Math.round(hy) + 1, 2, 1);
    } else if (c.kind === 'box' || c.kind === 'parcel') {
      // Carried in front with both hands (beside, when walking sideways).
      const bx = Math.round(pose.dir === 'down' ? actor.x - 4 : hx - 1);
      const by = Math.round(actor.y - 13);
      wctx.fillStyle = c.kind === 'box' ? '#8f6a3e' : '#c98f4a';
      wctx.fillRect(bx, by, 8, 6);
      wctx.fillStyle = c.kind === 'box' ? '#b08850' : '#e0ad6a';
      wctx.fillRect(bx, by, 8, 2);
      wctx.fillStyle = c.kind === 'box' ? '#f5f1e6' : '#a8742f';
      if (c.kind === 'box') wctx.fillRect(bx + 2, by + 3, 4, 2); // label
      else wctx.fillRect(bx + 3, by, 2, 6); // tape
    } else if (c.kind === 'mug') {
      wctx.fillStyle = '#f5f1e6';
      wctx.fillRect(Math.round(hx), Math.round(hy), 3, 3);
      wctx.fillStyle = '#6b4a32';
      wctx.fillRect(Math.round(hx), Math.round(hy), 3, 1);
    } else {
      wctx.fillStyle = '#ee6fa0';
      wctx.fillRect(Math.round(hx), Math.round(hy - 1), 2, 4);
      wctx.fillStyle = '#f2c14e';
      wctx.fillRect(Math.round(hx), Math.round(hy), 2, 1);
    }
  }

  /** The cabinet's top drawer slides out while someone looks up rules; folder tabs show inside. */
  function drawCabinet(t) {
    const r = RESOURCES.rule;
    sprite(S.fileCabinet(), r.x, r.y);
    const u = r.user && actors.get(r.user);
    if (!u || !u.errand || u.errand.res !== 'rule' || u.errand.phase !== 'use') return;
    const x = r.x + 1;
    const y = r.y + 3;
    const out = Math.min(5, Math.floor((t - u.errand.start) / 60));
    wctx.fillStyle = '#3d4250';
    wctx.fillRect(x, y, 12, 7 + out);
    if (u.errand.kind === 'archive') {
      // The box of old context goes in.
      wctx.fillStyle = '#8f6a3e';
      wctx.fillRect(x + 2, y + 1, 8, 3 + out);
      wctx.fillStyle = '#f5f1e6';
      wctx.fillRect(x + 4, y + 2, 4, 1);
    } else {
      const tabs = ['#f2d184', '#e5584f', '#5b6cd9', '#f2d184', '#36b979'];
      for (let i = 0; i < 5; i++) {
        wctx.fillStyle = tabs[(i + Math.floor(t / 300)) % tabs.length];
        wctx.fillRect(x + 1 + i * 2, y + 1 + (i % 2), 2, 3 + out);
      }
    }
    wctx.fillStyle = '#9aa3b6';
    wctx.fillRect(x - 1, y + out + 4, 14, 6); // pulled-out drawer front
    wctx.fillStyle = '#d8dde6';
    wctx.fillRect(x + 4, y + out + 7, 4, 1);
  }

  /** A manual is missing from the shelf and sparkles float up while someone picks a skill. */
  function drawSkillShelf(t) {
    const r = RESOURCES.skill;
    sprite(S.skillShelf(), r.x, r.y);
    const u = r.user && actors.get(r.user);
    const busy = u && u.errand && u.errand.res === 'skill' && u.errand.phase === 'use';
    if (busy) {
      wctx.fillStyle = '#4d3a2b';
      wctx.fillRect(r.x + 6, r.y + 13, 3, 7); // gap where the manual was
      for (let i = 0; i < 3; i++) {
        const k = (t / 700 + i / 3) % 1;
        wctx.fillStyle = `rgba(255,214,102,${1 - k})`;
        wctx.fillRect(Math.round(r.x + 4 + i * 4 + Math.sin(k * 6 + i) * 1.5), Math.round(r.y + 10 - k * 14), 1, 1);
      }
    }
    // The star on top twinkles now and then.
    if (Math.floor(t / 1800) % 4 === 0 || busy) {
      wctx.fillStyle = '#fff6d6';
      wctx.fillRect(r.x + 8, r.y + 2, 1, 1);
    }
  }

  /** The actor using a piece of equipment right now, if any. */
  function usingNow(key) {
    const r = RESOURCES[key];
    const u = r.user && actors.get(r.user);
    return u && !u.leaving && u.errand && u.errand.res === key && u.errand.phase === 'use' ? u : null;
  }

  /** Pages feed out while someone prints; the light blinks amber. */
  function drawPrinter(t) {
    const r = RESOURCES.printer;
    sprite(S.printer(), r.x, r.y);
    const u = usingNow('printer');
    wctx.fillStyle = u && Math.floor(t / 200) % 2 ? '#ffc440' : '#5df08a';
    wctx.fillRect(r.x + 12, r.y + 3, 1, 1);
    if (!u) return;
    const k = ((t - u.errand.start) % 650) / 650;
    wctx.fillStyle = '#fbfaf5';
    wctx.fillRect(r.x + 3, r.y + 6, 10, Math.max(1, Math.round(k * 5)));
    if (k > 0.5) {
      wctx.fillStyle = '#a9b4c9';
      wctx.fillRect(r.x + 5, r.y + 8, 5, 1);
    }
  }

  const LAND = ['....##......#...', '..####....###...', '.#####...#####..', '..###....####...', '...##.....##..#.', '....#.....#..##.', '...##.........#.', '...#..........#.', '................'];

  /** The web globe turns slowly; fast, with signal waves, while someone browses. */
  function drawGlobe(t) {
    const r = RESOURCES.web;
    sprite(S.globeStand(), r.x, r.y);
    const u = usingNow('web');
    const spin = u ? t / 90 : t / 4000;
    const cx = r.x + 7;
    const cy = r.y + 4;
    for (let dy = -4; dy <= 4; dy++) {
      const hw = Math.floor(Math.sqrt(20.25 - dy * dy));
      for (let dx = -hw; dx <= hw; dx++) {
        const lon = Math.asin(Math.max(-1, Math.min(1, dx / 4.6)));
        const col = (((Math.floor((lon / Math.PI) * 8 + spin)) % 16) + 16) % 16;
        const land = LAND[dy + 4][col] === '#';
        const edge = dx >= hw - 1 || dy >= 3;
        wctx.fillStyle = land ? (edge ? '#2a8a5c' : '#36b979') : edge ? '#2d6fc0' : '#3b8eea';
        wctx.fillRect(cx + dx, cy + dy, 1, 1);
      }
    }
    wctx.fillStyle = '#a9d6ff';
    wctx.fillRect(cx - 2, cy - 2, 1, 1);
    wctx.fillStyle = '#b0782b'; // brass meridian
    for (const [x, y] of [[5, -2], [5, -1], [5, 0], [5, 1], [5, 2], [4, -3], [4, 3], [3, -4], [3, 4], [2, -5], [1, -5], [0, -5]]) wctx.fillRect(cx + x, cy + y, 1, 1);
    if (u) {
      for (let i = 0; i < 2; i++) {
        const k = (t / 700 + i / 2) % 1;
        const w = 3 + Math.round(k * 6);
        wctx.fillStyle = `rgba(160,220,255,${0.9 * (1 - k)})`;
        wctx.fillRect(Math.round(cx - w / 2), Math.round(cy - 7 - k * 6), w, 1);
      }
    }
  }

  /** "Ship it" outbox: committed parcels pile up in it until a push sends them off. */
  function drawOutbox() {
    const r = RESOURCES.outbox;
    wctx.fillStyle = '#4a2f17';
    wctx.fillRect(r.x + 1, r.y, 14, 3);
    const n = Math.min(4, outbox.parcels.length);
    for (let i = 0; i < n; i++) {
      const px = r.x + 1 + (i % 2) * 7;
      const py = r.y - 1 - Math.floor(i / 2) * 4;
      wctx.fillStyle = '#c98f4a';
      wctx.fillRect(px, py, 7, 5);
      wctx.fillStyle = '#e0ad6a';
      wctx.fillRect(px, py, 7, 1);
      wctx.fillStyle = '#a8742f';
      wctx.fillRect(px + 3, py, 1, 5);
    }
    sprite(S.outbox(), r.x, r.y + 2);
  }

  const BOARD_INK = ['#4f86f7', '#e5584f', '#36b979', '#a56ee8'];
  const hashOf = (s) => {
    let h = 7;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return h >>> 0;
  };

  /** What gets drawn on the whiteboard during a long think: a heading, bullets and a little box diagram. */
  function boardStrokes(seed) {
    let s = seed || 1;
    const rnd = () => (s = (s * 1103515245 + 12345) >>> 0) / 4294967296;
    const ink = (i) => BOARD_INK[(i + seed) % BOARD_INK.length];
    const out = [{ x: 3, y: 2, w: 9 + Math.floor(rnd() * 9), h: 1, c: ink(0) }];
    for (let i = 0; i < 3; i++) {
      out.push({ x: 3, y: 6 + i * 3, w: 1, h: 1, c: '#2b2f3a' });
      out.push({ x: 5, y: 6 + i * 3, w: 5 + Math.floor(rnd() * 11), h: 1, c: ink(i + 1) });
    }
    const box = (x, c) => [{ x, y: 3, w: 6, h: 1, c }, { x, y: 8, w: 6, h: 1, c }, { x, y: 3, w: 1, h: 6, c }, { x: x + 5, y: 3, w: 1, h: 6, c }];
    out.push(...box(24, ink(2)));
    out.push({ x: 31, y: 5, w: 3, h: 1, c: '#2b2f3a' }, { x: 33, y: 4, w: 1, h: 3, c: '#2b2f3a' });
    out.push(...box(35, ink(3)));
    out.push({ x: 24, y: 12, w: 8 + Math.floor(rnd() * 9), h: 1, c: ink(1) }, { x: 24, y: 15, w: 6 + Math.floor(rnd() * 8), h: 1, c: ink(0) });
    return out;
  }

  /** While an agent thinks at the board, a fresh sheet fills up stroke by stroke; the notes stay a while after. */
  function drawBoardNotes(t) {
    const b = RESOURCES.board;
    const u = usingNow('board');
    if (u) b.notes = { seed: hashOf(u.id), n: Math.floor((t - u.errand.start) / 450), at: t, live: true };
    else if (b.notes) b.notes.live = false;
    const notes = b.notes;
    if (!notes || t - notes.at > 45_000) return;
    const x0 = 66;
    const y0 = 6;
    wctx.fillStyle = '#fbfcfd';
    wctx.fillRect(x0, y0, 42, 18);
    const strokes = boardStrokes(notes.seed);
    for (const s of strokes.slice(0, notes.n)) {
      wctx.fillStyle = s.c;
      wctx.fillRect(x0 + s.x, y0 + s.y, s.w, s.h);
    }
    if (notes.live && notes.n > strokes.length && Math.floor(t / 350) % 2) {
      wctx.fillStyle = '#ffd166'; // idea!
      wctx.fillRect(x0 + 36, y0 + 11, 3, 3);
      wctx.fillRect(x0 + 37, y0 + 10, 1, 1);
      wctx.fillStyle = '#9aa3b4';
      wctx.fillRect(x0 + 37, y0 + 14, 1, 1);
    }
  }

  const ROCKET_MS = 2400;

  /** A push launches a rocket from the outbox, out through the right-hand window. */
  function launchRockets(t) {
    if (!pushes.length || rockets.length) return;
    const carrying = [...actors.values()].some((a) => !a.leaving && a.errand && a.errand.kind === 'ship' && a.errand.phase === 'go');
    if (carrying && t - pushes[0].at < 20_000) return; // wait for the parcel to land in the box
    const p = pushes.shift();
    if (features.effects) rockets.push({ start: t, trail: [] }); // without effects the parcels still ship
    outbox.lastPush = { who: p.who, at: Date.now(), n: outbox.parcels.length };
    outbox.shipped += outbox.parcels.length;
    outbox.parcels = [];
  }

  function drawRockets(t) {
    const o = RESOURCES.outbox;
    const p0 = { x: o.x + 8, y: o.y - 2 };
    const c = { x: o.x + 10, y: 20 };
    const p1 = { x: 322 + OX * T, y: 15 };
    const at = (u) => ({
      x: (1 - u) * (1 - u) * p0.x + 2 * (1 - u) * u * c.x + u * u * p1.x,
      y: (1 - u) * (1 - u) * p0.y + 2 * (1 - u) * u * c.y + u * u * p1.y,
    });
    for (let i = rockets.length - 1; i >= 0; i--) {
      const rk = rockets[i];
      const k = (t - rk.start) / ROCKET_MS;
      if (k >= 1.3) {
        rockets.splice(i, 1);
        continue;
      }
      const e = Math.min(1, k) ** 1.7;
      if (k < 1) rk.trail.push({ ...at(e), t });
      rk.trail = rk.trail.filter((s) => t - s.t < 900);
      for (const s of rk.trail) {
        const age = (t - s.t) / 900;
        const sz = 1 + Math.round(age * 2);
        wctx.fillStyle = `rgba(225,225,235,${0.75 * (1 - age)})`;
        wctx.fillRect(Math.round(s.x - sz / 2), Math.round(s.y - sz / 2), sz, sz);
      }
      if (k >= 1) {
        const b = (k - 1) / 0.3; // a little star burst where it left
        wctx.fillStyle = `rgba(255,214,102,${1 - b})`;
        const d = Math.round(2 + b * 5);
        for (const [dx, dy] of [[0, -d], [0, d], [-d, 0], [d, 0]]) wctx.fillRect(p1.x + dx, p1.y + dy, 1, 1);
        wctx.fillRect(p1.x, p1.y, 1, 1);
        continue;
      }
      const a = at(e);
      const b = at(Math.min(1, e + 0.02));
      const ang = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
      const scale = e > 0.75 ? Math.max(0.35, 1 - (e - 0.75) * 2.6) : 1; // smaller as it heads out
      wctx.save();
      wctx.translate(Math.round(a.x), Math.round(a.y));
      wctx.rotate(ang);
      wctx.scale(scale, scale);
      const R = (x, y, w, h, col) => {
        wctx.fillStyle = col;
        wctx.fillRect(x, y, w, h);
      };
      R(-1, -6, 2, 1, '#e5584f');
      R(-2, -5, 4, 2, '#e5584f');
      R(-2, -3, 4, 6, '#f5f1e6');
      R(-1, -2, 2, 2, '#4f86f7');
      R(-3, 1, 1, 3, '#e5584f');
      R(2, 1, 1, 3, '#e5584f');
      R(-1, 3, 2, 2 + (Math.floor(t / 60) % 2), '#ffc440');
      R(0, 3, 1, 1, '#ffffff');
      wctx.restore();
    }
  }

  /** Paper planes: a lead calling an agent, or an agent reporting back (yellow paper). */
  function drawPlanes(t) {
    for (let i = planes.length - 1; i >= 0; i--) {
      const p = planes[i];
      const tx = p.to.x;
      const ty = p.to.y - (p.to instanceof Actor ? 18 : 10);
      const dist = Math.hypot(tx - p.from.x, ty - p.from.y);
      const k = (t - p.start) / (900 + dist * 5);
      if (k >= 1 || dist < 6) {
        planes.splice(i, 1);
        continue;
      }
      const lift = Math.min(30, 8 + dist * 0.2);
      const pos = (kk) => ({ x: p.from.x + (tx - p.from.x) * kk, y: p.from.y + (ty - p.from.y) * kk - Math.sin(kk * Math.PI) * lift });
      for (let j = 1; j <= 4; j++) {
        const kk = k - j * 0.035;
        if (kk <= 0) break;
        const q = pos(kk);
        wctx.fillStyle = `rgba(255,255,255,${0.5 - j * 0.1})`;
        wctx.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
      }
      const q = pos(k);
      const x = Math.round(q.x);
      const y = Math.round(q.y);
      const d = tx >= p.from.x ? 1 : -1;
      const F = (dx, dy, w, col) => {
        wctx.fillStyle = col;
        wctx.fillRect(d > 0 ? x + dx : x - dx - w + 1, y + dy, w, 1);
      };
      F(-3, -1, 2, p.report ? '#fff3c4' : '#ffffff');
      F(-3, 0, 6, p.report ? '#fff3c4' : '#ffffff');
      F(-2, 1, 2, p.report ? '#d9c98a' : '#b9c2d3');
      F(-3, 2, 5, 'rgba(0,0,0,0.18)');
    }
  }

  // ---- real time of day: window skies, the wall clock, lights at night

  const SKY_KEYS = [
    [0, '#0b1430', '#18224a'],
    [4.5, '#0b1430', '#18224a'],
    [6, '#f08a6a', '#ffd39a'],
    [7.5, '#7cc3f0', '#9ad3f5'],
    [17, '#7cc3f0', '#9ad3f5'],
    [18.5, '#f2a35b', '#f7c97a'],
    [19.7, '#5b4a8f', '#d9748a'],
    [21, '#0b1430', '#18224a'],
    [24, '#0b1430', '#18224a'],
  ];
  const PANES = [{ x: 20, y: 7 }, { x: 306 + OX * T, y: 7 }];

  function hourNow() {
    if (hourOverride != null) return hourOverride;
    if (!features.dayNight) return 13; // always early afternoon
    const d = new Date();
    return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
  }

  /** 0 by day, 1 at night, in between at dawn and dusk. */
  function nightLevel(h) {
    if (h < 5 || h >= 21) return 1;
    if (h < 7) return 1 - (h - 5) / 2;
    if (h < 17.5) return 0;
    return (h - 17.5) / 3.5;
  }

  function skyColors(h) {
    let i = 0;
    while (i < SKY_KEYS.length - 2 && h >= SKY_KEYS[i + 1][0]) i++;
    const [h0, a0, b0] = SKY_KEYS[i];
    const [h1, a1, b1] = SKY_KEYS[i + 1];
    const k = h1 > h0 ? Math.min(1, Math.max(0, (h - h0) / (h1 - h0))) : 0;
    return [S.mix(a0, a1, k), S.mix(b0, b1, k)];
  }

  const skies = PANES.map(() => {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 18;
    return c;
  });
  let skyKey = '';

  /** Repaint the two window panes when the sky changes (every few minutes). */
  function paintSkies(h) {
    const key = String(Math.round(h * 20)) + season;
    if (key === skyKey) return;
    skyKey = key;
    const [top, low] = skyColors(h);
    const night = nightLevel(h);
    skies.forEach((c, idx) => {
      const g = c.getContext('2d');
      const R = (x, y, w, ht, col) => {
        g.fillStyle = col;
        g.fillRect(x, y, w, ht);
      };
      R(0, 0, 32, 18, top);
      R(0, 6, 32, 4, S.mix(top, low, 0.5));
      R(0, 10, 32, 8, low);
      if (night > 0.55) {
        const stars = idx ? [[3, 2], [11, 5], [21, 1], [27, 6], [6, 12], [24, 13], [29, 11]] : [[2, 5], [9, 1], [13, 12], [19, 4], [28, 2], [4, 14], [22, 15]];
        for (const [x, y] of stars) R(x, y, 1, 1, S.mix(top, '#fff6d6', night));
        if (idx === 0) {
          R(23, 2, 4, 5, '#f5f1e6'); // crescent moon
          R(24, 1, 2, 1, '#f5f1e6');
          R(24, 7, 2, 1, '#f5f1e6');
          R(25, 2, 3, 4, top);
        }
      } else if (night < 0.05) {
        R(4, 3, 8, 3, '#ffffff'); // clouds
        R(7, 2, 4, 1, '#ffffff');
        R(20, 7, 7, 2, '#eaf6ff');
      } else {
        // Dawn: the sun rises in the left window; dusk: it sets in the right one.
        const dawn = h < 12;
        if ((dawn && idx === 0) || (!dawn && idx === 1)) {
          const sy = Math.round(dawn ? 14 - (1 - night) * 8 : 6 + night * 8);
          R(12, sy, 6, 4, '#ffd36b');
          R(13, sy - 1, 4, 6, '#ffd36b');
          R(12, sy + 1, 6, 2, '#ffe9a8');
        }
        R(3, 4, 7, 2, S.mix(low, '#ffffff', 0.5));
      }
      if (season !== 'none') {
        const dim = (col) => S.mix(col, '#141a36', night * 0.55);
        if (season === 'christmas' || season === 'winter') {
          R(0, 15, 32, 3, dim('#f5f9ff'));
          R(0, 14, 9, 1, dim('#f5f9ff'));
          R(20, 14, 12, 1, dim('#f5f9ff'));
          if (season === 'christmas') {
            const x = idx ? 22 : 8; // a snowman
            R(x, 11, 4, 4, dim('#ffffff'));
            R(x + 1, 9, 2, 2, dim('#ffffff'));
            R(x + 1, 8, 2, 1, dim('#2b2238'));
            R(x + 3, 10, 2, 1, dim('#e8861f'));
          }
        } else if (season === 'spring') {
          R(0, 14, 32, 4, dim('#4fae5e'));
          R(0, 13, 12, 1, dim('#4fae5e'));
          for (const [x, y, c] of [[3, 15, '#ff8fb8'], [9, 16, '#ffffff'], [14, 15, '#ffd45c'], [22, 16, '#ff8fb8'], [27, 15, '#c9a0ff']]) R(x, y, 1, 1, dim(c));
        } else if (season === 'summer') {
          R(0, 14, 32, 4, dim('#5fb96a'));
          R(0, 13, 8, 1, dim('#5fb96a'));
          if (night < 0.05) {
            R(idx ? 3 : 22, 2, 5, 5, '#ffe066'); // a high sun
            R((idx ? 3 : 22) + 1, 1, 3, 7, '#ffe066');
            R((idx ? 3 : 22) + 1, 3, 3, 3, '#fff3b0');
          }
        } else if (season === 'autumn') {
          R(0, 15, 32, 3, dim('#a8702f'));
          for (const [x, h, c] of [[4, 6, '#e8861f'], [12, 8, '#c0392b'], [23, 7, '#f2c14e']]) {
            R(x + 1, 15 - h + 5, 1, h - 3, dim('#5a3a22'));
            R(x - 2, 15 - h, 6, 5, dim(c));
            R(x - 1, 15 - h - 1, 4, 1, dim(c));
          }
        } else if (season === 'halloween') {
          R(0, 15, 32, 3, dim('#1f1a2e'));
          for (const x of idx ? [4, 26] : [10, 24]) { // bare trees
            R(x, 6, 1, 9, '#15121f');
            R(x - 2, 8, 2, 1, '#15121f');
            R(x + 1, 9, 3, 1, '#15121f');
            R(x - 1, 6, 1, 2, '#15121f');
          }
          if (idx === 1) {
            R(12, 3, 7, 7, night > 0.3 ? '#ffb347' : '#ffd9a0'); // a big pumpkin-coloured moon
            R(13, 2, 5, 9, night > 0.3 ? '#ffb347' : '#ffd9a0');
          }
        }
      }
      R(15, 0, 2, 18, '#e9edf2'); // window bars
      R(0, 8, 32, 1, '#e9edf2');
    });
  }

  /** Clock hands at the real local time, around the face's centre pixel (202, 13). */
  function drawClock(h) {
    const hand = (a, len, col) => {
      wctx.fillStyle = col;
      for (let i = 0; i <= len; i += 0.5) wctx.fillRect(Math.floor(202.5 + OX * T + Math.sin(a) * i), Math.floor(13.5 - Math.cos(a) * i), 1, 1);
    };
    hand((h % 1) * Math.PI * 2, 4.2, '#4a5063');
    hand(((h % 12) / 12) * Math.PI * 2, 2.8, '#2b2f3a');
    wctx.fillStyle = '#e5584f';
    wctx.fillRect(202 + OX * T, 13, 1, 1);
  }

  /** Light sources after dark: lamps at occupied seats, the lounge's screens, machines and kitchen. */
  function nightLights() {
    const warm = [255, 196, 120];
    const out = [];
    for (const a of actors.values()) {
      if (!a.leaving && a.mode === 'desk') out.push({ x: a.x, y: a.y - 10, r: 26, c: warm });
    }
    out.push({ x: TV_POS.x + 24, y: TV_POS.y + 16, r: 36, c: [120, 170, 255] });
    for (const cab of ARCADES) out.push({ x: cab.x + 7, y: cab.y + 12, r: 18, c: [255, 120, 200] });
    out.push({ x: VENDING.x + 14, y: VENDING.y + 20, r: 24, c: [160, 230, 255] });
    out.push({ x: DARTBOARD.cx, y: DARTBOARD.cy + 14, r: 26, c: warm });
    out.push({ x: CHESS.x + 15, y: CHESS.y + 4, r: 26, c: warm });
    out.push({ x: PINGPONG.x + 24, y: PINGPONG.y + 4, r: 30, c: warm });
    if (season === 'christmas' || season === 'halloween') {
      const c = season === 'christmas' ? [255, 210, 150] : [255, 150, 60];
      for (const p of PLANTS) out.push({ x: p.tile[0] * T + 8, y: p.tile[1] * T + 4, r: 20, c });
    }
    out.push({ x: COFFEE_BAR.x + 24, y: COFFEE_BAR.y + 18, r: 24, c: warm });
    out.push({ x: TABLE.x + 24, y: TABLE.y + 6, r: 40, c: warm });
    out.push({ x: KITCHEN.x + 32, y: KITCHEN.y + 12, r: 30, c: warm });
    for (const key of ['printer', 'web']) {
      const r = RESOURCES[key];
      if (usingNow(key)) out.push({ x: r.x + r.w / 2, y: r.y + 6, r: 20, c: key === 'web' ? [120, 200, 255] : warm });
    }
    return out;
  }

  const nightCanvas = document.createElement('canvas');
  nightCanvas.width = WORLD_W;
  nightCanvas.height = WORLD_H;
  const nctx = nightCanvas.getContext('2d');

  function drawNight(level) {
    if (level <= 0.02) return;
    const lights = nightLights();
    nctx.globalCompositeOperation = 'source-over';
    nctx.clearRect(0, 0, WORLD_W, WORLD_H);
    nctx.fillStyle = `rgba(10,14,44,${0.5 * level})`;
    nctx.fillRect(0, 0, WORLD_W, WORLD_H);
    nctx.globalCompositeOperation = 'destination-out';
    for (const L of lights) {
      const g = nctx.createRadialGradient(L.x, L.y, 0, L.x, L.y, L.r);
      g.addColorStop(0, 'rgba(0,0,0,0.95)');
      g.addColorStop(0.55, 'rgba(0,0,0,0.55)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      nctx.fillStyle = g;
      nctx.fillRect(L.x - L.r, L.y - L.r, L.r * 2, L.r * 2);
    }
    wctx.drawImage(nightCanvas, 0, 0);
    wctx.save();
    wctx.globalCompositeOperation = 'lighter';
    for (const L of lights) {
      const [r, gg, b] = L.c;
      const g = wctx.createRadialGradient(L.x, L.y, 0, L.x, L.y, L.r * 0.8);
      g.addColorStop(0, `rgba(${r},${gg},${b},${0.16 * level})`);
      g.addColorStop(1, `rgba(${r},${gg},${b},0)`);
      wctx.fillStyle = g;
      wctx.fillRect(L.x - L.r, L.y - L.r, L.r * 2, L.r * 2);
    }
    wctx.restore();
  }

  function overResource(wp) {
    for (const [kind, r] of Object.entries(RESOURCES)) {
      if (wp.x >= r.x - 1 && wp.x <= r.x + r.w + 1 && wp.y >= r.y && wp.y <= r.y + r.h) return kind;
    }
    return null;
  }

  /** Rules or skills in use across the office, with who has them. */
  function officeLibrary(kind) {
    const byName = new Map();
    for (const a of actors.values()) {
      if (a.leaving || !a.view || a.isSub) continue;
      for (const item of (kind === 'rule' ? a.view.rules : a.view.skills) || []) {
        const e = byName.get(item.name) || { name: item.name, who: [], kind: item.kind };
        e.who.push(a.view.name);
        byName.set(item.name, e);
      }
    }
    return [...byName.values()].sort((a, b) => b.who.length - a.who.length || a.name.localeCompare(b.name));
  }

  const ago = (at) => {
    const s = Math.max(0, Math.round((Date.now() - at) / 1000));
    return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago';
  };

  /** Tips for the printer, web globe, outbox and whiteboard. */
  function showEquipmentTip(kind, e) {
    const r = RESOURCES[kind];
    const u = r.user && actors.get(r.user);
    const who = u && u.errand && u.errand.res === kind ? escapeHtml(u.view ? u.view.name : '') : '';
    let html = '';
    if (kind === 'printer') {
      const rows = printLog.slice(0, 6).map((p) => `<div class="rack-row"><b>${escapeHtml(p.name)}</b> <span>${escapeHtml(p.who)} · ${ago(p.at)}</span></div>`).join('');
      html = `<div class="tip-title">Printer</div>${who ? `<div class="tip-status tool">${who} is printing ${escapeHtml(u.errand.items[0] || '')}</div>` : ''}
        ${rows ? `<div class="tip-sec"><div class="tip-h">Printed</div>${rows}</div>` : '<div class="tip-status idle">Nothing printed yet</div>'}
        <div class="tip-hint">Agents print the docs they write (.md, .txt…). Click for today's report</div>`;
    } else if (kind === 'web') {
      html = `<div class="tip-title">Web globe</div>${who ? `<div class="tip-status tool">${who} is browsing ${escapeHtml(u.errand.items[0] || 'the web')}</div>` : '<div class="tip-status idle">Nobody online right now</div>'}
        <div class="tip-hint">Agents come here while they search or browse the web</div>`;
    } else if (kind === 'outbox') {
      const rows = outbox.parcels.slice(-6).reverse().map((p) => `<div class="rack-row"><b>${escapeHtml(trunc(p.msg || 'commit', 40))}</b> <span>${escapeHtml(p.who)}</span></div>`).join('');
      const last = outbox.lastPush ? `<div class="tip-sub">Last push: ${escapeHtml(outbox.lastPush.who)} · ${ago(outbox.lastPush.at)}</div>` : '';
      html = `<div class="tip-title">Ship it</div>
        ${rows ? `<div class="tip-sec"><div class="tip-h">${outbox.parcels.length} commit${outbox.parcels.length === 1 ? '' : 's'} waiting to be pushed</div>${rows}</div>` : '<div class="tip-status idle">Outbox empty</div>'}${last}
        <div class="tip-hint">Each commit is a parcel in this box; a push launches them out of the window</div>`;
    } else {
      html = `<div class="tip-title">Task board</div>${who ? `<div class="tip-status thinking">${who} is thinking it through</div>` : ''}
        ${taskBoardTip()}
        <div class="tip-hint">A sticky note per task: yellow to do, orange under way, green done. After ${Math.round(TUNE.longThinkMs / 1000)} s of thinking an agent works it out here</div>`;
    }
    tip.innerHTML = html;
    placeTip(e);
  }

  function showResourceTip(kind, e) {
    if (kind !== 'rule' && kind !== 'skill') return showEquipmentTip(kind, e);
    const r = RESOURCES[kind];
    const u = r.user && actors.get(r.user);
    const items = officeLibrary(kind);
    const title = kind === 'rule' ? 'Rules cabinet' : 'Skills library';
    const busy = u && u.errand && u.errand.res === kind;
    const doing = busy && u.errand.kind === 'archive' ? 'is archiving old context' : `is ${kind === 'rule' ? 'looking up' : 'picking up'} ${busy ? u.errand.items.map((n) => escapeHtml(n.split(':').pop())).join(', ') : ''}`;
    const now = busy ? `<div class="tip-status tool">${escapeHtml(u.view ? u.view.name : '')} ${doing}</div>` : '';
    const list = listSection(
      kind === 'rule' ? 'Rules &amp; instructions loaded in this office' : 'Skills used in this office',
      items,
      (i) =>
        `<span class="tag ${kind === 'rule' ? 'rule' : 'skill'}" title="${escapeHtml(i.who.join(', '))}">${kind === 'skill' ? `<i style="background:${stickerColor(i.name)}"></i>` : ''}${escapeHtml(i.name.split(':').pop())}${i.who.length > 1 ? ' ×' + i.who.length : ''}</span>`,
      10,
    );
    const empty = items.length ? '' : `<div class="tip-status idle">Nothing ${kind === 'rule' ? 'loaded' : 'used'} yet</div>`;
    tip.innerHTML = `<div class="tip-title">${title}</div>${now}${list}${empty}<div class="tip-hint">Agents fetch ${kind === 'rule' ? 'a folder here when they load a rule' : 'a manual here when they use a skill'}, then read it at their seat</div>`;
    placeTip(e);
  }

  /** Department zones: a tinted, dashed-edged patch of floor under each desk column and a plaque on the wall. */
  const ZONE_W = 52 + (PITCH - 4) * T;
  const zoneX = (col) => colX(col) - 10 - (PITCH - 4) * 8;
  const PLAQUE = { y: 32, h: 10, w: 48 };
  const plaqueX = (col) => zoneX(col) + (ZONE_W - PLAQUE.w) / 2;

  function drawDepartments() {
    const y0 = WALL_H + 3;
    const y1 = LEAD ? LEAD.seatRow * T - 6 : WORLD_H - 5; // the leads table below belongs to no department
    for (const d of departments) {
      const col = deptColumn.get(d.id);
      const x0 = zoneX(col);
      wctx.fillStyle = d.color;
      wctx.globalAlpha = 0.13;
      wctx.fillRect(x0, y0, ZONE_W, y1 - y0);
      wctx.globalAlpha = 0.55;
      for (let x = x0; x < x0 + ZONE_W; x += 4) {
        wctx.fillRect(x, y0, 2, 1);
        wctx.fillRect(x, y1 - 1, 2, 1);
      }
      for (let y = y0; y < y1; y += 4) {
        wctx.fillRect(x0, y, 1, 2);
        wctx.fillRect(x0 + ZONE_W - 1, y, 1, 2);
      }
      // wall plaque: dark plate, coloured rim and screws (the name is drawn crisp in screen space)
      const px = plaqueX(col);
      const hover = plaqueHover === d.id;
      wctx.globalAlpha = 1;
      wctx.fillStyle = 'rgba(0,0,0,0.25)';
      wctx.fillRect(px + 1, PLAQUE.y + 1, PLAQUE.w, PLAQUE.h);
      wctx.fillStyle = d.color;
      wctx.fillRect(px, PLAQUE.y, PLAQUE.w, PLAQUE.h);
      wctx.fillStyle = hover ? '#3a3550' : '#2c2838';
      wctx.fillRect(px + 1, PLAQUE.y + 1, PLAQUE.w - 2, PLAQUE.h - 2);
      wctx.fillStyle = d.color;
      wctx.fillRect(px + 2, PLAQUE.y + 2, 2, PLAQUE.h - 4);
    }
    wctx.globalAlpha = 1;
  }

  function drawDepartmentNames() {
    for (const d of departments) {
      const col = deptColumn.get(d.id);
      const px = plaqueX(col);
      const a = screenOf(px + 5, PLAQUE.y + 1);
      const b = screenOf(px + PLAQUE.w - 2, PLAQUE.y + PLAQUE.h - 1);
      const maxW = b.x - a.x - 2 * dpr;
      let size = Math.floor((b.y - a.y) * 0.78);
      const min = Math.max(6 * dpr, Math.floor((b.y - a.y) * 0.45));
      const font = (n) => `700 ${n}px ${uiFont}`;
      ctx.font = font(size);
      while (size > min && ctx.measureText(d.name).width > maxW) ctx.font = font(--size);
      let text = d.name;
      while (text.length > 1 && ctx.measureText(text).width > maxW) text = text.slice(0, -2) + '…';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = plaqueHover === d.id ? '#ffffff' : '#ece8f4';
      ctx.fillText(text, (a.x + b.x) / 2, (a.y + b.y) / 2 + size * 0.06);
    }
  }

  function overPlaque(wp) {
    if (wp.y < PLAQUE.y || wp.y > PLAQUE.y + PLAQUE.h) return null;
    for (const d of departments) {
      const px = plaqueX(deptColumn.get(d.id));
      if (wp.x >= px && wp.x <= px + PLAQUE.w) return d;
    }
    return null;
  }

  function showPlaqueTip(d, e) {
    const byType = new Map();
    for (const a of actors.values()) if (a.isRoster && !a.leaving && a.view) byType.set(a.view.agentType, a);
    const rows = d.members
      .map((name) => {
        const r = roster.find((x) => x.name === name);
        const a = byType.get(name);
        const working = a && a.parentId;
        return `<div class="dept-row${working ? ' busy' : ''}"><i style="background:${working ? d.color : 'transparent'};border-color:${d.color}"></i>${escapeHtml(r ? r.label : name)}${working ? ` <span>working for ★ ${escapeHtml(a.parentName || '')}</span>` : ''}</div>`;
      })
      .join('');
    const busy = d.members.filter((n) => byType.get(n) && byType.get(n).parentId).length;
    tip.innerHTML = `<div class="tip-title"><span class="dept-dot" style="background:${d.color}"></span>${escapeHtml(d.name)}</div>
      <div class="tip-sub">${d.members.length} agent${d.members.length === 1 ? '' : 's'} · ${busy ? busy + ' working' : 'all in the lounge'}</div>
      <div class="tip-sec">${rows}</div>
      <div class="tip-hint">Called agents sit at this column's desks</div>`;
    placeTip(e);
  }

  function drawWorld(t) {
    wctx.drawImage(background, 0, 0);
    const hour = hourNow();
    paintSkies(hour);
    skies.forEach((c, i) => wctx.drawImage(c, PANES[i].x, PANES[i].y));
    drawClock(hour);
    drawBoardNotes(t);
    const notes = RESOURCES.board.notes;
    if (!notes || t - notes.at >= 45_000) drawTaskBoard(t); // the board is free: it shows the tasks
    drawDepartments();
    drawTvScreen(t);
    drawHoop(t, false);
    drawDartBoard(t);
    drawSeasonLive(t, seasonDt(t));

    const items = [];
    if (DESKY) for (const st of STATIONS) if (!st.lead) items.push({ y: st.deskTopY + 22, draw: () => drawStation(st, t) });
    if (!DESKY) for (const pod of PODS) items.push({ y: pod.top + 34, draw: () => drawPod(pod, t) });
    if (LEAD) items.push({ y: LEAD.top + 22, draw: () => drawLeadTable(t) });
    items.push({ y: SOFA_TOP.y + 22, draw: () => sprite(S.sofaDown(), SOFA_TOP.x, SOFA_TOP.y) });
    items.push({ y: SOFA_BOTTOM.y + 20, draw: () => sprite(S.sofaUp(), SOFA_BOTTOM.x, SOFA_BOTTOM.y) });
    items.push({ y: ARM_LEFT.y, draw: () => sprite(armchairRight, ARM_LEFT.x, ARM_LEFT.y) });
    items.push({ y: ARM_RIGHT.y, draw: () => sprite(armchairLeft, ARM_RIGHT.x, ARM_RIGHT.y) });
    items.push({ y: TABLE.y + 14, draw: () => sprite(S.loungeTable(), TABLE.x, TABLE.y) });
    items.push({ y: WORLD_H, draw: () => { sprite(S.kitchenCounter(), KITCHEN.x, KITCHEN.y); drawCoffeeSteam('kitchen', KITCHEN.x + 2, KITCHEN.y, t); } });
    items.push({ y: WORLD_H, draw: () => sprite(S.waterCooler(), COOLER.x, COOLER.y) });
    items.push({ y: RACK.y + RACK.h, draw: () => drawRack(t) });
    items.push({ y: 4 * T - 1, draw: () => drawCabinet(t) });
    items.push({ y: 4 * T - 1, draw: () => drawSkillShelf(t) });
    items.push({ y: RESOURCES.printer.y + RESOURCES.printer.h, draw: () => drawPrinter(t) });
    items.push({ y: RESOURCES.web.y + RESOURCES.web.h, draw: () => drawGlobe(t) });
    items.push({ y: RESOURCES.outbox.y + RESOURCES.outbox.h, draw: () => drawOutbox() });
    items.push({ y: 4 * T, draw: () => { sprite(S.coffeeBar(), COFFEE_BAR.x, COFFEE_BAR.y); drawCoffeeSteam('bar', COFFEE_BAR.x + 2, COFFEE_BAR.y, t); } });
    items.push({ y: 4 * T, draw: () => sprite(S.tvStand(), TV_STAND.x, TV_STAND.y) });
    items.push({ y: 4 * T, draw: () => sprite(S.vendingMachine(), VENDING.x, VENDING.y) });
    ARCADES.forEach((cab, i) => items.push({ y: 4 * T, draw: () => drawArcade(cab, i, t) }));
    items.push({ y: POOL.y + POOL.h, draw: () => drawPool(t) });
    items.push({ y: PINGPONG.y + PINGPONG.h, draw: () => drawPingPong(t) });
    items.push({ y: CHESS.y + CHESS.h, draw: () => drawChess(t) });
    for (const spot of ACTIVITY_SPOTS) {
      if (spot.stool) items.push({ y: spot.sortY - 0.5, draw: () => sprite(S.stool(), spot.pos.x - 5, spot.pos.y - 5) });
    }
    for (const spot of ACTIVITY_SPOTS) {
      if (spot.bag) items.push({ y: spot.sortY + 0.5, draw: () => sprite(S.beanBag(spot.bag), spot.pos.x - 8, spot.pos.y - 5) });
    }
    for (const p of PLANTS) {
      items.push({ y: (p.tile[1] + 1) * T, draw: () => sprite(S.seasonPlant(season, p.kind), p.tile[0] * T + 1, (p.tile[1] + 1) * T - 22) });
    }
    if (features.pet) items.push({ y: pet.y - 0.5, draw: () => drawPet(t) });
    const rb = features.hoops ? readyBall() : null;
    if (rb) items.push({ y: rb.y, draw: () => drawBall(rb, t) });

    for (const actor of actors.values()) {
      if (actor.mode === 'desk') continue; // drawn by its station
      const place = actor.mode === 'lounge' && actor.lounge != null ? LOUNGE[actor.lounge] : null;
      const y = place && place.sortY != null ? place.sortY : actor.y;
      const shadow = !place || !(place.seat || place.pose);
      items.push({
        y,
        draw: () => {
          if (shadow) {
            wctx.fillStyle = `rgba(0,0,0,${0.22 * actor.alpha})`;
            wctx.fillRect(Math.round(actor.x) - 5, Math.round(actor.y) - 1, 10, 2);
          }
          // Gamers bounce a little on their bean bags.
          const bob = place && place.act === 'game' && Math.floor(t / 260 + (actor.palette % 3)) % 4 === 0 ? 1 : 0;
          sprite(S.character(actor.palette, poseFor(actor, t)), actor.x - 8, actor.y - 24 - bob, actor.alpha);
          drawHeadgear(actor, actor.x, actor.y - bob, actor.alpha);
          drawCarry(actor, t);
        },
      });
    }
    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.draw();
    drawNight(nightLevel(hour));
    drawRockets(t);
  }

  /** Bubbles and paper planes go on a second pass, above the wall sign and department plaque names. */
  function drawBubbles(t) {
    wctx.clearRect(0, 0, WORLD_W, WORLD_H);
    for (const actor of actors.values()) if (!actor.leaving) drawBubble(actor, t);
    drawPlanes(t);
    drawDartFlights(t);
    drawHoopOverlay(t);
    drawConfetti(t, Math.min(0.1, (t - (lastOverlayAt || t)) / 1000));
    lastOverlayAt = t;
    drawPetOverlay(t);
  }
  let lastOverlayAt = 0;

  /** Hovering a lead or one of its team: dashed lines tie the team together. */
  let hoverActor = null;
  function drawTeamLines(t) {
    const h = hoverActor;
    if (!h || h.leaving) return;
    const lead = isLead(h) ? h : h.parentId ? actors.get(h.parentId) : null;
    if (!lead || lead.leaving) return;
    const team = teamOf(lead);
    if (!team.length) return;
    const a = screenOf(lead.x, lead.y - 12);
    ctx.save();
    ctx.lineWidth = Math.max(1.5 * dpr, zoom * 0.8);
    ctx.setLineDash([4 * dpr, 3 * dpr]);
    ctx.lineDashOffset = (-t / 40) * dpr;
    for (const m of team) {
      const b = screenOf(m.x, m.y - 12);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.moveTo(a.x + dpr, a.y + dpr);
      ctx.lineTo(b.x + dpr, b.y + dpr);
      ctx.stroke();
      ctx.strokeStyle = h === lead || h === m ? '#f2c14e' : 'rgba(242,193,78,0.55)';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function screenOf(wx, wy) {
    const s = segFor(wx);
    return { x: offX + (wx - s.sx + s.dx) * zoom, y: offY + (wy + s.dy) * zoom };
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function pill(text, cx, y, fontPx, bg, fg, alpha, border) {
    const w = ctx.measureText(text).width + 8 * dpr;
    const h = fontPx + 4 * dpr;
    const x = Math.max(w / 2 + 2, Math.min(canvas.width - w / 2 - 2, cx));
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.fillStyle = bg;
    roundRect(ctx, x - w / 2, y, w, h, 3 * dpr);
    ctx.fill();
    if (border) {
      ctx.strokeStyle = border;
      ctx.lineWidth = 1.5 * dpr;
      ctx.stroke();
    }
    ctx.fillStyle = fg;
    ctx.fillText(text, x, y + 2 * dpr);
    ctx.globalAlpha = 1;
    return { x0: x - w / 2, x1: x + w / 2, y, h };
  }

  /**
   * Context window as a coffee cup beside a lead's name: full when the conversation is fresh, drained as
   * the context fills (amber, then red). A compaction refills it.
   */
  function drawCup(v, rect, side, alpha) {
    if (!v.contextMax || !rect) return;
    const left = Math.max(0, 1 - v.contextUsed / v.contextMax);
    const h = rect.h;
    const w = Math.round(h * 0.95);
    let x = side < 0 ? rect.x0 - w - 2 * dpr : rect.x1 + 2 * dpr;
    if (x < 2 || x + w > canvas.width - 2) x = side < 0 ? rect.x1 + 2 * dpr : rect.x0 - w - 2 * dpr; // no room: other side
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.fillStyle = 'rgba(24,22,34,0.78)';
    roundRect(ctx, x, rect.y, w, h, 3 * dpr);
    ctx.fill();
    const bx = Math.round(x + w * 0.18);
    const by = Math.round(rect.y + h * 0.2);
    const bw = Math.round(w * 0.5);
    const bh = Math.round(h * 0.62);
    ctx.fillStyle = '#f4f1ea';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillRect(bx + bw, by + Math.round(bh * 0.2), Math.max(1, Math.round(dpr * 1.5)), Math.round(bh * 0.45)); // handle
    const inner = Math.max(1, Math.round(dpr));
    const level = Math.round((bh - inner * 2) * left);
    ctx.fillStyle = left > 0.4 ? '#7a4a24' : left > 0.15 ? '#d9822b' : '#e5584f';
    ctx.fillRect(bx + inner, by + bh - inner - level, bw - inner * 2, level);
    ctx.globalAlpha = 1;
  }

  const trunc = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

  const FLASH_STYLE = {
    skill: { icon: '✦ ', bg: 'rgba(255,214,102,0.96)' },
    rule: { icon: '§ ', bg: 'rgba(205,180,255,0.96)' },
    commit: { icon: '📦 ', bg: 'rgba(242,209,132,0.96)' },
    push: { icon: '🚀 ', bg: 'rgba(255,176,130,0.96)' },
    compact: { icon: '🗃 ', bg: 'rgba(170,220,255,0.96)' },
    bye: { icon: '👋 ', bg: 'rgba(182,240,194,0.96)' },
  };

  /** The office name on the wall sign, fitted to the plate and drawn crisp in screen space. */
  function drawOfficeName() {
    if (!officeName) return;
    const a = screenOf(SIGN.x + 4, SIGN.y + 4);
    const b = screenOf(SIGN.x + SIGN.w - 4, SIGN.y + SIGN.h - 4);
    const maxW = b.x - a.x - 2 * dpr;
    let px = Math.floor((b.y - a.y) * 0.8);
    const minPx = Math.max(6 * dpr, Math.floor((b.y - a.y) * 0.45));
    const font = (n) => `700 ${n}px ${uiFont}`;
    ctx.font = font(px);
    while (px > minPx && ctx.measureText(officeName).width > maxW) ctx.font = font(--px);
    let text = officeName;
    while (text.length > 1 && ctx.measureText(text).width > maxW) text = text.slice(0, -2) + '…';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2 + px * 0.06;
    ctx.fillText(text, cx + Math.max(1, zoom / 3), cy + Math.max(1, zoom / 3));
    ctx.fillStyle = signHover ? '#fff2c2' : '#f0d78a';
    ctx.fillText(text, cx, cy);
  }

  let signHover = false;
  function overSign(wp) {
    return wp.x >= SIGN.x && wp.x <= SIGN.x + SIGN.w && wp.y >= SIGN.y && wp.y <= SIGN.y + SIGN.h;
  }

  function drawLabels(t) {
    const fontPx = Math.round(Math.max(9, Math.min(12, (zoom * 3.2) / dpr)) * dpr);
    ctx.font = `600 ${fontPx}px ${uiFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const actor of actors.values()) {
      if ((actor.leaving && !isLead(actor)) || !actor.view) continue; // a lead keeps its name tag on the way out
      if (actor.isSub && actor.mode !== 'desk') continue;
      let wx = actor.x;
      let wy = actor.y + 3;
      let anchor = 'center';
      if (actor.mode === 'desk' && actor.desk != null) {
        const st = STATIONS[actor.desk];
        wx = st.label.x;
        wy = st.label.y;
        anchor = st.label.anchor;
      } else if (actor.mode === 'lounge' && actor.lounge != null && actor.lounge < 6 && actor.lounge % 3 === 1) {
        wy += 9; // middle sofa seat: stagger so three names side by side don't overlap
      }
      const s = actor.view.status;
      const waiting = actor.isRoster && !actor.parentId;
      let bg = s === 'permission' ? 'rgba(255,196,64,0.95)' : s === 'question' ? 'rgba(120,200,255,0.95)' : 'rgba(24,22,34,0.78)';
      let fg = s === 'permission' || s === 'question' ? '#1a1406' : '#f4f1ea';
      if (waiting) {
        bg = 'rgba(24,22,34,0.55)';
        fg = '#cfd3e6';
      }
      const p = screenOf(wx, wy);
      // Zoomed in, someone off-screen keeps its tag off-screen too (pill() would pin it to the edge).
      if (p.x < 0 || p.x > canvas.width || p.y < -fontPx || p.y > canvas.height) continue;
      const text = actor.isSub ? '↳ ' + actor.view.name : actor.view.name;
      const dept = actor.isRoster ? deptById(actor.dept) : null;
      if (anchor === 'lead') {
        // Leads table: seats 2 tiles apart, so smaller tags, every other one a row lower.
        const small = Math.max(8 * dpr, Math.round(fontPx * 0.85));
        ctx.font = `600 ${small}px ${uiFont}`;
        const attention = s === 'permission' || s === 'question';
        const rect = pill('★ ' + trunc(text, 13), p.x, p.y, small, bg, fg, actor.alpha, attention ? null : '#f2c14e');
        drawCup(actor.view, rect, 1, actor.alpha);
        ctx.font = `600 ${fontPx}px ${uiFont}`;
      } else if (anchor !== 'center') {
        // Team-table seat: two tags side by side, so smaller ones pushed outwards from the table's middle.
        const small = Math.max(8 * dpr, Math.round(fontPx * 0.85));
        ctx.font = `600 ${small}px ${uiFont}`;
        const label = (isLead(actor) ? '★ ' : '') + trunc(text, 14);
        const half = (ctx.measureText(label).width + 8 * dpr) / 2;
        const cx = anchor === 'right' ? p.x - half : p.x + half;
        const attention = s === 'permission' || s === 'question';
        const border = attention ? null : isLead(actor) ? '#f2c14e' : dept ? dept.color : null;
        const rect = pill(label, cx, p.y, small, bg, fg, actor.alpha, border);
        if (isLead(actor)) drawCup(actor.view, rect, anchor === 'right' ? -1 : 1, actor.alpha);
        ctx.font = `600 ${fontPx}px ${uiFont}`;
      } else if (waiting && actor.mode === 'lounge') {
        // Agents waiting for a call get smaller, quieter tags: the lounge can hold dozens.
        const small = Math.max(8 * dpr, Math.round(fontPx * 0.85));
        ctx.font = `600 ${small}px ${uiFont}`;
        pill(trunc(text, 15), p.x, p.y, small, bg, fg, actor.alpha, dept ? dept.color + '99' : null);
        ctx.font = `600 ${fontPx}px ${uiFont}`;
      } else if (isLead(actor)) {
        const rect = pill('★ ' + trunc(text, 22), p.x, p.y, fontPx, bg, fg, actor.alpha, s === 'permission' || s === 'question' ? null : '#f2c14e');
        drawCup(actor.view, rect, 1, actor.alpha);
      } else {
        pill(trunc(text, 22), p.x, p.y, fontPx, bg, fg, actor.alpha, dept && s !== 'permission' && s !== 'question' ? dept.color : null);
      }
    }
    // Skill / rule flash tags above heads.
    for (const actor of actors.values()) {
      if (!actor.flash || (actor.leaving && !isLead(actor))) continue;
      const f = actor.flash;
      const h = headTop(actor);
      const p = screenOf(h.x, h.y - 18);
      const style = FLASH_STYLE[f.kind] || FLASH_STYLE.rule;
      const text = f.kind === 'bye' ? f.name : f.kind === 'push' ? 'pushed' : f.kind === 'compact' ? 'context compacted' : f.kind === 'commit' ? trunc(f.name || 'commit', 30) : trunc(f.name.split(':').pop(), 26);
      pill(style.icon + text, p.x, p.y - fontPx - 6 * dpr, fontPx, style.bg, '#1d1530', Math.min(1, (f.until - t) / 400));
    }
  }

  // ------------------------------------------------------------------ layout & zoom

  const stage = document.getElementById('stage');

  function fitZoom(cw, ch) {
    // Whole-number zoom keeps pixels perfectly even; below 4x, fill the pane exactly (no wasted margin).
    const z = Math.min(cw / view.w, ch / view.h);
    if (z >= 4) return Math.floor(z);
    return Math.max(0.25, Math.floor(z * 100) / 100);
  }

  /** Auto: stack the rooms when that shows the office clearly bigger (judged at the narrowest room widths). */
  function pickView(cw, ch) {
    return VIEWS[roomPlan(cw, ch, orientation).view];
  }

  /**
   * The rooms' width is fixed when the page loads. Once a resize (or an orientation change) settles and the
   * pane calls for clearly different rooms, reload the page: characters are placed again at once.
   */
  let planTimer = 0;
  function checkRoomPlan() {
    clearTimeout(planTimer);
    planTimer = setTimeout(() => {
      const p = roomPlan(stage.clientWidth, stage.clientHeight, orientation);
      if (!stage.clientWidth || !stage.clientHeight) return;
      if (p.view !== PLAN.view || Math.abs(p.ox - OX) + Math.abs(p.lx - LX) >= 2) vscode.postMessage({ type: 'reload' });
    }, 700);
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(checkRoomPlan).observe(stage);
  else window.addEventListener('resize', checkRoomPlan);

  function layout() {
    dpr = window.devicePixelRatio || 1;
    const cw = Math.max(1, Math.floor(stage.clientWidth * dpr));
    const ch = Math.max(1, Math.floor(stage.clientHeight * dpr));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const next = pickView(cw, ch);
    if (next !== view) {
      view = next;
      pan = { x: 0, y: 0 };
      renderOrientation();
    }
    zoom = userZoom ? Math.max(0.25, userZoom) : fitZoom(cw, ch);
    const ww = view.w * zoom;
    const wh = view.h * zoom;
    const maxPanX = Math.max(0, (ww - cw) / 2);
    const maxPanY = Math.max(0, (wh - ch) / 2);
    pan.x = Math.max(-maxPanX, Math.min(maxPanX, pan.x));
    pan.y = Math.max(-maxPanY, Math.min(maxPanY, pan.y));
    offX = Math.round((cw - ww) / 2 + pan.x);
    offY = Math.round((ch - wh) / 2 + pan.y);
  }

  function setZoom(z) {
    userZoom = z;
    if (!z) pan = { x: 0, y: 0 };
    persist();
  }

  document.getElementById('zoomIn').onclick = () => setZoom(Math.min(10, zoom >= 1 ? Math.floor(zoom) + 1 : Math.min(1, zoom + 0.25)));
  document.getElementById('zoomOut').onclick = () => setZoom(zoom > 1 ? Math.ceil(zoom) - 1 : Math.max(0.25, zoom - 0.25));
  document.getElementById('zoomFit').onclick = () => setZoom(0);
  stage.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      document.getElementById(e.deltaY < 0 ? 'zoomIn' : 'zoomOut').click();
    },
    { passive: false },
  );

  // ------------------------------------------------------------------ interaction

  const tip = document.getElementById('tip');
  let drag = null;

  function worldFromEvent(e) {
    const r = canvas.getBoundingClientRect();
    const vx = ((e.clientX - r.left) * dpr - offX) / zoom;
    const vy = ((e.clientY - r.top) * dpr - offY) / zoom;
    for (const s of view.segs) {
      if (vx >= s.dx && vx < s.dx + s.sw && vy >= s.dy && vy < s.dy + WORLD_H) return { x: vx - s.dx + s.sx, y: vy - s.dy };
    }
    return { x: -1000, y: -1000 }; // between or beside the strips
  }

  /** Paint the world canvas onto the screen, one strip at a time. */
  function blitWorld() {
    for (const s of view.segs) {
      ctx.drawImage(world, s.sx, 0, s.sw, WORLD_H, offX + s.dx * zoom, offY + s.dy * zoom, s.sw * zoom, WORLD_H * zoom);
    }
  }

  function hitTest(wp) {
    let best = null;
    for (const actor of actors.values()) {
      if (actor.leaving) continue;
      let x0 = actor.x - 8, y0 = actor.y - 26, x1 = actor.x + 8, y1 = actor.y;
      if (actor.mode === 'desk' && actor.desk != null) {
        const h = STATIONS[actor.desk].hit;
        x0 = h.x0;
        x1 = h.x1;
        y1 = h.y1;
        if (h.y0 != null) y0 = h.y0;
      }
      if (wp.x >= x0 && wp.x <= x1 && wp.y >= y0 && wp.y <= y1 && (!best || actor.y > best.y)) best = actor;
    }
    return best;
  }

  function fmtTokens(n) {
    if (n >= 1_000_000) return (n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0) + 'M';
    if (n >= 1000) return Math.round(n / 1000) + 'k';
    return String(n);
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  function contextBar(a) {
    if (!a.contextMax) return '';
    const pct = Math.min(100, Math.round((a.contextUsed / a.contextMax) * 100));
    const cls = pct >= 85 ? 'hot' : pct >= 60 ? 'warm' : '';
    return `<div class="ctx"><div class="ctx-bar ${cls}"><i style="width:${pct}%"></i></div><span>${fmtTokens(a.contextUsed)} / ${fmtTokens(a.contextMax)} context (${pct}%)</span></div>`;
  }

  function listSection(title, items, render, max) {
    if (!items || !items.length) return '';
    const more = items.length > max ? `<span class="tip-more">+${items.length - max} more</span>` : '';
    return `<div class="tip-sec"><div class="tip-h">${title}</div><div class="tags">${items.slice(0, max).map(render).join('')}${more}</div></div>`;
  }

  function skillsAndRules(v) {
    const skills = listSection(
      'Skills used',
      v.skills,
      (s) =>
        `<span class="tag skill" title="${escapeHtml(s.name)}"><i style="background:${stickerColor(s.name)}"></i>${escapeHtml(s.name.split(':').pop())}${s.count > 1 ? ` ×${s.count}` : ''}</span>`,
      8,
    );
    const rules = listSection(
      `Rules &amp; instructions loaded (${(v.rules || []).length})`,
      v.rules,
      (r) => `<span class="tag rule kind-${escapeHtml(r.kind)}" title="${escapeHtml(r.path)}">${escapeHtml(r.name)}</span>`,
      8,
    );
    const mcp = listSection(
      'MCP servers used',
      v.mcp,
      (m) =>
        `<span class="tag mcp" title="last: ${escapeHtml(m.lastTool.replace(/_/g, ' '))}"><i style="background:${serverColor(m.server)}"></i>${escapeHtml(m.server)} ×${m.count}<em>${escapeHtml(m.lastTool.replace(/_/g, ' '))}</em></span>`,
      6,
    );
    return skills + mcp + rules;
  }

  function placeTip(e) {
    tip.hidden = false;
    const r = stage.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = e.clientX - r.left + 14;
    let y = e.clientY - r.top + 14;
    if (x + tw > r.width - 4) x = Math.max(4, e.clientX - r.left - tw - 10);
    if (y + th > r.height - 4) y = Math.max(4, e.clientY - r.top - th - 10);
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }

  function overRack(wp) {
    return wp.x >= RACK.x - 1 && wp.x <= RACK.x + RACK.w + 1 && wp.y >= RACK.y && wp.y <= RACK.y + RACK.h;
  }

  function showRackTip(e) {
    const calls = activeMcpCalls();
    const usage = officeMcpUsage();
    const live = calls.length
      ? `<div class="tip-sec"><div class="tip-h">Calling now</div>${calls
          .map(
            (c) =>
              `<div class="rack-row"><i style="background:${serverColor(c.server)}"></i><b>${escapeHtml(c.server)}</b> · ${escapeHtml(c.tool)} <span>${escapeHtml(c.who)}</span></div>`,
          )
          .join('')}</div>`
      : '<div class="tip-status idle">No MCP calls right now</div>';
    const totals = listSection(
      'Used in this office',
      usage,
      (m) =>
        `<span class="tag mcp" title="${escapeHtml(m.who.join(', '))}"><i style="background:${serverColor(m.server)}"></i>${escapeHtml(m.server)} ×${m.count}</span>`,
      10,
    );
    tip.innerHTML = `<div class="tip-title">MCP server rack</div>${live}${totals}`;
    placeTip(e);
  }

  function showTip(actor, e) {
    const v = actor.view;
    if (!v) return;
    const where = actor.mode === 'lounge' ? 'in the lounge' : actor.mode === 'desk' ? 'at the desk' : 'on the move';
    let html;
    if (actor.isRoster) {
      const kind = v.scope === 'user' ? 'your agent (~/.claude/agents)' : 'project agent (.claude/agents)';
      const desc = v.description ? `<div class="tip-task">${escapeHtml(v.description)}</div>` : '';
      const dept = deptById(actor.dept);
      const deptLine = dept ? `<div class="tip-sub"><span class="dept-dot" style="background:${dept.color}"></span>${escapeHtml(dept.name)} department</div>` : '';
      html = actor.parentId
        ? `<div class="tip-title">${escapeHtml(v.name)}</div><div class="tip-sub">Working for ★ ${escapeHtml(actor.parentName || '')} · ${escapeHtml(v.agentType)}</div>${deptLine}
          ${v.task ? `<div class="tip-task">Task: ${escapeHtml(v.task)}</div>` : ''}
          <div class="tip-status ${v.status}">${escapeHtml(v.label)}${v.detail ? ' · ' + escapeHtml(v.detail) : ''}</div>
          <div class="tip-hint">Click for ★ ${escapeHtml(actor.parentName || 'its lead')}'s actions</div>`
        : `<div class="tip-title">${escapeHtml(v.name)}</div><div class="tip-sub">${escapeHtml(v.agentType)} · ${kind}</div>${deptLine}${desc}
          <div class="tip-status idle">Waiting for a call · ${where}</div>
          <div class="tip-hint">Click to start a session as this agent</div>`;
    } else if (actor.isSub) {
      html = `<div class="tip-title">${escapeHtml(v.name)}</div><div class="tip-sub">Helper for ★ ${escapeHtml(actor.parentName || '')}${v.agentType ? ' · ' + escapeHtml(v.agentType) : ''}</div>
        ${v.task ? `<div class="tip-task">Task: ${escapeHtml(v.task)}</div>` : ''}
        <div class="tip-status ${v.status}">${escapeHtml(v.label)}${v.detail ? ' · ' + escapeHtml(v.detail) : ''}</div>`;
    } else {
      const team = teamOf(actor);
      const teamLine = team.length
        ? `<div class="tip-sub">Team working for it: ${team.map((a) => escapeHtml(a.view.name)).join(', ')}</div>`
        : '';
      const model = modelInfo(v.model);
      const modelLine = model ? `<div class="tip-sub"><span class="dept-dot" style="background:${model.color}"></span>${escapeHtml(model.label)}</div>` : '';
      const run = testRun(v);
      const testLine = run
        ? `<div class="tip-sub">${run.state === 'running' ? '🟡 Tests running' : run.state === 'passed' ? '🟢 Tests passed' : '🔴 Tests failed'} · ${escapeHtml(run.command)}${run.state === 'running' ? '' : ' · ' + ago(run.at)}</div>`
        : '';
      html = `<div class="tip-title"><span class="lead-badge">★ Lead</span> ${escapeHtml(v.name)}</div>
        <div class="tip-sub">${v.agentType ? 'Agent: ' + escapeHtml(v.agentType) + ' · ' : ''}${escapeHtml(v.folder)}${v.external ? ' · external session' : ''} · ${where}</div>
        ${modelLine}
        <div class="tip-status ${v.status}">${escapeHtml(v.label)}${v.detail ? ' · ' + escapeHtml(v.detail) : ''}</div>
        ${waitLine(actor)}
        ${testLine}
        ${contextBar(v)}
        ${teamLine}
        ${skillsAndRules(v)}
        <div class="tip-hint">Click to open its ${v.channel === 'terminal' ? 'terminal' : v.channel === 'chat' ? 'chat' : 'actions'}, send a message or stop it</div>`;
    }
    tip.innerHTML = html;
    placeTip(e);
  }

  /** "Waiting for more work · coffee break in 4 min" while a lead waits at its desk. */
  function waitLine(actor) {
    if (!actor.awaitUntil || BUSY.has(actor.view ? actor.view.status : '')) return '';
    const left = actor.awaitUntil - now();
    if (left <= TO_LOUNGE_AFTER) return '';
    const mins = Math.ceil(left / 60_000);
    return `<div class="tip-sub">☕ Waiting for more work · coffee break in ${left < 60_000 ? Math.ceil(left / 1000) + ' s' : mins + ' min'}</div>`;
  }

  canvas.addEventListener('mousedown', (e) => {
    if (hoopMouseDown(e)) return; // picked up the ball: aiming, not panning
    if (gameMouseDown(e)) return; // a dart throw, or the pool cue ball
    drag = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y, moved: false };
  });
  window.addEventListener('mouseup', (e) => {
    if (cueAim) {
      poolRelease();
      drag = null;
      return;
    }
    if (aim) {
      hoopRelease();
      drag = null;
      return;
    }
    if (drag && !drag.moved) {
      const wp = worldFromEvent(e);
      const hit = hitTest(wp);
      if (hit && hit.isRoster && !hit.parentId) openLauncher({ agent: hit.view.agentType, folder: hit.view.folder });
      else if (hit) openCard(isLead(hit) ? hit : actors.get(hit.parentId), e);
      else if (overPet(wp)) petClicked();
      else if (overSign(wp)) vscode.postMessage({ type: 'renameOffice' });
      else if (overResource(wp) === 'printer') openReport();
      else if (overHoop(wp)) startShootout();
      else if (overDartBoard(wp)) startDarts();
      else if (overPingPong(wp)) startPong();
      if (!hit) closeCard();
    }
    drag = null;
  });
  canvas.addEventListener('mousemove', (e) => {
    if (cueAim) {
      canvas.style.cursor = 'grabbing';
      tip.hidden = true;
      return;
    }
    if (lg.darts) {
      canvas.style.cursor = 'crosshair';
      tip.hidden = true;
      return;
    }
    if (aim) {
      canvas.style.cursor = 'grabbing';
      tip.hidden = true;
      return;
    }
    if (drag) {
      const dx = (e.clientX - drag.x) * dpr;
      const dy = (e.clientY - drag.y) * dpr;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      if (drag.moved) {
        pan.x = drag.panX + dx;
        pan.y = drag.panY + dy;
        tip.hidden = true;
        return;
      }
    }
    const wp = worldFromEvent(e);
    const hit = hitTest(wp);
    hoverActor = hit;
    signHover = !hit && overSign(wp);
    const plaque = !hit && !signHover ? overPlaque(wp) : null;
    plaqueHover = plaque ? plaque.id : null;
    const catHover = !hit && overPet(wp);
    const ballHover = overBall(wp);
    const hoopHover = !hit && overHoop(wp);
    const cueHover = overCueBall(wp);
    const dartHover = !hit && !cueHover && overDartBoard(wp);
    const tableHover = !hit && !cueHover && overPingPong(wp);
    const clickable = hit || signHover || catHover || hoopHover || dartHover || tableHover || (!plaque && overResource(wp) === 'printer');
    canvas.style.cursor = ballHover || cueHover ? 'grab' : clickable ? 'pointer' : userZoom ? 'grab' : 'default';
    if (ballHover) showBallTip(e);
    else if (cueHover) showGameTip('cue', e);
    else if (hit) showTip(hit, e);
    else if (catHover) showPetTip(e);
    else if (dartHover) showGameTip('darts', e);
    else if (tableHover) showGameTip('pong', e);
    else if (hoopHover) showHoopTip(e);
    else if (signHover) showSignTip(e);
    else if (plaque) showPlaqueTip(plaque, e);
    else if (overResource(wp)) showResourceTip(overResource(wp), e);
    else if (overRack(wp)) showRackTip(e);
    else tip.hidden = true;
  });
  canvas.addEventListener('mouseleave', () => {
    tip.hidden = true;
    hoverActor = null;
    signHover = false;
    plaqueHover = null;
  });

  function showSignTip(e) {
    tip.innerHTML = `<div class="tip-title">${escapeHtml(officeName)}</div><div class="tip-hint">Click to rename this office</div>`;
    placeTip(e);
  }

  // ------------------------------------------------------------------ toolbar chips

  const chips = document.getElementById('chips');
  const avatarCache = new Map();

  function avatar(palette) {
    if (avatarCache.has(palette)) return avatarCache.get(palette);
    const src = S.character(palette, { dir: 'down', pose: 'stand', frame: 0, arms: 'side', eyes: 'open' });
    const c = document.createElement('canvas');
    c.width = 18;
    c.height = 15;
    c.getContext('2d').drawImage(src, 0, 0, 18, 15, 0, 0, 18, 15);
    const url = c.toDataURL();
    avatarCache.set(palette, url);
    return url;
  }

  function renderChips() {
    chips.innerHTML = '';
    for (const a of agents) {
      const chip = document.createElement('div');
      chip.className = 'chip ' + a.status;
      chip.title = `${a.name} — ${a.label}${a.detail ? ' · ' + a.detail : ''}`;
      const pct = a.contextMax ? Math.min(100, Math.round((a.contextUsed / a.contextMax) * 100)) : 0;
      const subs = a.subagents && a.subagents.length ? `<span class="subs">+${a.subagents.length}</span>` : '';
      chip.innerHTML = `<img src="${avatar(a.palette)}" alt=""><span class="dot"></span><span class="name">${escapeHtml(a.name)}</span>${subs}
        <span class="mini-ctx ${pct >= 85 ? 'hot' : pct >= 60 ? 'warm' : ''}" title="${fmtTokens(a.contextUsed)} / ${fmtTokens(a.contextMax)} context"><i style="width:${pct}%"></i></span>
        <button class="x" title="${a.hasTerminal ? 'Close agent' : 'Hide session'}">×</button>`;
      chip.addEventListener('click', (e) => {
        if (e.target.closest('.x')) vscode.postMessage({ type: 'close', id: a.id });
        else vscode.postMessage({ type: 'focus', id: a.id });
      });
      chips.appendChild(chip);
    }
    document.getElementById('empty').hidden = agents.length > 0;
  }

  // ------------------------------------------------------------------ speech bubbles

  const DONE_LINES = ["I'm done ✓", 'All done!', 'Done. Your turn!', 'Finished ✓'];
  /** A lead waiting at its desk for more work, waving now and then. */
  const WAIT_LINES = ['Got more work for me?', 'Ready for the next task!', 'Anything else? 👋', "I'm free, send me work!"];
  const SPEECH_BORDER = { you: '#4f86f7', call: '#f2c14e', reply: '#7fb2ff', report: '#7fb2ff', done: '#36b979', alert: '#f2a33c', fail: '#e5584f', bye: '#36b979' };

  /** The same line for the same agent, but varied across agents and turns. */
  function pickLine(lines, actor) {
    let h = actor.statusSince | 0;
    for (let i = 0; i < actor.id.length; i++) h = (h * 31 + actor.id.charCodeAt(i)) | 0;
    return lines[Math.abs(h) % lines.length];
  }

  /** Queue a line for an agent to say in a speech bubble beside its head. */
  function say(actor, text, kind, delay) {
    if (!actor || !text || firstSync || !features.speechBubbles) return;
    if (actor.speechQueue.length >= 3) actor.speechQueue.shift();
    actor.speechQueue.push({ text, kind: kind || 'reply', at: now() + (delay || 0) });
  }

  /** A lead calls a teammate over: "Hey devops agent, I need you!", then "On it: <its task>". */
  function callOver(lead, member, view) {
    if (!lead || firstSync) return;
    say(lead, `Hey ${view.name || 'there'}, I need you!`, 'call');
    say(member, view.task ? 'On it: ' + view.task : 'On it!', 'reply', 1300);
    tone('call');
  }

  /** A teammate is done and reports back; its lead says thanks. */
  function reportBack(member, lead) {
    if (firstSync) return;
    say(member, 'Done! Here’s my report', 'report');
    if (lead && !lead.leaving) say(lead, `Thanks, ${member.view ? member.view.name : 'team'}!`, 'reply', 1400);
    tone('report');
  }

  /** A test run finished since the last update: say how it went. */
  function noteTests(actor, v) {
    const key = v.test ? v.test.state + ':' + v.test.at : '';
    if (actor.testKey !== undefined && key !== actor.testKey && v.test) {
      if (v.test.state === 'passed') {
        say(actor, 'Tests pass ✓', 'done');
        tone('pass');
        celebrate(actor);
      } else if (v.test.state === 'failed') {
        say(actor, 'Tests failed ✗ Fixing…', 'fail');
        tone('fail');
      }
    }
    actor.testKey = key;
  }

  /** A turn that changed files ends: the lead reads out its receipt. */
  function noteReceipt(actor, v) {
    const r = v.receipt;
    const key = r ? r.at : 0;
    if (actor.receiptKey !== undefined && key !== actor.receiptKey && r && Date.now() - r.at < 120_000) {
      const n = r.files.length;
      say(actor, `Changed ${n} file${n === 1 ? '' : 's'} · +${r.added} −${r.removed}`, 'report', 1200);
    }
    actor.receiptKey = key;
  }

  function stepSpeech(actor, t) {
    if (actor.speech && t > actor.speech.until) actor.speech = null;
    const next = actor.speechQueue[0];
    if (actor.speech || !next || t < next.at) return;
    actor.speechQueue.shift();
    const ms = Math.min(5200, 2200 + next.text.length * 45);
    actor.speech = { text: next.text, kind: next.kind, start: t, until: t + ms };
  }

  /** Split into at most maxLines lines no wider than maxW (ctx font already set); the last one ellipsised. */
  function wrapText(text, maxW, maxLines) {
    const words = text.split(/\s+/);
    const lines = [];
    let line = '';
    for (const word of words) {
      const tryLine = line ? line + ' ' + word : word;
      if (ctx.measureText(tryLine).width <= maxW || !line) line = tryLine;
      else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
    if (lines.length > maxLines) {
      lines.length = maxLines;
      lines[maxLines - 1] += '…';
    }
    for (let i = 0; i < lines.length; i++) {
      while (lines[i].length > 2 && ctx.measureText(lines[i]).width > maxW) lines[i] = lines[i].slice(0, -2) + '…';
    }
    return lines;
  }

  /** Speech bubbles beside the heads, with a tail to the mouth; flipped to the left near the right edge. */
  function drawSpeech(t) {
    if (!features.speechBubbles) return;
    const fontPx = Math.round(Math.max(9, Math.min(12, (zoom * 3.2) / dpr)) * dpr);
    ctx.font = `600 ${fontPx}px ${uiFont}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const list = [...actors.values()].filter((a) => a.speech && a.alpha > 0.05).sort((a, b) => a.y - b.y || a.x - b.x);
    const placed = [];
    const hits = (r) => placed.some((q) => r.x < q.x + q.w + 2 * dpr && q.x < r.x + r.w + 2 * dpr && r.y < q.y + q.h + 2 * dpr && q.y < r.y + r.h + 2 * dpr);
    for (const actor of list) {
      const s = actor.speech;
      const alpha = Math.max(0, Math.min(1, (t - s.start) / 160, (s.until - t) / 300)) * Math.min(1, actor.alpha + 0.2);
      const lines = wrapText(s.text, 150 * dpr, 2);
      const padX = 6 * dpr;
      const lh = Math.round(fontPx * 1.25);
      const w = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width))) + padX * 2;
      const h = lines.length * lh + 6 * dpr;
      const head = headTop(actor);
      const mouth = screenOf(head.x, head.y + 8);
      const gap = 7 * zoom;
      // Right of the head unless it would leave the canvas; then the left; then stacked higher up
      // until it clears the bubbles already drawn (neighbours at the leads table talk at once).
      const sides = mouth.x + gap + w > canvas.width - 2 * dpr ? [true] : [false, true];
      let left = 0;
      let top = 0;
      let flip = false;
      search: for (let lift = 0; lift < 4; lift++) {
        for (const f of sides) {
          flip = f;
          left = Math.max(2 * dpr, f ? mouth.x - gap - w : mouth.x + gap);
          top = Math.max(2 * dpr, mouth.y - h - 3 * zoom - lift * (h + 3 * dpr));
          if (!hits({ x: left, y: top, w, h })) break search;
        }
      }
      placed.push({ x: left, y: top, w, h, lines, lh, padX, alpha, mouth, flip, border: SPEECH_BORDER[s.kind] || SPEECH_BORDER.reply });
    }
    // Tails first, then the bubbles over them, so a tail never crosses another bubble's text.
    ctx.save();
    ctx.lineWidth = 1.5 * dpr;
    for (const b of placed) {
      b.baseX = b.flip ? b.x + b.w - 11 * dpr : b.x + 4 * dpr;
      ctx.globalAlpha = b.alpha;
      ctx.beginPath();
      ctx.moveTo(b.baseX, b.y + b.h - 1);
      ctx.lineTo(b.baseX + 7 * dpr, b.y + b.h - 1);
      ctx.lineTo(b.mouth.x + (b.flip ? -2 : 2) * zoom, b.mouth.y);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = b.border;
      ctx.stroke();
    }
    for (const b of placed) {
      ctx.globalAlpha = b.alpha;
      roundRect(ctx, b.x, b.y, b.w, b.h, 5 * dpr);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = b.border;
      ctx.stroke();
      ctx.fillRect(b.baseX + 1.5 * dpr, b.y + b.h - 2.5 * dpr, 4 * dpr, 3 * dpr); // open the join to the tail
      ctx.fillStyle = '#1d1530';
      b.lines.forEach((l, i) => ctx.fillText(l, b.x + b.padX, b.y + 3 * dpr + b.lh * i + b.lh / 2));
    }
    ctx.restore();
  }

  // ------------------------------------------------------------------ sound

  let audio = null;
  let master = null; // every sound goes through this gain: the volume setting
  function audioCtx() {
    try {
      audio = audio || new AudioContext();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
      if (!master) {
        master = audio.createGain();
        master.gain.value = volumeGain();
        master.connect(audio.destination);
      }
      return audio;
    } catch {
      return null; // audio unavailable
    }
  }
  /** Volume 0-100 on a curve that sounds even; 70 is the original loudness, 100 about twice as loud. */
  const volumeGain = () => 2 * (numbers.volume / 100) ** 2;
  function applyVolume() {
    if (master && audio) master.gain.setTargetAtTime(volumeGain(), audio.currentTime, 0.03);
  }
  // Webviews may start audio suspended until the user interacts.
  document.addEventListener('pointerdown', () => {
    if (audio && audio.state === 'suspended') audio.resume().catch(() => {});
  });

  /** One note: frequency (optionally gliding), start offset and length in seconds, wave type and volume. */
  function note(ac, dest, f, at, len, type, gain, glideTo) {
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, at);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, at + len);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + Math.min(0.02, len / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g).connect(dest);
    o.start(at);
    o.stop(at + len + 0.02);
  }

  /** Short tones for things happening in the office: [frequency, start, length, wave, volume, glide to]. */
  const TONES = {
    call: [[660, 0, 0.16, 'sine', 0.05, 990], [990, 0.18, 0.12, 'sine', 0.045]],
    report: [[880, 0, 0.09, 'triangle', 0.06], [660, 0.1, 0.16, 'triangle', 0.06]],
    commit: [[330, 0, 0.07, 'triangle', 0.08], [495, 0.08, 0.16, 'triangle', 0.06]],
    push: [[220, 0, 0.38, 'sawtooth', 0.018, 880], [1320, 0.36, 0.12, 'sine', 0.03]],
    compact: [[587, 0, 0.26, 'triangle', 0.05, 392]],
    pass: [[523, 0, 0.09, 'sine', 0.05], [659, 0.09, 0.09, 'sine', 0.05], [784, 0.18, 0.18, 'sine', 0.05]],
    fail: [[392, 0, 0.14, 'square', 0.025], [311, 0.15, 0.24, 'square', 0.025]],
    arrive: [[587, 0, 0.1, 'sine', 0.045], [784, 0.11, 0.16, 'sine', 0.045]],
    bye: [[784, 0, 0.12, 'sine', 0.045], [587, 0.13, 0.22, 'sine', 0.045]],
  };
  const lastTone = {};
  function tone(kind) {
    if (firstSync || features.muted || !features.actionTones || !TONES[kind]) return;
    const t = now();
    if (t - (lastTone[kind] || 0) < 300) return; // a burst of events: one tone
    lastTone[kind] = t;
    const ac = audioCtx();
    if (!ac) return;
    const t0 = ac.currentTime + 0.01;
    for (const [f, at, len, type, gain, glide] of TONES[kind]) note(ac, master, f, t0 + at, len, type, gain, glide);
  }

  /**
   * Background music: a soft lo-fi loop made on the fly. Four chords (Cmaj7, Am7, Fmaj7, G7), a warm
   * pad, a bass note on beats 1 and 3, and a sparse pentatonic melody. Very quiet, off by default.
   */
  const music = {
    timer: null,
    out: null,
    nextAt: 0,
    bar: 0,
    CHORDS: [
      [130.81, 164.81, 196.0, 246.94],
      [110.0, 130.81, 164.81, 196.0],
      [87.31, 110.0, 130.81, 164.81],
      [98.0, 123.47, 146.83, 174.61],
    ],
    MELODY: [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5],
    BAR: 2.4,
    start() {
      if (this.timer) return;
      const ac = audioCtx();
      if (!ac) return;
      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1800;
      this.out = ac.createGain();
      this.out.gain.setValueAtTime(0.0001, ac.currentTime);
      this.out.gain.exponentialRampToValueAtTime(0.55, ac.currentTime + 2);
      this.out.connect(filter).connect(master);
      this.nextAt = ac.currentTime + 0.1;
      this.timer = setInterval(() => this.schedule(), 250);
      this.schedule();
    },
    stop() {
      if (!this.timer) return;
      clearInterval(this.timer);
      this.timer = null;
      const out = this.out;
      this.out = null;
      if (out && audio) {
        out.gain.cancelScheduledValues(audio.currentTime);
        out.gain.setValueAtTime(Math.max(0.0001, out.gain.value), audio.currentTime);
        out.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.6);
        setTimeout(() => out.disconnect(), 800);
      }
    },
    schedule() {
      const ac = audio;
      if (!ac || !this.out) return;
      while (this.nextAt < ac.currentTime + 1.2) {
        const at = this.nextAt;
        const chord = this.CHORDS[this.bar % 4];
        const beat = this.BAR / 4;
        for (const f of chord) note(ac, this.out, f * 2, at, this.BAR * 0.95, 'triangle', 0.012);
        note(ac, this.out, chord[0] / 2, at, beat * 1.6, 'sine', 0.05);
        note(ac, this.out, chord[0] / 2, at + beat * 2, beat * 1.6, 'sine', 0.04);
        for (let b = 0; b < 8; b++) {
          if (Math.random() < 0.38) {
            const f = this.MELODY[Math.floor(Math.random() * this.MELODY.length)];
            note(ac, this.out, f, at + (b * beat) / 2, beat * 0.9, 'sine', 0.018);
          }
        }
        this.nextAt += this.BAR;
        this.bar++;
      }
    },
  };
  function updateMusic() {
    if (features.music && !features.muted) music.start();
    else music.stop();
  }

  function chime(kind) {
    if (features.muted || !features.sound) return;
    try {
      audio = audioCtx();
      if (!audio) return;
      const t0 = audio.currentTime;
      const notes = kind === 'attention' ? [880, 1175] : [660, 880];
      notes.forEach((f, i) => {
        const o = audio.createOscillator();
        const g = audio.createGain();
        o.type = 'square';
        o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0 + i * 0.12);
        g.gain.exponentialRampToValueAtTime(kind === 'attention' ? 0.06 : 0.03, t0 + i * 0.12 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.12 + 0.11);
        o.connect(g).connect(master);
        o.start(t0 + i * 0.12);
        o.stop(t0 + i * 0.12 + 0.12);
      });
    } catch {
      // Audio may be unavailable; ignore.
    }
  }

  const prevStatus = new Map();
  function soundForChanges(list) {
    let attention = false;
    let done = false;
    for (const a of list) {
      const before = prevStatus.get(a.id);
      if (before !== undefined && before !== a.status) {
        if (a.status === 'permission' || a.status === 'question') attention = true;
        else if (a.status === 'idle' && (before === 'tool' || before === 'thinking')) done = true;
      }
    }
    prevStatus.clear();
    for (const a of list) prevStatus.set(a.id, a.status);
    if (attention) chime('attention');
    else if (done) chime('done');
  }

  // Speaker button: mute or unmute every sound (chimes, tones, music) in one click.
  const soundBtn = document.getElementById('sound');
  const SPEAKER = (muted) =>
    '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M2 6h3l4-3.5v11L5 10H2z"/>' +
    (muted
      ? '<path d="M11 5.5l4 5m0-5l-4 5" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round"/>'
      : '<path d="M11 5.5c1 .7 1.5 1.6 1.5 2.5s-.5 1.8-1.5 2.5M12.5 3.5c1.7 1.2 2.5 2.8 2.5 4.5s-.8 3.3-2.5 4.5" stroke="currentColor" stroke-width="1.3" fill="none" stroke-linecap="round"/>') +
    '</svg>';
  function renderSound() {
    const silent = features.muted || numbers.volume === 0;
    soundBtn.innerHTML = SPEAKER(silent);
    soundBtn.classList.toggle('off', silent);
    soundBtn.title = features.muted
      ? 'Sounds muted. Click to unmute'
      : `Mute all sounds (volume ${numbers.volume}%; scroll here to change)`;
    soundBtn.setAttribute('aria-label', soundBtn.title);
    soundBtn.setAttribute('aria-pressed', String(features.muted));
  }
  soundBtn.onclick = () => {
    setFeature('muted', !features.muted);
    if (!features.muted) chime('done');
  };

  /** Change the volume here at once; save it to the VS Code settings once it settles. */
  let volumeSaveTimer = 0;
  let volumeChangedAt = -1e9;
  function setVolume(v, preview) {
    numbers.volume = Math.max(0, Math.min(100, Math.round(v)));
    volumeChangedAt = now();
    applyVolume();
    renderSound();
    const out = settingsMenu && settingsMenu.querySelector('.volume-value');
    if (out) out.textContent = numbers.volume + '%';
    clearTimeout(volumeSaveTimer);
    volumeSaveTimer = setTimeout(() => vscode.postMessage({ type: 'setNumber', key: 'volume', value: numbers.volume }), 400);
    if (preview && !features.muted) previewVolume();
  }
  let lastPreview = 0;
  function previewVolume() {
    const t = now();
    if (t - lastPreview < 180) return;
    lastPreview = t;
    const ac = audioCtx();
    if (ac) note(ac, master, 880, ac.currentTime + 0.01, 0.09, 'sine', 0.05);
  }
  // Scroll over the speaker: volume up or down in steps of 5.
  soundBtn.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (features.muted) setFeature('muted', false);
      setVolume(numbers.volume + (e.deltaY < 0 ? 5 : -5), true);
    },
    { passive: false },
  );

  // Pop out: run the office in a VS Code window of its own, or move it back to the panel.
  const popBtn = document.getElementById('popBtn');
  if (popBtn) {
    const inWindow = document.body.dataset.host === 'window';
    popBtn.innerHTML = inWindow
      ? '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.3" d="M2.5 2.5h11v11h-11z"/><path fill="currentColor" d="M3 9.5h10v3.5H3z"/></svg>'
      : '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.3" d="M5.5 2.5h8v8h-8zM10.5 10.5v3h-8v-8h3"/></svg>';
    popBtn.title = inWindow ? 'Move the office back to the panel' : 'Open the office in a window of its own';
    popBtn.setAttribute('aria-label', popBtn.title);
    popBtn.onclick = () => vscode.postMessage({ type: inWindow ? 'dock' : 'popOut' });
  }

  // ------------------------------------------------------------------ settings menu

  const FEATURE_ITEMS = [
    { section: 'Sound' },
    { key: 'volume', kind: 'volume', name: 'Volume', desc: 'Chimes, tones and music' },
    { key: 'sound', name: 'Chime when an agent needs you', desc: 'Approvals, questions and finished turns' },
    { key: 'actionTones', name: 'Action tones', desc: 'Calls, reports, commits, pushes and test results' },
    { key: 'music', name: 'Background music', desc: 'A quiet lo-fi loop' },
    { section: 'Office' },
    { key: 'speechBubbles', name: 'Speech bubbles', desc: '“Hey devops agent, I need you!”, “I’m done ✓”…' },
    { key: 'leadTable', name: 'Leads table', desc: 'Session leads sit together at their own table' },
    { key: 'leadWaitMinutes', kind: 'leadWait', name: 'Lead waits for more work', desc: 'Stays at the desk after finishing, then takes a coffee break' },
    { key: 'dayNight', name: 'Day and night', desc: 'Sky and lights follow your clock' },
    { key: 'effects', name: 'Paper planes, rockets and confetti', desc: 'Calls, reports and pushes fly across the office; passing tests get confetti' },
    { key: 'pet', name: 'Office cat', desc: 'Pixel wanders, naps and cheers when tests pass' },
    { key: 'seasons', name: 'Seasonal decorations', desc: 'Lights, hats, plants and weather in the windows for the time of year (set pixelOffice.season to pick one)' },
    { key: 'games', name: 'Playable lounge games', desc: 'Click the dart board or the ping-pong table to play; drag back from the pool cue ball to shoot' },
    { key: 'hoops', name: 'Hoop in the lounge', desc: 'Drag back from the ball and let go to shoot; click the hoop for a 30-second shootout' },
    { key: 'showExternalSessions', name: 'Sessions started elsewhere', desc: 'Claude Code chat tabs and other terminals' },
    { section: 'Control' },
    { key: 'approveFromOffice', name: 'Approve from the office', desc: 'Answer permission requests here. While the office is visible, Claude waits up to 30 s for you before asking in the chat. Needs the hooks' },
    { section: 'Claude Code' },
    { key: 'showOnSessionStart', name: 'Show the office when a session starts', desc: 'Without taking focus. In the panel, sessions started in a terminal are skipped' },
  ];
  const settingsBtn = document.getElementById('settingsBtn');
  const settingsMenu = document.getElementById('settingsMenu');

  /** Apply a switch here at once, then save it to the VS Code settings. */
  function setFeature(key, on) {
    if (!(key in features)) return;
    features[key] = !!on;
    applyFeatures();
    vscode.postMessage({ type: 'setFeature', key, on: !!on });
  }

  function applyFeatures() {
    refreshSeason();
    renderSound();
    updateMusic();
    if (!features.speechBubbles) for (const a of actors.values()) (a.speech = null), (a.speechQueue.length = 0);
    if (!features.effects) planes.length = 0;
    applyVolume();
    if (settingsMenu && !settingsMenu.hidden) {
      // Rebuild only for a real change: rebuilding under a dragged volume slider would drop the drag.
      if (menuSig() !== renderedMenuSig) renderSettingsMenu();
      else {
        const slider = settingsMenu.querySelector('.volume-slider');
        if (slider && document.activeElement !== slider) slider.value = String(numbers.volume);
        const out = settingsMenu.querySelector('.volume-value');
        if (out) out.textContent = numbers.volume + '%';
      }
    }
  }
  const menuSig = () => JSON.stringify(features) + '|' + numbers.leadWaitMinutes + '|' + slashCommand;
  let renderedMenuSig = '';
  function renderSettingsMenu() {
    renderedMenuSig = menuSig();
    settingsMenu.innerHTML = '<div class="menu-title">Pixel HQ</div>';
    for (const item of FEATURE_ITEMS) {
      if (item.section) {
        const h = document.createElement('div');
        h.className = 'menu-section';
        h.textContent = item.section + (item.section === 'Sound' && features.muted ? ' · muted' : '');
        settingsMenu.appendChild(h);
        continue;
      }
      if (item.kind) {
        settingsMenu.appendChild(numberRow(item));
        continue;
      }
      const on = !!features[item.key];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'feature-row' + (features.muted && ['sound', 'actionTones', 'music'].includes(item.key) ? ' dim' : '');
      b.setAttribute('role', 'menuitemcheckbox');
      b.setAttribute('aria-checked', String(on));
      b.innerHTML = `<div class="feature-text"><div class="feature-name">${escapeHtml(item.name)}</div><div class="feature-desc">${escapeHtml(item.desc)}${item.key === 'leadTable' ? ' (reloads the office)' : ''}</div></div><span class="switch${on ? ' on' : ''}" aria-hidden="true"></span>`;
      b.onclick = (e) => {
        e.stopPropagation();
        setFeature(item.key, !features[item.key]);
        if (item.key === 'actionTones' && features.actionTones) tone('arrive');
        if (item.key === 'sound' && features.sound) chime('done');
        renderSettingsMenu();
        const again = settingsMenu.querySelectorAll('.feature-row')[FEATURE_ITEMS.filter((x) => x.key).indexOf(item)];
        if (again) again.focus();
      };
      settingsMenu.appendChild(b);
    }
    const slash = document.createElement('button');
    slash.type = 'button';
    slash.className = 'menu-link';
    slash.textContent = slashCommand ? 'Remove /pixel-hq from Claude Code' : 'Add /pixel-hq to Claude Code…';
    slash.title = 'Type /pixel-hq in Claude Code to show the office (or /pixel-hq window, dock, report, record)';
    slash.onclick = () => {
      settingsMenu.hidden = true;
      vscode.postMessage({ type: slashCommand ? 'uninstallSlashCommand' : 'installSlashCommand' });
    };
    settingsMenu.appendChild(slash);
    const rep = document.createElement('button');
    rep.type = 'button';
    rep.className = 'menu-link';
    rep.textContent = "Today's report…";
    rep.onclick = () => {
      settingsMenu.hidden = true;
      openReport();
    };
    settingsMenu.appendChild(rep);
    const all = document.createElement('button');
    all.type = 'button';
    all.className = 'menu-link';
    all.textContent = 'All settings…';
    all.onclick = () => {
      settingsMenu.hidden = true;
      vscode.postMessage({ type: 'openSettings' });
    };
    settingsMenu.appendChild(all);
  }

  const LEAD_WAITS = [0, 1, 2, 5, 10, 15, 30];

  /** A settings row with a slider (volume) or a choice of minutes (lead wait) instead of a switch. */
  function numberRow(item) {
    const row = document.createElement('div');
    row.className = 'feature-row number-row' + (item.kind === 'volume' && features.muted ? ' dim' : '');
    row.dataset.key = item.key;
    const text = `<div class="feature-text"><div class="feature-name">${escapeHtml(item.name)}</div><div class="feature-desc">${escapeHtml(item.desc)}</div></div>`;
    if (item.kind === 'volume') {
      row.classList.add('volume-row');
      row.innerHTML =
        text +
        `<input type="range" class="volume-slider" min="0" max="100" step="5" value="${numbers.volume}" aria-label="Volume" tabindex="0"><span class="volume-value">${numbers.volume}%</span>`;
      const slider = row.querySelector('input');
      slider.addEventListener('input', () => {
        if (features.muted) {
          // Moving the slider unmutes, without rebuilding the menu under the drag.
          features.muted = false;
          renderedMenuSig = menuSig();
          updateMusic();
          vscode.postMessage({ type: 'setFeature', key: 'muted', on: false });
          settingsMenu.querySelectorAll('.feature-row.dim').forEach((r) => r.classList.remove('dim'));
          const head = [...settingsMenu.querySelectorAll('.menu-section')].find((h) => h.textContent.startsWith('Sound'));
          if (head) head.textContent = 'Sound';
        }
        setVolume(Number(slider.value), true);
      });
      slider.addEventListener('click', (e) => e.stopPropagation());
    } else {
      const cur = numbers.leadWaitMinutes;
      const opts = LEAD_WAITS.includes(cur) ? LEAD_WAITS : [...LEAD_WAITS, cur].sort((a, b) => a - b);
      row.innerHTML =
        text +
        `<select class="number-select" aria-label="${escapeHtml(item.name)}">${opts
          .map((m) => `<option value="${m}"${m === cur ? ' selected' : ''}>${m === 0 ? 'Off' : m + ' min'}</option>`)
          .join('')}</select>`;
      const sel = row.querySelector('select');
      sel.addEventListener('click', (e) => e.stopPropagation());
      sel.addEventListener('change', () => {
        numbers.leadWaitMinutes = Number(sel.value);
        vscode.postMessage({ type: 'setNumber', key: 'leadWaitMinutes', value: numbers.leadWaitMinutes });
      });
    }
    return row;
  }

  settingsBtn.onclick = (e) => {
    e.stopPropagation();
    if (!settingsMenu.hidden) {
      settingsMenu.hidden = true;
      return;
    }
    if (!layoutMenu.hidden) layoutMenu.hidden = true;
    renderSettingsMenu();
    settingsMenu.hidden = false;
    const r = settingsBtn.getBoundingClientRect();
    settingsMenu.style.top = r.bottom + 4 + 'px';
    settingsMenu.style.left = Math.max(4, Math.min(window.innerWidth - settingsMenu.offsetWidth - 4, r.right - settingsMenu.offsetWidth)) + 'px';
    const first = settingsMenu.querySelector('.feature-row');
    if (first) first.focus();
  };
  settingsBtn.setAttribute('aria-haspopup', 'true');
  document.addEventListener('click', (e) => {
    if (!settingsMenu.hidden && !settingsMenu.contains(e.target)) settingsMenu.hidden = true;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !settingsMenu.hidden) {
      settingsMenu.hidden = true;
      settingsBtn.focus();
    }
  });

  // Orientation switch: Auto → Wide → Stacked. The icon shows the arrangement in use; "A" marks auto.
  const orientBtn = document.getElementById('orientBtn');
  const ORIENT_ICON = {
    wide: '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><rect x="1" y="4" width="8" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="10.5" y="4" width="4.5" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
    stacked: '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="1" width="10" height="7" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="4" y="9.5" width="8" height="5.5" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  };
  const ORIENT_LABEL = { auto: 'Auto', wide: 'Wide: office and lounge side by side', stacked: 'Stacked: office above the lounge' };
  function renderOrientation() {
    if (!orientBtn) return;
    orientBtn.innerHTML = ORIENT_ICON[view.id] + (orientation === 'auto' ? '<span class="orient-auto">A</span>' : '');
    const now = orientation === 'auto' ? `Auto (${view.id === 'stacked' ? 'stacked' : 'wide'} for this pane's shape)` : ORIENT_LABEL[orientation];
    orientBtn.title = `Orientation: ${now}. Click to switch`;
    orientBtn.setAttribute('aria-label', orientBtn.title);
  }
  function setOrientation(o) {
    if (!ORIENTATIONS.includes(o) || o === orientation) return;
    orientation = o;
    renderOrientation();
    checkRoomPlan();
  }
  if (orientBtn) {
    orientBtn.onclick = () => {
      const next = ORIENTATIONS[(ORIENTATIONS.indexOf(orientation) + 1) % ORIENTATIONS.length];
      setOrientation(next); // switch at once, then save it
      vscode.postMessage({ type: 'setOrientation', orientation: next });
    };
  }
  renderOrientation();
  const hooksBtn = document.getElementById('hooks');
  hooksBtn.onclick = () => vscode.postMessage({ type: 'installHooks' });

  // ------------------------------------------------------------------ layout menu

  const layoutBtn = document.getElementById('layoutBtn');
  const layoutMenu = document.getElementById('layoutMenu');
  const LAYOUTS = [
    { id: 'teamTables', name: 'Team tables', desc: 'Two shared 4-seat tables · 8 seats per department' },
    { id: 'bullpen', name: 'Bullpen', desc: 'Three team tables · 12 seats per department, for big teams' },
    { id: 'desks', name: 'Desks', desc: 'One desk each · 3 seats per department' },
    { id: 'cubicles', name: 'Cubicles', desc: 'Desks with partition walls · 3 seats per department' },
  ];

  /** A tiny floor plan of the office in this layout, coloured by department. */
  function layoutPreview(id) {
    const c = document.createElement('canvas');
    c.width = 86;
    c.height = 44;
    const g = c.getContext('2d');
    const R = (x, y, w, h, col) => {
      g.fillStyle = col;
      g.fillRect(x, y, w, h);
    };
    R(0, 0, 86, 44, '#c4956a');
    R(0, 0, 86, 6, '#e6dac4');
    for (let col = 0; col < DESK_COLS; col++) {
      const d = departments[col];
      const x = 3 + col * 17;
      if (d) {
        g.globalAlpha = 0.3;
        R(x - 1, 7, 15, 36, d.color);
        g.globalAlpha = 1;
        R(x, 2, 13, 3, d.color);
      }
      if (id === 'desks' || id === 'cubicles') {
        for (let r = 0; r < DESK_ROWS; r++) {
          const y = 9 + r * 11;
          if (id === 'cubicles') {
            R(x, y - 1, 13, 9, '#737b90');
            R(x, y - 1, 13, 1, d ? d.color : '#c3c8d4');
            R(x + 1, y, 11, 7, '#c4956a');
          }
          R(x + 4, y, 4, 3, '#5a6a8a'); // sitter
          R(x + 2, y + 3, 8, 4, '#8a5a32'); // desk
        }
      } else {
        for (const y of id === 'bullpen' ? [10, 22, 34] : [11, 28]) {
          R(x + 2, y - 3, 3, 3, '#5a6a8a');
          R(x + 7, y - 3, 3, 3, '#5a6a8a');
          R(x + 1, y, 11, 5, '#8a5a32');
          R(x + 1, y + 2, 11, 1, d ? d.color : '#6b4a2a');
          R(x + 2, y + 5, 3, 3, '#3f4a63');
          R(x + 7, y + 5, 3, 3, '#3f4a63');
        }
      }
    }
    if (LEAD) {
      // the leads table along the bottom
      g.globalAlpha = 0.85;
      R(6, 38, 74, 6, '#6e2f3d');
      g.globalAlpha = 1;
      for (let i = 0; i < 6; i++) R(14 + i * 11, 38, 3, 2, '#f2c14e');
      R(10, 40, 66, 3, '#8a5a32');
      R(10, 41, 66, 1, '#d4a94e');
    }
    return c;
  }

  function renderLayoutMenu() {
    layoutMenu.innerHTML = '<div class="menu-title">Office layout</div>';
    for (const l of LAYOUTS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'layout-option' + (l.id === LAYOUT ? ' current' : '');
      b.setAttribute('aria-pressed', String(l.id === LAYOUT));
      b.appendChild(layoutPreview(l.id));
      const text = document.createElement('div');
      text.innerHTML = `<div class="layout-name">${escapeHtml(l.name)}${l.id === LAYOUT ? ' <span>✓ current</span>' : ''}</div><div class="layout-desc">${escapeHtml(l.desc)}</div>`;
      b.appendChild(text);
      b.onclick = () => {
        layoutMenu.hidden = true;
        if (l.id !== LAYOUT) vscode.postMessage({ type: 'setLayout', layout: l.id });
      };
      layoutMenu.appendChild(b);
    }
  }

  layoutBtn.onclick = (e) => {
    e.stopPropagation();
    if (!layoutMenu.hidden) {
      layoutMenu.hidden = true;
      return;
    }
    renderLayoutMenu();
    settingsMenu.hidden = true;
    layoutMenu.hidden = false;
    const r = layoutBtn.getBoundingClientRect();
    layoutMenu.style.top = r.bottom + 4 + 'px';
    layoutMenu.style.left = Math.max(4, Math.min(window.innerWidth - layoutMenu.offsetWidth - 4, r.right - layoutMenu.offsetWidth)) + 'px';
    const current = layoutMenu.querySelector('.layout-option.current');
    if (current) current.focus();
  };
  document.addEventListener('click', (e) => {
    if (!layoutMenu.hidden && !layoutMenu.contains(e.target)) layoutMenu.hidden = true;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !layoutMenu.hidden) {
      layoutMenu.hidden = true;
      layoutBtn.focus();
    }
  });

  // ------------------------------------------------------------------ agent card

  /**
   * Clicking a lead (or one of its team) opens its card: open its terminal or chat, send it a message,
   * stop it, and answer a permission request that is waiting for the office.
   */
  const cardEl = document.getElementById('agentCard');
  let card = null; // { actor, x, y, sig, answered, noticeTimer }
  const OPEN_LABEL = { terminal: 'Open terminal', chat: 'Open chat', none: 'Open' };

  function openCard(actor, e) {
    if (!actor || !actor.view || !cardEl) return;
    tip.hidden = true;
    settingsMenu.hidden = true;
    layoutMenu.hidden = true;
    card = { actor, x: e.clientX, y: e.clientY, sig: '', answered: null, noticeTimer: 0 };
    cardEl.innerHTML = `<div class="card-top"></div>
      <form class="card-msg"><input type="text" maxlength="4000" aria-label="Message"><button type="submit" class="primary">Send</button></form>
      <div class="card-note" aria-live="polite"></div>`;
    cardEl.querySelector('.card-msg').onsubmit = (ev) => {
      ev.preventDefault();
      const input = cardEl.querySelector('.card-msg input');
      const text = input.value.trim();
      if (!text || !card) return;
      vscode.postMessage({ type: 'sendPrompt', id: card.actor.id, text });
      if (card.actor.view.channel === 'terminal') say(card.actor, 'You: ' + text, 'you');
      input.value = '';
    };
    cardEl.hidden = false;
    renderCardTop(true);
    placeCard();
    const focus = cardEl.querySelector('[data-act="allow"]') || cardEl.querySelector('.card-msg input:not([disabled])');
    if (focus) focus.focus();
  }

  function closeCard() {
    if (!card) return;
    clearTimeout(card.noticeTimer);
    card = null;
    cardEl.hidden = true;
  }

  function placeCard() {
    const w = cardEl.offsetWidth;
    const h = cardEl.offsetHeight;
    // Keep it over the office: the bottom of the window may hold other controls.
    const r = canvas.getBoundingClientRect();
    const bottom = Math.min(window.innerHeight, r.bottom > 0 ? r.bottom : window.innerHeight);
    let x = card.x + 14;
    if (x + w > window.innerWidth - 6) x = card.x - 14 - w;
    cardEl.style.left = Math.max(6, x) + 'px';
    cardEl.style.top = Math.max(6, Math.min(bottom - h - 6, card.y - 30)) + 'px';
    card.h = h;
  }

  function cardApproval(v) {
    const ap = v.approval;
    return ap && ap.until > Date.now() && (!card || card.answered !== ap.id) ? ap : null;
  }

  function renderCardTop(force) {
    const a = card.actor;
    const v = a.view;
    const ap = cardApproval(v);
    const busy = BUSY.has(v.status);
    const sig = JSON.stringify([v.name, v.status, v.label, v.detail, v.channel, ap && ap.id, features.approveFromOffice, v.todos, v.receipt && v.receipt.at, (v.delegations || []).map((d) => d.status)]);
    if (!force && sig === card.sig) return;
    card.sig = sig;
    const waiting = v.status === 'permission' || v.status === 'question';
    let html = `<div class="card-head"><span class="lead-badge">★</span><span class="card-name">${escapeHtml(v.name)}</span><button type="button" class="card-x" data-act="close" aria-label="Close" title="Close (Esc)">×</button></div>
      <div class="tip-status ${v.status}">${escapeHtml(v.label)}${v.detail ? ' · ' + escapeHtml(v.detail) : ''}</div>`;
    if (ap) {
      html += `<div class="approval"><div class="approval-title">🔔 Wants to use <b>${escapeHtml(ap.tool)}</b></div>${ap.detail ? `<code>${escapeHtml(ap.detail)}</code>` : ''}
        <div class="approval-btns"><button type="button" class="primary" data-act="allow">Allow</button><button type="button" data-act="deny">Deny</button><button type="button" data-act="stop-deny" title="Deny it and end Claude's turn">Deny &amp; stop</button></div>
        <div class="approval-foot"><button type="button" class="link" data-act="ask">Answer in the chat instead</button><span class="countdown"></span></div></div>`;
    } else if (waiting) {
      const where = v.channel === 'terminal' ? 'its terminal' : v.channel === 'chat' ? 'its chat' : 'the terminal it runs in';
      const tipText = v.status === 'permission' && !features.approveFromOffice ? ' Or turn on <b>Approve from the office</b> in ⚙ to answer here next time.' : '';
      html += `<div class="card-hint">${v.status === 'question' ? 'It has a question for you.' : 'It needs your approval.'} Answer in ${where}.${tipText}</div>`;
    }
    html += cardTasks(v) + cardReceipt(v);
    html += `<div class="card-actions"><button type="button" data-act="chat" title="Show the conversation">💬 Chat</button><button type="button" data-act="open"${v.channel === 'none' ? ' disabled title="It runs in a terminal outside Pixel HQ"' : ''}>${OPEN_LABEL[v.channel] || 'Open'}</button>`;
    if (busy && v.channel !== 'none') html += `<button type="button" data-act="stop" title="${v.channel === 'terminal' ? 'Press Esc in its terminal' : 'Opens its chat: press Esc there'}">■ Stop</button>`;
    html += '</div>';
    cardEl.querySelector('.card-top').innerHTML = html;
    const input = cardEl.querySelector('.card-msg input');
    const send = cardEl.querySelector('.card-msg button');
    input.placeholder =
      v.channel === 'terminal' ? `Message ${v.name}…` : v.channel === 'chat' ? `Message ${v.name} (opens its chat)…` : 'Runs outside Pixel HQ: no messages';
    input.disabled = send.disabled = v.channel === 'none';
    updateCardCountdown();
    if (card.h !== undefined && card.h !== cardEl.offsetHeight) placeCard();
  }

  /** "📋 2 of 5 done · now: Fix the bug", or the helpers' tasks when there is no to-do list. */
  function cardTasks(v) {
    const todos = v.todos || [];
    if (todos.length) {
      const done = todos.filter((x) => x.status === 'done').length;
      const cur = todos.find((x) => x.status === 'active');
      return `<div class="card-line">📋 ${done} of ${todos.length} tasks done${cur ? ' · now: ' + escapeHtml(trunc(cur.text, 48)) : ''}</div>`;
    }
    const busy = (v.delegations || []).filter((d) => d.status === 'active');
    return busy.length ? `<div class="card-line">📋 ${busy.length} helper${busy.length === 1 ? '' : 's'} at work: ${escapeHtml(trunc(busy.map((d) => d.task).join(', '), 60))}</div>` : '';
  }

  /** The last turn's receipt: files changed with lines added and removed; a click opens the change. */
  function cardReceipt(v) {
    const r = v.receipt;
    if (!r || !r.files.length) return '';
    const name = (p) => p.split(/[\\/]/).pop();
    const rows = r.files
      .slice(0, 5)
      .map((f) => {
        const delta = f.created ? `<span class="add">new +${f.added}</span>` : f.rewritten ? `<span class="add">rewritten</span>` : `<span class="add">+${f.added}</span> <span class="del">−${f.removed}</span>`;
        return `<button type="button" class="receipt-file" data-act="file" data-path="${escapeHtml(f.path)}" title="${escapeHtml(f.path)}: open the change"><span class="fname">${escapeHtml(name(f.path))}</span>${delta}</button>`;
      })
      .join('');
    const more = r.files.length > 5 ? `<div class="receipt-more">…and ${r.files.length - 5} more</div>` : '';
    return `<div class="card-receipt"><div class="receipt-h">🧾 Last turn · ${r.files.length} file${r.files.length === 1 ? '' : 's'} · <span class="add">+${r.added}</span> <span class="del">−${r.removed}</span> · ${ago(r.at)}</div>${rows}${more}</div>`;
  }

  function refreshCard() {
    if (!card) return;
    const actor = actors.get(card.actor.id);
    if (!actor || actor.leaving || !actor.view) return closeCard();
    card.actor = actor;
    renderCardTop(false);
  }

  /** Seconds left before the request goes to the chat; the block goes when time is up. */
  function updateCardCountdown() {
    if (!card) return;
    const ap = card.actor.view && card.actor.view.approval;
    const el = cardEl.querySelector('.countdown');
    if (!ap || !el) return;
    const left = Math.ceil((ap.until - Date.now()) / 1000);
    if (left <= 0) return renderCardTop(true);
    el.textContent = `${left} s left`;
    el.title = `After ${left} s the question appears in its chat as usual`;
  }

  function showCardNotice(text) {
    if (!card || !text) return;
    const note = cardEl.querySelector('.card-note');
    note.textContent = text;
    clearTimeout(card.noticeTimer);
    card.noticeTimer = setTimeout(() => (note.textContent = ''), 5000);
  }

  if (cardEl) {
    cardEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || !card || b.disabled) return;
      const a = card.actor;
      const act = b.dataset.act;
      if (act === 'close') return closeCard();
      if (act === 'chat') {
        openChat(a.id);
        return closeCard();
      }
      if (act === 'open') {
        vscode.postMessage({ type: 'focus', id: a.id });
        return closeCard();
      }
      if (act === 'stop') {
        vscode.postMessage({ type: 'stop', id: a.id });
        return;
      }
      if (act === 'file') {
        vscode.postMessage({ type: 'openFileChange', path: b.dataset.path });
        return;
      }
      const ap = a.view.approval;
      if (!ap) return;
      const decision = { allow: 'allow', deny: 'deny', 'stop-deny': 'stop', ask: 'ask' }[act];
      if (!decision) return;
      vscode.postMessage({ type: 'decide', id: a.id, requestId: ap.id, decision });
      card.answered = ap.id;
      if (chat && chat.id === a.id) {
        chat.answered = ap.id;
        refreshChat(true);
      }
      const reply = { allow: 'Thanks! Going ahead', deny: "OK, I won't", stop: 'OK, stopping here', ask: 'Asking in the chat' }[decision];
      say(a, reply, decision === 'allow' ? 'done' : 'reply');
      renderCardTop(true);
      if (decision === 'ask') vscode.postMessage({ type: 'focus', id: a.id });
    });
    document.addEventListener('click', (e) => {
      // The path, not contains(): a card button may already be gone after the card re-rendered.
      const path = e.composedPath();
      if (card && !path.includes(cardEl) && e.target !== canvas && !path.some((n) => n.id === 'chips')) closeCard();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && card) closeCard();
    });
  }

  // ------------------------------------------------------------------ chat window

  /**
   * A lead's conversation, read from its transcript by the extension: your prompts, its replies, and its tool
   * calls folded into "N steps" groups. Docked in the corner, collapsed to its title bar, or expanded over the
   * office. Messages go out the same way as from the card: typed into its terminal, or its chat tab opened.
   */
  const chatEl = document.getElementById('chatWin');
  const CHAT_ENTRY_LIMIT = 400;
  let chat = null; // { id, mode, entries, tools: Map, pending: [], unread, sig, gone }
  let chatRestore = (vscode.getState() || {}).chat || null; // reopen after a reload, once the agent is known

  function saveChatState() {
    vscode.setState({ ...(vscode.getState() || {}), chat: chat ? { id: chat.id, mode: chat.mode } : null });
  }

  const TOOL_ICON = {
    Read: '📄', Edit: '✏️', MultiEdit: '✏️', Write: '✏️', NotebookEdit: '✏️', Bash: '⌨️', PowerShell: '⌨️',
    Grep: '🔍', Glob: '🔍', LS: '🔍', ToolSearch: '🔍', WebFetch: '🌐', WebSearch: '🌐', Agent: '👥', Task: '👥',
    Skill: '✦', TodoWrite: '📝', TaskCreate: '📝', TaskUpdate: '📝', AskUserQuestion: '❓', ExitPlanMode: '📋',
  };
  const toolIcon = (name) => TOOL_ICON[name] || (name.startsWith('mcp__') ? '🔌' : '•');

  /** A light Markdown subset: code blocks, inline code, bold and headings. Everything else stays as text. */
  function chatMarkdown(text) {
    const parts = String(text).split('```');
    return parts
      .map((part, i) => {
        if (i % 2) {
          const body = part.replace(/^[\w+-]*\n/, ''); // drop the language tag
          return `<pre><code>${escapeHtml(body.replace(/\n$/, ''))}</code></pre>`;
        }
        // The line breaks next to a code block would show as blank lines (the bubble keeps line breaks).
        if (i > 0) part = part.replace(/^\n/, '');
        if (i < parts.length - 1) part = part.replace(/\n$/, '');
        return escapeHtml(part)
          .replace(/`([^`\n]+)`/g, '<code>$1</code>')
          .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
          .replace(/^#{1,6} +(.+)$/gm, '<b class="md-h">$1</b>');
      })
      .join('');
  }

  const chatTime = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  function openChat(id, mode) {
    if (!chatEl) return;
    if (chat && chat.id === id) {
      setChatMode(mode || (chat.mode === 'collapsed' ? 'docked' : chat.mode));
      return;
    }
    if (chat) vscode.postMessage({ type: 'closeChat', id: chat.id });
    chat = { id, mode: mode || (chat && chat.mode !== 'collapsed' ? chat.mode : 'docked'), entries: [], tools: new Map(), pending: [], unread: 0, sig: '', gone: false, loading: true };
    chatEl.innerHTML = `<div class="chat-head" title="Click to collapse or expand">
        <span class="chat-title"></span><span class="chat-sub"></span><span class="chat-badge" hidden></span>
        <button type="button" class="chat-btn" data-c="collapse"></button>
        <button type="button" class="chat-btn" data-c="expand"></button>
        <button type="button" class="chat-btn" data-c="close" title="Close the chat" aria-label="Close the chat">×</button>
      </div>
      <div class="chat-log" role="log" aria-live="polite"><div class="chat-empty">Loading the conversation…</div></div>
      <button type="button" class="chat-jump" data-c="jump" hidden>↓ New messages</button>
      <div class="chat-live"></div>
      <form class="chat-form"><textarea rows="1" maxlength="4000" aria-label="Message"></textarea><button type="submit" class="primary">Send</button></form>
      <div class="chat-note" aria-live="polite"></div>`;
    const log = chatEl.querySelector('.chat-log');
    log.addEventListener('scroll', () => {
      if (chatAtBottom()) {
        chat.unread = 0;
        chatEl.querySelector('.chat-jump').hidden = true;
        renderChatBadge();
      }
    });
    const ta = chatEl.querySelector('textarea');
    ta.addEventListener('input', () => {
      ta.style.height = 'auto';
      ta.style.height = Math.min(120, ta.scrollHeight) + 'px';
    });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        chatEl.querySelector('.chat-form').requestSubmit();
      }
    });
    chatEl.querySelector('.chat-form').onsubmit = (e) => {
      e.preventDefault();
      const text = ta.value.trim();
      const v = chatView();
      if (!text || !chat || !v || v.channel === 'none') return;
      vscode.postMessage({ type: 'sendPrompt', id: chat.id, text });
      if (v.channel === 'terminal' && v.status !== 'permission' && v.status !== 'question') {
        chat.pending.push(text);
        renderChatPending();
        scrollChatToBottom();
        const actor = actors.get(chat.id);
        if (actor) say(actor, 'You: ' + text, 'you');
      }
      ta.value = '';
      ta.style.height = 'auto';
    };
    chatEl.hidden = false;
    setChatMode(chat.mode);
    refreshChat(true);
    vscode.postMessage({ type: 'openChat', id });
    saveChatState();
  }

  function closeChat() {
    if (!chat) return;
    vscode.postMessage({ type: 'closeChat', id: chat.id });
    clearTimeout(chat.noticeTimer);
    chat = null;
    chatEl.hidden = true;
    chatEl.innerHTML = '';
    saveChatState();
  }

  function setChatMode(mode) {
    if (!chat) return;
    chat.mode = ['docked', 'collapsed', 'expanded'].includes(mode) ? mode : 'docked';
    chatEl.classList.remove('docked', 'collapsed', 'expanded');
    chatEl.classList.add(chat.mode);
    // Expanded fills the office below the toolbar.
    chatEl.style.top = chat.mode === 'expanded' ? Math.round(stage.getBoundingClientRect().top + 6) + 'px' : '';
    const col = chatEl.querySelector('[data-c="collapse"]');
    const exp = chatEl.querySelector('[data-c="expand"]');
    col.textContent = chat.mode === 'collapsed' ? '▴' : '▾';
    col.title = chat.mode === 'collapsed' ? 'Open the chat' : 'Collapse to the title bar';
    exp.textContent = chat.mode === 'expanded' ? '⤡' : '⤢';
    exp.title = chat.mode === 'expanded' ? 'Back to the corner' : 'Expand over the office';
    if (chat.mode !== 'collapsed') {
      chat.unread = 0;
      scrollChatToBottom();
    }
    renderChatBadge();
    saveChatState();
  }

  const chatView = () => (chat ? agents.find((a) => a.id === chat.id) : null);
  function chatAtBottom() {
    const log = chatEl.querySelector('.chat-log');
    return !log || log.scrollHeight - log.scrollTop - log.clientHeight < 24;
  }
  function scrollChatToBottom() {
    const log = chatEl.querySelector('.chat-log');
    if (log) log.scrollTop = log.scrollHeight;
    const jump = chatEl.querySelector('.chat-jump');
    if (jump) jump.hidden = true;
  }
  function renderChatBadge() {
    const b = chatEl.querySelector('.chat-badge');
    if (!b) return;
    b.hidden = !chat.unread;
    b.textContent = chat.unread > 99 ? '99+' : String(chat.unread);
  }

  /** Lines from the extension: the history (reset) or new lines. */
  function onChatLines(m) {
    if (!chat || m.id !== chat.id) return;
    const log = chatEl.querySelector('.chat-log');
    const stick = chatAtBottom();
    if (m.reset) {
      chat.entries = [];
      chat.tools.clear();
      log.innerHTML = '';
      chat.loading = false;
    }
    if (m.gone) chat.gone = true;
    const entries = Array.isArray(m.entries) ? m.entries : [];
    let fresh = 0;
    for (const e of entries) {
      if (addChatEntry(log, e)) fresh++;
      if (e.k === 'you' && chat.pending.length) chat.pending.shift();
    }
    chat.entries.push(...entries);
    if (chat.entries.length > CHAT_ENTRY_LIMIT) {
      chat.entries.splice(0, chat.entries.length - CHAT_ENTRY_LIMIT);
      while (log.childElementCount > CHAT_ENTRY_LIMIT) log.firstElementChild.remove();
    }
    if (!log.querySelector('.chat-msg, .chat-tools, .chat-sys')) {
      log.innerHTML = `<div class="chat-empty">${m.gone ? 'This session has ended.' : 'No messages yet. Its transcript appears as soon as it starts.'}</div>`;
    } else {
      const empty = log.querySelector('.chat-empty');
      if (empty) empty.remove();
    }
    renderChatPending();
    if (m.reset || stick) scrollChatToBottom();
    else if (fresh) chatEl.querySelector('.chat-jump').hidden = false;
    if (!m.reset && fresh && chat.mode === 'collapsed') {
      chat.unread += fresh;
      renderChatBadge();
    }
    refreshChat(true);
  }

  /** Add one entry to the log; returns true when it is something new to read. */
  function addChatEntry(log, e) {
    if (e.k === 'result') {
      const line = chat.tools.get(e.id);
      if (line) {
        line.classList.add(e.error ? 'failed' : 'done');
        line.querySelector('.tool-state').textContent = e.error ? '✗' : '✓';
        updateToolGroup(line.closest('.chat-tools'));
      }
      return false;
    }
    const when = `${chatTime(e.at)}`;
    if (e.k === 'tool') {
      let group = log.lastElementChild;
      if (!group || !group.classList.contains('chat-tools')) {
        group = document.createElement('details');
        group.className = 'chat-tools';
        group.innerHTML = '<summary></summary><div class="tool-list"></div>';
        log.appendChild(group);
      }
      const line = document.createElement('div');
      line.className = 'tool-line' + (e.full ? ' has-full' : '');
      line.title = when + (e.full ? ' · click for the full command' : '');
      line.innerHTML = `<span class="tool-icon">${toolIcon(e.name)}</span><span class="tool-label">${escapeHtml(e.label)}</span>${e.detail ? ` <span class="tool-detail">${escapeHtml(e.detail)}</span>` : ''}<span class="tool-state"></span>${e.full ? `<pre class="tool-full" hidden>${escapeHtml(e.full)}</pre>` : ''}`;
      group.querySelector('.tool-list').appendChild(line);
      chat.tools.set(e.id, line);
      updateToolGroup(group);
      return false;
    }
    const el = document.createElement('div');
    if (e.k === 'note') {
      el.className = 'chat-sys';
      el.textContent = e.text;
    } else {
      el.className = 'chat-msg ' + (e.k === 'you' ? 'from-you' : 'from-claude');
      el.title = when;
      el.innerHTML = e.k === 'you' ? escapeHtml(e.text) : chatMarkdown(e.text);
    }
    log.appendChild(el);
    return e.k === 'claude' || e.k === 'note';
  }

  /** "6 steps · Running npm test", with failures counted. */
  function updateToolGroup(group) {
    if (!group) return;
    const lines = group.querySelectorAll('.tool-line');
    const failed = group.querySelectorAll('.tool-line.failed').length;
    const last = lines[lines.length - 1];
    const lastText = last ? [last.querySelector('.tool-label').textContent, last.querySelector('.tool-detail')?.textContent].filter(Boolean).join(' ') : '';
    group.querySelector('summary').innerHTML = `<span class="tool-count">${lines.length} step${lines.length === 1 ? '' : 's'}</span>${failed ? ` <span class="tool-failed">${failed} failed</span>` : ''} <span class="tool-last">${escapeHtml(lastText)}</span>`;
  }

  /** Messages sent from here that haven't reached the transcript yet. */
  function renderChatPending() {
    const log = chatEl.querySelector('.chat-log');
    log.querySelectorAll('.chat-msg.pending').forEach((n) => n.remove());
    for (const text of chat.pending) {
      const el = document.createElement('div');
      el.className = 'chat-msg from-you pending';
      el.title = 'Sending…';
      el.textContent = text;
      log.appendChild(el);
    }
  }

  /** Header, what it's doing now, a waiting approval, and whether you can write to it. */
  function refreshChat(force) {
    if (!chat) {
      if (chatRestore && agents.some((a) => a.id === chatRestore.id)) {
        const r = chatRestore;
        chatRestore = null;
        openChat(r.id, r.mode);
      }
      return;
    }
    const v = chatView();
    const ap = v && v.approval && v.approval.until > Date.now() && chat.answered !== v.approval.id ? v.approval : null;
    const sig = JSON.stringify([v && v.name, v && v.status, v && v.label, v && v.detail, v && v.channel, ap && ap.id, chat.gone]);
    if (!force && sig === chat.sig) return;
    chat.sig = sig;
    chatEl.querySelector('.chat-title').textContent = v ? '★ ' + v.name : 'Session ended';
    const sub = chatEl.querySelector('.chat-sub');
    sub.textContent = v ? v.label + (v.detail ? ' · ' + v.detail : '') : '';
    sub.className = 'chat-sub ' + (v ? v.status : 'idle');
    const live = chatEl.querySelector('.chat-live');
    let html = '';
    if (ap) {
      html = `<div class="approval"><div class="approval-title">🔔 Wants to use <b>${escapeHtml(ap.tool)}</b></div>${ap.detail ? `<code>${escapeHtml(ap.detail)}</code>` : ''}
        <div class="approval-btns"><button type="button" class="primary" data-c="allow">Allow</button><button type="button" data-c="deny">Deny</button><button type="button" data-c="stop-deny" title="Deny it and end Claude's turn">Deny &amp; stop</button></div>
        <div class="approval-foot"><button type="button" class="link" data-c="ask">Answer in the chat instead</button><span class="countdown"></span></div></div>`;
    } else if (v && (v.status === 'permission' || v.status === 'question')) {
      const where = v.channel === 'terminal' ? 'its terminal' : v.channel === 'chat' ? 'its chat tab' : 'the terminal it runs in';
      html = `<div class="chat-wait">${v.status === 'question' ? 'It has a question for you' : 'It needs your approval'}: answer in ${where}. <button type="button" class="link" data-c="open"${v.channel === 'none' ? ' disabled' : ''}>Open it</button></div>`;
    } else if (v && BUSY.has(v.status)) {
      html = `<div class="chat-typing"><span class="dots"><i></i><i></i><i></i></span>${escapeHtml(v.label)}${v.detail ? ' · ' + escapeHtml(v.detail) : ''}`;
      if (v.channel !== 'none') html += `<button type="button" class="link stop" data-c="stop" title="${v.channel === 'terminal' ? 'Press Esc in its terminal' : 'Opens its chat: press Esc there'}">■ Stop</button>`;
      html += '</div>';
    }
    live.innerHTML = html;
    const ta = chatEl.querySelector('textarea');
    const send = chatEl.querySelector('.chat-form button');
    const off = !v || v.channel === 'none';
    ta.disabled = send.disabled = off;
    ta.placeholder = !v
      ? 'This session has ended'
      : v.channel === 'terminal'
        ? `Message ${v.name}… (Enter to send)`
        : v.channel === 'chat'
          ? `Message ${v.name}… (opens its chat tab to send)`
          : 'Runs outside Pixel HQ: read only';
    updateChatCountdown();
  }

  function updateChatCountdown() {
    if (!chat) return;
    const v = chatView();
    const el = chatEl.querySelector('.chat-live .countdown');
    if (!el || !v || !v.approval) return;
    const left = Math.ceil((v.approval.until - Date.now()) / 1000);
    if (left <= 0) return refreshChat(true);
    el.textContent = `${left} s left`;
  }

  function showChatNotice(text) {
    if (!chat || !text) return;
    const note = chatEl.querySelector('.chat-note');
    note.textContent = text;
    if (text !== 'Sent') chat.pending = [];
    renderChatPending();
    clearTimeout(chat.noticeTimer);
    chat.noticeTimer = setTimeout(() => (note.textContent = ''), 5000);
  }

  if (chatEl) {
    chatEl.addEventListener('click', (e) => {
      if (!chat) return;
      const line = e.target.closest('.tool-line.has-full');
      if (line && !e.target.closest('.tool-full')) {
        const pre = line.querySelector('.tool-full');
        pre.hidden = !pre.hidden;
        return;
      }
      const b = e.target.closest('[data-c]');
      if (!b) {
        // A click on the title bar toggles between collapsed and open.
        if (e.target.closest('.chat-head')) setChatMode(chat.mode === 'collapsed' ? 'docked' : 'collapsed');
        return;
      }
      if (b.disabled) return;
      const c = b.dataset.c;
      const v = chatView();
      if (c === 'close') return closeChat();
      if (c === 'collapse') return setChatMode(chat.mode === 'collapsed' ? 'docked' : 'collapsed');
      if (c === 'expand') return setChatMode(chat.mode === 'expanded' ? 'docked' : 'expanded');
      if (c === 'jump') return scrollChatToBottom();
      if (c === 'open') return vscode.postMessage({ type: 'focus', id: chat.id });
      if (c === 'stop') return vscode.postMessage({ type: 'stop', id: chat.id });
      const ap = v && v.approval;
      const decision = { allow: 'allow', deny: 'deny', 'stop-deny': 'stop', ask: 'ask' }[c];
      if (!ap || !decision) return;
      vscode.postMessage({ type: 'decide', id: chat.id, requestId: ap.id, decision });
      chat.answered = ap.id;
      if (card && card.actor.id === chat.id) card.answered = ap.id;
      const actor = actors.get(chat.id);
      if (actor) say(actor, { allow: 'Thanks! Going ahead', deny: "OK, I won't", stop: 'OK, stopping here', ask: 'Asking in the chat' }[decision], decision === 'allow' ? 'done' : 'reply');
      refreshChat(true);
      if (decision === 'ask') vscode.postMessage({ type: 'focus', id: chat.id });
    });
    window.addEventListener('resize', () => chat && chat.mode === 'expanded' && setChatMode('expanded'));
  }

  // ------------------------------------------------------------------ launcher

  const launcher = document.getElementById('launcher');
  const charGrid = document.getElementById('characters');
  const nameInput = document.getElementById('agentName');
  const folderSelect = document.getElementById('agentFolder');
  const agentSelect = document.getElementById('agentType');
  const agentHint = document.getElementById('agentHint');
  let chosenPalette = 0;
  let nameTouched = false;
  let agentDefs = [];
  let pendingAgent = null;

  /** Ask the extension for the custom agents (.claude/agents) available in the chosen folder. */
  function requestAgentDefs() {
    vscode.postMessage({ type: 'listAgents', folder: folderSelect.value });
  }

  function renderAgentDefs(defs) {
    const keep = pendingAgent || agentSelect.value;
    pendingAgent = null;
    agentDefs = defs;
    agentSelect.innerHTML = '<option value="">Default Claude (no custom agent)</option>';
    for (const scope of ['project', 'user']) {
      const list = defs.filter((d) => d.scope === scope);
      if (!list.length) continue;
      const group = document.createElement('optgroup');
      group.label = scope === 'project' ? 'Project agents (.claude/agents)' : 'Your agents (~/.claude/agents)';
      for (const d of list) {
        const o = document.createElement('option');
        o.value = d.name;
        o.textContent = d.label;
        o.title = d.name;
        group.appendChild(o);
      }
      agentSelect.appendChild(group);
    }
    agentSelect.value = defs.some((d) => d.name === keep) ? keep : '';
    renderAgentHint();
    if (!nameTouched) nameInput.value = defaultName();
  }

  function renderAgentHint() {
    const d = agentDefs.find((x) => x.name === agentSelect.value);
    agentHint.textContent = d ? `claude --agent ${d.name}${d.description ? ' · ' + d.description : ''}` : '';
  }

  function defaultName() {
    const d = agentDefs.find((x) => x.name === agentSelect.value);
    return uniqueName(d ? d.label.slice(0, 24) : S.PALETTES[chosenPalette].name);
  }

  agentSelect.addEventListener('change', () => {
    renderAgentHint();
    if (!nameTouched) nameInput.value = defaultName();
  });
  folderSelect.addEventListener('change', () => {
    if (folderSelect.value) requestAgentDefs();
  });

  function uniqueName(base) {
    const names = new Set(agents.map((a) => a.name));
    if (!names.has(base)) return base;
    for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
  }

  function openLauncher(preset) {
    preset = preset || {};
    const used = new Set(agents.map((a) => a.palette));
    chosenPalette = S.PALETTES.findIndex((_, i) => !used.has(i));
    if (chosenPalette < 0) chosenPalette = Math.floor(Math.random() * S.PALETTES.length);
    nameTouched = false;
    nameInput.value = uniqueName(S.PALETTES[chosenPalette].name);
    folderSelect.innerHTML = '';
    for (const f of folders) {
      const o = document.createElement('option');
      o.value = f.path;
      o.textContent = f.name;
      folderSelect.appendChild(o);
    }
    const other = document.createElement('option');
    other.value = '';
    other.textContent = 'Choose another folder…';
    folderSelect.appendChild(other);
    if (preset.folder && [...folderSelect.options].some((o) => o.value === preset.folder)) folderSelect.value = preset.folder;
    agentSelect.value = '';
    pendingAgent = preset.agent || null;
    renderAgentHint();
    renderCharacterChoices();
    requestAgentDefs();
    launcher.hidden = false;
    nameInput.focus();
    nameInput.select();
  }

  function renderCharacterChoices() {
    charGrid.innerHTML = '';
    S.PALETTES.forEach((p, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'char' + (i === chosenPalette ? ' selected' : '');
      b.title = p.name;
      const c = document.createElement('canvas');
      c.width = 54;
      c.height = 78;
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = false;
      g.drawImage(S.character(i, { dir: 'down', pose: 'stand', frame: 0, eyes: 'open', arms: i === chosenPalette ? 'wave' : 'side' }), 0, 0, 54, 78);
      b.appendChild(c);
      b.onclick = () => {
        chosenPalette = i;
        if (!nameTouched) nameInput.value = defaultName();
        renderCharacterChoices();
      };
      charGrid.appendChild(b);
    });
  }

  nameInput.addEventListener('input', () => (nameTouched = true));
  document.getElementById('cancelLaunch').onclick = () => (launcher.hidden = true);
  launcher.addEventListener('mousedown', (e) => {
    if (e.target === launcher) launcher.hidden = true;
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !launcher.hidden) launcher.hidden = true;
  });
  document.getElementById('launchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    vscode.postMessage({
      type: 'launch',
      name: nameInput.value.trim() || S.PALETTES[chosenPalette].name,
      palette: chosenPalette,
      folder: folderSelect.value,
      agent: agentSelect.value,
    });
    launcher.hidden = true;
  });
  document.getElementById('add').onclick = () => openLauncher();

  // ------------------------------------------------------------------ messages

  window.addEventListener('message', (e) => {
    const m = e.data;
    if (!m || typeof m !== 'object') return;
    switch (m.type) {
      case 'init':
        folders = m.folders || [];
        officeName = String(m.officeName || '');
        Object.assign(features, m.features && typeof m.features === 'object' ? m.features : { sound: m.sound !== false });
        features.leadTable = m.features && 'leadTable' in m.features ? !!m.features.leadTable : LEAD_TABLE;
        if (m.numbers && typeof m.numbers === 'object') {
          for (const k of Object.keys(numbers)) {
            const v = Number(m.numbers[k]);
            if (!Number.isFinite(v)) continue;
            if (k === 'volume' && now() - volumeChangedAt < 1500) continue; // the slider is still moving
            numbers[k] = v;
          }
        }
        hooksBtn.hidden = !!m.hooks;
        slashCommand = !!m.slashCommand;
        if (m.orientation) setOrientation(m.orientation);
        seasonSetting = String(m.season || 'auto');
        refreshSeason();
        applyFeatures();
        break;
      case 'showChat':
        if (m.id) openChat(String(m.id));
        break;
      case 'openReport':
        openReport();
        break;
      case 'report':
        renderReport(m);
        break;
      case 'recordGif':
        startRecording();
        break;
      case 'agents':
        agents = Array.isArray(m.agents) ? m.agents : [];
        soundForChanges(agents);
        syncActors(agents);
        renderChips();
        refreshCard();
        refreshChat();
        break;
      case 'roster':
        roster = Array.isArray(m.agents) ? m.agents : [];
        setDepartments(m.departments);
        if (!firstSync) syncActors(agents); // otherwise the first 'agents' message places everyone
        break;
      case 'agentDefs':
        if ((m.folder || '') === folderSelect.value) renderAgentDefs(Array.isArray(m.agents) ? m.agents : []);
        break;
      case 'openLauncher':
        openLauncher();
        break;
      case 'notice':
        if (card && card.actor.id === m.id) showCardNotice(String(m.text || ''));
        if (chat && chat.id === m.id) showChatNotice(String(m.text || ''));
        break;
      case 'chat':
        onChatLines(m);
        break;
    }
  });

  // ------------------------------------------------------------------ celebrations

  /** Confetti over the office: { x, y, vx, vy, c, born, life, w } in world px. */
  const confetti = [];
  const CONFETTI_COLORS = ['#ffd166', '#ef476f', '#06d6a0', '#4f86f7', '#a56ee8', '#ffffff', '#f2a33c'];

  /** Tests passed: confetti bursts over the agent, its team cheers, the office cat comes running. */
  function celebrate(actor) {
    if (firstSync || !actor) return;
    const t = now();
    if (features.effects) {
      for (let i = 0; i < 80; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
        const sp = 60 + Math.random() * 90;
        confetti.push({
          x: actor.x + (Math.random() - 0.5) * 6,
          y: actor.y - 26,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          c: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          born: t,
          life: 1800 + Math.random() * 1200,
          w: Math.random() < 0.6 ? 2 : 3,
        });
      }
    }
    actor.waveUntil = t + 2400;
    // Teammates and anyone close by cheer along (a few, not the whole office).
    const near = [...actors.values()]
      .filter((a) => a !== actor && !a.leaving && a.alpha > 0.9 && (a.parentId === actor.id || Math.hypot(a.x - actor.x, a.y - actor.y) < 70))
      .slice(0, 3);
    const CHEERS = ['Nice! 🎉', 'All green!', 'Woohoo!', 'Ship it! 🚀'];
    near.forEach((a, i) => {
      a.waveUntil = t + 2000 + i * 200;
      say(a, CHEERS[(i + (actor.id.length % CHEERS.length)) % CHEERS.length], 'done', 500 + i * 400);
    });
    petCheer(actor);
  }

  function drawConfetti(t, dt) {
    for (let i = confetti.length - 1; i >= 0; i--) {
      const p = confetti[i];
      const age = t - p.born;
      if (age > p.life) {
        confetti.splice(i, 1);
        continue;
      }
      p.vy += 140 * dt; // gravity
      p.vx *= 1 - 1.2 * dt; // air
      p.x += p.vx * dt + Math.sin((age + i * 90) / 120) * 0.25; // flutter
      p.y += p.vy * dt;
      const fade = age > p.life - 400 ? (p.life - age) / 400 : 1;
      wctx.globalAlpha = Math.max(0, fade);
      wctx.fillStyle = p.c;
      const flip = Math.floor((age + i * 37) / 90) % 2;
      wctx.fillRect(Math.round(p.x), Math.round(p.y), flip ? p.w : 2, flip ? 2 : p.w);
    }
    wctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------------ office cat

  /** Pixel art for the cat, facing right: o fur, d stripes, w white, e eye, n nose. */
  const CAT_ART = {
    walkA: ['.........o.o', '.........ooo', 'd........oen', '.d.oododoooo', '..ooooooooo.', '..owoooooow.', '..o..o..o..o'],
    walkB: ['.........o.o', '.........ooo', '.d.......oen', 'd..oododoooo', '..ooooooooo.', '..owoooooow.', '...o.o..o.o.'],
    sit: ['......o.o...', '......ooo...', '......oen...', '.....oooo...', '....ooowo...', 'dd.oooowo...', '.ddd.oo.o...'],
    sleep: ['............', '............', '............', '....oodoo...', '..ooooooooo.', '.ooooooooodo', '..dddwooooo.'],
    hop: ['.........o.o', '.........ooo', '.d.......oen', 'd..oododoooo', '..ooooooooo.', '..owoooooow.', '.o.......o..'],
  };
  const CAT_COLORS = { o: '#e2943c', d: '#b5651d', w: '#f7efe3', e: '#2b2f3a', n: '#f28b9b' };
  const catSprites = {};
  function catSprite(pose, left) {
    const key = pose + (left ? 'L' : 'R');
    if (catSprites[key]) return catSprites[key];
    const rows = CAT_ART[pose];
    const c = document.createElement('canvas');
    c.width = 12;
    c.height = rows.length;
    const g = c.getContext('2d');
    rows.forEach((row, y) => {
      [...row].forEach((ch, x) => {
        if (!CAT_COLORS[ch]) return;
        g.fillStyle = CAT_COLORS[ch];
        g.fillRect(left ? 11 - x : x, y, 1, 1);
      });
    });
    return (catSprites[key] = c);
  }

  const walkable = [];
  for (let y = 3; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (!blocked[y][x]) walkable.push([x, y]);
  /** Where the cat likes to nap: by the sofas, the coffee table and the lead table. */
  const NAP_SPOTS = [[24 + SH_L, 5], [28 + SH_L, 5], [24 + SH_L, 7], [28 + SH_L, 7], [PART_X + 1, ROWS - 2], [2, ROWS - 2]].filter(
    ([x, y]) => y < ROWS && x < COLS && !blocked[y][x],
  );
  const PET_SPEED = 20;
  const pet = {
    tile: (NAP_SPOTS[0] || walkable[0]).slice(),
    x: 0,
    y: 0,
    path: [],
    dir: 'right',
    mode: 'sleep', // walk | sit | sleep | cheer
    until: now() + rand(8000, 20_000),
    speed: PET_SPEED,
    walked: 0,
    heartUntil: 0,
    meowUntil: 0,
    goal: null, // { kind: 'visit' | 'nap' | 'cheer', actor }
  };
  Object.assign(pet, tileFeet(pet.tile[0], pet.tile[1]));

  function petGo(tile, goal, speed) {
    pet.path = findPath(pet.tile, tile).map(([x, y]) => ({ ...tileFeet(x, y), tile: [x, y] }));
    pet.goal = goal;
    pet.speed = speed || PET_SPEED;
    pet.mode = pet.path.length ? 'walk' : 'sit';
    if (!pet.path.length) petArrive(now());
  }

  /** A free tile beside an actor, for the cat to sit at. */
  function tileBeside(actor) {
    const [ax, ay] = actor.tile;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1]]) {
      const x = ax + dx, y = ay + dy;
      if (y >= 3 && y < ROWS && x >= 0 && x < COLS && !blocked[y][x]) return [x, y];
    }
    return null;
  }

  function petArrive(t) {
    const g = pet.goal;
    pet.goal = null;
    if (g && g.kind === 'cheer') {
      pet.mode = 'cheer';
      pet.until = t + 3200;
      pet.heartUntil = t + 3200;
      if (g.actor) pet.dir = g.actor.x < pet.x ? 'left' : 'right';
      return;
    }
    if (g && g.kind === 'nap') {
      pet.mode = 'sleep';
      pet.until = t + rand(25_000, 50_000);
      return;
    }
    pet.mode = 'sit';
    pet.until = t + rand(4000, 11_000);
    if (g && g.kind === 'visit' && g.actor && !g.actor.leaving) {
      pet.dir = g.actor.x < pet.x ? 'left' : 'right';
      if (Math.random() < 0.5) pet.heartUntil = t + 1800;
    }
  }

  function petCheer(actor) {
    if (!features.pet) return;
    const tile = tileBeside(actor);
    if (tile) petGo(tile, { kind: 'cheer', actor }, 55);
  }

  function petStep(t, dt) {
    if (!features.pet) return;
    if (pet.mode === 'walk') {
      const wp = pet.path[0];
      if (!wp) return petArrive(t);
      const dx = wp.x - pet.x;
      const dy = wp.y - pet.y;
      const dist = Math.hypot(dx, dy);
      const step = pet.speed * dt;
      if (Math.abs(dx) > 0.5) pet.dir = dx > 0 ? 'right' : 'left';
      if (dist <= step) {
        pet.x = wp.x;
        pet.y = wp.y;
        pet.tile = wp.tile.slice();
        pet.path.shift();
      } else {
        pet.x += (dx / dist) * step;
        pet.y += (dy / dist) * step;
      }
      pet.walked += Math.min(step, dist);
      return;
    }
    if (t < pet.until) return;
    // Next: visit someone, take a nap, or wander.
    const people = [...actors.values()].filter((a) => !a.leaving && a.alpha > 0.9 && a.mode !== 'walk');
    const r = Math.random();
    if (r < 0.35 && people.length) {
      const who = people[Math.floor(Math.random() * people.length)];
      const tile = tileBeside(who);
      if (tile) return petGo(tile, { kind: 'visit', actor: who });
    }
    if (r < 0.6 && NAP_SPOTS.length) return petGo(NAP_SPOTS[Math.floor(Math.random() * NAP_SPOTS.length)], { kind: 'nap' });
    petGo(walkable[Math.floor(Math.random() * walkable.length)], null);
  }

  function drawPet(t) {
    let pose = 'sit';
    let bob = 0;
    if (pet.mode === 'walk') pose = Math.floor(pet.walked / 4) % 2 ? 'walkA' : 'walkB';
    else if (pet.mode === 'sleep') pose = 'sleep';
    else if (pet.mode === 'cheer') {
      const k = Math.floor(t / 180) % 4;
      pose = k < 2 ? 'hop' : 'sit';
      bob = k === 0 ? 3 : k === 1 ? 2 : 0;
    }
    wctx.fillStyle = 'rgba(0,0,0,0.2)';
    wctx.fillRect(Math.round(pet.x) - 4, Math.round(pet.y) - 1, 9, 1);
    wctx.drawImage(catSprite(pose, pet.dir === 'left'), Math.round(pet.x) - 6, Math.round(pet.y) - 7 - bob);
    // Tail swish while sitting.
    if (pose === 'sit' && Math.floor(t / 500) % 3 === 0) {
      wctx.fillStyle = CAT_COLORS.d;
      wctx.fillRect(Math.round(pet.x) + (pet.dir === 'left' ? 5 : -6), Math.round(pet.y) - 3, 1, 1);
    }
  }

  /** Hearts, "z z" and "meow" above the cat (second pass, over the furniture). */
  function drawPetOverlay(t) {
    if (!features.pet) return;
    const x = Math.round(pet.x);
    const y = Math.round(pet.y) - 10;
    if (pet.mode === 'sleep') {
      const k = (t % 2400) / 2400;
      wctx.fillStyle = `rgba(220,230,255,${0.9 - k * 0.7})`;
      const zx = x + 3 + Math.round(k * 4);
      const zy = y - Math.round(k * 7);
      wctx.fillRect(zx, zy, 3, 1);
      wctx.fillRect(zx + 1, zy + 1, 1, 1);
      wctx.fillRect(zx, zy + 2, 3, 1);
    }
    if (t < pet.heartUntil) {
      const k = 1 - (pet.heartUntil - t) / 1800;
      const hy = y - 2 - Math.round((k % 1) * 6);
      wctx.fillStyle = '#ef476f';
      for (const [dx, dy] of [[0, 0], [2, 0], [-1, 1], [0, 1], [1, 1], [2, 1], [3, 1], [0, 2], [1, 2], [2, 2], [1, 3]]) wctx.fillRect(x - 1 + dx, hy + dy, 1, 1);
    }
  }

  function overPet(wp) {
    return features.pet && wp.x >= pet.x - 7 && wp.x <= pet.x + 7 && wp.y >= pet.y - 10 && wp.y <= pet.y + 1;
  }

  function petClicked() {
    const t = now();
    pet.heartUntil = t + 1800;
    pet.meowUntil = t + 1500;
    if (pet.mode !== 'walk') {
      pet.mode = 'sit';
      pet.until = t + 6000;
    }
    if (!features.muted && features.actionTones) {
      const ac = audioCtx();
      if (ac) {
        note(ac, master, 700, ac.currentTime + 0.01, 0.12, 'sine', 0.04, 950);
        note(ac, master, 950, ac.currentTime + 0.13, 0.22, 'sine', 0.035, 560);
      }
    }
  }

  function showPetTip(e) {
    const doing = { walk: 'on the prowl', sit: 'keeping an eye on things', sleep: 'napping', cheer: 'celebrating 🎉' }[pet.mode];
    tip.innerHTML = `<div class="tip-title">🐈 Pixel, the office cat</div><div class="tip-sub">${doing}</div><div class="tip-hint">Visits the team, naps by the sofas and cheers when tests pass. Click to pet</div>`;
    placeTip(e);
  }

  // ------------------------------------------------------------------ hoops

  /**
   * A basketball hoop on the lounge wall, between the TV and the vending machine. A ball waits on the floor:
   * drag back from it and let go to shoot. Seen from the front, so height is screen y; the ball shrinks and
   * its shadow slides to the wall as it flies in. Rising hard into the backboard banks it; coming down it can
   * hit the rim or drop through. Click the hoop for a 30-second shootout.
   */
  const HX = Math.round((TV_POS.x + 44 + VENDING.x) / 2);
  const HOOP = { x: HX, boardTop: 9, boardBottom: 26, rimY: 29, rimHalf: 7, netBottom: 38 };
  const WALL_FLOOR = WALL_H + 6; // where a ball that reached the wall lands
  const HOOP_SPOTS = [
    // clear of the bean bags in front of the TV, and of the pool table below
    { dx: 0, y: 6 * T + 12 },
    { dx: -24, y: 6 * T + 10 },
    { dx: 24, y: 6 * T + 10 },
    { dx: -46, y: 6 * T + 4, deep: true },
    { dx: 46, y: 5 * T + 14, deep: true },
  ];
  const HOOP_G = 300; // gravity, world px/s²
  const AIM_POWER = 4.8;
  const AIM_MAX = 60; // longest pull, world px
  const SHOOTOUT_MS = 30_000;
  const hoop = {
    balls: [], // { x, y, vx, vy, state: ready | fly | roll, spawnY, d, atWall, touched, scored, spot, born, bounces, rolledAt }
    spot: 0,
    streak: 0,
    nextSpawnAt: 0,
    game: null, // { until, score, made, shots }
    best: Number((vscode.getState() || {}).hoopBest) || 0,
    texts: [], // { x, y, text, color, born }
    netAt: 0,
    lineAt: 0,
    endedAt: 0,
    final: null,
  };
  let aim = null; // { ball, to: { x, y } }

  const BALL_ART = {
    big: ['..ada..', '.hadaa.', 'ahadaaa', 'ddddddd', 'aaadaaa', '.aadaa.', '..ada..'],
    small: ['.ada.', 'hadaa', 'ddddd', 'aadaa', '.ada.'],
  };
  const HOOP_BALL_COLORS = { a: '#e8792b', d: '#8f4416', h: '#f7b27a' };
  const ballSprites = {};
  function ballSprite(size) {
    if (ballSprites[size]) return ballSprites[size];
    const art = BALL_ART[size];
    const c = document.createElement('canvas');
    c.width = art[0].length;
    c.height = art.length;
    const g = c.getContext('2d');
    art.forEach((row, y) => [...row].forEach((ch, x) => {
      if (HOOP_BALL_COLORS[ch]) (g.fillStyle = HOOP_BALL_COLORS[ch]), g.fillRect(x, y, 1, 1);
    }));
    return (ballSprites[size] = c);
  }

  function hoopSound(kind) {
    if (features.muted || firstSync) return;
    const ac = audioCtx();
    if (!ac) return;
    const t0 = ac.currentTime + 0.005;
    const N = (f, at, len, type, gain, glide) => note(ac, master, f, t0 + at, len, type, gain, glide);
    if (kind === 'throw') N(320, 0, 0.09, 'sine', 0.018, 520);
    else if (kind === 'bounce') N(150, 0, 0.12, 'sine', 0.06, 60);
    else if (kind === 'board') (N(190, 0, 0.07, 'square', 0.02), N(95, 0, 0.1, 'sine', 0.04));
    else if (kind === 'rim') (N(880, 0, 0.14, 'triangle', 0.03), N(1320, 0, 0.06, 'square', 0.008));
    else if (kind === 'swish') N(1500, 0, 0.2, 'sine', 0.012, 700);
    else if (kind === 'score') (N(660, 0.05, 0.1, 'sine', 0.035), N(990, 0.13, 0.16, 'sine', 0.035));
    else if (kind === 'buzzer') N(196, 0, 0.6, 'sawtooth', 0.025);
    else if (kind === 'best') [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => N(f, 0.1 + i * 0.1, 0.18, 'triangle', 0.035));
  }

  function spawnBall(t, spotIndex) {
    hoop.balls = hoop.balls.filter((b) => b.state !== 'ready');
    let i = spotIndex;
    if (i == null) {
      do i = Math.floor(Math.random() * HOOP_SPOTS.length);
      while (HOOP_SPOTS.length > 1 && i === hoop.spot);
    }
    hoop.spot = i;
    const s = HOOP_SPOTS[i];
    hoop.balls.push({ x: HX + s.dx, y: s.y, vx: 0, vy: 0, state: 'ready', spawnY: s.y, d: 0, atWall: false, touched: false, scored: false, spot: s, born: t, bounces: 0 });
  }

  const readyBall = () => hoop.balls.find((b) => b.state === 'ready');

  function overBall(wp) {
    const b = readyBall();
    return !!b && features.hoops && Math.abs(wp.x - b.x) <= 7 && wp.y >= b.y - 10 && wp.y <= b.y + 3;
  }

  function overHoop(wp) {
    return features.hoops && Math.abs(wp.x - HX) <= 13 && wp.y >= HOOP.boardTop - 2 && wp.y <= HOOP.netBottom + 2;
  }

  /** World point under the mouse, measured in the strip the ball is in (it may leave the strip while aiming). */
  function worldNear(e, wx) {
    const r = canvas.getBoundingClientRect();
    const vx = ((e.clientX - r.left) * dpr - offX) / zoom;
    const vy = ((e.clientY - r.top) * dpr - offY) / zoom;
    const s = segFor(wx);
    return { x: vx - s.dx + s.sx, y: vy - s.dy };
  }

  function aimVelocity() {
    if (!aim) return null;
    let dx = aim.ball.x - aim.to.x;
    let dy = aim.ball.y - 4 - aim.to.y;
    const len = Math.hypot(dx, dy);
    if (len < 4) return null;
    if (len > AIM_MAX) (dx *= AIM_MAX / len), (dy *= AIM_MAX / len);
    return { vx: dx * AIM_POWER, vy: dy * AIM_POWER };
  }

  /** Mouse down on the ball starts aiming; on the hoop, a shootout. True when the hoop took the click. */
  function hoopMouseDown(e) {
    if (!features.hoops || e.button !== 0) return false;
    const wp = worldFromEvent(e);
    if (overBall(wp)) {
      aim = { ball: readyBall(), to: wp };
      tip.hidden = true;
      canvas.style.cursor = 'grabbing';
      return true;
    }
    return false;
  }

  function hoopRelease() {
    const v = aimVelocity();
    const b = aim && aim.ball;
    aim = null;
    if (!v || !b || b.state !== 'ready') return;
    const t = now();
    Object.assign(b, { state: 'fly', vx: v.vx, vy: v.vy, y: b.y - 4, born: t });
    hoopSound('throw');
    if (hoop.game) hoop.game.shots++;
    hoop.nextSpawnAt = t + (hoop.game ? 450 : 1500);
  }

  function startShootout() {
    if (hoop.game || !features.hoops) return;
    const t = now();
    hoop.game = { until: t + SHOOTOUT_MS, score: 0, made: 0, shots: 0 };
    hoop.final = null;
    hoop.streak = 0;
    tip.hidden = true;
    spawnBall(t, 0);
    hoopSound('score');
    renderHoopHud(t);
  }

  function endShootout(stopped) {
    const g = hoop.game;
    if (!g) return;
    hoop.game = null;
    const t = now();
    hoop.endedAt = t;
    if (stopped) {
      hoop.final = null;
      renderHoopHud(t);
      return;
    }
    const best = g.score > hoop.best && g.score > 0;
    if (best) {
      hoop.best = g.score;
      vscode.setState({ ...(vscode.getState() || {}), hoopBest: hoop.best });
    }
    hoop.final = { score: g.score, made: g.made, shots: g.shots, best };
    hoopSound(best ? 'best' : 'buzzer');
    hoopText(HX, HOOP.netBottom + 4, best ? `New best: ${g.score}!` : `${g.score} pts`, best ? '#ffd166' : '#ffffff', 1);
    if (best) {
      if (features.effects) {
        for (let i = 0; i < 70; i++) {
          const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.6;
          const sp = 50 + Math.random() * 90;
          confetti.push({ x: HX + (Math.random() - 0.5) * 10, y: HOOP.rimY, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, c: CONFETTI_COLORS[i % CONFETTI_COLORS.length], born: t, life: 1800 + Math.random() * 1200, w: Math.random() < 0.6 ? 2 : 3 });
        }
      }
      const fans = hoopFans(3);
      fans.forEach((a, i) => {
        a.waveUntil = t + 2200;
        say(a, ['New record! 🏆', 'MVP! 🏀', 'Unstoppable!'][i], 'done', 300 + i * 400);
      });
      if (fans[0]) petCheer(fans[0]);
    }
    renderHoopHud(t);
  }

  /** Agents near the hoop, nearest first. */
  function hoopFans(n) {
    return [...actors.values()]
      .filter((a) => !a.leaving && a.alpha > 0.9 && a.mode !== 'desk' && Math.hypot(a.x - HX, a.y - 4 * T) < 150)
      .sort((a, b) => Math.hypot(a.x - HX, a.y - 4 * T) - Math.hypot(b.x - HX, b.y - 4 * T))
      .slice(0, n);
  }

  /** Now and then someone nearby has something to say about the shot. */
  function hoopRemark(t, made, swish) {
    if (t - hoop.lineAt < 3500 || Math.random() < 0.35) return;
    const fan = hoopFans(1)[0];
    if (!fan) return;
    hoop.lineAt = t;
    const lines = made ? (swish ? ['Swish! 🏀', 'Nothing but net!', 'Splash!'] : ['Bucket!', 'Off the glass!', 'And one!']) : ['Brick! 🧱', 'So close!', 'Off the rim…', 'Airball!'];
    say(fan, lines[Math.floor(Math.random() * lines.length)], made ? 'done' : 'reply');
  }

  function hoopText(x, y, text, color, big) {
    hoop.texts.push({ x, y, text, color, born: now(), big: !!big });
    if (hoop.texts.length > 6) hoop.texts.shift();
  }

  function scoreBasket(b, t) {
    b.scored = true;
    const swish = !b.touched;
    hoop.netAt = t;
    hoop.moveSpot = true;
    hoop.streak++;
    const fire = hoop.streak > 3;
    let pts = (swish ? 3 : 2) + (b.spot && b.spot.deep ? 1 : 0);
    if (fire) pts *= 2;
    hoopSound(swish ? 'swish' : 'score');
    if (swish) setTimeout(() => hoopSound('score'), 120);
    const label = (fire ? '🔥 ' : '') + (swish ? 'Swish! ' : '') + '+' + pts;
    hoopText(HX, HOOP.rimY - 6, hoop.game ? label : hoop.streak >= 3 ? `${label} · ${hoop.streak} in a row` : label, fire ? '#ff9f43' : swish ? '#7fe3a0' : '#ffffff');
    if (hoop.game) {
      hoop.game.score += pts;
      hoop.game.made++;
    }
    hoopRemark(t, true, swish);
  }

  function missBall(b, t) {
    if (b.missed || b.scored) return;
    b.missed = true;
    if (hoop.streak >= 3) hoopText(HX, HOOP.rimY - 6, 'Streak over', '#c9cfdd');
    hoop.streak = 0;
    hoopRemark(t, false, false);
    // The cat can't resist a loose ball.
    if (features.pet && pet.mode !== 'cheer' && pet.mode !== 'sleep' && Math.random() < 0.3) {
      setTimeout(() => {
        if (!hoop.balls.includes(b)) return;
        petGo([Math.max(0, Math.min(COLS - 1, Math.floor(b.x / T))), Math.max(3, Math.min(ROWS - 1, Math.floor(b.y / T)))], null, 45);
      }, 300);
    }
  }

  function hoopStep(t, dt) {
    if (!features.hoops) {
      if (hoop.game) endShootout(true);
      hoop.balls.length = 0;
      aim = null;
      return;
    }
    if (hoop.game && t >= hoop.game.until) endShootout(false);
    if (!readyBall() && t >= hoop.nextSpawnAt) {
      // Practice: after a basket, try another spot; after a miss, the same one again.
      spawnBall(t, hoop.game || hoop.moveSpot ? null : hoop.spot);
      hoop.moveSpot = false;
    }
    // Small fixed steps, so a throw flies the same arc whatever the frame rate.
    const n = Math.min(16, Math.max(1, Math.ceil(dt * 120)));
    for (let k = 0; k < n; k++) moveBalls(t, dt / n);
    renderHoopHud(t);
  }

  function moveBalls(t, dt) {
    const left = (PART_X + 1) * T + 3;
    const right = WORLD_W - 5;
    for (let i = hoop.balls.length - 1; i >= 0; i--) {
      const b = hoop.balls[i];
      if (b.state === 'ready') continue;
      if (b.state === 'roll') {
        // Rolling back out from the wall, slowing down, then gone.
        b.d = Math.max(0, b.d - 0.7 * dt);
        b.x += b.vx * dt;
        b.vx *= 1 - 1.5 * dt;
        b.y = shadowY(b);
        if (b.x < left || b.x > right) b.vx = -b.vx;
        if (t - b.rolledAt > 1800) hoop.balls.splice(i, 1);
        continue;
      }
      const py = b.y;
      b.vy += HOOP_G * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.x < left) (b.x = left), (b.vx = Math.abs(b.vx) * 0.6);
      if (b.x > right) (b.x = right), (b.vx = -Math.abs(b.vx) * 0.6);
      if (!b.atWall) {
        b.d = Math.max(b.d, Math.min(1, (b.spawnY - b.y) / (b.spawnY - HOOP.rimY)));
        if (b.y <= HOOP.rimY) (b.atWall = true), (b.d = 1);
      }
      if (b.atWall && !b.scored) {
        // Backboard: rising fast into it, the ball bangs off and drops.
        if (b.vy < -110 && Math.abs(b.x - HX) <= 12 && b.y >= HOOP.boardTop && b.y <= HOOP.boardBottom) {
          b.vy = Math.abs(b.vy) * 0.3;
          b.vx = b.vx * 0.6 + (Math.random() - 0.5) * 20;
          b.touched = true;
          hoopSound('board');
        }
        if (b.vy > 0) {
          // Rim: its two ends are small posts the ball can bounce off.
          for (const ex of [HX - HOOP.rimHalf, HX + HOOP.rimHalf]) {
            const nx = b.x - ex;
            const ny = b.y - HOOP.rimY;
            const dist = Math.hypot(nx, ny);
            const min = 3.2;
            if (dist > 0 && dist < min) {
              const ux = nx / dist;
              const uy = ny / dist;
              const vn = b.vx * ux + b.vy * uy;
              if (vn < 0) {
                b.vx -= 1.55 * vn * ux;
                b.vy -= 1.55 * vn * uy;
                b.vx += (Math.random() - 0.5) * 12;
                b.touched = true;
                if (t - (b.clangAt || 0) > 120) hoopSound('rim'), (b.clangAt = t);
              }
              b.x = ex + ux * min;
              b.y = HOOP.rimY + uy * min;
            }
          }
          // Through the hoop: down across the rim, between the posts.
          if (py < HOOP.rimY && b.y >= HOOP.rimY && Math.abs(b.x - HX) < HOOP.rimHalf - 1.5) {
            scoreBasket(b, t);
            b.vx *= 0.3;
          }
        }
      }
      // Floor: bounce a couple of times, then roll back out.
      const floor = shadowY(b);
      if (b.vy > 0 && b.y >= floor) {
        b.y = floor;
        if (!b.scored) missBall(b, t);
        b.bounces++;
        if (Math.abs(b.vy) > 40 && b.bounces < 4) {
          b.vy = -Math.abs(b.vy) * 0.45;
          b.vx *= 0.8;
          if (t - (b.bounceAt || 0) > 90) hoopSound('bounce'), (b.bounceAt = t);
        } else {
          b.state = 'roll';
          b.rolledAt = t;
          b.vx = b.vx * 0.5 + (Math.random() - 0.5) * 30;
        }
      }
      if (t - b.born > 6000) hoop.balls.splice(i, 1);
    }
  }

  /** Where a ball's shadow is: from its spot out on the floor to the foot of the wall. */
  function shadowY(b) {
    return b.spawnY + (WALL_FLOOR - b.spawnY) * b.d;
  }

  /** The hoop on the wall: backboard, rim and net (drawn again over a ball dropping through). */
  function drawHoop(t, front) {
    if (!features.hoops) return;
    const R = (x, y, w, h, c) => {
      wctx.fillStyle = c;
      wctx.fillRect(x, y, w, h);
    };
    if (!front) {
      R(HX - 12, HOOP.boardTop, 24, HOOP.boardBottom - HOOP.boardTop, '#c9ced8');
      R(HX - 11, HOOP.boardTop + 1, 22, HOOP.boardBottom - HOOP.boardTop - 2, '#f4f6fa');
      R(HX - 5, HOOP.boardTop + 8, 10, 1, '#e5584f');
      R(HX - 5, HOOP.boardTop + 8, 1, 7, '#e5584f');
      R(HX + 4, HOOP.boardTop + 8, 1, 7, '#e5584f');
      R(HX - 2, HOOP.boardBottom, 4, HOOP.rimY - HOOP.boardBottom, '#5c6273');
    }
    // net: a mesh narrowing downwards; it flicks after a basket
    const flick = t - hoop.netAt < 450 ? Math.round(Math.sin((t - hoop.netAt) / 40) * 1.2) : 0;
    wctx.fillStyle = 'rgba(233,237,245,0.85)';
    for (let k = 0; k < HOOP.netBottom - HOOP.rimY - 1; k++) {
      const w = 15 - Math.round(k * 0.8);
      const x0 = HX - Math.floor(w / 2) + (k > 3 ? flick : 0);
      for (let x = x0 + (k % 2); x <= x0 + w - 1; x += 2) wctx.fillRect(x, HOOP.rimY + 2 + k, 1, 1);
      wctx.fillRect(x0, HOOP.rimY + 2 + k, 1, 1);
      wctx.fillRect(x0 + w - 1, HOOP.rimY + 2 + k, 1, 1);
    }
    R(HX - HOOP.rimHalf - 1, HOOP.rimY, HOOP.rimHalf * 2 + 2, 2, '#d9531e');
    R(HX - HOOP.rimHalf - 1, HOOP.rimY, HOOP.rimHalf * 2 + 2, 1, '#ff7d4a');
  }

  function drawBall(b, t) {
    const small = b.d > 0.55;
    const spr = ballSprite(small ? 'small' : 'big');
    const fire = hoop.streak >= 3 && b.state === 'fly';
    if (fire) {
      for (let k = 1; k <= 3; k++) {
        wctx.fillStyle = k === 1 ? 'rgba(255,209,102,0.7)' : k === 2 ? 'rgba(255,140,60,0.5)' : 'rgba(239,71,111,0.35)';
        wctx.fillRect(Math.round(b.x - b.vx * 0.012 * k) - 1, Math.round(b.y - b.vy * 0.012 * k) - 3, 2, 2);
      }
    }
    // the ball rests on (or flies above) its shadow
    const sy = Math.round(shadowY(b));
    const sw = small ? 4 : 6;
    wctx.fillStyle = 'rgba(0,0,0,0.25)';
    wctx.fillRect(Math.round(b.x) - sw / 2, sy, sw, 1);
    wctx.drawImage(spr, Math.round(b.x - spr.width / 2), Math.round(b.y - spr.height));
  }

  /** Overlay pass: flying balls, the aim preview, and the rim and net over a ball going through. */
  function drawHoopOverlay(t) {
    if (!features.hoops) return;
    let through = false;
    for (const b of hoop.balls) {
      if (b.state === 'ready') continue;
      drawBall(b, t);
      if (Math.abs(b.x - HX) < 12 && b.y > HOOP.rimY - 2 && b.y < HOOP.netBottom + 4 && b.atWall) through = true;
    }
    if (through) drawHoop(t, true);
    const v = aimVelocity();
    if (aim && v) {
      // The first part of the arc, so there is still some skill in it.
      let x = aim.ball.x;
      let y = aim.ball.y - 4;
      let vx = v.vx;
      let vy = v.vy;
      for (let i = 0; i < 9; i++) {
        const step = 0.055;
        vy += HOOP_G * step;
        x += vx * step;
        y += vy * step;
        wctx.fillStyle = `rgba(255,255,255,${0.85 - i * 0.08})`;
        wctx.fillRect(Math.round(x), Math.round(y), 1, 1);
      }
      // the pull: a line back to the pointer
      const pull = Math.min(1, Math.hypot(v.vx, v.vy) / (AIM_MAX * AIM_POWER));
      wctx.fillStyle = pull > 0.85 ? 'rgba(239,71,111,0.8)' : 'rgba(255,209,102,0.8)';
      const n = 6;
      for (let i = 1; i <= n; i++) {
        const k = i / n;
        wctx.fillRect(Math.round(aim.ball.x + (aim.to.x - aim.ball.x) * k * pull), Math.round(aim.ball.y - 4 + (aim.to.y - aim.ball.y + 4) * k * pull), 1, 1);
      }
    }
  }

  /** "+3", "Swish!", "New best": floating text in screen space, crisp at any zoom. */
  function drawHoopTexts(t) {
    for (let i = hoop.texts.length - 1; i >= 0; i--) {
      const p = hoop.texts[i];
      const age = t - p.born;
      const life = p.big ? 2600 : 1300;
      if (age > life) {
        hoop.texts.splice(i, 1);
        continue;
      }
      const s = screenOf(p.x, p.y - (age / life) * 12);
      const px = Math.round(Math.max(10, Math.min(p.big ? 22 : 16, zoom * (p.big ? 5 : 3.6) / dpr)) * dpr);
      ctx.font = `800 ${px}px ${uiFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.globalAlpha = age > life - 400 ? (life - age) / 400 : 1;
      ctx.lineWidth = Math.max(2, px / 5);
      ctx.strokeStyle = 'rgba(20,18,30,0.85)';
      ctx.strokeText(p.text, s.x, s.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, s.x, s.y);
      ctx.globalAlpha = 1;
    }
  }

  // The shootout scoreboard, a pill at the bottom of the office.
  let hoopHud = null;
  let hoopHudSig = '';
  function renderHoopHud(t) {
    const g = hoop.game;
    const showFinal = !g && hoop.final && t - hoop.endedAt < 5000;
    const sig = g ? `g|${Math.ceil((g.until - t) / 1000)}|${g.score}|${hoop.streak >= 3}` : showFinal ? 'f' : '';
    if (sig === hoopHudSig) return;
    hoopHudSig = sig;
    if (!sig) {
      if (hoopHud) hoopHud.hidden = true;
      return;
    }
    if (!hoopHud) {
      hoopHud = document.createElement('div');
      hoopHud.id = 'hoopHud';
      hoopHud.setAttribute('role', 'status');
      hoopHud.addEventListener('click', (e) => {
        if (e.target.closest('[data-hoop="stop"]')) endShootout(true);
        if (e.target.closest('[data-hoop="again"]')) startShootout();
      });
      document.body.appendChild(hoopHud);
    }
    hoopHud.hidden = false;
    if (g) {
      const left = Math.max(0, Math.ceil((g.until - t) / 1000));
      hoopHud.innerHTML = `<span>🏀 Shootout</span><b>${g.score} pts</b><span class="${left <= 5 ? 'hot' : ''}">0:${String(left).padStart(2, '0')}</span>${hoop.streak >= 3 ? '<span class="fire">🔥 on fire ×2</span>' : ''}<span class="dim">best ${hoop.best}</span><button type="button" data-hoop="stop">Stop</button>`;
    } else {
      const f = hoop.final;
      hoopHud.innerHTML = `<span>🏀 ${f.best ? 'New best!' : 'Time!'}</span><b>${f.score} pts</b><span class="dim">${f.made} of ${f.shots} in · best ${hoop.best}</span><button type="button" data-hoop="again">Play again</button>`;
    }
  }

  function showBallTip(e) {
    tip.innerHTML = `<div class="tip-title">🏀 Shoot some hoops</div><div class="tip-hint">Drag back from the ball, then let go to shoot. Swish = 3, off the rim or the glass = 2, the far spots +1, three in a row and you're on fire</div>`;
    placeTip(e);
  }

  function showHoopTip(e) {
    const g = hoop.game;
    tip.innerHTML = `<div class="tip-title">Hoop</div><div class="tip-sub">${g ? `Shootout: ${g.score} pts` : `Best shootout: ${hoop.best} pts`}</div><div class="tip-hint">${g ? 'Keep shooting! Esc stops' : 'Click for a 30-second shootout'}</div>`;
    placeTip(e);
  }

  window.addEventListener('mousemove', (e) => {
    if (aim) aim.to = worldNear(e, aim.ball.x);
    if (cueAim) cueAim.to = worldNear(e, POOL.x);
    if (lg.darts) lg.darts.mouse = worldNear(e, DARTBOARD.cx);
    if (lg.pong) lg.pong.mouseY = worldNear(e, PINGPONG.x).y;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (aim) aim = null;
    else if (cueAim) cueAim = null;
    else if (lg.darts) endDarts(true);
    else if (lg.pong) endPong(true);
    else if (hoop.game) endShootout(true);
  });

  // ------------------------------------------------------------------ playable lounge games

  /**
   * Games the user can play, like the hoop. Darts: click the board, then click again to throw while the aim
   * drifts; six darts, best score kept. Ping-pong: click the table, then move the pointer up and down to
   * work your paddle; three lives. Pool: drag back from the cue ball and let go. Esc stops a game.
   */
  const lg = {
    darts: null, // { left, score, flying, stuck, mouse, over }
    dartsFinal: null,
    pong: null, // { score, lives, ball, py, oy, mouseY, ... }
    pongFinal: null,
    poolFinal: null,
    best: Object.assign({ darts: 0, pong: 0, pool: 0 }, (vscode.getState() || {}).gameBest),
  };
  let cueAim = null; // { to: { x, y } }
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function saveBest() {
    vscode.setState({ ...(vscode.getState() || {}), gameBest: lg.best });
  }

  const overDartBoard = (wp) => features.games && !lg.pong && Math.hypot(wp.x - DARTBOARD.cx, wp.y - DARTBOARD.cy) <= 9;
  const overPingPong = (wp) => features.games && !lg.darts && !lg.pong && wp.x >= PINGPONG.x && wp.x <= PINGPONG.x + PINGPONG.w && wp.y >= PINGPONG.y && wp.y <= PINGPONG.y + PINGPONG.h - 4;
  function overCueBall(wp) {
    if (!features.games || pool.cue || lg.darts || lg.pong || pool.balls.some((b) => b.vx || b.vy)) return false;
    const cb = pool.balls.find((b) => b.cueBall);
    return !!cb && Math.hypot(wp.x - cb.x, wp.y - cb.y) <= 5;
  }

  function gameMouseDown(e) {
    if (!features.games || e.button !== 0) return false;
    if (lg.darts) {
      throwDart();
      return true;
    }
    const wp = worldFromEvent(e);
    if (overCueBall(wp)) {
      cueAim = { to: wp };
      tip.hidden = true;
      canvas.style.cursor = 'grabbing';
      return true;
    }
    return false;
  }

  function showGameTip(kind, e) {
    const b = lg.best;
    const html = {
      darts: '<div class="tip-title">🎯 Darts</div><div class="tip-sub">' + (b.darts ? 'Best: ' + b.darts + ' pts' : 'Six darts, highest score wins') + '</div><div class="tip-hint">Click to play. The aim drifts: click to throw when it is on the bull. Esc stops</div>',
      pong: '<div class="tip-title">🏓 Ping-pong</div><div class="tip-sub">' + (b.pong ? 'Best: ' + b.pong : 'Return the ball, three lives') + '</div><div class="tip-hint">Click the table, then move the pointer up and down to work your paddle. Esc stops</div>',
      cue: '<div class="tip-title">🎱 Pool</div><div class="tip-sub">' + (b.pool ? 'Best rack: ' + b.pool + ' shots' : 'Clear the rack in the fewest shots') + '</div><div class="tip-hint">Drag back from the cue ball and let go. Further back is harder</div>',
    }[kind];
    tip.innerHTML = html;
    placeTip(e);
  }

  // ---- darts

  /** Where a dart thrown right now would land: the pointer, swaying. */
  function dartReticle(t) {
    const m = lg.darts.mouse;
    return { x: m.x + Math.sin(t / 260) * 3.2 + Math.sin(t / 97) * 0.8, y: m.y + Math.cos(t / 310) * 3.2 };
  }
  const dartScore = (d) => (d < 1.2 ? 50 : d < 2.3 ? 25 : d < 4.4 ? 10 : d < 5.5 ? 30 : d < 6.2 ? 10 : d < 6.9 ? 5 : 0);

  function startDarts() {
    if (lg.darts || !features.games) return;
    const t = now();
    endPong(true);
    lg.dartsFinal = null;
    lg.darts = { left: 6, score: 0, flying: null, stuck: [], mouse: { x: DARTBOARD.cx, y: DARTBOARD.cy }, over: 0 };
    tip.hidden = true;
    gameSound('move');
    renderGameHud(t);
  }

  function throwDart() {
    const g = lg.darts;
    if (!g || g.over || g.flying || g.left <= 0) return;
    const t = now();
    const r = dartReticle(t);
    g.left--;
    g.flying = { x0: DARTBOARD.cx + 3, y0: DARTBOARD.cy + 76, tx: r.x, ty: r.y, start: t, dur: 360 };
    gameSound('dart');
  }

  function userDartsStep(t) {
    const g = lg.darts;
    if (!g) return;
    if (!features.games) return endDarts(true);
    if (g.over) {
      if (t - g.over > 3500) lg.darts = null;
      return;
    }
    const f = g.flying;
    if (!f || t < f.start + f.dur) return;
    g.flying = null;
    g.stuck.push({ x: f.tx, y: f.ty });
    const pts = dartScore(Math.hypot(f.tx - DARTBOARD.cx, f.ty - DARTBOARD.cy));
    g.score += pts;
    if (pts >= 50) dartGame.spark = { x: f.tx, y: f.ty, at: t };
    gameSound(pts >= 50 ? 'bull' : 'dart');
    hoopText(f.tx, f.ty - 8, pts >= 50 ? 'Bullseye! 50' : pts ? '+' + pts : 'Miss', pts >= 50 ? '#ffd166' : pts >= 30 ? '#7fe3a0' : '#ffffff', pts >= 50 ? 1 : 0);
    if (g.left <= 0) {
      g.over = t;
      const best = g.score > lg.best.darts;
      if (best) {
        lg.best.darts = g.score;
        saveBest();
      }
      lg.dartsFinal = { score: g.score, best, at: t };
      gameSound(best ? 'bull' : 'move');
    }
  }

  function endDarts(stopped) {
    if (!lg.darts) return;
    lg.darts = null;
    if (stopped) lg.dartsFinal = null;
    renderGameHud(now());
  }

  function drawUserDartsOverlay(t) {
    const g = lg.darts;
    if (!g) return;
    if (g.flying) {
      const f = g.flying;
      const s = Math.min(1, (t - f.start) / f.dur);
      const e = 1 - (1 - s) * (1 - s);
      const x = Math.round(f.x0 + (f.tx - f.x0) * e);
      const y = Math.round(f.y0 + (f.ty - f.y0) * e - Math.sin(Math.PI * s) * 6);
      wctx.fillStyle = '#ffd66b';
      wctx.fillRect(x - 1, y, 2, s < 0.8 ? 3 : 2);
      wctx.fillStyle = '#ffffff';
      wctx.fillRect(x, y - 1, 1, 1);
    } else if (!g.over) {
      const r = dartReticle(t);
      const x = Math.round(r.x), y = Math.round(r.y);
      wctx.fillStyle = 'rgba(255,255,255,0.95)';
      for (const [dx, dy] of [[-4, 0], [-3, 0], [3, 0], [4, 0], [0, -4], [0, -3], [0, 3], [0, 4]]) wctx.fillRect(x + dx, y + dy, 1, 1);
      wctx.fillStyle = '#ef476f';
      wctx.fillRect(x, y, 1, 1);
    }
  }

  // ---- ping-pong

  function startPong() {
    if (lg.pong || !features.games) return;
    const t = now();
    endDarts(true);
    lg.pongFinal = null;
    const top = PINGPONG.y + S.PINGPONG_TOP.y;
    lg.pong = { score: 0, lives: 3, ball: null, top, ymin: top + 3, ymax: top + 18, px: PINGPONG.x + 3, ox: PINGPONG.x + 44, py: top + 10, oy: top + 10, mouseY: top + 10, serveAt: t + 700, aiMiss: false, last: t };
    tip.hidden = true;
    gameSound('move');
    renderGameHud(t);
  }

  function endPong(stopped) {
    const g = lg.pong;
    if (!g) return;
    lg.pong = null;
    const t = now();
    if (stopped) lg.pongFinal = null;
    else {
      const best = g.score > lg.best.pong;
      if (best) {
        lg.best.pong = g.score;
        saveBest();
      }
      lg.pongFinal = { score: g.score, best, at: t };
      gameSound(best ? 'bull' : 'move');
    }
    renderGameHud(t);
  }

  function pongGameStep(t) {
    const g = lg.pong;
    const dt = Math.min(0.05, (t - g.last) / 1000);
    g.last = t;
    if (!features.games) return endPong(true);
    g.py = clamp(g.mouseY, g.ymin, g.ymax);
    const b = g.ball;
    if (!b) {
      g.oy += clamp(g.top + 10 - g.oy, -60 * dt, 60 * dt);
      if (t >= g.serveAt) {
        g.ball = { x: g.px + 4, y: rand(g.ymin, g.ymax), vx: 70, vy: rand(-22, 22) };
        g.aiMiss = Math.random() < 0.08;
      }
      return;
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.y < g.ymin) (b.y = g.ymin), (b.vy = Math.abs(b.vy));
    if (b.y > g.ymax) (b.y = g.ymax), (b.vy = -Math.abs(b.vy));
    const target = b.vx > 0 ? (g.aiMiss ? (b.y < g.top + 10 ? g.ymax : g.ymin) : b.y) : g.top + 10;
    g.oy += clamp(target - g.oy, -80 * dt, 80 * dt);
    const coach = sideActor('pingpong', 0);
    const rival = sideActor('pingpong', 1);
    if (b.vx < 0 && b.x <= g.px + 1) {
      if (Math.abs(b.y - g.py) <= 4.2) {
        b.x = g.px + 1;
        b.vx = Math.min(150, Math.abs(b.vx) * 1.05);
        b.vy = clamp(b.vy + (b.y - g.py) * 7, -70, 70);
        g.score++;
        gameSound('tock');
        if (coach) coach.waveUntil = t + 240;
      } else if (b.x < g.px - 3) {
        g.lives--;
        g.ball = null;
        g.serveAt = t + 1000;
        hoopText(g.px + 8, g.top + 8, 'Miss', '#ef6b62', 0);
        gameSound('move');
        if (g.lives <= 0) endPong(false);
      }
    } else if (b.vx > 0 && b.x >= g.ox - 1) {
      if (!g.aiMiss && Math.abs(b.y - g.oy) <= 4.2) {
        b.x = g.ox - 1;
        b.vx = -Math.abs(b.vx);
        b.vy = clamp(b.vy + (b.y - g.oy) * 5 + rand(-10, 10), -70, 70);
        gameSound('tock');
        if (rival) rival.waveUntil = t + 240;
      } else if (b.x > g.ox + 3) {
        g.score += 5;
        g.ball = null;
        g.serveAt = t + 900;
        g.aiMiss = false;
        hoopText(g.ox - 10, g.top + 8, 'Point! +5', '#7fe3a0', 0);
        gameSound('bull');
      }
    }
  }

  function drawPongGame(t) {
    pongGameStep(t);
    sprite(S.pingPongTable(), PINGPONG.x, PINGPONG.y);
    const g = lg.pong;
    if (!g) return;
    wctx.fillStyle = '#d93a3a';
    wctx.fillRect(Math.round(g.px) - 1, Math.round(g.py) - 3, 2, 6);
    wctx.fillStyle = '#2b2f3a';
    wctx.fillRect(Math.round(g.ox) - 1, Math.round(g.oy) - 3, 2, 6);
    const b = g.ball;
    if (!b) return;
    const k = clamp((b.x - g.px) / (g.ox - g.px), 0, 1);
    const z = 4 * Math.sin(Math.PI * ((k * 2) % 1));
    wctx.fillStyle = 'rgba(0,0,0,0.25)';
    wctx.fillRect(Math.round(b.x), Math.round(b.y), 2, 1);
    wctx.fillStyle = '#fff7e0';
    wctx.fillRect(Math.round(b.x), Math.round(b.y - z - 1), 2, 2);
  }

  // ---- pool

  const POOL_PULL = 26; // longest pull back, world px
  function poolAim() {
    const cb = pool.balls.find((b) => b.cueBall);
    if (!cueAim || !cb) return null;
    const dx = cb.x - cueAim.to.x, dy = cb.y - cueAim.to.y;
    const len = Math.hypot(dx, dy);
    if (len < 3) return null;
    return { cb, ux: dx / len, uy: dy / len, power: Math.min(len, POOL_PULL) / POOL_PULL, pull: Math.min(len, POOL_PULL) };
  }

  function poolRelease() {
    const a = poolAim();
    cueAim = null;
    if (!a || pool.cue || pool.balls.some((b) => b.vx || b.vy)) return;
    const speed = 40 + a.power * 120;
    a.cb.vx = a.ux * speed;
    a.cb.vy = a.uy * speed;
    const t = now();
    if (!pool.user) pool.user = { shots: 0, potted: 0, lastAt: t, start: pool.balls.length - 1 };
    pool.user.shots++;
    pool.user.lastAt = t;
    lg.poolFinal = null;
    gameSound('tock');
    renderGameHud(t);
  }

  function drawCueAim() {
    const a = poolAim();
    if (!a) return;
    // the cue, pulled back along the line of the shot, and dots showing where the ball will go
    for (let i = 0; i < 14; i++) {
      const d = 2 + a.pull * 0.6 + i;
      wctx.fillStyle = i < 2 ? '#f5f1e6' : i < 10 ? '#c9a36a' : '#5a3d29';
      wctx.fillRect(Math.round(a.cb.x - a.ux * d), Math.round(a.cb.y - a.uy * d), 1, 1);
    }
    wctx.fillStyle = 'rgba(255,255,255,0.7)';
    for (let i = 3; i < 3 + Math.round(4 + a.power * 8); i += 2) wctx.fillRect(Math.round(a.cb.x + a.ux * i), Math.round(a.cb.y + a.uy * i), 1, 1);
  }

  /** A ball dropped into a pocket; the user's shots keep score. */
  function poolPocketed(b) {
    if (!pool.user) return;
    if (b.cueBall) hoopText(b.x, b.y - 6, 'Scratch', '#ef6b62', 0);
    else {
      pool.user.potted++;
      hoopText(b.x, b.y - 6, 'Potted!', '#7fe3a0', 0);
      gameSound('bull');
    }
    renderGameHud(now());
  }

  function poolCleared(t) {
    const u = pool.user;
    pool.user = null;
    if (!u || !u.shots) return;
    const best = u.start >= 6 && (!lg.best.pool || u.shots < lg.best.pool); // only a full rack counts
    if (best) {
      lg.best.pool = u.shots;
      saveBest();
    }
    lg.poolFinal = { shots: u.shots, best, at: t };
    hoopText(POOL.x + 24, POOL.y + 6, best ? 'New best: ' + u.shots + ' shots!' : 'Rack cleared in ' + u.shots, best ? '#ffd166' : '#ffffff', 1);
    gameSound(best ? 'bull' : 'move');
    renderGameHud(t);
  }

  // ---- scoreboard

  let gameHud = null;
  let gameHudSig = '';
  function renderGameHud(t) {
    let sig = '';
    let html = '';
    const d = lg.darts, p = lg.pong, u = pool.user;
    if (u && t - u.lastAt > 45_000) pool.user = null; // walked away from a half-played rack
    if (d && !d.over) {
      sig = 'd|' + d.score + '|' + d.left;
      html = '<span>🎯 Darts</span><b>' + d.score + ' pts</b><span>' + d.left + ' left</span><span class="dim">best ' + lg.best.darts + '</span><button type="button" data-game="stop">Stop</button>';
    } else if (p) {
      sig = 'p|' + p.score + '|' + p.lives;
      html = '<span>🏓 Rally</span><b>' + p.score + '</b><span>' + '❤'.repeat(Math.max(0, p.lives)) + '</span><span class="dim">best ' + lg.best.pong + '</span><button type="button" data-game="stop">Stop</button>';
    } else if (pool.user) {
      sig = 'u|' + pool.user.shots + '|' + pool.user.potted;
      html = '<span>🎱 Pool</span><b>' + pool.user.shots + ' shots</b><span>' + pool.user.potted + ' of ' + pool.user.start + ' potted</span>' + (lg.best.pool ? '<span class="dim">best ' + lg.best.pool + '</span>' : '') + '<button type="button" data-game="rerack">Re-rack</button>';
    } else if (d && d.over && lg.dartsFinal) {
      const f = lg.dartsFinal;
      sig = 'df';
      html = '<span>🎯 ' + (f.best ? 'New best!' : 'Done') + '</span><b>' + f.score + ' pts</b><span class="dim">best ' + lg.best.darts + '</span><button type="button" data-game="darts">Play again</button>';
    } else if (lg.dartsFinal && t - lg.dartsFinal.at < 5000) {
      const f = lg.dartsFinal;
      sig = 'df';
      html = '<span>🎯 ' + (f.best ? 'New best!' : 'Done') + '</span><b>' + f.score + ' pts</b><span class="dim">best ' + lg.best.darts + '</span><button type="button" data-game="darts">Play again</button>';
    } else if (lg.pongFinal && t - lg.pongFinal.at < 5000) {
      const f = lg.pongFinal;
      sig = 'pf';
      html = '<span>🏓 ' + (f.best ? 'New best!' : 'Game over') + '</span><b>' + f.score + '</b><span class="dim">best ' + lg.best.pong + '</span><button type="button" data-game="pong">Play again</button>';
    } else if (lg.poolFinal && t - lg.poolFinal.at < 5000) {
      const f = lg.poolFinal;
      sig = 'uf';
      html = '<span>🎱 ' + (f.best ? 'New best!' : 'Rack cleared') + '</span><b>' + f.shots + ' shots</b><span class="dim">best ' + lg.best.pool + '</span>';
    }
    if (sig === gameHudSig) return;
    gameHudSig = sig;
    if (!sig) {
      if (gameHud) gameHud.hidden = true;
      return;
    }
    if (!gameHud) {
      gameHud = document.createElement('div');
      gameHud.id = 'gameHud';
      gameHud.setAttribute('role', 'status');
      gameHud.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-game]');
        if (!btn) return;
        const what = btn.dataset.game;
        if (what === 'stop') {
          if (lg.darts) endDarts(true);
          else endPong(true);
        } else if (what === 'darts') (lg.darts = null), startDarts();
        else if (what === 'pong') startPong();
        else if (what === 'rerack') {
          pool.user = null;
          rackBalls();
        }
        renderGameHud(now());
      });
      document.body.appendChild(gameHud);
    }
    gameHud.hidden = false;
    gameHud.innerHTML = html;
  }

  // ------------------------------------------------------------------ task board

  const TODO_COLOR = { done: '#7fd38f', active: '#ffb347', pending: '#fff0a0', failed: '#ef6b62' };

  /** What each lead is working on: its to-do list, else the tasks it handed to helpers. */
  function boardColumns() {
    const cols = [];
    for (const a of actors.values()) {
      if (a.leaving || !isLead(a) || !a.view) continue;
      const v = a.view;
      const items = (v.todos && v.todos.length ? v.todos : (v.delegations || []).map((d) => ({ text: d.task, status: d.status === 'failed' ? 'failed' : d.status })));
      if (!items.length) continue;
      cols.push({ actor: a, items, color: S.PALETTES[a.palette % S.PALETTES.length].shirt });
    }
    return cols.slice(0, 3);
  }

  /** Sticky notes on the whiteboard: a column per lead, one note per task, coloured by how far along it is. */
  function drawTaskBoard(t) {
    const cols = boardColumns();
    if (!cols.length) return;
    const x0 = 66;
    const y0 = 6;
    const colW = Math.floor(42 / cols.length);
    cols.forEach((col, i) => {
      const cx = x0 + i * colW + 1;
      wctx.fillStyle = col.color;
      wctx.fillRect(cx, y0 + 1, colW - 3, 1);
      const perRow = Math.max(1, Math.floor((colW - 2) / 4));
      col.items.slice(0, perRow * 4).forEach((it, j) => {
        const nx = cx + (j % perRow) * 4;
        const ny = y0 + 4 + Math.floor(j / perRow) * 4;
        wctx.fillStyle = TODO_COLOR[it.status] || TODO_COLOR.pending;
        if (it.status === 'active' && Math.floor(t / 600) % 2) wctx.fillStyle = '#ffd08a';
        wctx.fillRect(nx, ny, 3, 3);
        wctx.fillStyle = 'rgba(0,0,0,0.18)';
        wctx.fillRect(nx, ny + 3, 3, 1);
      });
    });
  }

  function taskBoardTip() {
    const cols = boardColumns();
    if (!cols.length) return '<div class="tip-status idle">No tasks on the board right now</div>';
    const mark = { done: '☑', active: '◐', pending: '☐', failed: '✗' };
    return cols
      .map((c) => {
        const v = c.actor.view;
        const done = c.items.filter((i) => i.status === 'done').length;
        const rows = c.items
          .slice(0, 8)
          .map((i) => `<div class="task-row ${i.status}">${mark[i.status] || '☐'} ${escapeHtml(trunc(i.text, 60))}</div>`)
          .join('');
        const more = c.items.length > 8 ? `<div class="tip-sub">…and ${c.items.length - 8} more</div>` : '';
        return `<div class="tip-sec"><div class="tip-h"><span class="dept-dot" style="background:${c.color}"></span>★ ${escapeHtml(v.name)} · ${done} of ${c.items.length} done</div>${v.title ? `<div class="tip-sub">${escapeHtml(trunc(v.title, 60))}</div>` : ''}${rows}${more}</div>`;
      })
      .join('');
  }

  // ------------------------------------------------------------------ daily report

  let reportEl = null;
  let reportDay = '';

  function openReport(day) {
    if (!reportEl) {
      reportEl = document.createElement('div');
      reportEl.id = 'report';
      reportEl.setAttribute('role', 'dialog');
      reportEl.setAttribute('aria-label', "Today's report");
      reportEl.hidden = true;
      document.body.appendChild(reportEl);
      reportEl.addEventListener('click', (e) => {
        const b = e.target.closest('[data-r]');
        if (e.target === reportEl || (b && b.dataset.r === 'close')) return closeReport();
        if (!b) return;
        if (b.dataset.r === 'day') vscode.postMessage({ type: 'getReport', day: b.dataset.day });
        if (b.dataset.r === 'copy' && reportEl.dataset.text) {
          navigator.clipboard.writeText(reportEl.dataset.text).then(
            () => (b.textContent = 'Copied ✓'),
            () => (b.textContent = 'Copy failed'),
          );
        }
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && reportEl && !reportEl.hidden) closeReport();
      });
    }
    reportEl.innerHTML = '<div class="receipt"><div class="receipt-body">Printing…</div></div>';
    reportEl.hidden = false;
    closeCard();
    vscode.postMessage({ type: 'getReport', day: day || '' });
  }

  function closeReport() {
    if (reportEl) reportEl.hidden = true;
  }

  const fmtDuration = (ms) => {
    const m = Math.round(ms / 60_000);
    return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min';
  };
  const fmtDay = (day) => {
    const d = new Date(day + 'T12:00:00');
    const today = new Date();
    const y = new Date(today.getTime() - 86_400_000);
    const same = (a, b) => a.toDateString() === b.toDateString();
    return same(d, today) ? 'Today' : same(d, y) ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
  };

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function renderReport(m) {
    if (!reportEl || reportEl.hidden) return;
    reportDay = m.day;
    const s = m.total;
    const i = m.days.indexOf(m.day);
    const older = m.days[i + 1];
    const newer = i > 0 ? m.days[i - 1] : null;
    const row = (label, value) => `<div class="r-row"><span>${label}</span><span>${value}</span></div>`;
    const lines = [
      ['Sessions', String(m.sessions.length)],
      ['Turns', String(s.turns)],
      ['Time working', fmtDuration(s.workMs)],
      ['Tool calls', String(s.tools)],
      ['Files changed', `${s.filesChanged} (+${s.linesAdded} −${s.linesRemoved})`],
      ['Commits / pushes', `${s.commits} / ${s.pushes}`],
      ['Test runs', `${s.testsPassed} ✓  ${s.testsFailed} ✗`],
      ['Tokens in / out', `${fmtTokens(s.tokensIn)} / ${fmtTokens(s.tokensOut)}`],
      ['Read from cache', fmtTokens(s.cacheRead)],
    ];
    const per = m.sessions
      .slice(0, 12)
      .map(
        (x) => `<div class="r-session"><div class="r-name">★ ${escapeHtml(trunc(x.name, 30))} <span>${escapeHtml(x.folder)}</span></div>
          <div class="r-meta">${plural(x.turns, "turn")} · ${fmtDuration(x.workMs)} · ${plural(x.filesChanged, "file")} · ${plural(x.commits, "commit")} · ${fmtTokens(x.tokensOut)} out</div></div>`,
      )
      .join('');
    const title = fmtDay(m.day);
    reportEl.innerHTML = `<div class="receipt">
      <div class="receipt-body">
        <div class="r-head">${escapeHtml(officeName || 'Pixel HQ')}</div>
        <div class="r-sub">Daily report · ${escapeHtml(title)}${title === 'Today' ? ' so far' : ''}</div>
        <div class="r-nav"><button type="button" data-r="day" data-day="${older || ''}"${older ? '' : ' disabled'} aria-label="Earlier day">◀</button><span>${escapeHtml(m.day)}</span><button type="button" data-r="day" data-day="${newer || ''}"${newer ? '' : ' disabled'} aria-label="Later day">▶</button></div>
        <div class="r-rule"></div>
        ${m.sessions.length ? lines.map(([a, b]) => row(a, escapeHtml(b))).join('') : '<div class="r-empty">No work recorded for this day yet.</div>'}
        ${per ? `<div class="r-rule"></div><div class="r-h">By session</div>${per}` : ''}
        <div class="r-rule"></div>
        <div class="r-foot">Counts what the office has read from your Claude Code transcripts. Thank you for your business!</div>
      </div>
      <div class="r-actions"><button type="button" data-r="copy">Copy as text</button><button type="button" class="primary" data-r="close">Close</button></div>
    </div>`;
    reportEl.dataset.text = [`${officeName || 'Pixel HQ'}: daily report, ${m.day}`, ...lines.map(([a, b]) => `${a}: ${b}`), ...m.sessions.map((x) => `- ${x.name} (${x.folder}): ${plural(x.turns, "turn")}, ${fmtDuration(x.workMs)}, ${plural(x.filesChanged, "file")}, ${plural(x.commits, "commit")}`)].join('\n');
    const close = reportEl.querySelector('[data-r="close"]');
    if (close) close.focus();
  }

  // ------------------------------------------------------------------ GIF recording

  const REC_SECONDS = 8;
  const REC_FPS = 10;
  const REC_MAX_W = 760;
  let recording = null; // { frames: Uint8Array[] of RGBA, w, h, timer, start, phase }
  let recEl = null;

  function recStatus(html) {
    if (!recEl) {
      recEl = document.createElement('div');
      recEl.id = 'recStatus';
      recEl.setAttribute('role', 'status');
      document.body.appendChild(recEl);
      recEl.addEventListener('click', (e) => {
        if (e.target.closest('[data-rec="stop"]') && recording && recording.phase === 'rec') finishRecording();
      });
    }
    recEl.hidden = !html;
    recEl.innerHTML = html || '';
  }

  function startRecording() {
    if (recording) return;
    // Only the part of the canvas the office covers, not the empty bands around it.
    const sx = Math.max(0, offX);
    const sy = Math.max(0, offY);
    const sw = Math.max(16, Math.min(canvas.width, offX + view.w * zoom) - sx);
    const sh = Math.max(16, Math.min(canvas.height, offY + view.h * zoom) - sy);
    const scale = Math.min(1, REC_MAX_W / sw);
    const w = Math.max(16, Math.round(sw * scale));
    const h = Math.max(16, Math.round(sh * scale));
    const grab = document.createElement('canvas');
    grab.width = w;
    grab.height = h;
    const g = grab.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = scale < 1;
    recording = { frames: [], w, h, start: now(), phase: 'rec', timer: 0 };
    const capture = () => {
      if (!recording || recording.phase !== 'rec') return;
      g.fillStyle = '#1e1e1e';
      g.fillRect(0, 0, w, h);
      g.drawImage(canvas, sx, sy, sw, sh, 0, 0, w, h);
      recording.frames.push(g.getImageData(0, 0, w, h).data);
      const left = Math.ceil(REC_SECONDS - (now() - recording.start) / 1000);
      recStatus(`<span class="rec-dot"></span> Recording ${Math.max(0, left)} s <button type="button" data-rec="stop">Stop</button>`);
      if (recording.frames.length >= REC_SECONDS * REC_FPS) finishRecording();
    };
    recording.timer = setInterval(capture, 1000 / REC_FPS);
    capture();
    if (recBtn) recBtn.classList.add('on');
  }

  async function finishRecording() {
    const rec = recording;
    if (!rec || rec.phase !== 'rec') return;
    rec.phase = 'encode';
    clearInterval(rec.timer);
    if (recBtn) recBtn.classList.remove('on');
    try {
      recStatus('Making the GIF… 0%');
      const bytes = await encodeGif(rec.w, rec.h, rec.frames, Math.round(100 / REC_FPS), (k) => recStatus(`Making the GIF… ${Math.round(k * 100)}%`));
      recStatus('Saving…');
      vscode.postMessage({ type: 'saveGif', data: toBase64(bytes) });
      setTimeout(() => recStatus(''), 1500);
    } catch (err) {
      recStatus(`Couldn't make the GIF: ${escapeHtml(String((err && err.message) || err))}`);
      setTimeout(() => recStatus(''), 5000);
    } finally {
      recording = null;
    }
  }

  function toBase64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  /** A growable byte buffer. */
  function byteSink() {
    let buf = new Uint8Array(1 << 20);
    let n = 0;
    const room = (k) => {
      if (n + k <= buf.length) return;
      const next = new Uint8Array(Math.max(buf.length * 2, n + k));
      next.set(buf.subarray(0, n));
      buf = next;
    };
    return {
      byte(b) {
        room(1);
        buf[n++] = b;
      },
      bytes(arr) {
        room(arr.length);
        buf.set(arr, n);
        n += arr.length;
      },
      word(w) {
        room(2);
        buf[n++] = w & 255;
        buf[n++] = (w >> 8) & 255;
      },
      str(s) {
        for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i));
      },
      done: () => buf.slice(0, n),
    };
  }

  /**
   * One 256-colour palette for the whole clip: the most used colours (5 bits per channel), every pixel
   * mapped to the nearest of them.
   */
  function buildPalette(frames) {
    const counts = new Uint32Array(32768);
    const stride = Math.max(1, Math.floor(frames.length / 12));
    for (let f = 0; f < frames.length; f += stride) {
      const d = frames[f];
      for (let i = 0; i < d.length; i += 8) counts[((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3)]++;
    }
    const bins = [];
    for (let b = 0; b < 32768; b++) if (counts[b]) bins.push(b);
    bins.sort((a, b) => counts[b] - counts[a]);
    const chosen = bins.slice(0, 255); // 255 stays free: the transparent index
    const palette = new Uint8Array(768);
    const rgb = chosen.map((b) => [((b >> 10) & 31) * 8 + 4, ((b >> 5) & 31) * 8 + 4, (b & 31) * 8 + 4]);
    rgb.forEach(([r, g, b], i) => palette.set([r, g, b], i * 3));
    const lookup = new Int16Array(32768).fill(-1);
    chosen.forEach((b, i) => (lookup[b] = i));
    const nearest = (bin) => {
      let v = lookup[bin];
      if (v >= 0) return v;
      const r = ((bin >> 10) & 31) * 8 + 4, g = ((bin >> 5) & 31) * 8 + 4, b = (bin & 31) * 8 + 4;
      let best = 0, bestD = Infinity;
      for (let i = 0; i < rgb.length; i++) {
        const dr = rgb[i][0] - r, dg = rgb[i][1] - g, db = rgb[i][2] - b;
        const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
        if (d < bestD) (bestD = d), (best = i);
      }
      return (lookup[bin] = best);
    };
    return { palette, nearest };
  }

  /** LZW-compress one frame's colour indices into GIF data sub-blocks. */
  const lzwCodes = new Int32Array(4096 * 256);
  const lzwStamp = new Int32Array(4096 * 256);
  let lzwGen = 0;
  function lzw(indices, out) {
    const MIN = 8;
    const CLEAR = 256;
    const EOI = 257;
    let size = MIN + 1;
    let next = EOI + 1;
    let cur = 0;
    let bits = 0;
    const block = new Uint8Array(255);
    let bn = 0;
    const flushBlock = () => {
      if (!bn) return;
      out.byte(bn);
      out.bytes(block.subarray(0, bn));
      bn = 0;
    };
    const emit = (code) => {
      cur |= code << bits;
      bits += size;
      while (bits >= 8) {
        block[bn++] = cur & 255;
        if (bn === 255) flushBlock();
        cur >>>= 8;
        bits -= 8;
      }
    };
    out.byte(MIN);
    lzwGen++;
    emit(CLEAR);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      if (lzwStamp[key] === lzwGen) {
        prefix = lzwCodes[key];
        continue;
      }
      emit(prefix);
      if (next === 4096) {
        emit(CLEAR);
        lzwGen++;
        next = EOI + 1;
        size = MIN + 1;
      } else {
        if (next >= 1 << size) size++;
        lzwCodes[key] = next++;
        lzwStamp[key] = lzwGen;
      }
      prefix = k;
    }
    emit(prefix);
    emit(EOI);
    if (bits > 0) {
      block[bn++] = cur & 255;
      if (bn === 255) flushBlock();
    }
    flushBlock();
    out.byte(0);
  }

  async function encodeGif(w, h, frames, delayCs, progress) {
    const { palette, nearest } = buildPalette(frames);
    const out = byteSink();
    out.str('GIF89a');
    out.word(w);
    out.word(h);
    out.byte(0xf7); // global colour table, 256 colours
    out.byte(0);
    out.byte(0);
    out.bytes(palette);
    out.bytes([0x21, 0xff, 0x0b]); // loop forever
    out.str('NETSCAPE2.0');
    out.bytes([0x03, 0x01, 0x00, 0x00, 0x00]);
    const CLEAR_IX = 255;
    let idx = new Uint8Array(w * h);
    let prev = null;
    for (let f = 0; f < frames.length; f++) {
      const d = frames[f];
      for (let p = 0, i = 0; p < idx.length; p++, i += 4) idx[p] = nearest(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
      // After the first frame, store only the rectangle that changed, with
      // unchanged pixels inside it left transparent over the frame before.
      let x0 = 0, y0 = 0, x1 = w - 1, y1 = h - 1;
      if (prev) {
        x0 = w;
        y0 = h;
        x1 = -1;
        y1 = -1;
        for (let y = 0, p = 0; y < h; y++) {
          for (let x = 0; x < w; x++, p++) {
            if (idx[p] === prev[p]) continue;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            y1 = y;
          }
        }
        if (x1 < 0) x0 = x1 = y0 = y1 = 0; // nothing moved: one clear pixel
      }
      const rw = x1 - x0 + 1;
      const rh = y1 - y0 + 1;
      let part = idx;
      if (prev) {
        part = new Uint8Array(rw * rh);
        for (let y = 0, q = 0; y < rh; y++) {
          for (let x = 0, p = (y0 + y) * w + x0; x < rw; x++, p++, q++) part[q] = idx[p] === prev[p] ? CLEAR_IX : idx[p];
        }
      }
      // graphic control: keep the frame underneath; index 255 is see-through
      out.bytes([0x21, 0xf9, 0x04, prev ? 0x05 : 0x04, delayCs & 255, (delayCs >> 8) & 255, prev ? CLEAR_IX : 0, 0]);
      out.byte(0x2c);
      out.word(x0);
      out.word(y0);
      out.word(rw);
      out.word(rh);
      out.byte(0);
      lzw(part, out);
      if (prev) [prev, idx] = [idx, prev];
      else (prev = idx), (idx = new Uint8Array(w * h));
      frames[f] = null; // free it as we go
      if (progress) progress((f + 1) / frames.length);
      await new Promise((r) => setTimeout(r, 0)); // keep the office moving
    }
    out.byte(0x3b);
    return out.done();
  }

  // Toolbar: record button, before the settings gear.
  const recBtn = document.createElement('button');
  recBtn.id = 'recBtn';
  recBtn.className = 'icon';
  recBtn.title = `Record a ${REC_SECONDS} s GIF of the office`;
  recBtn.setAttribute('aria-label', recBtn.title);
  recBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="8" cy="8" r="3" fill="currentColor"/></svg>';
  recBtn.onclick = () => (recording && recording.phase === 'rec' ? finishRecording() : startRecording());
  if (settingsBtn && settingsBtn.parentNode) settingsBtn.parentNode.insertBefore(recBtn, settingsBtn);

  // ------------------------------------------------------------------ main loop

  let last = now();
  function frame() {
    const t = now();
    const dt = Math.min(0.1, (t - last) / 1000);
    last = t;

    for (const actor of actors.values()) {
      think(actor, t);
      actor.update(dt);
      if (actor.flash && t > actor.flash.until) actor.flash = null;
      if (!actor.flash && actor.flashQueue.length) {
        const e = actor.flashQueue.shift();
        actor.flash = { kind: e.kind, name: e.name, until: t + FLASH_MS };
      }
      stepSpeech(actor, t);
    }
    for (const [id, actor] of actors) if (actor.gone) actors.delete(id);
    petStep(t, dt);
    hoopStep(t, dt);
    if (Math.floor(t / 250) !== Math.floor((t - dt * 1000) / 250)) {
      if (card) updateCardCountdown();
      if (chat) updateChatCountdown();
    }
    launchRockets(t);

    layout();
    drawWorld(t);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    blitWorld();
    drawOfficeName();
    drawDepartmentNames();
    drawLeadPlate();
    drawBubbles(t);
    blitWorld();
    drawTeamLines(t);
    drawLabels(t);
    drawHoopTexts(t);
    drawSpeech(t);
    requestAnimationFrame(frame);
  }

  renderSound();
  renderChips();
  requestAnimationFrame(frame);
  vscode.postMessage({ type: 'ready' });

  // Test hook for the standalone preview page.
  window.__pixelOffice = {
    openLauncher,
    actors,
    pool,
    outbox,
    TUNE,
    features,
    pet,
    petGo,
    walkable,
    confetti,
    celebrate,
    RESOURCES,
    hoop,
    HOOP,
    startShootout,
    /** Is the background music playing (scheduler running)? */
    musicPlaying: () => !!music.timer,
    tone,
    /** Force a season (spring, summer, autumn, winter, halloween, christmas), 'auto' or 'off'. */
    setSeason(name) {
      seasonSetting = name === 'off' ? 'off' : name || 'auto';
      features.seasons = name !== 'off';
      refreshSeason();
    },
    world: { w: WORLD_W, h: WORLD_H },
    lg,
    DARTBOARD,
    PINGPONG,
    dartGame,
    pong,
    chess,
    LOUNGE,
    claimSpot,
    /** Pretend it's this hour (0-24), or null for the real time. */
    setHour(h) {
      hourOverride = h;
      skyKey = '';
    },
    /** World px -> client px (for tests). */
    toClient(wx, wy) {
      const r = canvas.getBoundingClientRect();
      const p = screenOf(wx, wy);
      return { x: r.left + p.x / dpr, y: r.top + p.y / dpr };
    },
  };
})();
