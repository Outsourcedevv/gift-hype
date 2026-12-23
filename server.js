// Unbound: TikTok LIVE gifts play sounds and make things happen in your games.
//
// Each "game" has its own gift list. A gift can play a sound, pop up on the stream overlay, and
// do things in the game, through one of these:
//   minecraft - commands sent to a Minecraft server over RCON
//   websocket - JSON messages to your own game, which connects to ws://127.0.0.1:<wsPort>
//   bubblewrap - Bubble Wrap, Unbound's own game (public/bubblewrap.html, in a window of its own)
//   keepquiet  - Keep Quiet, Unbound's own runner: a spider chases you, louder = faster (public/keepquiet.html)
//   ocean      - Drink the Ocean, Unbound's own game: drink a lagoon dry with a straw (public/ocean.html)
//   rooftop    - Rooftop Runner, Unbound's own free-runner: run up a skyscraper floor by floor (public/rooftop.html)
//   glider     - Sky Glider, Unbound's own flying game: each level is a song, dodge to the beat (public/glider.html)
//   torch      - Last Torch, Unbound's own runner: down a dark mine before your torch burns out (public/torch.html)
//   present    - What's in the Present?, Unbound's own game: tear 1,000 layers of wrapping paper off a giant present (public/present.html)
//   pinata     - What's in the Piñata?, Unbound's own game: smash through a giant piñata's 1,000 layers to what's inside (public/pinata.html)
//   pumpitup   - Pump It Up, Unbound's own game: pump up one giant balloon until it pops (public/pumpitup.html)
//   shaveit    - Shave It, Unbound's own game: shave a huge woolly sheep bare (public/shaveit.html)
//   washit     - Wash It, Unbound's own game: wash the mud off a gnome, a car, a fountain, a lion and a rocket (public/washit.html)
//   pores      - Pore Cleaner, Unbound's own game: pull 1,000 blackheads out of a face, one by one (public/pores.html)
//   keys      - key presses sent to whatever window is in front (works in many PC games)
//   none      - sounds and overlay only
//
// A game's list can also have keys (hotkeys.js): press one anywhere on your PC and it plays its sound,
// pops up and does its actions, like a gift.
//
// Run with:  node server.js            (opens the app window)
//            node server.js --no-open  (no window, for testing)

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';
import { Rcon } from 'rcon-client';
import { WebSocketServer } from 'ws';
import { makePresets, MOBS, DELETE_BLOCKS, FILL_CHUNK, TELEPORT_TO, WHERE } from './minecraft-presets.js';
import { makeChatTeleport, normalizeChatTeleport } from './chatteleport.js';
import { hudPack, hudProps, hudInfo, hudSpot, blockIconPng } from './hudpack.js';
import { makeChunkChat, normalizeChunkChat } from './chunkchat.js';
import { makeChatDelete, normalizeChatDelete } from './chatdelete.js';
import { listWorlds, installPack, singleplayerCommands, SAVES_DIR } from './singleplayer.js';
import { makeLocalServer, setupLauncher, openLauncher, worldVersion, installHudMod } from './localserver.js';
import { checkForUpdate, applyUpdate, localVersion } from './updater.js';
import { PP3, findParkourMap, openMapPage, importFromDownloads, waitForParkourMap } from './parkourmap.js';
import { DROPPER_WORLD, DROPPER_MC, DROPPER_PROPS, DROPPER_ACTIONS, SECRET as DROPPER_LEVELS, installDropperPack, wheelAmounts, installDropperBuildPack, removeDropperBuildPack, dropperCommands, dropperAlertText, buildDropper, dropperBuilt, markDropperBuilt, dropperProgress } from './dropper.js';
import { ELYTRA_WORLD, ELYTRA_MC, ELYTRA_PROPS, ELYTRA_ACTIONS, BUILD_COUNT as ELYTRA_COUNT, installElytraPack, installElytraBuildPack, removeElytraBuildPack, elytraCommands, buildElytra, elytraBuilt, markElytraBuilt, elytraProgress } from './elytra.js';
import { XMAS_WORLD, XMAS_MC, XMAS_PROPS, XMAS_ACTIONS, LEVELS as XMAS_LEVELS, installXmasPack, installXmasBuildPack, removeXmasBuildPack, xmasCommands, buildXmas, xmasBuilt, markXmasBuilt, xmasProgress } from './xmas.js';
import { slotCommand, SLOT_MS } from './slots.js';
import { makeHotkeys, normKey, keyName } from './hotkeys.js';
import { WIPEOUT_WORLD, WIPEOUT_MC, WIPEOUT_PROPS, WIPEOUT_ACTIONS, LEVELS as WIPEOUT_LEVELS, installWipeoutPack, installWipeoutBuildPack, removeWipeoutBuildPack, wipeoutCommands, buildWipeout, wipeoutBuilt, markWipeoutBuilt, wipeoutProgress } from './wipeout.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(ROOT, 'data');
const GAMES_DIR = path.join(DATA, 'games');
const COVERS_DIR = path.join(DATA, 'covers');
const SETTINGS_PATH = path.join(DATA, 'settings.json');
const SOUNDS_DIR = path.join(ROOT, 'sounds');
const CUSTOM_SOUNDS = path.join(SOUNDS_DIR, 'custom');
const NO_OPEN = process.argv.includes('--no-open');
const SOUND_TYPES = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.webm': 'audio/webm' };

fs.mkdirSync(GAMES_DIR, { recursive: true });
fs.mkdirSync(CUSTOM_SOUNDS, { recursive: true });

// ---------- Settings and games ----------

const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } };
const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2));

const settings = {
    tiktokUsername: '',
    eulerStreamApiKey: '',
    autoConnect: true,
    port: 4747,
    wsPort: 8765,
    activeGame: null,
    masterVolume: 0.8,
    soundsIn: 'app',        // 'app' (this window) or 'overlay' (the OBS overlay plays them)
    overlay: { position: 'top', scale: 1, showSender: true, menu: true, menuSide: 'left', menuStyle: 'list', canvas: 'auto' },
    ...readJson(SETTINGS_PATH, {}),
};
// The overlay's gift list: every setting it has, checked, with its default
function normalizeMenu(o = {}) {
    const num = (v, lo, hi, def) => Number.isFinite(+v) && v !== '' && v !== null ? Math.max(lo, Math.min(hi, +v)) : def;
    const col = (v, def) => /^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : def;
    return {
        menu: o.menu !== false,                                         // on (default)
        menuStyle: o.menuStyle === 'single' ? 'single' : 'list',
        menuX: num(o.menuX, 0, 100, o.menuSide === 'right' ? 98 : 2),   // where: 0 = left edge, 100 = right edge
        menuY: num(o.menuY, 0, 100, 50),                                // 0 = top, 100 = bottom
        menuScale: num(o.menuScale, 0.4, 3, 1),                         // its own size (popups have theirs)
        menuRows: Math.round(num(o.menuRows, 1, 15, 7)),                // gifts per page (list)
        menuSeconds: Math.round(num(o.menuSeconds, 2, 30, o.menuStyle === 'single' ? 5 : 8)),
        menuTitle: String(o.menuTitle ?? 'SEND A GIFT').slice(0, 30),
        menuSort: ['cheap', 'dear', 'game'].includes(o.menuSort) ? o.menuSort : 'cheap',
        menuShowPrice: o.menuShowPrice !== false, menuShowDoes: o.menuShowDoes !== false,
        menuBg: col(o.menuBg, '#0A1222'), menuBgAlpha: Math.round(num(o.menuBgAlpha, 0, 100, 78)),
        menuBorder: col(o.menuBorder, '#3A4A66'), menuTitleColor: col(o.menuTitleColor, '#FFCF3A'),
        menuNameColor: col(o.menuNameColor, '#FFFFFF'), menuPriceColor: col(o.menuPriceColor, '#FFCF3A'), menuDoesColor: col(o.menuDoesColor, '#9FE7FF'),
        menuHighlight: o.menuHighlight !== false,                       // a gift sent lights up in the list
        menuHideOnPopup: o.menuHideOnPopup === true,                    // fades out while a popup shows
    };
}
Object.assign(settings.overlay, normalizeMenu(settings.overlay));
// The gift popups on the overlay: how long, how many, how they look and move
function normalizePop(o = {}) {
    const num = (v, lo, hi, def) => Number.isFinite(+v) && v !== '' && v !== null ? Math.max(lo, Math.min(hi, +v)) : def;
    const col = (v, def) => /^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : def;
    return {
        popType: o.popType === 'burst' ? 'burst' : 'card',              // card, or the Dropper's burst (sun rays, big name)
        popSeconds: num(o.popSeconds, 1, 20, 4.5),                      // how long each one stays
        popMax: Math.round(num(o.popMax, 1, 8, 4)),                     // how many at once
        popAnim: ['bounce', 'slide', 'zoom', 'fade', 'spin', 'none'].includes(o.popAnim) ? o.popAnim : 'bounce',
        popStyle: ['dark', 'light', 'glass', 'neon', 'minecraft'].includes(o.popStyle) ? o.popStyle : 'dark',
        popImage: o.popImage !== false, popWiggle: o.popWiggle !== false, popCount: o.popCount !== false,
        saveFloat: o.saveFloat !== false,                               // during a reset, the save gift floats round the middle
        popColors: o.popColors === true,                                // own colours instead of the theme's
        popBorder: col(o.popBorder, '#4DB3EE'), popName: col(o.popName, '#4DB3EE'), popText: col(o.popText, '#FFFFFF'), popDoes: col(o.popDoes, '#FF6A3D'),
        popWord: String(o.popWord ?? 'sent').slice(0, 20),             // "<name> sent Rose"
        popMinCoins: Math.round(num(o.popMinCoins, 0, 1e6, 0)),         // gifts cheaper than this don't pop up
    };
}
Object.assign(settings.overlay, normalizePop(settings.overlay));
if (!['auto', 'landscape', 'portrait'].includes(settings.overlay.canvas)) settings.overlay.canvas = 'auto';
// 2.8.0 drew the overlay shrunk to fit a 1920 x 1080 stage, and "Size of everything" was turned up to make up
// for it. Now it's drawn at its real size again (Auto), so that's put back to 100% once.
if (settings.overlayFit !== 2) { settings.overlayFit = 2; if (settings.overlay.canvas === 'auto') settings.overlay.zoom = 100; }
// How the app itself looks: the custom theme's colours, text size, and the layout
const THEME_IDS = ['unbound', 'sky', 'blaze', 'punk', 'egyptian', 'mint', 'grape', 'mono', 'custom'];
function normalizeLook(l = {}) {
    const col = (v, def) => /^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : def;
    const num = (v, lo, hi, def) => Number.isFinite(+v) && v !== '' && v !== null ? Math.max(lo, Math.min(hi, +v)) : def;
    return {
        main: col(l.main, '#7c4dff'), hot: col(l.hot, '#ff2d75'), base: l.base === 'light' ? 'light' : 'dark',
        textSize: num(l.textSize, 80, 130, 100),                        // percent
        compact: l.compact === true,                                    // less space between things
        side: l.side !== false,                                         // the Live gifts column on the right
        corners: ['round', 'soft', 'square'].includes(l.corners) ? l.corners : 'round',
        motion: l.motion !== false,                                     // hover and pop animations
        intro: l.intro !== false, introSound: l.introSound !== false,   // the opening animation and its sound
    };
}
settings.look = normalizeLook(settings.look);
if (!THEME_IDS.includes(settings.theme)) settings.theme = 'unbound';
const saveSettings = () => writeJson(SETTINGS_PATH, settings);

const newId = () => crypto.randomBytes(5).toString('hex');
const gamePath = id => path.join(GAMES_DIR, `${id}.json`);

function loadGames() {
    const games = {};
    for (const f of fs.readdirSync(GAMES_DIR).filter(f => f.endsWith('.json'))) {
        const g = readJson(path.join(GAMES_DIR, f), null);
        if (g && g.id) games[g.id] = normalizeGame(g);
    }
    return games;
}

function normalizeGame(g) {
    return {
        id: g.id,
        name: String(g.name || 'My game').slice(0, 60),
        // Cover picture on the games screen: '' (none), 'file:<name>' (uploaded, in data/covers)
        // or a link to an official store picture (downloaded once, then kept in data/covers).
        cover: typeof g.cover === 'string' && (/^file:[\w.-]+$/.test(g.cover) || isCoverUrl(g.cover)) ? g.cover : '',
        connector: ['minecraft', 'websocket', 'keys', 'none', 'bubblewrap', 'keepquiet', 'ocean', 'rooftop', 'glider', 'torch', 'present', 'pinata', 'pumpitup', 'washit', 'pores', 'shaveit'].includes(g.connector) ? g.connector : 'none',
        // serverFolder: a server found on this PC; its RCON port and password are read from its
        // server.properties. Without one, host/port/password are used as typed.
        // single: a singleplayer world (world = its folder name in .minecraft/saves) instead of a server
        minecraft: { serverFolder: '', host: '127.0.0.1', port: 25575, password: '', player: '', single: false, world: '', ...g.minecraft,
            manual: g.minecraft?.manual ?? (!!g.minecraft?.password && !g.minecraft?.serverFolder) },
        // Types of the game (e.g. Minecraft: Parkour Paradise / Block Delete Survival), each with its
        // own gift list. The picked one (mode) is the one gifts use. Old games had one list: `rules`.
        ...normalizeModes(g),
    };
}

// The first versions came with made-up .wav sounds; the real clips have the same names as .mp3.
const OLD_SOUND_NAMES = { 'pew-pew': 'bonk', fanfare: 'anime-wow' };
function realSound(sound) {
    const m = /^builtin\/([\w-]+)\.wav$/.exec(sound || '');
    return m ? `builtin/${OLD_SOUND_NAMES[m[1]] || m[1]}.mp3` : sound || null;
}

function soundPart(r) {
    const num = v => Number.isFinite(+v) && +v > 0 ? Math.min(600, +v) : 0;
    const start = num(r.soundStart), end = num(r.soundEnd) || (num(r.soundLen) ? start + num(r.soundLen) : 0);
    return { soundStart: +start.toFixed(2), soundEnd: end > start + 0.05 ? +end.toFixed(2) : 0 };
}
function normalizeRules(rules) {
    return (Array.isArray(rules) ? rules : []).map(r => ({
        id: r.id || newId(),
        // a key (set off by pressing it, see hotkeys.js) instead of a gift
        ...(r.kind === 'key' ? { kind: 'key', key: normKey(r.key) } : {}),
        gift: r.kind === 'key' ? '' : String(r.gift || ''),
        image: r.image || null,
        coins: r.coins ?? null,
        sound: realSound(r.sound),
        volume: Number.isFinite(+r.volume) ? Math.max(0, Math.min(1, +r.volume)) : 1,
        // the part of the sound that plays: from soundStart to soundEnd seconds (0 = to its end).
        // (2.3.0 had a length instead: it becomes the end.)
        ...soundPart(r),
        alert: r.alert !== false,
        label: String(r.label || ''),
        perCount: r.perCount !== false,
        actions: (Array.isArray(r.actions) ? r.actions : []).map(a => ({ type: a.type, ...a })),
    }));
}

function normalizeModes(g) {
    const src = Array.isArray(g.modes) && g.modes.length ? g.modes : [{ id: newId(), name: '', rules: g.rules }];
    const modes = src.slice(0, 20).map(m => ({
        id: String(m.id || newId()),
        name: String(m.name || '').slice(0, 40),
        cover: typeof m.cover === 'string' && /^file:[\w.-]+$/.test(m.cover) ? m.cover : '',
        rules: normalizeRules(m.rules),
        // chat block delete (chatdelete.js): on by itself for Block Delete types
        chat: normalizeChatDelete(m.chat, /block delete/i.test(m.name || '')),
        // Chunk Chat (chunkchat.js): on by itself for Chunk Chat types
        chunkChat: normalizeChunkChat(m.chunkChat, /chunk chat/i.test(m.name || '')),
        // Chat Teleport (chatteleport.js): on by itself for Chat Teleport types
        chatTeleport: normalizeChatTeleport(m.chatTeleport, /chat teleport/i.test(m.name || '')),
    }));
    return { modes, mode: modes.some(m => m.id === g.mode) ? g.mode : modes[0].id };
}

const currentMode = g => g.modes.find(m => m.id === g.mode) || g.modes[0];
const rulesOf = g => currentMode(g).rules;
const giftRules = g => rulesOf(g).filter(r => r.kind !== 'key');

// What the Minecraft starter types do. Commands only, so they work on any server.
const AT = 'execute at @a[name={player},limit=1] run';
const PARKOUR_RULES = [
    { gift: 'Finger Heart', sound: 'builtin/bonk.mp3', label: 'Arrow rain', actions: [{ type: 'command', command: `${AT} summon arrow ~ ~6 ~ {Motion:[0.0d,-1.0d,0.0d],pickup:0b,PierceLevel:1b}` }] },
    { gift: 'Rosa', sound: 'builtin/oh-no.mp3', label: 'Frozen for 5s', actions: [
        { type: 'command', command: 'effect give {player} minecraft:slowness 5 255 true' },
        { type: 'command', command: 'effect give {player} minecraft:jump_boost 5 250 true' }] },
    { gift: 'Hat and Mustache', sound: 'builtin/fahh.mp3', label: 'Drunk for 15s', actions: [
        { type: 'command', command: 'effect give {player} minecraft:nausea 15 0 true' },
        { type: 'command', command: 'effect give {player} minecraft:slowness 15 1 true' }] },
    { gift: 'Paper Crane', sound: 'builtin/level-up.mp3', label: 'Speed boost', actions: [{ type: 'command', command: 'effect give {player} minecraft:speed 10 2 true' }] },
    { gift: 'Corgi', sound: 'builtin/boing.mp3', label: 'Super jump', actions: [{ type: 'command', command: 'effect give {player} minecraft:jump_boost 10 3 true' }] },
    { gift: 'Boxing Gloves', sound: 'builtin/whoosh.mp3', label: 'Launched into the air', actions: [{ type: 'command', command: 'effect give {player} minecraft:levitation 2 4 true' }] },
    { gift: 'Galaxy', sound: 'builtin/i-need-a-hero.mp3', label: 'Back to the start', perCount: false, actions: [{ type: 'command', command: 'kill {player}' }] },
];
const BLOCK_DELETE_RULES = [
    { gift: 'Rose', sound: 'builtin/vine-boom.mp3', label: 'Spawns a zombie', actions: [{ type: 'spawnMob', mob: 'zombie', amount: 1 }] },
    { gift: 'Finger Heart', sound: 'builtin/cha-ching.mp3', label: 'Diamond kit', perCount: false, actions: [{ type: 'diamondKit' }] },
    { gift: 'Rosa', sound: 'builtin/wrong-buzzer.mp3', label: 'Jail for 30s', actions: [{ type: 'jail', seconds: 30 }] },
    { gift: 'Perfume', sound: 'builtin/oh-no.mp3', label: 'Clears your inventory', perCount: false, actions: [{ type: 'clearInventory' }] },
    { gift: 'Doughnut', sound: 'builtin/bruh.mp3', label: 'Cobweb chunk', perCount: false, actions: [{ type: 'cobwebChunk' }] },
    { gift: 'Hat and Mustache', sound: 'builtin/fahh.mp3', label: 'Lava chunk', perCount: false, actions: [{ type: 'lavaChunk' }] },
    { gift: 'Corgi', sound: 'builtin/whoosh.mp3', label: 'Teleport to the End', perCount: false, actions: [{ type: 'endTp' }] },
    { gift: 'Money Gun', sound: 'builtin/anime-wow.mp3', label: 'God kit', perCount: false, actions: [{ type: 'godKit' }] },
    { gift: 'Galaxy', sound: 'builtin/i-need-a-hero.mp3', label: 'NUKE', perCount: false, actions: [{ type: 'nuke', size: 40 }] },
    { gift: 'Whale Diving', sound: 'builtin/nooo.mp3', label: 'Air chunk', perCount: false, actions: [{ type: 'airChunk' }] },
];
// Minecraft's official cover (Microsoft Store, Minecraft: Java & Bedrock Edition). Only the link is
// kept here; each PC downloads the picture itself the first time.
const MINECRAFT_COVER = 'https://store-images.s-microsoft.com/image/apps.808.14492077886571533.be42f4bd-887b-4430-8ed0-622341b4d2b0.c8274c53-105e-478b-9f4b-41b8088210a3';
function isCoverUrl(u) {
    try { const x = new URL(u); return x.protocol === 'https:' && x.hostname === 'store-images.s-microsoft.com'; } catch { return false; }
}
// The Dropper (dropper.js): 100 levels in its own world, with levels, jail, punches and the reset.
const DROPPER_RULES = [
    { gift: 'Finger Heart', sound: 'builtin/bonk.mp3', label: 'Punch arrow', actions: [{ type: 'punch', amount: 1 }] },
    { gift: 'Rosa', sound: 'builtin/wrong-buzzer.mp3', label: 'Jail for 5s', actions: [{ type: 'jail', seconds: 5 }] },
    { gift: 'Doughnut', sound: 'builtin/vine-boom.mp3', label: 'Punches on/off', perCount: false, actions: [{ type: 'punchToggle' }] },
    { gift: 'Paper Crane', sound: 'builtin/level-up.mp3', label: 'Up 1 level', actions: [{ type: 'levelUp', amount: 1 }] },
    { gift: 'Hat and Mustache', sound: 'builtin/fahh.mp3', label: 'Down 1 level', actions: [{ type: 'levelDown', amount: 1 }] },
    { gift: 'Corgi', sound: 'builtin/anime-wow.mp3', label: 'Up 5 levels', actions: [{ type: 'levelUp', amount: 5 }] },
    { gift: 'Boxing Gloves', sound: 'builtin/nooo.mp3', label: 'Down 5 levels', actions: [{ type: 'levelDown', amount: 5 }] },
    { gift: 'Galaxy', sound: 'builtin/i-need-a-hero.mp3', label: 'Reset in 60s', perCount: false, actions: [{ type: 'resetTimer', seconds: 60 }] },
    { gift: 'Glowing Jellyfish', sound: 'builtin/cha-ching.mp3', label: 'Saves the reset', perCount: false, actions: [{ type: 'saveReset' }] },
    { gift: 'Hand Hearts', sound: 'builtin/here-comes-the-money.mp3', label: 'Level slots', perCount: false, actions: [{ type: 'levelWheel', amounts: '-10, -5, -3, -1, 1, 3, 5, 10' }] },
];
// Snow Day (public/snowday): a 3D Christmas game of its own. You shovel the snow off the village
// square; gifts pile it back on. Each gift's action is sent to the game over the game link.
const snowAction = (name, amount) => ({ type: 'message', name, amount });
// a reset gift starts a 60 second SAVE? countdown: the save gift stops it, or all the snow comes back
const SNOW_DAY_RESET_RULES = [
    { gift: 'Galaxy', sound: 'builtin/i-need-a-hero.mp3', label: 'Reset in 60s (SAVE?)', perCount: false, actions: [snowAction('reset', 60)] },
    { gift: 'Glowing Jellyfish', sound: 'builtin/cha-ching.mp3', label: 'Saves the reset', perCount: false, actions: [snowAction('save', 1)] },
];
const SNOW_DAY_RULES = [
    { gift: 'Follow', sound: 'builtin/bonk.mp3', label: '+100 snow', actions: [snowAction('snow', 100)] },
    { gift: 'Rose', sound: 'builtin/bonk.mp3', label: '+100 snow', actions: [snowAction('snow', 100)] },
    { gift: 'GG', sound: 'builtin/cha-ching.mp3', label: 'Melts 500 snow', actions: [snowAction('melt', 500)] },
    { gift: 'Finger Heart', sound: 'builtin/vine-boom.mp3', label: '+1,000 snow', actions: [snowAction('snow', 1000)] },
    { gift: 'Rosa', sound: 'builtin/wrong-buzzer.mp3', label: 'Frozen shovel 10s', perCount: false, actions: [snowAction('freeze', 10)] },
    { gift: 'Perfume', sound: 'builtin/whoosh.mp3', label: 'Blizzard 15s', perCount: false, actions: [snowAction('blizzard', 15)] },
    { gift: 'Doughnut', sound: 'builtin/fahh.mp3', label: 'Big snow pile +5,000', actions: [snowAction('snow', 5000)] },
    { gift: 'Hat and Mustache', sound: 'builtin/anime-wow.mp3', label: 'Santa drops +20,000', actions: [snowAction('santa', 20000)] },
    { gift: 'Corgi', sound: 'builtin/nooo.mp3', label: 'AVALANCHE', perCount: false, actions: [snowAction('avalanche', 1)] },
    { gift: 'Money Gun', sound: 'builtin/here-comes-the-money.mp3', label: 'Melts 50,000 snow', actions: [snowAction('melt', 50000)] },
    ...SNOW_DAY_RESET_RULES,
];
const SNOW_DAY_COVER = path.join(ROOT, 'public', 'img', 'cover-snowday.jpg');
const isSnowDay = g => g?.connector === 'websocket' && /snow day/i.test(g.name);
const minecraftModes = (parkourRules = PARKOUR_RULES) => [
    { id: newId(), name: 'Block Delete Survival', rules: BLOCK_DELETE_RULES },
    { id: newId(), name: 'Parkour Paradise', rules: parkourRules },
    { id: newId(), name: 'Dropper', rules: DROPPER_RULES },
    { id: newId(), name: 'Wipeout', rules: DROPPER_RULES },
    { id: newId(), name: 'Elytra Rings', rules: DROPPER_RULES },
    { id: newId(), name: "Santa's Workshop", rules: DROPPER_RULES },
    { id: newId(), name: 'Chunk Chat', rules: BLOCK_DELETE_RULES },
    { id: newId(), name: 'Chat Teleport', rules: BLOCK_DELETE_RULES },
];
// The level games (Minecraft types with 100 levels in a world of their own, made by Unbound): the
// Dropper (dropper.js) and Wipeout (wipeout.js, an obstacle course in the sky). The same gifts work
// in both (levels up and down, punches, jail, the reset countdown and the save, the level slots).
const COURSES = {
    dropper: { name: 'the Dropper', ns: 'dropper', world: DROPPER_WORLD, mcv: DROPPER_MC, props: DROPPER_PROPS, actions: DROPPER_ACTIONS, levels: DROPPER_LEVELS,
        installPack: installDropperPack, installBuild: installDropperBuildPack, removeBuild: removeDropperBuildPack, build: buildDropper, built: dropperBuilt,
        markBuilt: markDropperBuilt, progress: dropperProgress, commands: dropperCommands, buildNote: `${DROPPER_LEVELS - 1} levels and a secret one (up to an hour, only the first time)` },
    wipeout: { name: 'Wipeout', ns: 'wipeout', world: WIPEOUT_WORLD, mcv: WIPEOUT_MC, props: WIPEOUT_PROPS, actions: WIPEOUT_ACTIONS, levels: WIPEOUT_LEVELS,
        installPack: installWipeoutPack, installBuild: installWipeoutBuildPack, removeBuild: removeWipeoutBuildPack, build: buildWipeout, built: wipeoutBuilt,
        markBuilt: markWipeoutBuilt, progress: wipeoutProgress, commands: wipeoutCommands, buildNote: `${WIPEOUT_LEVELS} levels (a few minutes, only the first time)` },
    // Elytra Rings (elytra.js): fly an elytra through the rings of 100 themed canyons (and the minus levels)
    elytra: { name: 'Elytra Rings', ns: 'elytra', world: ELYTRA_WORLD, mcv: ELYTRA_MC, props: ELYTRA_PROPS, actions: ELYTRA_ACTIONS, levels: ELYTRA_COUNT, batch: 2,
        installPack: installElytraPack, installBuild: installElytraBuildPack, removeBuild: removeElytraBuildPack, build: buildElytra, built: elytraBuilt,
        markBuilt: markElytraBuilt, progress: elytraProgress, commands: elytraCommands, buildNote: '100 themed canyons and the minus levels (about 15 minutes, only the first time)' },
    // Santa's Workshop (xmas.js): a Christmas obstacle course through Santa's toy factory, 100 levels; its
    // level slots is a slot machine in the Minecraft world (slots.js), not on the overlay
    xmas: { name: "Santa's Workshop", ns: 'xmas', world: XMAS_WORLD, mcv: XMAS_MC, props: XMAS_PROPS, actions: XMAS_ACTIONS, levels: XMAS_LEVELS, slots: true,
        installPack: installXmasPack, installBuild: installXmasBuildPack, removeBuild: removeXmasBuildPack, build: buildXmas, built: xmasBuilt,
        markBuilt: markXmasBuilt, progress: xmasProgress, commands: xmasCommands, buildNote: `${XMAS_LEVELS} levels and the snowy valley round them (about 5 minutes, only the first time)` },
};
const courseOf = g => g?.connector !== 'minecraft' ? null : /elytra/i.test(currentMode(g)?.name || '') ? COURSES.elytra : /santa|workshop/i.test(currentMode(g)?.name || '') ? COURSES.xmas : /wipe ?out/i.test(currentMode(g)?.name || '') ? COURSES.wipeout : /dropper/i.test(currentMode(g)?.name || '') ? COURSES.dropper : null;
const isDropper = g => !!courseOf(g);           // a level game (the Dropper or Wipeout)
// the world gifts go to: a level game has its own, the other types use the world you picked
// Parkour Paradise plays on Hielke's Parkour Paradise 3 map (parkourmap.js): Play gets it if it isn't there
const isParkour = g => g?.connector === 'minecraft' && !courseOf(g) && /parkour/i.test(currentMode(g)?.name || '');
let pp3Seen = { at: 0, world: null };
const parkourWorld = () => {
    if (Date.now() - pp3Seen.at > 3000) pp3Seen = { at: Date.now(), world: findParkourMap() };
    return pp3Seen.world;
};
const worldOf = g => courseOf(g)?.world || (isParkour(g) ? parkourWorld() : g.minecraft.world);
const isSingle = g => isDropper(g) || !!g.minecraft.single;

// ---------- Bubble Wrap: pop 1,000,000 bubbles (Unbound's own game, public/bubblewrap.html) ----------
// Its gifts add or pop bubble wrap, give a tool (or a random one), or jail you. The sheet is kept in
// data/bubblewrap.json, so it carries on next stream.
const BUBBLE_TOOLS = ['hand', 'boots', 'pin', 'roller', 'steam'];
const BUBBLE_RULES = [
    { gift: 'Follow', sound: 'builtin/bonk.mp3', label: 'Pops 100 for you', actions: [{ type: 'bubbleRemove', amount: 100 }] },
    { gift: 'Rose', sound: 'builtin/bonk.mp3', label: 'Pops 50 for you', actions: [{ type: 'bubbleRemove', amount: 50 }] },
    { gift: 'Finger Heart', sound: 'builtin/oh-no.mp3', label: '+500 bubble wrap', actions: [{ type: 'bubbleAdd', amount: 500 }] },
    { gift: 'Rosa', sound: 'builtin/wrong-buzzer.mp3', label: 'Jail for 10s', actions: [{ type: 'bubbleJail', seconds: 10 }] },
    { gift: 'Doughnut', sound: 'builtin/boing.mp3', label: 'Boots for 30s', actions: [{ type: 'bubbleTool', tool: 'boots', seconds: 30 }] },
    { gift: 'Paper Crane', sound: 'builtin/whoosh.mp3', label: 'Rolling pin for 30s', actions: [{ type: 'bubbleTool', tool: 'pin', seconds: 30 }] },
    { gift: 'Hand Hearts', sound: 'builtin/anime-wow.mp3', label: 'Random tool', perCount: false, actions: [{ type: 'bubbleRandom', seconds: 0, hand: 10, boots: 30, pin: 30, roller: 20, steam: 10 }] },
    { gift: 'Corgi', sound: 'builtin/level-up.mp3', label: 'Lawn roller for 30s', actions: [{ type: 'bubbleTool', tool: 'roller', seconds: 30 }] },
    { gift: 'Boxing Gloves', sound: 'builtin/fahh.mp3', label: '+10,000 bubble wrap', actions: [{ type: 'bubbleAdd', amount: 10000 }] },
    { gift: 'Money Gun', sound: 'builtin/here-comes-the-money.mp3', label: 'Steamroller for 30s', actions: [{ type: 'bubbleTool', tool: 'steam', seconds: 30 }] },
    { gift: 'Galaxy', sound: 'builtin/i-need-a-hero.mp3', label: 'Reset in 60s', perCount: false, actions: [{ type: 'bubbleReset', seconds: 60 }] },
    { gift: 'Glowing Jellyfish', sound: 'builtin/cha-ching.mp3', label: 'Saves the bubbles', perCount: false, actions: [{ type: 'bubbleSave' }] },
    { gift: 'Whale Diving', sound: 'builtin/nooo.mp3', label: '+50,000 bubble wrap', actions: [{ type: 'bubbleAdd', amount: 50000 }] },
    { gift: 'Interstellar', sound: 'builtin/here-comes-the-money.mp3', label: 'Pops 100,000 for you', actions: [{ type: 'bubbleRemove', amount: 100000 }] },
];
const BUBBLE_FILE = path.join(DATA, 'bubblewrap.json'), BUBBLE_FANS = path.join(DATA, 'bubblefans.json');

// ---------- Keep Quiet: run from the spider (Unbound's own game, public/keepquiet.html) ----------
// Its gifts make noise (a little at a time, stacking up; or a "mega" sound that keeps it maxed while it
// plays), move you up or down levels, or start the reset (back to level 1) and save you from it.
const KQ_RULES = [
    { gift: 'Follow', sound: 'builtin/bonk.mp3', label: 'A little noise', actions: [{ type: 'kqNoise', amount: 6, seconds: 0 }] },
    { gift: 'Rose', sound: 'builtin/bonk.mp3', label: 'Tiny sound', actions: [{ type: 'kqNoise', amount: 10, seconds: 0 }] },
    { gift: 'Finger Heart', sound: 'builtin/boing.mp3', label: 'Tiny sound', actions: [{ type: 'kqNoise', amount: 14, seconds: 0 }] },
    { gift: 'Doughnut', sound: 'builtin/oh-no.mp3', label: 'Loud sound', actions: [{ type: 'kqNoise', amount: 35, seconds: 0 }] },
    { gift: 'Hand Hearts', sound: 'builtin/level-up.mp3', label: 'Level up', actions: [{ type: 'kqLevelUp', amount: 1 }] },
    { gift: 'Corgi', sound: 'builtin/wrong-buzzer.mp3', label: 'Level down', actions: [{ type: 'kqLevelDown', amount: 1 }] },
    { gift: 'Money Gun', sound: 'builtin/fahh.mp3', label: 'MEGA sound', perCount: true, actions: [{ type: 'kqNoise', amount: 0, seconds: 20 }] },
    { gift: 'Galaxy', sound: 'builtin/i-need-a-hero.mp3', label: 'Back to level 1 in 60s', perCount: false, actions: [{ type: 'kqReset', seconds: 60 }] },
    { gift: 'Glowing Jellyfish', sound: 'builtin/cha-ching.mp3', label: 'Saves you', perCount: false, actions: [{ type: 'kqSave' }] },
    { gift: 'Whale Diving', sound: 'builtin/nooo.mp3', label: 'MEGA sound (long)', actions: [{ type: 'kqNoise', amount: 0, seconds: 45 }] },
    { gift: 'Interstellar', sound: 'builtin/here-comes-the-money.mp3', label: 'Level up 5', actions: [{ type: 'kqLevelUp', amount: 5 }] },
    { gift: 'Rosa', sound: 'builtin/boing.mp3', label: 'Spin the wheel', perCount: false, actions: [{ type: 'kqWheel', slices: null }] },
];
// The prize wheel's options ("slices"), each { kind, amount }: what it does when the wheel lands on it.
// The amount is levels (level up/down), seconds (reset countdown, mega sound) or noise (0-100).
const KQ_SLICE_KINDS = {
    levelUp: { amount: 1, min: 1, max: 99 }, levelDown: { amount: 1, min: 1, max: 99 },
    reset: { amount: 60, min: 5, max: 600 }, instant: {}, mega: { amount: 15, min: 1, max: 600 },
    restart: {}, silence: {}, noise: { amount: 30, min: 1, max: 100 }, text: {},
};
const KQ_WHEEL_DEFAULT = [
    { kind: 'levelUp', amount: 1 }, { kind: 'levelDown', amount: 1 }, { kind: 'mega', amount: 15 }, { kind: 'levelUp', amount: 2 },
    { kind: 'reset', amount: 60 }, { kind: 'levelDown', amount: 2 }, { kind: 'instant' }, { kind: 'levelUp', amount: 3 },
];
KQ_RULES.find(r => r.gift === 'Rosa').actions[0].slices = KQ_WHEEL_DEFAULT;
function kqSlices(a) {
    // the old way: words with commas ("Level up 2, Mega noise 10, ..."); read what it can, the rest is shown as words
    if (!Array.isArray(a.slices)) {
        if (a.slices === null || !a.options) return KQ_WHEEL_DEFAULT.map(x => ({ ...x }));
        return String(a.options).split(',').map(x => x.trim()).filter(Boolean).slice(0, 16).map(t => {
            const o = t.toLowerCase(), n = +(o.match(/\d+/) || [0])[0];
            if (/level up/.test(o)) return { kind: 'levelUp', amount: n || 1 };
            if (/level down/.test(o)) return { kind: 'levelDown', amount: n || 1 };
            if (/instant/.test(o)) return { kind: 'instant' };
            if (/reset|level 1/.test(o)) return { kind: 'reset', amount: n || 60 };
            if (/mega/.test(o)) return { kind: 'mega', amount: n || 15 };
            if (/silen|quiet/.test(o)) return { kind: 'silence' };
            if (/back to (the )?start|restart/.test(o)) return { kind: 'restart' };
            if (/noise/.test(o)) return { kind: 'noise', amount: n || 30 };
            return { kind: 'text', text: t.slice(0, 40) };
        });
    }
    return a.slices.filter(x => x && KQ_SLICE_KINDS[x.kind]).slice(0, 16).map(x => {
        const k = KQ_SLICE_KINDS[x.kind], out = { kind: x.kind };
        if (k.min != null) out.amount = Math.max(k.min, Math.min(k.max, Math.round(+x.amount || k.amount)));
        if (x.kind === 'text') out.text = String(x.text || '').slice(0, 40) || 'Nothing';
        return out;
    });
}
// ---------- Drink the Ocean: drink a lagoon dry with a straw (Unbound's own game, public/ocean.html) ----------
// Five islands, each a lagoon of millions of litres. Gifts pour water in (or take it out), give coins,
// knock you back up the beach, jail you, or start the reset (back to level 1, no straws or upgrades).
const OCEAN_RULES = [
    { gift: 'Follow', sound: 'builtin/bonk.mp3', label: '+10,000 water', actions: [{ type: 'oceanAdd', amount: 10000 }] },
    { gift: 'Rose', sound: 'builtin/bonk.mp3', label: '+50,000 water', actions: [{ type: 'oceanAdd', amount: 50000 }] },
    { gift: 'Finger Heart', sound: 'builtin/boing.mp3', label: '+100,000 water', actions: [{ type: 'oceanAdd', amount: 100000 }] },
    { gift: 'Doughnut', sound: 'builtin/oh-no.mp3', label: '+250,000 water', actions: [{ type: 'oceanAdd', amount: 250000 }] },
    { gift: 'Rosa', sound: 'builtin/wrong-buzzer.mp3', label: 'Jail for 10s', actions: [{ type: 'oceanJail', seconds: 10 }] },
    { gift: 'Hand Hearts', sound: 'builtin/whoosh.mp3', label: 'Knockback', actions: [{ type: 'oceanKnock', times: 1 }] },
    { gift: 'Corgi', sound: 'builtin/level-up.mp3', label: 'Remove 250,000 (+1,000 coins)', actions: [{ type: 'oceanRemove', amount: 250000, coins: 1000 }] },
    { gift: 'Perfume', sound: 'builtin/cha-ching.mp3', label: '+1,000 coins', actions: [{ type: 'oceanCoins', amount: 1000 }] },
    { gift: 'Money Gun', sound: 'builtin/fahh.mp3', label: '+1,000,000 water', actions: [{ type: 'oceanAdd', amount: 1000000 }] },
    { gift: 'Galaxy', sound: 'builtin/i-need-a-hero.mp3', label: 'Reset in 60s', perCount: false, actions: [{ type: 'oceanReset', seconds: 60 }] },
    { gift: 'Glowing Jellyfish', sound: 'builtin/cha-ching.mp3', label: 'Saves you', perCount: false, actions: [{ type: 'oceanSave' }] },
    { gift: 'Interstellar', sound: 'builtin/here-comes-the-money.mp3', label: 'Remove 500,000 (+2,000 coins)', actions: [{ type: 'oceanRemove', amount: 500000, coins: 2000 }] },
    { gift: 'Whale Diving', sound: 'builtin/nooo.mp3', label: '+10,000,000 water', actions: [{ type: 'oceanAdd', amount: 10000000 }] },
];
const OCEAN_FILE = path.join(DATA, 'ocean.json');
function oceanCover() {
    try {
        fs.mkdirSync(COVERS_DIR, { recursive: true });
        const to = path.join(COVERS_DIR, 'ocean.jpg'), from = path.join(ROOT, 'public', 'img', 'game-ocean.jpg');
        if (fs.existsSync(from) && !fs.existsSync(to)) fs.copyFileSync(from, to);
        return fs.existsSync(to) ? 'file:ocean.jpg' : '';
    } catch { return ''; }
}
const makeOceanGame = (name = 'Drink the Ocean') => normalizeGame({ id: newId(), name, connector: 'ocean', cover: oceanCover(), modes: [{ id: newId(), name: '', rules: normalizeRules(OCEAN_RULES) }] });
// ---------- Rooftop Runner: free-run up a skyscraper (Unbound's own game, public/rooftop.html) ----------
// 50 (or 100) floors, each a long glass hall of obstacles. Gifts pull you up floors or drag you down, push
// you, slap you, jail you, send you back to the start of the floor, fire the cannon at you, spin the wheel,
// blow you about with a helicopter, fill the screen with pigeons, reverse your controls, or start the reset
// (back to floor 1).
const RR_RULES = [
    { gift: 'Follow', sound: 'builtin/bonk.mp3', label: 'Cannon: 1 shot', actions: [{ type: 'rrCannon', amount: 1 }] },
    { gift: 'Rose', sound: 'builtin/bonk.mp3', label: 'Slap', actions: [{ type: 'rrSlap', amount: 1 }] },
    { gift: 'Finger Heart', sound: 'builtin/boing.mp3', label: 'Up 1 floor', actions: [{ type: 'rrUp', amount: 1 }] },
    { gift: 'Tiny Dino', sound: 'builtin/whoosh.mp3', label: 'Push', actions: [{ type: 'rrPush', amount: 1 }] },
    { gift: 'Doughnut', sound: 'builtin/wrong-buzzer.mp3', label: 'Jail for 5s', actions: [{ type: 'rrJail', seconds: 5 }] },
    { gift: 'Paper Crane', sound: 'builtin/oh-no.mp3', label: 'Down 1 floor', actions: [{ type: 'rrDown', amount: 1 }] },
    { gift: 'Corgi', sound: 'builtin/boing.mp3', label: 'Spin the wheel', perCount: false, actions: [{ type: 'rrWheel', slices: null }] },
    { gift: 'Money Gun', sound: 'builtin/level-up.mp3', label: 'Up 5 floors', actions: [{ type: 'rrUp', amount: 5 }] },
    { gift: 'Prince', sound: 'builtin/fahh.mp3', label: 'Down 5 floors', actions: [{ type: 'rrDown', amount: 5 }] },
    { gift: 'Flying Jets', sound: 'builtin/nooo.mp3', label: 'Back to the start of the floor', actions: [{ type: 'rrBack' }] },
    { gift: 'Galaxy', sound: 'builtin/i-need-a-hero.mp3', label: 'Back to floor 1 in 60s', perCount: false, actions: [{ type: 'rrReset', seconds: 60 }] },
    { gift: 'Glowing Jellyfish', sound: 'builtin/cha-ching.mp3', label: 'Saves you', perCount: false, actions: [{ type: 'rrSave' }] },
    { gift: 'Interstellar', sound: 'builtin/here-comes-the-money.mp3', label: 'Up 10 floors', actions: [{ type: 'rrUp', amount: 10 }] },
];
// the wheel's slices, each { kind, amount }: floors, seconds (jail, reset) or shots
const RR_SLICE_KINDS = {
    up: { amount: 5, min: 1, max: 99 }, down: { amount: 5, min: 1, max: 99 }, jail: { amount: 5, min: 1, max: 600 },
    cannon: { amount: 3, min: 1, max: 50 }, reset: { amount: 60, min: 5, max: 600 }, back: {}, push: {}, slap: {}, instant: {}, text: {},
    wind: { amount: 6, min: 1, max: 120 }, pigeons: { amount: 5, min: 1, max: 120 }, reverse: { amount: 8, min: 1, max: 120 },
};
const RR_WHEEL_DEFAULT = [
    { kind: 'up', amount: 5 }, { kind: 'down', amount: 5 }, { kind: 'up', amount: 3 }, { kind: 'down', amount: 3 }, { kind: 'jail', amount: 5 },
];
RR_RULES.find(r => r.gift === 'Corgi').actions[0].slices = RR_WHEEL_DEFAULT;
function rrSlices(a) {
    if (!Array.isArray(a.slices)) return RR_WHEEL_DEFAULT.map(x => ({ ...x }));
    return a.slices.filter(x => x && RR_SLICE_KINDS[x.kind]).slice(0, 16).map(x => {
        const k = RR_SLICE_KINDS[x.kind], out = { kind: x.kind };
        if (k.min != null) out.amount = Math.max(k.min, Math.min(k.max, Math.round(+x.amount || k.amount)));
        if (x.kind === 'text') out.text = String(x.text || '').slice(0, 40) || 'Nothing';
        return out;
    });
}
const RR_FILE = path.join(DATA, 'rooftop.json');
function rrCover() {
    try {
        fs.mkdirSync(COVERS_DIR, { recursive: true });
        const to = path.join(COVERS_DIR, 'rooftop.jpg'), from = path.join(ROOT, 'public', 'img', 'game-rooftop.jpg');
        if (fs.existsSync(from) && !fs.existsSync(to)) fs.copyFileSync(from, to);
        return fs.existsSync(to) ? 'file:rooftop.jpg' : '';
    } catch { return ''; }
}
const makeRrGame = (name = 'Rooftop Runner') => normalizeGame({ id: newId(), name, connector: 'rooftop', cover: rrCover(), modes: [{ id: newId(), name: '', rules: normalizeRules(RR_RULES) }] });
// ---------- Sky Glider: fly a paper glider through a sky of paper things (Unbound's own game, public/glider.html) ----------
// 20 levels, each one a song: the level is built on the song's beats. Gifts slap you (the level starts
// again), take you up and down levels, put you on autopilot, spin the wheel or start the reset (back to level 1).
const GL_RULES = [
    { gift: 'Rose', sound: 'builtin/bonk.mp3', label: 'Slap restart', actions: [{ type: 'glSlap' }] },
    { gift: 'Finger Heart', sound: 'builtin/boing.mp3', label: 'Up 1 level', actions: [{ type: 'glUp', amount: 1 }] },
    { gift: 'Paper Crane', sound: 'builtin/whoosh.mp3', label: 'Autopilot for 10s', actions: [{ type: 'glAuto', seconds: 10 }] },
    { gift: 'Doughnut', sound: 'builtin/oh-no.mp3', label: 'Down 1 level', actions: [{ type: 'glDown', amount: 1 }] },
    { gift: 'Corgi', sound: 'builtin/boing.mp3', label: 'Spin the wheel', perCount: false, actions: [{ type: 'glWheel', slices: null }] },
    { gift: 'Galaxy', sound: 'builtin/i-need-a-hero.mp3', label: 'Back to level 1 in 60s', perCount: false, actions: [{ type: 'glReset', seconds: 60 }] },
    { gift: 'Glowing Jellyfish', sound: 'builtin/cha-ching.mp3', label: 'Saves you', perCount: false, actions: [{ type: 'glSave' }] },
    { gift: 'Interstellar', sound: 'builtin/nooo.mp3', label: 'Back to level 1 (no save)', perCount: false, actions: [{ type: 'glLevel1' }] },
];
const GL_SLICE_KINDS = { up: { amount: 1, min: 1, max: 20 }, down: { amount: 1, min: 1, max: 20 }, autopilot: { amount: 10, min: 1, max: 300 }, reset: { amount: 60, min: 5, max: 600 }, slap: {}, instant: {}, text: {} };
const GL_WHEEL_DEFAULT = [{ kind: 'up', amount: 1 }, { kind: 'down', amount: 1 }, { kind: 'slap' }, { kind: 'autopilot', amount: 10 }, { kind: 'down', amount: 2 }, { kind: 'up', amount: 2 }];
GL_RULES.find(r => r.gift === 'Corgi').actions[0].slices = GL_WHEEL_DEFAULT;
function glSlices(a) {
    if (!Array.isArray(a.slices)) return GL_WHEEL_DEFAULT.map(x => ({ ...x }));
    return a.slices.filter(x => x && GL_SLICE_KINDS[x.kind]).slice(0, 16).map(x => {
        const k = GL_SLICE_KINDS[x.kind], out = { kind: x.kind };
        if (k.min != null) out.amount = Math.max(k.min, Math.min(k.max, Math.round(+x.amount || k.amount)));
        if (x.kind === 'text') out.text = String(x.text || '').slice(0, 40) || 'Nothing';
        return out;
    });
}
const GL_FILE = path.join(DATA, 'glider.json');
function glCover() {
    try {
        fs.mkdirSync(COVERS_DIR, { recursive: true });
        const to = path.join(COVERS_DIR, 'glider.jpg'), from = path.join(ROOT, 'public', 'img', 'game-glider.jpg');
        if (fs.existsSync(from) && !fs.existsSync(to)) fs.copyFileSync(from, to);
        return fs.existsSync(to) ? 'file:glider.jpg' : '';
    } catch { return ''; }
}
const makeGlGame = (name = 'Sky Glider') => normalizeGame({ id: newId(), name, connector: 'glider', cover: glCover(), modes: [{ id: newId(), name: '', rules: normalizeRules(GL_RULES) }] });

// ---------- Last Torch: run down a dark mine before your torch burns out (Unbound's own game, public/torch.html) ----------
// 30 levels (or any number), each a mine tunnel of traps. Your torch is your clock; the torches on the walls relight
// it. Gifts drag you up or down levels, blow your flame down with a gust (the slap), spin the wheel, or start the
// reset (every torch blows out and the dark drags you back to level 1) unless someone saves you with a bonfire.
const LT_RULES = [
    { gift: 'Rose', sound: 'builtin/bonk.mp3', label: 'Gust (slap)', actions: [{ type: 'ltSlap', amount: 1 }] },
    { gift: 'Finger Heart', sound: 'builtin/boing.mp3', label: 'Up 1 level', actions: [{ type: 'ltUp', amount: 1 }] },
    { gift: 'Paper Crane', sound: 'builtin/oh-no.mp3', label: 'Down 1 level', actions: [{ type: 'ltDown', amount: 1 }] },
    { gift: 'Corgi', sound: 'builtin/boing.mp3', label: 'Spin the wheel', perCount: false, actions: [{ type: 'ltWheel', slices: null }] },
    { gift: 'Money Gun', sound: 'builtin/level-up.mp3', label: 'Up 5 levels', actions: [{ type: 'ltUp', amount: 5 }] },
    { gift: 'Prince', sound: 'builtin/fahh.mp3', label: 'Down 5 levels', actions: [{ type: 'ltDown', amount: 5 }] },
    { gift: 'Galaxy', sound: 'builtin/i-need-a-hero.mp3', label: 'Back to level 1 in 60s', perCount: false, actions: [{ type: 'ltReset', seconds: 60 }] },
    { gift: 'Glowing Jellyfish', sound: 'builtin/cha-ching.mp3', label: 'Saves you (bonfire)', perCount: false, actions: [{ type: 'ltSave' }] },
    { gift: 'Interstellar', sound: 'builtin/here-comes-the-money.mp3', label: 'Up 10 levels', actions: [{ type: 'ltUp', amount: 10 }] },
];
const LT_SLICE_KINDS = { up: { amount: 3, min: 1, max: 99 }, down: { amount: 3, min: 1, max: 99 }, reset: { amount: 60, min: 5, max: 600 }, slap: {}, instant: {}, text: {} };
const LT_WHEEL_DEFAULT = [{ kind: 'up', amount: 3 }, { kind: 'down', amount: 3 }, { kind: 'slap' }, { kind: 'up', amount: 1 }, { kind: 'down', amount: 1 }, { kind: 'slap' }];
LT_RULES.find(r => r.gift === 'Corgi').actions[0].slices = LT_WHEEL_DEFAULT;
function ltSlices(a) {
    if (!Array.isArray(a.slices)) return LT_WHEEL_DEFAULT.map(x => ({ ...x }));
    return a.slices.filter(x => x && LT_SLICE_KINDS[x.kind]).slice(0, 16).map(x => {
        const k = LT_SLICE_KINDS[x.kind], out = { kind: x.kind };
        if (k.min != null) out.amount = Math.max(k.min, Math.min(k.max, Math.round(+x.amount || k.amount)));
        if (x.kind === 'text') out.text = String(x.text || '').slice(0, 40) || 'Nothing';
        return out;
    });
}
const LT_FILE = path.join(DATA, 'torch.json');
function ltCover() {
    try {
        fs.mkdirSync(COVERS_DIR, { recursive: true });
        const to = path.join(COVERS_DIR, 'torch.jpg'), from = path.join(ROOT, 'public', 'img', 'game-torch.jpg');
        if (fs.existsSync(from) && !fs.existsSync(to)) fs.copyFileSync(from, to);
        return fs.existsSync(to) ? 'file:torch.jpg' : '';
    } catch { return ''; }
}
const makeLtGame = (name = 'Last Torch') => normalizeGame({ id: newId(), name, connector: 'torch', cover: ltCover(), modes: [{ id: newId(), name: '', rules: normalizeRules(LT_RULES) }] });

// ---------- What's in the Present?: tear the wrapping paper off a giant present, layer by layer (Unbound's own game, public/present.html) ----------
// 1,000 layers (or any number) on a giant present in a snowy garden at night. You tear them off by hand with the mouse.
// Gifts wrap more layers on, tear layers off for you, slap you away from the present, spin the tool wheel (scissors,
// a knife, oven mitts that can't tear anything, golden hands...), or start the reset (the wrapping machine wraps every
// layer back on) unless someone saves you with a shooting star.
const WP_RULES = [
    { gift: 'Follow', sound: 'builtin/bonk.mp3', label: '+1 layer', actions: [{ type: 'wpWrap', amount: 1 }] },
    { gift: 'Rose', sound: 'builtin/bonk.mp3', label: 'Slap', actions: [{ type: 'wpSlap', amount: 1 }] },
    { gift: 'Finger Heart', sound: 'builtin/boing.mp3', label: 'Tear 10 layers off', actions: [{ type: 'wpTear', amount: 10 }] },
    { gift: 'Doughnut', sound: 'builtin/oh-no.mp3', label: '+10 layers', actions: [{ type: 'wpWrap', amount: 10 }] },
    { gift: 'Paper Crane', sound: 'builtin/oh-no.mp3', label: '+25 layers', actions: [{ type: 'wpWrap', amount: 25 }] },
    { gift: 'Twinkling Star', sound: 'builtin/boing.mp3', label: 'Spin the tool wheel', perCount: false, actions: [{ type: 'wpWheel', slices: null }] },
    { gift: 'Money Gun', sound: 'builtin/level-up.mp3', label: 'Tear 100 layers off', actions: [{ type: 'wpTear', amount: 100 }] },
    { gift: 'Prince', sound: 'builtin/fahh.mp3', label: '+100 layers', actions: [{ type: 'wpWrap', amount: 100 }] },
    { gift: 'Galaxy', sound: 'builtin/i-need-a-hero.mp3', label: 'Every layer back in 60s', perCount: false, actions: [{ type: 'wpReset', seconds: 60 }] },
    { gift: 'Glowing Jellyfish', sound: 'builtin/cha-ching.mp3', label: 'Saves you (shooting star)', perCount: false, actions: [{ type: 'wpSave' }] },
    { gift: 'Whale Diving', sound: 'builtin/nooo.mp3', label: '+250 layers', actions: [{ type: 'wpWrap', amount: 250 }] },
    { gift: 'Interstellar', sound: 'builtin/here-comes-the-money.mp3', label: 'Tear 250 layers off', actions: [{ type: 'wpTear', amount: 250 }] },
];
// the tools on the wheel (each slice one tool; a tool you add twice is twice as likely), and words that do nothing
const WP_TOOLS = ['hands', 'scissors', 'knife', 'pizza', 'razor', 'chopsticks', 'mitts', 'gold', 'claws', 'hero'];
const WP_WHEEL_DEFAULT = ['knife', 'mitts', 'gold', 'pizza', 'hands', 'razor', 'hero', 'scissors', 'chopsticks', 'claws'].map(kind => ({ kind }));
WP_RULES.find(r => r.gift === 'Twinkling Star').actions[0].slices = WP_WHEEL_DEFAULT;
function wpSlices(a) {
    if (!Array.isArray(a.slices)) return WP_WHEEL_DEFAULT.map(x => ({ ...x }));
    return a.slices.filter(x => x && (WP_TOOLS.includes(x.kind) || x.kind === 'text')).slice(0, 16).map(x => x.kind === 'text' ? { kind: 'text', text: String(x.text || '').slice(0, 40) || 'Nothing' } : { kind: x.kind });
}
const WP_FILE = path.join(DATA, 'present.json');
function wpCover() {
    try {
        fs.mkdirSync(COVERS_DIR, { recursive: true });
        const to = path.join(COVERS_DIR, 'present.jpg'), from = path.join(ROOT, 'public', 'img', 'game-present.jpg');
        if (fs.existsSync(from) && !fs.existsSync(to)) fs.copyFileSync(from, to);
        return fs.existsSync(to) ? 'file:present.jpg' : '';
    } catch { return ''; }
}
const makeWpGame = (name = "What's in the Present?") => normalizeGame({ id: newId(), name, connector: 'present', cover: wpCover(), modes: [{ id: newId(), name: '', rules: normalizeRules(WP_RULES) }] });

// ---------- What's in the Piñata?: smash through a giant piñata's layers (Unbound's own game, public/pinata.html) ----------
// A giant pink and purple donkey piñata hangs in a snowy garden at night, 1,000 layers of tissue fringe thick (or any
// number). Every hit knocks a patch off the outside layer, a layer that has taken enough hits cracks off, and the piñata gets
// smaller as the layers go. What's inside is at the middle, different every piñata. Gifts wrap more layers on, smash
// layers off for you, slap you, spin the tool wheel (a pool noodle that can't hurt it, a bat, a katana, a chainsaw, a
// sledgehammer...) or bring the tape gun (every layer back) unless a shooting star saves you.
const PN_RULES = [
    { gift: 'Follow', sound: 'builtin/bonk.mp3', label: '+1 layer', actions: [{ type: 'pnTape', amount: 1 }] },
    { gift: 'Rose', sound: 'builtin/bonk.mp3', label: 'Slap', actions: [{ type: 'pnSlap', amount: 1 }] },
    { gift: 'Finger Heart', sound: 'builtin/boing.mp3', label: 'Smash 10 layers off', actions: [{ type: 'pnSmash', amount: 10 }] },
    { gift: 'Doughnut', sound: 'builtin/oh-no.mp3', label: 'Wrap on 10 more layers', actions: [{ type: 'pnTape', amount: 10 }] },
    { gift: 'Paper Crane', sound: 'builtin/oh-no.mp3', label: 'Wrap on 25 more layers', actions: [{ type: 'pnTape', amount: 25 }] },
    { gift: 'Twinkling Star', sound: 'builtin/boing.mp3', label: 'Spin the tool wheel', perCount: false, actions: [{ type: 'pnWheel', slices: null }] },
    { gift: 'Money Gun', sound: 'builtin/level-up.mp3', label: 'Smash 100 layers off', actions: [{ type: 'pnSmash', amount: 100 }] },
    { gift: 'Prince', sound: 'builtin/fahh.mp3', label: 'Wrap on 100 more layers', actions: [{ type: 'pnTape', amount: 100 }] },
    { gift: 'Galaxy', sound: 'builtin/i-need-a-hero.mp3', label: 'Every layer back in 60s', perCount: false, actions: [{ type: 'pnReset', seconds: 60 }] },
    { gift: 'Glowing Jellyfish', sound: 'builtin/cha-ching.mp3', label: 'Saves you (shooting star)', perCount: false, actions: [{ type: 'pnSave' }] },
    { gift: 'Whale Diving', sound: 'builtin/nooo.mp3', label: 'Wrap on 250 more layers', actions: [{ type: 'pnTape', amount: 250 }] },
    { gift: 'Interstellar', sound: 'builtin/here-comes-the-money.mp3', label: 'Smash 250 layers off', actions: [{ type: 'pnSmash', amount: 250 }] },
];
// the tools on the wheel (each slice one tool; a tool you add twice is twice as likely), and words that do nothing
const PN_TOOLS = ['fists', 'noodle', 'spoon', 'carrot', 'pin', 'glove', 'bat', 'katana', 'pan', 'pickaxe', 'hammer', 'chainsaw', 'gold', 'hero', 'meteor'];
const PN_WHEEL_DEFAULT = ['bat', 'noodle', 'gold', 'meteor', 'fists', 'hammer', 'hero', 'katana', 'chainsaw', 'pickaxe'].map(kind => ({ kind }));
PN_RULES.find(r => r.gift === 'Twinkling Star').actions[0].slices = PN_WHEEL_DEFAULT;
function pnSlices(a) {
    if (!Array.isArray(a.slices)) return PN_WHEEL_DEFAULT.map(x => ({ ...x }));
    return a.slices.filter(x => x && (PN_TOOLS.includes(x.kind) || x.kind === 'text')).slice(0, 16).map(x => x.kind === 'text' ? { kind: 'text', text: String(x.text || '').slice(0, 40) || 'Nothing' } : { kind: x.kind });
}
// what can be inside (a different one each piñata, unless you pick one)
const WP_INSIDE = ['trophy', 'puppies', 'frogs', 'car', 'cash', 'rex', 'coal', 'rocket', 'diamond', 'balloons', 'slime', 'disco', 'jack', 'kraken', 'hole', 'ufo', 'penguins', 'cat', 'dragon', 'truck', 'santa'];
const PN_INSIDE = ['puppies', 'frogs', 'mini'];
const PN_FILE = path.join(DATA, 'pinata.json');
function pnCover() {
    try {
        fs.mkdirSync(COVERS_DIR, { recursive: true });
        const to = path.join(COVERS_DIR, 'pinata.jpg'), from = path.join(ROOT, 'public', 'img', 'game-pinata.jpg');
        if (fs.existsSync(from) && !fs.existsSync(to)) fs.copyFileSync(from, to);
        return fs.existsSync(to) ? 'file:pinata.jpg' : '';
    } catch { return ''; }
}
const makePnGame = (name = "What's in the Piñata?") => normalizeGame({ id: newId(), name, connector: 'pinata', cover: pnCover(), modes: [{ id: newId(), name: '', rules: normalizeRules(PN_RULES) }] });

// ---------- Pump It Up: pump up one giant balloon until it pops (Unbound's own game, public/pumpitup.html) ----------
// A limp balloon lies on a fairground green, on a valve. It takes 1,000 pumps (or any number) to pop it, and it ends up over
// 20 metres tall. Gifts pump it for you, let air out (darts), slap you, spin the tool wheel (your mouth, a floor pump, a
// leaf blower, a jet engine, a paper fan that does nothing...) or send a goose for the plug (all the air comes out) unless
// someone throws it bread.
const PU_RULES = [
    { gift: 'Follow', sound: 'builtin/boing.mp3', label: '1 pump', actions: [{ type: 'puPump', amount: 1 }] },
    { gift: 'Rose', sound: 'builtin/bonk.mp3', label: 'Slap', actions: [{ type: 'puSlap', amount: 1 }] },
    { gift: 'Finger Heart', sound: 'builtin/boing.mp3', label: '10 pumps', actions: [{ type: 'puPump', amount: 10 }] },
    { gift: 'Doughnut', sound: 'builtin/oh-no.mp3', label: 'Let 10 pumps out', actions: [{ type: 'puOut', amount: 10 }] },
    { gift: 'Paper Crane', sound: 'builtin/oh-no.mp3', label: 'Let 25 pumps out', actions: [{ type: 'puOut', amount: 25 }] },
    { gift: 'Twinkling Star', sound: 'builtin/boing.mp3', label: 'Spin the tool wheel', perCount: false, actions: [{ type: 'puWheel', slices: null }] },
    { gift: 'Money Gun', sound: 'builtin/level-up.mp3', label: '100 pumps', actions: [{ type: 'puPump', amount: 100 }] },
    { gift: 'Prince', sound: 'builtin/fahh.mp3', label: 'Let 100 pumps out', actions: [{ type: 'puOut', amount: 100 }] },
    { gift: 'Galaxy', sound: 'builtin/i-need-a-hero.mp3', label: 'All the air out in 60s', perCount: false, actions: [{ type: 'puReset', seconds: 60 }] },
    { gift: 'Glowing Jellyfish', sound: 'builtin/cha-ching.mp3', label: 'Saves you (bread for the goose)', perCount: false, actions: [{ type: 'puSave' }] },
    { gift: 'Whale Diving', sound: 'builtin/nooo.mp3', label: 'Let 250 pumps out', actions: [{ type: 'puOut', amount: 250 }] },
    { gift: 'Interstellar', sound: 'builtin/here-comes-the-money.mp3', label: '250 pumps', actions: [{ type: 'puPump', amount: 250 }] },
];
// the tools on the wheel (each slice one tool; a tool you add twice is twice as likely), and words that do nothing
const PU_TOOLS = ['mouth', 'handpump', 'floorpump', 'footpump', 'bellows', 'blower', 'compressor', 'jet', 'tornado', 'golden', 'fan'];
const PU_WHEEL_DEFAULT = ['handpump', 'fan', 'floorpump', 'jet', 'footpump', 'bellows', 'tornado', 'blower', 'compressor', 'golden'].map(kind => ({ kind }));
PU_RULES.find(r => r.gift === 'Twinkling Star').actions[0].slices = PU_WHEEL_DEFAULT;
function puSlices(a) {
    if (!Array.isArray(a.slices)) return PU_WHEEL_DEFAULT.map(x => ({ ...x }));
    return a.slices.filter(x => x && (PU_TOOLS.includes(x.kind) || x.kind === 'text')).slice(0, 16).map(x => x.kind === 'text' ? { kind: 'text', text: String(x.text || '').slice(0, 40) || 'Nothing' } : { kind: x.kind });
}
const PU_FILE = path.join(DATA, 'pumpitup.json');
function puCover() {
    try {
        fs.mkdirSync(COVERS_DIR, { recursive: true });
        const to = path.join(COVERS_DIR, 'pumpitup.jpg'), from = path.join(ROOT, 'public', 'img', 'game-pumpitup.jpg');
        if (fs.existsSync(from) && !fs.existsSync(to)) fs.copyFileSync(from, to);
        return fs.existsSync(to) ? 'file:pumpitup.jpg' : '';
    } catch { return ''; }
}
const makePuGame = (name = 'Pump It Up') => normalizeGame({ id: newId(), name, connector: 'pumpitup', cover: puCover(), modes: [{ id: newId(), name: '', rules: normalizeRules(PU_RULES) }] });

// ---------- Wash It: wash the mud off five giant things (Unbound's own game, public/washit.html) ----------
// A garden gnome, a car, a fountain, a golden lion and a rocket, all caked in thick mud. Wash it off by hand until nothing is
// left: as levels (one after another, small to huge) or one map with any amount of mud. Gifts throw more mud on, wash some off
// for you, slap you, spin the tool wheel (a toothbrush, a pressure washer, a fire hose, a storm...) or call the mud truck
// (everything muddy again) unless a giant soap bubble saves you.
const WI_RULES = [
    { gift: 'Follow', sound: 'builtin/bonk.mp3', label: '+1 mud', actions: [{ type: 'wiMud', amount: 1 }] },
    { gift: 'Rose', sound: 'builtin/bonk.mp3', label: 'Slap', actions: [{ type: 'wiSlap', amount: 1 }] },
    { gift: 'Finger Heart', sound: 'builtin/boing.mp3', label: 'Wash 10 mud off', actions: [{ type: 'wiWash', amount: 10 }] },
    { gift: 'Doughnut', sound: 'builtin/oh-no.mp3', label: 'Throw on 10 mud', actions: [{ type: 'wiMud', amount: 10 }] },
    { gift: 'Paper Crane', sound: 'builtin/oh-no.mp3', label: 'Throw on 25 mud', actions: [{ type: 'wiMud', amount: 25 }] },
    { gift: 'Twinkling Star', sound: 'builtin/boing.mp3', label: 'Spin the tool wheel', perCount: false, actions: [{ type: 'wiWheel', slices: null }] },
    { gift: 'Money Gun', sound: 'builtin/level-up.mp3', label: 'Wash 100 mud off', actions: [{ type: 'wiWash', amount: 100 }] },
    { gift: 'Prince', sound: 'builtin/fahh.mp3', label: 'Throw on 100 mud', actions: [{ type: 'wiMud', amount: 100 }] },
    { gift: 'Galaxy', sound: 'builtin/i-need-a-hero.mp3', label: 'Mud truck in 60s', perCount: false, actions: [{ type: 'wiReset', seconds: 60 }] },
    { gift: 'Glowing Jellyfish', sound: 'builtin/cha-ching.mp3', label: 'Saves you (soap bubble)', perCount: false, actions: [{ type: 'wiSave' }] },
    { gift: 'Whale Diving', sound: 'builtin/nooo.mp3', label: 'Throw on 250 mud', actions: [{ type: 'wiMud', amount: 250 }] },
    { gift: 'Interstellar', sound: 'builtin/here-comes-the-money.mp3', label: 'Wash 250 mud off', actions: [{ type: 'wiWash', amount: 250 }] },
];
// the tools on the wheel (each slice one tool; a tool you add twice is twice as likely), and words that do nothing
const WI_TOOLS = ['brush', 'sponge', 'deck', 'bucket', 'hose', 'washer', 'fire', 'gold', 'storm', 'trident', 'duster'];
const WI_WHEEL_DEFAULT = ['washer', 'duster', 'gold', 'sponge', 'fire', 'storm', 'brush', 'hose', 'trident', 'bucket'].map(kind => ({ kind }));
WI_RULES.find(r => r.gift === 'Twinkling Star').actions[0].slices = WI_WHEEL_DEFAULT;
function wiSlices(a) {
    if (!Array.isArray(a.slices)) return WI_WHEEL_DEFAULT.map(x => ({ ...x }));
    return a.slices.filter(x => x && (WI_TOOLS.includes(x.kind) || x.kind === 'text')).slice(0, 16).map(x => x.kind === 'text' ? { kind: 'text', text: String(x.text || '').slice(0, 40) || 'Nothing' } : { kind: x.kind });
}
// the maps, small to huge (this is also the order of the levels)
const WI_MAPS = ['gnome', 'car', 'fountain', 'lion', 'rocket'];
const WI_FILE = path.join(DATA, 'washit.json');
function wiCover() {
    try {
        fs.mkdirSync(COVERS_DIR, { recursive: true });
        const to = path.join(COVERS_DIR, 'washit.jpg'), from = path.join(ROOT, 'public', 'img', 'game-washit.jpg');
        if (fs.existsSync(from) && !fs.existsSync(to)) fs.copyFileSync(from, to);
        return fs.existsSync(to) ? 'file:washit.jpg' : '';
    } catch { return ''; }
}
const makeWiGame = (name = 'Wash It') => normalizeGame({ id: newId(), name, connector: 'washit', cover: wiCover(), modes: [{ id: newId(), name: '', rules: normalizeRules(WI_RULES) }] });
// ---------- Shave It: shave a huge woolly sheep bare (Unbound's own game, public/shaveit.html) ----------
// A sheep nobody has shaved for years. It plays like 1,000 clumps of wool and the counter says 1,000,000: every clump is worth
// SH_UNIT (the game has the same number, UNIT). The saved run counts clumps; gifts, settings and everything on screen use the big
// number. Gifts grow wool back, shave some off, make the sheep kick you, spin the tool wheel (a comb that can't cut anything, a
// lawnmower, a whirlwind...) or bring the hair tonic (all the wool back) unless someone saves you.
const SH_UNIT = 1000, SH_MAX = 1e9;
const SH_RULES = [
    { gift: 'Follow', sound: 'builtin/boing.mp3', label: 'Grow 1,000 wool back', actions: [{ type: 'shWool', amount: 1000 }] },
    { gift: 'Rose', sound: 'builtin/bonk.mp3', label: 'Sheep kicks you', actions: [{ type: 'shKick', amount: 1 }] },
    { gift: 'Finger Heart', sound: 'builtin/boing.mp3', label: 'Shave 10,000 wool off', actions: [{ type: 'shShave', amount: 10000 }] },
    { gift: 'Doughnut', sound: 'builtin/oh-no.mp3', label: 'Grow 10,000 wool back', actions: [{ type: 'shWool', amount: 10000 }] },
    { gift: 'Paper Crane', sound: 'builtin/oh-no.mp3', label: 'Grow 25,000 wool back', actions: [{ type: 'shWool', amount: 25000 }] },
    { gift: 'Twinkling Star', sound: 'builtin/boing.mp3', label: 'Spin the tool wheel', perCount: false, actions: [{ type: 'shWheel', slices: null }] },
    { gift: 'Money Gun', sound: 'builtin/level-up.mp3', label: 'Shave 100,000 wool off', actions: [{ type: 'shShave', amount: 100000 }] },
    { gift: 'Prince', sound: 'builtin/fahh.mp3', label: 'Grow 100,000 wool back', actions: [{ type: 'shWool', amount: 100000 }] },
    { gift: 'Galaxy', sound: 'builtin/i-need-a-hero.mp3', label: 'All the wool back in 60s', perCount: false, actions: [{ type: 'shReset', seconds: 60 }] },
    { gift: 'Glowing Jellyfish', sound: 'builtin/cha-ching.mp3', label: 'Saves you (corks the tonic)', perCount: false, actions: [{ type: 'shSave' }] },
    { gift: 'Whale Diving', sound: 'builtin/nooo.mp3', label: 'Grow 250,000 wool back', actions: [{ type: 'shWool', amount: 250000 }] },
    { gift: 'Interstellar', sound: 'builtin/here-comes-the-money.mp3', label: 'Shave 250,000 wool off', actions: [{ type: 'shShave', amount: 250000 }] },
];
// the tools on the wheel (each slice one tool; a tool you add twice is twice as likely), and words that do nothing
const SH_TOOLS = ['nail', 'kitchen', 'razor', 'clippers', 'hedge', 'mower', 'gold', 'twister', 'comb'];
const SH_WHEEL_DEFAULT = ['kitchen', 'comb', 'razor', 'twister', 'clippers', 'hedge', 'gold', 'mower'].map(kind => ({ kind }));
SH_RULES.find(r => r.gift === 'Twinkling Star').actions[0].slices = SH_WHEEL_DEFAULT;
function shSlices(a) {
    if (!Array.isArray(a.slices)) return SH_WHEEL_DEFAULT.map(x => ({ ...x }));
    return a.slices.filter(x => x && (SH_TOOLS.includes(x.kind) || x.kind === 'text')).slice(0, 16).map(x => x.kind === 'text' ? { kind: 'text', text: String(x.text || '').slice(0, 40) || 'Nothing' } : { kind: x.kind });
}
const SH_FILE = path.join(DATA, 'shaveit.json');
function shCover() {
    try {
        fs.mkdirSync(COVERS_DIR, { recursive: true });
        const to = path.join(COVERS_DIR, 'shaveit.jpg'), from = path.join(ROOT, 'public', 'img', 'game-shaveit.jpg');
        if (fs.existsSync(from) && !fs.existsSync(to)) fs.copyFileSync(from, to);
        return fs.existsSync(to) ? 'file:shaveit.jpg' : '';
    } catch { return ''; }
}
const makeShGame = (name = 'Shave It') => normalizeGame({ id: newId(), name, connector: 'shaveit', cover: shCover(), modes: [{ id: newId(), name: '', rules: normalizeRules(SH_RULES) }] });
// ---------- Pore Cleaner: pull every blackhead out of a face (Unbound's own game, public/pores.html) ----------
// Five levels, each a different person and harder than the last (loose, normal, deep and big stubborn blackheads), or one
// face with any number (up to 5,000 show at once and the rest wait their turn). Hold the left button and the tool pulls. Gifts put more in, pop some out for you, make the
// person sneeze, spin the tool wheel (a feather that only tickles, a loop, a vacuum, a nose strip, a super magnet...) or bring
// the greasy pizza (they all come back) unless a sponge saves you.
const PO_RULES = [
    { gift: 'Follow', sound: 'builtin/bonk.mp3', label: '+5 blackheads', actions: [{ type: 'poAdd', amount: 5 }] },
    { gift: 'Rose', sound: 'builtin/bonk.mp3', label: 'Sneeze', actions: [{ type: 'poSneeze', amount: 1 }] },
    { gift: 'Finger Heart', sound: 'builtin/boing.mp3', label: 'Pop 50 blackheads out', actions: [{ type: 'poRemove', amount: 50 }] },
    { gift: 'Doughnut', sound: 'builtin/oh-no.mp3', label: 'Add 50 blackheads', actions: [{ type: 'poAdd', amount: 50 }] },
    { gift: 'Paper Crane', sound: 'builtin/oh-no.mp3', label: 'Add 125 blackheads', actions: [{ type: 'poAdd', amount: 125 }] },
    { gift: 'Twinkling Star', sound: 'builtin/boing.mp3', label: 'Spin the tool wheel', perCount: false, actions: [{ type: 'poWheel', slices: null }] },
    { gift: 'Money Gun', sound: 'builtin/level-up.mp3', label: 'Pop 500 blackheads out', actions: [{ type: 'poRemove', amount: 500 }] },
    { gift: 'Prince', sound: 'builtin/fahh.mp3', label: 'Add 500 blackheads', actions: [{ type: 'poAdd', amount: 500 }] },
    { gift: 'Galaxy', sound: 'builtin/i-need-a-hero.mp3', label: 'All blackheads back in 60s', perCount: false, actions: [{ type: 'poReset', seconds: 60 }] },
    { gift: 'Glowing Jellyfish', sound: 'builtin/cha-ching.mp3', label: 'Saves you (throws a ball)', perCount: false, actions: [{ type: 'poSave' }] },
    { gift: 'Whale Diving', sound: 'builtin/nooo.mp3', label: 'Add 1,250 blackheads', actions: [{ type: 'poAdd', amount: 1250 }] },
    { gift: 'Interstellar', sound: 'builtin/here-comes-the-money.mp3', label: 'Pop 1,250 blackheads out', actions: [{ type: 'poRemove', amount: 1250 }] },
];
// the tools on the wheel (each slice one tool; a tool you add twice is twice as likely), and words that do nothing
const PO_TOOLS = ['tweezers', 'loop', 'claw', 'roller', 'steam', 'brush', 'vacuum', 'strip', 'mask', 'gold', 'laser', 'robots', 'magnet', 'feather'];
// (the first version's needle nose and scoop became the claw and the roller; saved wheels and gifts still work)
const poTool = t => ({ needle: 'claw', spoon: 'roller' })[t] || t;
const PO_WHEEL_DEFAULT = ['loop', 'feather', 'magnet', 'vacuum', 'claw', 'strip', 'laser', 'brush', 'gold', 'robots'].map(kind => ({ kind }));
PO_RULES.find(r => r.gift === 'Twinkling Star').actions[0].slices = PO_WHEEL_DEFAULT;
function poSlices(a) {
    if (!Array.isArray(a.slices)) return PO_WHEEL_DEFAULT.map(x => ({ ...x }));
    return a.slices.filter(x => x && (PO_TOOLS.includes(poTool(x.kind)) || x.kind === 'text')).slice(0, 16).map(x => x.kind === 'text' ? { kind: 'text', text: String(x.text || '').slice(0, 40) || 'Nothing' } : { kind: poTool(x.kind) });
}
const PO_FACES = ['mia', 'joe', 'nia', 'ken', 'gus'], PO_LEVELS = 5;
const PO_FILE = path.join(DATA, 'pores.json');
function poCover() {
    try {
        fs.mkdirSync(COVERS_DIR, { recursive: true });
        const to = path.join(COVERS_DIR, 'pores.jpg'), from = path.join(ROOT, 'public', 'img', 'game-pores.jpg');
        if (fs.existsSync(from) && !fs.existsSync(to)) fs.copyFileSync(from, to);
        return fs.existsSync(to) ? 'file:pores.jpg' : '';
    } catch { return ''; }
}
const makePoGame = (name = 'Pore Cleaner') => normalizeGame({ id: newId(), name, connector: 'pores', cover: poCover(), modes: [{ id: newId(), name: '', rules: normalizeRules(PO_RULES) }] });
const KQ_FILE = path.join(DATA, 'keepquiet.json');
function kqCover() {
    try {
        fs.mkdirSync(COVERS_DIR, { recursive: true });
        const to = path.join(COVERS_DIR, 'keepquiet.jpg'), from = path.join(ROOT, 'public', 'img', 'game-keepquiet.jpg');
        if (fs.existsSync(from) && !fs.existsSync(to)) fs.copyFileSync(from, to);
        return fs.existsSync(to) ? 'file:keepquiet.jpg' : '';
    } catch { return ''; }
}
const makeKqGame = (name = 'Keep Quiet') => normalizeGame({ id: newId(), name, connector: 'keepquiet', cover: kqCover(), modes: [{ id: newId(), name: '', rules: normalizeRules(KQ_RULES) }] });
// its cover, kept with the other covers
function bubbleCover() {
    try {
        fs.mkdirSync(COVERS_DIR, { recursive: true });
        const to = path.join(COVERS_DIR, 'bubblewrap.jpg');
        if (!fs.existsSync(to)) fs.copyFileSync(path.join(ROOT, 'public', 'img', 'game-bubblewrap.jpg'), to);
        return 'file:bubblewrap.jpg';
    } catch { return ''; }
}
const makeBubbleGame = (name = 'Bubble Wrap') => normalizeGame({ id: newId(), name, connector: 'bubblewrap', cover: bubbleCover(), modes: [{ id: newId(), name: '', rules: normalizeRules(BUBBLE_RULES) }] });

let games = loadGames();
const saveGame = g => writeJson(gamePath(g.id), g);

// Starter games the first time the app opens.
if (!Object.keys(games).length) {
    const mc = normalizeGame({ id: newId(), name: 'Minecraft', cover: MINECRAFT_COVER, connector: 'minecraft', minecraft: { single: true, world: listWorlds()[0]?.name || '' }, modes: minecraftModes() });
    games = { [mc.id]: mc };
    saveGame(mc);
    settings.activeGame = mc.id;
    saveSettings();
} else if (!settings.minecraftTypes) {
    // Older versions started with "Minecraft" (one gift list) and "My own game". Now Minecraft has
    // the Parkour / Block Delete types and "My own game" is gone. Runs once.
    for (const g of Object.values(games)) {
        if (g.name === 'My own game' && g.connector === 'websocket') {
            delete games[g.id];
            fs.rmSync(gamePath(g.id), { force: true });
        } else if (g.name === 'Minecraft' && g.connector === 'minecraft' && g.modes.length === 1) {
            // Keeps the gifts you set up as the Parkour list; the untouched old starter is replaced.
            const old = g.modes[0].rules;
            const starter = old.map(r => r.label).join('|') === 'Spawns a zombie|Gives a diamond|Lightning strike!';
            Object.assign(g, normalizeModes({ modes: minecraftModes(starter || !old.length ? PARKOUR_RULES : old) }));
            saveGame(g);
        }
    }
}
if (!settings.minecraftTypes) { settings.minecraftTypes = true; saveSettings(); }
if (!settings.presets) {
    const OLD_BLOCK_DELETE = 'Spawns a zombie|Diamond kit|Spawns a ghast|Spawns a warden|Spawns the Ender Dragon|Clears your inventory';
    for (const g of Object.values(games)) {
        let changed = false;
        for (const m of g.modes) {
            if (m.name === 'Block Delete Survival' && m.rules.map(r => r.label).join('|') === OLD_BLOCK_DELETE) { m.rules = normalizeRules(BLOCK_DELETE_RULES); changed = true; }
            if (m.name === 'Parkour Paradise') for (const r of m.rules) if (r.gift === 'Galaxy' && r.label === 'Back to the start' && r.sound === 'builtin/sad-trombone.mp3') { r.sound = 'builtin/i-need-a-hero.mp3'; changed = true; }
        }
        if (changed) saveGame(g);
    }
    settings.presets = true; saveSettings();
}
if (!settings.piercingArrows) {
    // arrows from gifts pierce, so none stay stuck in you: the Arrow rain starter command gets it too
    const OLD = `${AT} summon arrow ~ ~6 ~ {Motion:[0.0d,-1.0d,0.0d],pickup:0b}`, NEW = `${AT} summon arrow ~ ~6 ~ {Motion:[0.0d,-1.0d,0.0d],pickup:0b,PierceLevel:1b}`;
    for (const g of Object.values(games)) {
        let changed = false;
        for (const m of g.modes || []) for (const r of m.rules || []) for (const a of r.actions || []) if (a.type === 'command' && a.command === OLD) { a.command = NEW; changed = true; }
        if (changed) saveGame(g);
    }
    settings.piercingArrows = true; saveSettings();
}
if (!settings.bedrockNuke) {
    // the nuke now digs to bedrock across about 20 chunks: older starting sizes (12, 35) become 40
    for (const g of Object.values(games)) {
        let changed = false;
        for (const m of g.modes) for (const r of m.rules) for (const act of r.actions) if (act.type === 'nuke' && [12, 35].includes(+act.size || 12)) { act.size = 40; changed = true; }
        if (changed) saveGame(g);
    }
    settings.bedrockNuke = true; saveSettings();
}
if (!settings.singleplayer) {
    // Block Delete opens first and plays in your newest singleplayer world (switch to Server any time)
    for (const g of Object.values(games)) {
        if (g.connector !== 'minecraft') continue;
        const bd = g.modes.find(m => /block delete/i.test(m.name));
        if (bd) g.mode = bd.id;
        if (!g.minecraft.world) g.minecraft.world = listWorlds()[0]?.name || '';
        if (g.minecraft.world) { g.minecraft.single = true; g.minecraft.manual = false; }
        saveGame(g);
    }
    settings.singleplayer = true; saveSettings();
}
if (!settings.levelSlots) {
    // the level slot machine is added to Dropper gift lists made before it existed
    for (const g of Object.values(games)) {
        let changed = false;
        for (const m of g.modes) if (/dropper|wipe ?out/i.test(m.name) && !m.rules.some(r => r.actions.some(a => a.type === 'levelWheel')) && !m.rules.some(r => r.gift === 'Hand Hearts')) {
            m.rules.push(...normalizeRules([DROPPER_RULES.find(r => r.actions[0].type === 'levelWheel')])); changed = true;
        }
        if (changed) saveGame(g);
    }
    settings.levelSlots = true; saveSettings();
}
// 2.55: the Elytra Rings type is added to Minecraft (with the Dropper's gifts), after Wipeout
if (!settings.elytraRings) {
    for (const g of Object.values(games)) {
        if (g.connector !== 'minecraft' || !/minecraft/i.test(g.name) || g.modes.some(m => /elytra/i.test(m.name))) continue;
        const at = g.modes.findIndex(m => /wipe ?out/i.test(m.name));
        g.modes.splice(at >= 0 ? at + 1 : g.modes.length, 0, { id: newId(), name: 'Elytra Rings', rules: normalizeRules(DROPPER_RULES) });
        Object.assign(g, normalizeGame(g));
        saveGame(g);
    }
    settings.elytraRings = true; saveSettings();
}
// 2.65: the Santa's Workshop type is added to Minecraft (with the Dropper's gifts), after Elytra Rings
if (!settings.santasWorkshop) {
    for (const g of Object.values(games)) {
        if (g.connector !== 'minecraft' || !/minecraft/i.test(g.name) || g.modes.some(m => /santa|workshop/i.test(m.name))) continue;
        const at = g.modes.findIndex(m => /elytra/i.test(m.name));
        g.modes.splice(at >= 0 ? at + 1 : g.modes.length, 0, { id: newId(), name: "Santa's Workshop", rules: normalizeRules(DROPPER_RULES) });
        Object.assign(g, normalizeGame(g));
        saveGame(g);
    }
    settings.santasWorkshop = true; saveSettings();
}
if (!settings.wipeout) {
    // the Wipeout type is added to Minecraft (with the Dropper's gifts)
    for (const g of Object.values(games)) {
        if (g.connector !== 'minecraft' || !/minecraft/i.test(g.name) || g.modes.some(m => /wipe ?out/i.test(m.name))) continue;
        g.modes.push({ id: newId(), name: 'Wipeout', rules: normalizeRules(DROPPER_RULES) });
        Object.assign(g, normalizeGame(g));
        saveGame(g);
    }
    settings.wipeout = true; saveSettings();
}
if (!settings.dropper) {
    // the Dropper type is added to Minecraft
    for (const g of Object.values(games)) {
        if (g.connector !== 'minecraft' || !/minecraft/i.test(g.name) || g.modes.some(m => /dropper/i.test(m.name))) continue;
        g.modes.push({ id: newId(), name: 'Dropper', rules: normalizeRules(DROPPER_RULES) });
        saveGame(g);
    }
    settings.dropper = true; saveSettings();
}
if (!settings.chunkChat) {
    // the Chunk Chat type is added to Minecraft, with Block Delete's gifts
    for (const g of Object.values(games)) {
        if (g.connector !== 'minecraft' || !/minecraft/i.test(g.name) || g.modes.some(m => /chunk chat/i.test(m.name))) continue;
        g.modes.push({ id: newId(), name: 'Chunk Chat', rules: normalizeRules(BLOCK_DELETE_RULES), chunkChat: normalizeChunkChat({}, true) });
        saveGame(g);
    }
    settings.chunkChat = true; saveSettings();
}
if (!settings.chatTeleport) {
    // the Chat Teleport type is added to Minecraft, with Block Delete's gifts
    for (const g of Object.values(games)) {
        if (g.connector !== 'minecraft' || !/minecraft/i.test(g.name) || g.modes.some(m => /chat teleport/i.test(m.name))) continue;
        g.modes.push({ id: newId(), name: 'Chat Teleport', rules: normalizeRules(BLOCK_DELETE_RULES), chatTeleport: normalizeChatTeleport({}, true) });
        saveGame(g);
    }
    settings.chatTeleport = true; saveSettings();
}
if (!settings.snowDay) {
    // Snow Day is added to the games (once; delete it and it stays gone)
    if (!Object.values(games).some(isSnowDay)) {
        const g = normalizeGame({ id: newId(), name: 'Snow Day', connector: 'websocket', rules: SNOW_DAY_RULES });
        if (fs.existsSync(SNOW_DAY_COVER)) {
            fs.mkdirSync(COVERS_DIR, { recursive: true });
            fs.copyFileSync(SNOW_DAY_COVER, path.join(COVERS_DIR, 'snowday.jpg'));
            g.cover = 'file:snowday.jpg';
        }
        games[g.id] = g;
        saveGame(g);
    }
    settings.snowDay = true; saveSettings();
}
if (!settings.snowDayReset) {
    // 2.28: Snow Day's reset and save gifts are added to the Snow Day game you already have
    for (const g of Object.values(games)) {
        if (!isSnowDay(g)) continue;
        const rules = rulesOf(g);
        if (rules.some(r => r.actions.some(a => a.type === 'message' && (a.name === 'reset' || a.name === 'save')))) continue;
        const used = new Set(rules.map(r => r.gift.toLowerCase()));
        rules.push(...normalizeRules(SNOW_DAY_RESET_RULES.filter(r => !used.has(r.gift.toLowerCase()))));
        saveGame(g);
    }
    settings.snowDayReset = true; saveSettings();
}
if (!settings.covers) {
    for (const g of Object.values(games)) if (g.connector === 'minecraft' && /minecraft/i.test(g.name) && !g.cover) { g.cover = MINECRAFT_COVER; saveGame(g); }
    settings.covers = true; saveSettings();
}
// 2.30: a random tool lasts until another tool is sent (the old starting 30 seconds becomes that)
if (!settings.bubbleRandomKeep) {
    for (const g of Object.values(games)) if (g.connector === 'bubblewrap') {
        let changed = false;
        for (const m of g.modes) for (const r of m.rules) for (const a of r.actions) if (a.type === 'bubbleRandom' && +a.seconds === 30) { a.seconds = 0; changed = true; }
        if (changed) saveGame(g);
    }
    settings.bubbleRandomKeep = true; saveSettings();
}
// 2.38: Bubble Wrap's big gifts count every gift in a streak, and a follow pops 100 for you
if (!settings.bubbleStack) {
    for (const g of Object.values(games)) if (g.connector === 'bubblewrap') {
        let changed = false;
        for (const m of g.modes) for (const r of m.rules) {
            const a = r.actions[0];
            if (r.actions.length === 1 && r.perCount === false && ((a.type === 'bubbleAdd' && +a.amount === 50000) || (a.type === 'bubbleRemove' && +a.amount === 100000))) { r.perCount = true; changed = true; }
        }
        const m0 = g.modes[0];
        if (m0 && !g.modes.some(m => m.rules.some(r => r.gift === 'Follow'))) { m0.rules.unshift(...normalizeRules([BUBBLE_RULES[0]])); changed = true; }
        if (changed) saveGame(g);
    }
    settings.bubbleStack = true; saveSettings();
}
// 2.41: Bubble Wrap's new, brighter cover (only the starting one: a cover you picked yourself has its own file)
if (!settings.bubbleCover3) {
    try { const to = path.join(COVERS_DIR, 'bubblewrap.jpg'); if (fs.existsSync(to)) fs.copyFileSync(path.join(ROOT, 'public', 'img', 'game-bubblewrap.jpg'), to); } catch { }
    settings.bubbleCover3 = true; saveSettings();
}
// 2.45: Bubble Wrap doesn't say "sheet" any more
if (!settings.bubbleWords) {
    for (const g of Object.values(games)) if (g.connector === 'bubblewrap') {
        let changed = false;
        for (const m of g.modes) for (const r of m.rules) if (r.label === 'Saves the sheet') { r.label = 'Saves the bubbles'; changed = true; }
        if (changed) saveGame(g);
    }
    settings.bubbleWords = true; saveSettings();
}
// 2.50: Keep Quiet's new look, and its cover to match (only the starting cover)
if (!settings.kqCover2) {
    try { const to = path.join(COVERS_DIR, 'keepquiet.jpg'); if (fs.existsSync(to)) fs.copyFileSync(path.join(ROOT, 'public', 'img', 'game-keepquiet.jpg'), to); } catch { }
    settings.kqCover2 = true; saveSettings();
}
// 2.54: the Keep Quiet wheel's options are a list you edit (not words with commas), and Rosa spins it
if (!settings.kqWheel2) {
    for (const g of Object.values(games)) if (g.connector === 'keepquiet') {
        let changed = false;
        for (const m of g.modes) {
            for (const r of m.rules) for (const a of r.actions) if (a.type === 'kqWheel' && !Array.isArray(a.slices)) { a.slices = kqSlices(a); delete a.options; changed = true; }
            if (!m.rules.some(r => r.actions.some(a => a.type === 'kqWheel')) && !m.rules.some(r => String(r.gift).toLowerCase() === 'rosa')) {
                m.rules.push(...normalizeRules(JSON.parse(JSON.stringify([KQ_RULES.find(r => r.gift === 'Rosa')])))); changed = true;
            }
        }
        if (changed) saveGame(g);
    }
    settings.kqWheel2 = true; saveSettings();
}
// Drink the Ocean is added once (2.56)
if (!settings.oceanGame) {
    if (!Object.values(games).some(g => g.connector === 'ocean')) { const o = makeOceanGame(); games[o.id] = o; saveGame(o); }
    settings.oceanGame = true; saveSettings();
}
// Remove water pays coins (2.59): existing remove gifts get 1 coin per 250 litres
if (!settings.oceanRemoveCoins) {
    for (const g of Object.values(games)) {
        if (g.connector !== 'ocean') continue;
        let changed = false;
        for (const m of g.modes) for (const r of m.rules) for (const a of r.actions) if (a.type === 'oceanRemove' && a.coins === undefined) { a.coins = Math.round((+a.amount || 0) / 250); changed = true; if (/^Remove [\d,]+$/.test(r.label)) r.label += ` (+${a.coins.toLocaleString('en-US')} coins)`; }
        if (changed) saveGame(g);
    }
    settings.oceanRemoveCoins = true; saveSettings();
}
// Rooftop Runner is added once (2.66)
if (!settings.rrGame) {
    if (!Object.values(games).some(g => g.connector === 'rooftop')) { const r = makeRrGame(); games[r.id] = r; saveGame(r); }
    settings.rrGame = true; saveSettings();
}
// Sky Glider is added once (2.70)
if (!settings.glGame) {
    if (!Object.values(games).some(g => g.connector === 'glider')) { const r = makeGlGame(); games[r.id] = r; saveGame(r); }
    settings.glGame = true; saveSettings();
}
// What's in the Present? is added once (2.78)
if (!settings.wpGame) {
    if (!Object.values(games).some(g => g.connector === 'present')) { const r = makeWpGame(); games[r.id] = r; saveGame(r); }
    settings.wpGame = true; saveSettings();
}
// What's in the Piñata? is added once (2.80)
if (!settings.pnGame) {
    if (!Object.values(games).some(g => g.connector === 'pinata')) { const r = makePnGame(); games[r.id] = r; saveGame(r); }
    settings.pnGame = true; saveSettings();
}
// Pump It Up is added once
if (!settings.puGame) {
    if (!Object.values(games).some(g => g.connector === 'pumpitup')) { const r = makePuGame(); games[r.id] = r; saveGame(r); }
    settings.puGame = true; saveSettings();
}
// Wash It is added once
if (!settings.wiGame) {
    if (!Object.values(games).some(g => g.connector === 'washit')) { const r = makeWiGame(); games[r.id] = r; saveGame(r); }
    settings.wiGame = true; saveSettings();
}
// Shave It is added once
if (!settings.shGame) {
    if (!Object.values(games).some(g => g.connector === 'shaveit')) { const r = makeShGame(); games[r.id] = r; saveGame(r); }
    settings.shGame = true; saveSettings();
}
// Pore Cleaner is added once
if (!settings.poGame) {
    if (!Object.values(games).some(g => g.connector === 'pores')) { const r = makePoGame(); games[r.id] = r; saveGame(r); }
    settings.poGame = true; saveSettings();
}
// Pore Cleaner got 5 times as many blackheads (2.82): starting gifts nobody changed grow with it, once
if (!settings.poFive) {
    const OLD = { '+1 blackhead': 1, 'Pop 10 blackheads out': 10, 'Add 10 blackheads': 10, 'Add 25 blackheads': 25, 'Pop 100 blackheads out': 100, 'Add 100 blackheads': 100, 'Add 250 blackheads': 250, 'Pop 250 blackheads out': 250 };
    for (const g of Object.values(games)) {
        if (g.connector !== 'pores') continue;
        let hit = false;
        for (const m of g.modes || []) for (const r of m.rules || []) {
            const a = r.actions?.length === 1 ? r.actions[0] : null;
            if (!a || !/^po(Add|Remove)$/.test(a.type) || !(r.label in OLD) || +a.amount !== OLD[r.label]) continue;
            a.amount = OLD[r.label] * 5; r.label = a.amount === 5 ? '+5 blackheads' : r.label.replace(/\d+/, a.amount.toLocaleString('en-US')); hit = true;
        }
        if (hit) saveGame(g);
    }
    if (settings.poCount === 1000) settings.poCount = 5000;
    settings.poFive = true; saveSettings();
}
// Pore Cleaner's reset is a slobbery dog now (2.85): the starting save gift nobody renamed says so, once
if (!settings.poDog) {
    for (const g of Object.values(games)) {
        if (g.connector !== 'pores') continue;
        let hit = false;
        for (const m of g.modes || []) for (const r of m.rules || []) if (r.label === 'Saves you (soapy sponge)') { r.label = 'Saves you (throws a ball)'; hit = true; }
        if (hit) saveGame(g);
    }
    settings.poDog = true; saveSettings();
}
// Last Torch is added once (2.77)
if (!settings.ltGame) {
    if (!Object.values(games).some(g => g.connector === 'torch')) { const r = makeLtGame(); games[r.id] = r; saveGame(r); }
    settings.ltGame = true; saveSettings();
}
// Keep Quiet is added once too
if (!settings.kqGame) {
    if (!Object.values(games).some(g => g.connector === 'keepquiet')) { const k = makeKqGame(); games[k.id] = k; saveGame(k); }
    settings.kqGame = true; saveSettings();
}
// Bubble Wrap is added once (next to Minecraft), for everyone
if (!settings.bubbleGame) {
    if (!Object.values(games).some(g => g.connector === 'bubblewrap')) { const b = makeBubbleGame(); games[b.id] = b; saveGame(b); }
    settings.bubbleGame = true; saveSettings();
}
if (!games[settings.activeGame]) settings.activeGame = Object.keys(games)[0] || null;
for (const g of Object.values(games)) {
    if (g.connector === 'minecraft' && !g.minecraft.serverFolder && !g.minecraft.manual) {
        const best = findServers().find(f => f.rcon);
        if (best) { g.minecraft.serverFolder = best.folder; saveGame(g); }
    }
}
const activeGame = () => games[settings.activeGame] || null;

// ---------- Sounds ----------

// ---------- Real sound clips (from MyInstants) ----------
// The starter sounds are the real meme clips. They aren't stored in this app's files: each PC
// downloads them the first time Unbound opens, into sounds/builtin.
const MYINSTANTS = 'https://www.myinstants.com';
// [name, the clip on MyInstants, group]. Groups are shown in the app in the order of SOUND_GROUPS.
const SOUND_GROUPS = {
    edits: 'Edit audios & songs', brainrot: 'Brainrot', memes: 'Memes & reactions', drama: 'Endings & drama',
    game: 'Game sounds', minecraft: 'Minecraft', pings: 'Phone & PC', custom: 'Yours',
};
const SOUND_LIST = [
    ['where-have-you-been-edit', 'rihanna-where-have-you-been-best-volume.mp3', 'edits'],
    ['where-have-you-been-all-my-life', 'where-have-you-been-all-my-life_dUZAqHJ.mp3', 'edits'],
    ['i-need-a-hero', 'i-need-a-hero.mp3', 'edits'],
    ['here-comes-the-money', 'here-comes-the-money.mp3', 'edits'],
    ['sigma-boy', 'sigma-boy.mp3', 'edits'],
    ['chipi-chipi-chapa-chapa', 'chipi-chipi-chapa-chapa.mp3', 'edits'],
    ['spiderman-meme', 'spiderman-meme-song.mp3', 'edits'],
    ['can-you-feel-my-heart', 'can-you-feel-my-heart.mp3', 'edits'],
    ['after-dark', 'after-dark.mp3', 'edits'],
    ['another-love', 'another-love.mp3', 'edits'],
    ['another-love-edit', 'another-love-anime-ahh.mp3', 'edits'],
    ['money-so-big', 'money-so-big.mp3', 'edits'],
    ['chill-guy', 'chill-guy.mp3', 'edits'],
    ['sahara', 'sahara.mp3', 'edits'],
    ['murder-in-my-mind', 'murder-in-my-mind.mp3', 'edits'],
    ['matrix-phonk', 'matrix-phonk.mp3', 'edits'],
    ['golden', 'kpop-demon-hunters-golden.mp3', 'edits'],
    ['rat-dance', 'rat-dance-music.mp3', 'edits'],
    ['rizz', 'rizz-sound-effect.mp3', 'brainrot'],
    ['tung-tung-tung-sahur', 'tung-tung-tung-tung-sahur.mp3', 'brainrot'],
    ['tralalero-tralala', 'tralalero-tralala-meme_R8mqoQo.mp3', 'brainrot'],
    ['bombardiro-crocodilo', 'bombardiro-crocodilo-short_tTRuHCY.mp3', 'brainrot'],
    ['six-seven', 'six-seven_okPwnRN.mp3', 'brainrot'],
    ['brr-brr-patapim', 'brr-brr-patapim.mp3', 'brainrot'],
    ['ballerina-cappuccina', 'ballerina-cappuccina.mp3', 'brainrot'],
    ['skibidi-toilet', 'skibidi-toilet.mp3', 'brainrot'],
    ['erm-what-the-sigma', 'erm-what-the-sigma_su7GnzC.mp3', 'brainrot'],
    ['nah-id-win', 'nah-id-win.mp3', 'brainrot'],
    ['domain-expansion', 'domain-expansion-sukuna.mp3', 'brainrot'],
    ['mewing-bye-bye', 'bye-bye-mewing_fMVssQz.mp3', 'brainrot'],
    ['lobotomy', 'lobotomy-sound-effect.mp3', 'brainrot'],
    ['low-taper-fade', 'low-taper-fade.mp3', 'brainrot'],
    ['very-demure', 'very-demure_eEA6TVW.mp3', 'brainrot'],
    ['fahh', 'fahhh_KcgAXfs.mp3', 'memes'],
    ['vine-boom', 'vine-boom.mp3', 'memes'],
    ['bruh', 'movie_1.mp3', 'memes'],
    ['lets-go', 'lets-go-meme_m93gdas.mp3', 'memes'],
    ['oh-no', 'oh-no_h28Tjuw.mp3', 'memes'],
    ['sheesh', 'sheesh-mpl-echo-ph.mp3', 'memes'],
    ['nooo', 'charles-leclerc-scream-noooo.mp3', 'memes'],
    ['emotional-damage', 'emotional-damage-meme.mp3', 'memes'],
    ['taco-bell-bong', 'taco-bell-bong-sfx.mp3', 'memes'],
    ['metal-pipe', 'metal-pipe-falling-sound-effect.mp3', 'memes'],
    ['among-us', 'among-us-role-reveal-sound.mp3', 'memes'],
    ['anime-wow', 'anime-wow-sound-effect.mp3', 'memes'],
    ['dababy-lets-go', 'lets-go-sound-effect.mp3', 'memes'],
    ['aughhh', 'aughhhh-tiktok.mp3', 'memes'],
    ['huh-cat', 'huh-cat-meme.mp3', 'memes'],
    ['john-cena', 'and-his-name-is-john-cena.mp3', 'memes'],
    ['fbi-open-up', 'fbi-open-up-sfx.mp3', 'memes'],
    ['oh-hell-nah', 'omg-bruh-oh-hell-nah.mp3', 'memes'],
    ['bombastic-side-eye', 'bombastic-side-eye.mp3', 'memes'],
    ['yippee', 'yippee.mp3', 'memes'],
    ['he-he-he-ha', 'he-he-he-ha-clash-royale.mp3', 'memes'],
    ['oh-my-god-wow', 'omgwow.mp3', 'memes'],
    ['goofy-laugh', 'goofy-ahh-laugh-meme.mp3', 'memes'],
    ['nerd', 'nerd-emoji-sound.mp3', 'memes'],
    ['fart-reverb', 'fart-with-reverb.mp3', 'memes'],
    ['snore', 'snore-mimimimimimi.mp3', 'memes'],
    ['hello-there', 'obi-wan-hello-there.mp3', 'memes'],
    ['anime-ahh', 'anime-ahh.mp3', 'memes'],
    ['oh-no-no-no-laugh', 'oh-no-no-no-no-laugh.mp3', 'memes'],
    ['tuco-get-out', 'tuco-get-out.mp3', 'memes'],
    ['wait-a-minute', 'wait-a-minute-who-are-you.mp3', 'memes'],
    ['skill-issue', 'skill-issue-halo-announcer.mp3', 'memes'],
    ['what-the-hell', 'what-the-hell-meme-sound-effect.mp3', 'memes'],
    ['galaxy-brain', 'galaxy-brain-meme.mp3', 'memes'],
    ['i-got-this-fahh', 'i-got-this-fahh.mp3', 'memes'],
    ['sad-trombone', 'sadtrombone.swf.mp3', 'drama'],
    ['record-scratch', 'record-scratch-clean.mp3', 'drama'],
    ['drumroll', 'drum-roll-gaming-sound-effect-hd.mp3', 'drama'],
    ['spongebob-fail', 'spongebob-fail.mp3', 'drama'],
    ['to-be-continued', 'untitled_1071.mp3', 'drama'],
    ['directed-by-robert-b-weide', 'directed-by-robert-b_voI2Z4T.mp3', 'drama'],
    ['dun-dun-dun', 'dun-dun-dun-sound-effect-brass_8nFBccR.mp3', 'drama'],
    ['suspense', 'sudden-suspense-sound-effect.mp3', 'drama'],
    ['spongebob-2000-years-later', 'spongebob-2000-years-later-2019-download-link.mp3', 'drama'],
    ['jumpscare', 'five-nights-at-freddys-full-scream-sound_2.mp3', 'drama'],
    ['bass-drop', 'bass-boosted-drop.mp3', 'drama'],
    ['airhorn', 'airhorn.mp3', 'game'],
    ['cha-ching', 's1_c5-online-audio-converter.mp3', 'game'],
    ['ding', 'ding-sound-effect_2.mp3', 'game'],
    ['wrong-buzzer', 'wrong-answer-buzzer.mp3', 'game'],
    ['explosion', 'explosion-meme_dTCfAHs.mp3', 'game'],
    ['level-up', 'levelup.mp3', 'game'],
    ['boing', 'cartoon-boing_7vRWDlc.mp3', 'game'],
    ['whoosh', 'transition-whoosh.mp3', 'game'],
    ['bonk', 'bonk_7zPAD7C.mp3', 'game'],
    ['oof', 'roblox-death-sound_1.mp3', 'game'],
    ['wasted', 'gta-v-wasted-death-sound.mp3', 'game'],
    ['mission-passed', 'gta-san-andreas-mission-complete-sound-hq.mp3', 'game'],
    ['hitmarker', 'mlg-hitmarker-sound.mp3', 'game'],
    ['goofy-car-horn', 'goofy-ahh-car-horn.mp3', 'game'],
    ['mario-coin', 'mario_coin_sound.mp3', 'game'],
    ['punch', 'punch-gaming-sound-effect-hd_RzlG1GE.mp3', 'game'],
    ['slap', 'slap-sound-effect-no-copyright.mp3', 'game'],
    ['bone-crack', 'bone-crack-meme.mp3', 'game'],
    ['fnaf-yay', 'crowd_small_chil_ec049202_9klCwI6.mp3', 'game'],
    ['tony-hawk', 'tony-hawk-special-trick-sound-effect.mp3', 'game'],
    ['chicken-jockey', 'chicken-jockey.mp3', 'minecraft'],
    ['villager', 'minecraft-villager-sound-effect.mp3', 'minecraft'],
    ['minecraft-hurt', 'classic_hurt.mp3', 'minecraft'],
    ['creeper', 'creeper.mp3', 'minecraft'],
    ['tnt', 'minecraft-explode1.mp3', 'minecraft'],
    ['minecraft-xp', 'orb.mp3', 'minecraft'],
    ['ender-dragon', 'ender-dragon.mp3', 'minecraft'],
    ['windows-error', 'erro.mp3', 'pings'],
    ['discord', 'discord-notification.mp3', 'pings'],
    ['apple-pay', 'applepay.mp3', 'pings'],
    ['windows-xp', 'windows-xp-startup.mp3', 'pings'],
];
const SOUND_PACK = Object.fromEntries(SOUND_LIST.map(([name, clip]) => [name, clip]));
const SOUND_GROUP_OF = Object.fromEntries(SOUND_LIST.map(([name, , group]) => [name, group]));
// names that read better than the file name
const SOUND_NICE = { 'where-have-you-been-edit': 'where have you been (edit)', 'six-seven': '6 7 (six seven)', 'fbi-open-up': 'FBI open up', 'dababy-lets-go': 'DaBaby lets go',
    'directed-by-robert-b-weide': 'directed by Robert B. Weide', 'oh-no-no-no-laugh': 'oh no no no (laugh)', 'wait-a-minute': 'wait a minute, who are you', 'golden': 'golden (KPop Demon Hunters)',
    'fnaf-yay': 'FNAF yay', 'another-love-edit': 'another love (longer edit)', 'tnt': 'TNT', 'windows-xp': 'Windows XP', 'he-he-he-ha': 'he he he ha', 'minecraft-xp': 'Minecraft XP' };
const BUILTIN_SOUNDS = path.join(SOUNDS_DIR, 'builtin');
const isMp3 = b => b.length > 512 && (b.subarray(0, 3).toString() === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0));
const isClipPath = p => /^\/media\/sounds\/[\w.%()-]+\.mp3$/i.test(p) && !p.includes('..');

async function fetchClip(clipPath) {
    if (!isClipPath(clipPath)) throw new Error('Not a sound');
    const r = await fetch(MYINSTANTS + clipPath, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    const buf = Buffer.from(await r.arrayBuffer());
    if (!r.ok || !isMp3(buf)) throw new Error("Couldn't get that sound");
    if (buf.length > 6e6) throw new Error('That sound is too long');
    return buf;
}

let packBusy = null;
function getSoundPack() { return packBusy ||= fetchSoundPack().finally(() => { packBusy = null; }); }
async function fetchSoundPack() {
    fs.mkdirSync(BUILTIN_SOUNDS, { recursive: true });
    // made-up sounds from older versions
    for (const f of fs.readdirSync(BUILTIN_SOUNDS)) if (f.endsWith('.wav')) fs.rmSync(path.join(BUILTIN_SOUNDS, f), { force: true });
    const missing = Object.entries(SOUND_PACK).filter(([name]) => !fs.existsSync(path.join(BUILTIN_SOUNDS, `${name}.mp3`)));
    if (!missing.length) return { got: 0, missing: 0 };
    log(`Getting ${missing.length} starter sounds...`);
    let got = 0, i = 0;
    // a few at a time, so the new ones arrive quickly without hammering the site
    const worker = async () => {
        while (i < missing.length) {
            const [name, clip] = missing[i++];
            try { fs.writeFileSync(path.join(BUILTIN_SOUNDS, `${name}.mp3`), await fetchClip(`/media/sounds/${clip}`)); got++; } catch { }
        }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    log(got === missing.length ? 'Starter sounds ready.' : `Got ${got} of ${missing.length} starter sounds. The rest will be tried next time Unbound opens.`);
    broadcast('sounds', listSounds());
    return { got, missing: missing.length - got };
}

const unescapeHtml = t => t.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
async function searchClips(q) {
    q = String(q || '').trim().slice(0, 80);
    if (!q) return [];
    const r = await fetch(`${MYINSTANTS}/en/search/?name=${encodeURIComponent(q)}`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) throw new Error("Couldn't search right now");
    const html = await r.text(), out = [];
    for (const m of html.matchAll(/play\('(\/media\/sounds\/[^']+?\.mp3)'[\s\S]*?class="instant-link[^"]*"[^>]*>([^<]*)</g)) {
        if (isClipPath(m[1]) && !out.some(o => o.path === m[1])) out.push({ path: m[1], name: unescapeHtml(m[2]).trim() });
        if (out.length >= 40) break;
    }
    return out;
}

function listSounds() {
    const out = [], favs = new Set(settings.soundFavs || []), names = settings.soundNames || {};
    for (const kind of ['builtin', 'custom']) {
        const dir = path.join(SOUNDS_DIR, kind);
        if (!fs.existsSync(dir)) continue;
        const files = fs.readdirSync(dir).filter(f => SOUND_TYPES[path.extname(f).toLowerCase()]);
        // the pack in its own order (newest favourites first), then anything else, A to Z
        const at = f => { const k = Object.keys(SOUND_PACK).indexOf(path.basename(f, path.extname(f))); return kind === 'builtin' && k >= 0 ? k : 1e6; };
        files.sort((a, b) => at(a) - at(b) || a.localeCompare(b));
        for (const f of files) {
            const file = `${kind}/${f}`, base = path.basename(f, path.extname(f));
            out.push({ file, name: names[file] || (kind === 'builtin' && SOUND_NICE[base]) || base.replace(/[-_]+/g, ' '), custom: kind === 'custom',
                group: kind === 'custom' ? 'custom' : SOUND_GROUP_OF[base] || 'memes', fav: favs.has(file) });
        }
    }
    return out;
}
const soundGroups = () => Object.entries(SOUND_GROUPS).map(([id, name]) => ({ id, name }));

// A gift's sound can be one file, a random pick from a group ("random:all", "random:favs" or
// "random:<group>"), or a random one of the sounds you chose for it ("pick:a.mp3|b.mp3|c.mp3")
function pickSound(sound) {
    if (/^pick:/.test(sound || '')) {
        const list = sound.slice(5).split('|').filter(f => soundFilePath(f));
        return list.length ? list[Math.floor(Math.random() * list.length)] : null;
    }
    const m = /^random:([\w-]+)$/.exec(sound || '');
    if (!m) return sound;
    const all = listSounds(), pool = m[1] === 'all' ? all : m[1] === 'favs' ? all.filter(s => s.fav) : all.filter(s => s.group === m[1]);
    const list = pool.length ? pool : all;
    return list.length ? list[Math.floor(Math.random() * list.length)].file : null;
}

// Only files directly inside sounds/builtin or sounds/custom.
function soundFilePath(file) {
    const m = /^(builtin|custom)\/([^/\\]+)$/.exec(String(file || ''));
    if (!m || m[2].startsWith('.')) return null;
    const p = path.join(SOUNDS_DIR, m[1], m[2]);
    return fs.existsSync(p) ? p : null;
}

// TikTok LIVE Studio on this PC: its program, or its Start menu shortcut
function findLiveStudio() {
    const tries = [];
    for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], path.join(process.env.LOCALAPPDATA || '', 'Programs'), process.env.LOCALAPPDATA]) {
        if (!base) continue;
        const dir = path.join(base, 'TikTok LIVE Studio');
        if (!fs.existsSync(dir)) continue;
        tries.push(path.join(dir, 'TikTok LIVE Studio.exe'));
        for (const v of fs.readdirSync(dir).sort().reverse()) tries.push(path.join(dir, v, 'TikTok LIVE Studio.exe'));
    }
    for (const base of [path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs'), path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs')]) {
        const walk = (d, depth) => { try { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const q = path.join(d, e.name); if (e.isDirectory() && depth < 2) walk(q, depth + 1); else if (/tiktok live studio.*\.lnk$/i.test(e.name)) tries.push(q); } } catch { } };
        walk(base, 0);
    }
    return tries.find(t => fs.existsSync(t)) || null;
}

// ---------- Live updates (Server-Sent Events) ----------

const clients = new Set();
const OVERLAY_EVENTS = new Set(['alert', 'play', 'stopSound', 'reset', 'wheel', 'chatdel', 'chunkchat', 'chunkreveal', 'settings', 'state', 'menu']);
const overlaySettings = () => ({ overlay: settings.overlay, theme: settings.theme, look: settings.look, soundsIn: settings.soundsIn });
function broadcast(event, data) {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    let small = null;
    for (const res of clients) {
        if (!res.overlayOnly) { res.write(msg); continue; }
        if (!OVERLAY_EVENTS.has(event)) continue;
        // settings and state: only the overlay's own settings go to an overlay-only listener
        small ||= event === 'settings' ? `event: settings\ndata: ${JSON.stringify(overlaySettings())}\n\n`
            : event === 'state' ? `event: state\ndata: ${JSON.stringify({ settings: overlaySettings() })}\n\n` : msg;
        res.write(small);
    }
}

const recentLog = [];
function log(text) {
    const line = `[${new Date().toLocaleTimeString('en-GB')}] ${text}`;
    console.log(line);
    recentLog.push(line);
    if (recentLog.length > 200) recentLog.shift();
    broadcast('log', line);
}

const status = { tiktok: 'offline', tiktokError: null, minecraft: 'offline', gameClients: 0 };
function setStatus(patch) { Object.assign(status, patch); broadcast('status', status); }

const feed = [];

// ---------- Gift catalog (names, pictures, prices) ----------

// (with the program, so updates bring new gifts; an older copy in data is only used if it's missing)
let catalog = readJson(path.join(ROOT, 'gift-catalog.json'), null) || readJson(path.join(DATA, 'gift-catalog.json'), []);
const learnedPath = path.join(DATA, 'learned-gifts.json');
let learned = readJson(learnedPath, []);
// A follow works like a gift called "Follow": give it sounds, a popup and actions like any gift
const FOLLOW = { name: 'Follow', coins: null, image: '/img/follow.svg', event: 'follow' };
const giftKey = name => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();   // (TikTok's names sometimes have extra spaces)
const findGift = name => {
    const n = giftKey(name);
    if (n === 'follow') return FOLLOW;
    return learned.find(g => giftKey(g.name) === n) || catalog.find(g => giftKey(g.name) === n) || null;
};
function learnGift(name, coins, image, save = true) {
    name = String(name || '').trim().replace(/\s+/g, ' ');
    if (!name || !image) return false;
    const old = learned.find(g => giftKey(g.name) === giftKey(name));
    if (old && old.image === image && old.coins === coins) return false;
    learned = learned.filter(g => g !== old).concat({ name, coins: coins ?? old?.coins ?? 0, image });
    if (save) writeJson(learnedPath, learned);
    return true;
}
// Every gift TikTok has right now (new campaigns included), fetched when Unbound opens: any that
// aren't in the list yet are added. If TikTok can't be reached, the list just stays as it is.
async function refreshGifts() {
    const q = new URLSearchParams({ aid: '1988', app_language: 'en-US', app_name: 'tiktok_web', browser_language: 'en-US', browser_name: 'Mozilla', browser_online: 'true',
        browser_platform: 'Win32', cookie_enabled: 'true', device_platform: 'web_pc', focus_state: 'true', from_page: 'user', is_fullscreen: 'false', is_page_visible: 'true',
        screen_height: '1080', screen_width: '1920', tz_name: 'America/New_York', webcast_language: 'en' });
    try {
        const r = await fetch(`https://webcast.tiktok.com/webcast/gift/list/?${q}`, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' }, signal: AbortSignal.timeout(20000) });
        const gifts = (await r.json())?.data?.gifts || [];
        let added = 0;
        for (const g of gifts) {
            const image = g.image?.url_list?.[0];
            if (!/^https:\/\//.test(image || '') || findGift(g.name)) continue;
            if (learnGift(g.name, g.diamond_count ?? 0, image, false)) added++;
        }
        if (added) { writeJson(learnedPath, learned); log(`Added ${added} new TikTok gift${added > 1 ? 's' : ''} to the list.`); }
    } catch { }
}

// ---------- The overlay's gift list: what each gift does in the game you're playing ----------
// Made from the playing game's (and type's) gift rules: one line per gift, cheapest first, with its
// picture and price from the gift catalog. Sent to the overlay whenever it changes (games, types, rules).
function giftMenu() {
    const g = activeGame();
    if (!g) return [];
    const byGift = new Map();
    for (const r of rulesOf(g) || []) {
        if (!r.gift || r.gift === '*') continue;
        const known = findGift(r.gift), k = r.gift.toLowerCase();
        const e = byGift.get(k) || { name: known?.name || r.gift, image: known?.image || r.image || null, coins: known?.coins ?? r.coins ?? null, does: [], order: byGift.size };
        const what = String(r.label || '').trim();
        if (what && !e.does.includes(what)) e.does.push(what);
        byGift.set(k, e);
    }
    return [...byGift.values()].sort((a, b) => (a.coins ?? 1e9) - (b.coins ?? 1e9) || a.name.localeCompare(b.name)).map(e => ({ ...e, does: e.does.join(' + ') }));
}
let lastMenu = '';
setInterval(() => {
    try { const m = JSON.stringify(giftMenu()); if (m !== lastMenu) { lastMenu = m; broadcast('menu', JSON.parse(m)); } } catch { }
}, 2000);

// ---------- Finding Minecraft servers on this PC ----------

function readProps(file) {
    const props = {};
    try {
        for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
            const m = /^([^#=\s][^=]*)=(.*)$/.exec(line);
            if (m) props[m[1].trim()] = m[2].trim();
        }
    } catch { return null; }
    return props;
}

var foundServers = foundServers || []; // may already be filled by the startup scan above

// Looks in Downloads, Desktop, Documents (a few folders deep) for server.properties files.
function findServers() {
    // Declared in here: the startup scan runs before the rest of this file has loaded.
    const SKIP_DIRS = new Set(['node_modules', '.git', 'AppData', 'world', 'world_nether', 'world_the_end', 'libraries', 'versions', 'cache', 'logs', 'plugins', 'bundler', 'window']);
    const home = os.homedir();
    const roots = ['Downloads', 'Desktop', 'Documents', 'OneDrive\\Desktop', 'OneDrive\\Documents', 'curseforge\\minecraft\\Instances']
        .map(r => path.join(home, r)).concat(path.dirname(ROOT));
    const seen = new Set(), out = [];
    const walk = (dir, depth) => {
        let entries;
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        if (entries.some(e => e.isFile() && e.name === 'server.properties')) {
            const real = fs.realpathSync(dir);
            if (!seen.has(real.toLowerCase())) {
                seen.add(real.toLowerCase());
                const p = readProps(path.join(dir, 'server.properties')) || {};
                let used = 0;
                for (const f of ['logs/latest.log', 'server.properties']) { try { used = Math.max(used, fs.statSync(path.join(dir, f)).mtimeMs); } catch { } }
                out.push({
                    folder: real,
                    name: path.basename(path.dirname(real)) === path.basename(real) ? path.basename(real) : `${path.basename(path.dirname(real))} › ${path.basename(real)}`,
                    rcon: p['enable-rcon'] === 'true' && !!p['rcon.password'],
                    port: +p['rcon.port'] || 25575,
                    world: p['level-name'] || 'world',
                    used,
                });
            }
        }
        if (depth <= 0) return;
        for (const e of entries) if (e.isDirectory() && !SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) walk(path.join(dir, e.name), depth - 1);
    };
    for (const r of roots) if (fs.existsSync(r)) walk(r, 4);
    // most recently used first
    // two servers with the same name: show more of where each one is
    const dupes = new Set(out.filter(o => out.filter(x => x.name === o.name).length > 1));
    for (const sv of dupes) sv.name = path.relative(home, sv.folder).split(path.sep).join(' › ');
    foundServers = out.sort((a, b) => b.used - a.used);
    return foundServers;
}

// Where to connect for a Minecraft game: the found server's own settings, or what was typed.
function rconTarget(g) {
    const m = g.minecraft;
    if (isSingle(g)) return localState === 'ready' && localServer.world() === worldOf(g) ? localServer.rcon() : { error: localState };
    if (m.manual) {
        if (!m.password) return { error: 'no password' };
        return { host: m.host || '127.0.0.1', port: +m.port || 25575, password: m.password };
    }
    if (m.serverFolder) {
        const p = readProps(path.join(m.serverFolder, 'server.properties'));
        if (!p) return { error: 'server folder not found' };
        if (p['enable-rcon'] !== 'true' || !p['rcon.password']) return { error: 'gift commands are off' };
        return { host: '127.0.0.1', port: +p['rcon.port'] || 25575, password: p['rcon.password'] };
    }
    return { error: 'no server picked' };
}

// Turns on RCON in a found server's server.properties (a random password). Takes effect when it restarts.
function enableRcon(folder) {
    const server = foundServers.find(f => f.folder === folder);
    if (!server) throw new Error('Pick a server from the list');
    const file = path.join(folder, 'server.properties');
    let text = fs.readFileSync(file, 'utf8');
    const set = (key, value, onlyIfEmpty) => {
        const re = new RegExp(`^${key.replace('.', '\\.')}=(.*)$`, 'm');
        const m = re.exec(text);
        if (m) { if (!(onlyIfEmpty && m[1].trim())) text = text.replace(re, `${key}=${value}`); }
        else text += (text.endsWith('\n') ? '' : '\n') + `${key}=${value}\n`;
    };
    set('enable-rcon', 'true');
    set('rcon.port', '25575', true);
    set('rcon.password', crypto.randomBytes(12).toString('base64url'), true);
    set('broadcast-rcon-to-ops', 'false');
    fs.writeFileSync(file, text);
    findServers();
}

// ---------- Connectors ----------

// Minecraft over RCON. Connected while a Minecraft game is the active one.
let rcon = null, rconFor = null, rconTimer = null, rconQueue = Promise.resolve();
// Your singleplayer world, opened on a hidden server on this PC so gifts can reach it (localserver.js).
let localState = 'stopped';
const localServer = makeLocalServer({
    dir: path.join(DATA, 'mcserver'),
    log,
    onState: st => {
        localState = st;
        if (st === 'ready') { packNeedsReload = false; rconFor = null; connectMinecraft(); }
        else if (!rcon || st !== 'ready') setStatus({ minecraft: st === 'stopped' ? 'world closed' : st });
    },
});

// Singleplayer: keep the Unbound data pack in the world up to date (with a crater for each nuke size).
let packNeedsReload = false;
function nukeSizes(g) {
    return g.modes.flatMap(m => m.rules.flatMap(r => r.actions.filter(a => a.type === 'nuke').map(a => Math.max(16, Math.min(64, Math.round(+a.size || 40))))));
}
// why the world last couldn't be opened (for the Play button's message)
let worldError = '';
function syncPack(g) {
    const course = courseOf(g);
    if (course) {
        try { if (course.installPack()) { packNeedsReload = true; log(`${course.name[0].toUpperCase() + course.name.slice(1)} pack updated.`); } return 'singleplayer'; }
        catch (e) { worldError = `Couldn't put the ${course.name} pack in place: ${e.message}`; log(worldError); return 'world failed'; }
    }
    const world = worldOf(g);
    if (!world) return isParkour(g) ? 'map missing' : 'no world picked';
    try {
        if (installPack(world, nukeSizes(g))) { packNeedsReload = true; log(`Unbound pack put into "${world}".`); }
        return 'singleplayer';
    } catch (e) { log(`Couldn't put the pack into the world: ${e.message}`); return 'world not found'; }
}

async function connectMinecraft() {
    clearTimeout(rconTimer);
    const g = activeGame();
    if (!g || g.connector !== 'minecraft') return disconnectMinecraft();
    if (isSingle(g)) {
        const st = syncPack(g);
        if (st !== 'singleplayer') { await disconnectMinecraft(); return setStatus({ minecraft: st }); }
        if (!settings.mcEula) { await disconnectMinecraft(); localServer.stop(); return setStatus({ minecraft: 'eula not accepted' }); }
        const world = worldOf(g);
        if (!localServer.running() || localServer.world() !== world) {
            await disconnectMinecraft();
            rconFor = null;
            // the Dropper world is made the first time on the Minecraft version its pack is written for
            // (DROPPER_MC; the launcher's "Unbound" install plays it). Not your newest world's version: a
            // newer Minecraft can change the pack's file formats (26.3 did) and then the world won't open.
            const course = courseOf(g), opts = course ? { version: course.mcv, props: course.props, atLeast: course.mcv } : {};
            // the Chat Teleport box pack, from Unbound (block pictures from this world's Minecraft)
            let mcVersion = opts.version; try { mcVersion = worldVersion(world) || mcVersion; } catch { }
            // (Chunk Chat's box when that's the type playing: its size and 3D setting)
            const tpCfg = (isChunkChat(g) ? currentMode(g).chunkChat : isChatTeleport(g) ? currentMode(g).chatTeleport : (g.modes || []).find(m => /chat teleport/i.test(m.name || ''))?.chatTeleport) || normalizeChatTeleport({});
            try {
                opts.props = [...(opts.props || []), ...hudProps(settings.port, tpCfg, mcVersion)];
                const hi = hudInfo();
                if (isChatTeleport(g) || isChunkChat(g)) log(hi?.pictures ? `${isChunkChat(g) ? 'Chunk Chat' : 'Chat Teleport'} box: ${hi.pictures} ${hi.mode === '3d' ? '3D' : 'flat'} block pictures (from ${hi.jar}), for box size ${hi.size}%`
                    : "Chat Teleport box: no block pictures (Minecraft's game files weren't found in .minecraft/versions; play this version once in the launcher)");
            } catch (e) { log(`Couldn't make the Chat Teleport box pack: ${e.message}`); }
            worldError = '';
            localServer.start(world, { eula: settings.mcEula, ...opts }).catch(e => { worldError = `Couldn't open the world: ${e.message}`; log(worldError); setStatus({ minecraft: 'world failed' }); });
            return;
        }
        if (localState !== 'ready') return setStatus({ minecraft: localState });
    } else if (localServer.running()) {
        localServer.stop();
    }
    const target = rconTarget(g);
    const key = JSON.stringify([g.id, target]);
    if (rcon && rconFor === key) return;
    await disconnectMinecraft();
    rconFor = key;
    if (target.error) {
        setStatus({ minecraft: target.error });
        // check again in a bit (e.g. RCON was just turned on and the server restarted)
        if (target.error !== 'no server picked' && !isSingle(g)) rconTimer = setTimeout(() => { rconFor = null; connectMinecraft(); }, 10000);
        return;
    }
    setStatus({ minecraft: 'connecting' });
    try {
        const r = await Rcon.connect({ host: target.host, port: target.port, password: target.password, timeout: 20000 });
        if (rconFor !== key) return r.end().catch(() => {});
        rcon = r;
        chatDelete.forget();
        r.on('end', () => {
            if (rcon !== r) return;
            rcon = null;
            setStatus({ minecraft: isSingle(g) ? (localServer.running() ? 'starting' : 'world closed') : 'offline' });
            if (isSingle(g)) return;
            log('Minecraft disconnected. Trying again in 10s...');
            rconTimer = setTimeout(() => { rconFor = null; connectMinecraft(); }, 10000);
        });
        r.on('error', () => {});
        setStatus({ minecraft: 'connected' });
        if (courseOf(g) && !courseOf(g).built()) buildCourseWorld(courseOf(g));
        // a jail cage left from before (Unbound closed while someone was in jail) is taken away
        if (!isSingle(g) && !courseOf(g)) PRESETS.clearOldCages().catch(() => {});
        if (!isSingle(g)) log(`Connected to Minecraft${g.minecraft.serverFolder ? ` (${path.basename(path.dirname(g.minecraft.serverFolder))})` : ` at ${target.host}:${target.port}`}.`);
    } catch (e) {
        if (rconFor !== key) return;
        // "offline" here usually means the server isn't started yet
        setStatus({ minecraft: /auth/i.test(e.message) ? 'wrong password' : 'offline' });
        rconTimer = setTimeout(() => { rconFor = null; connectMinecraft(); }, 10000);
    }
}
async function disconnectMinecraft() {
    clearTimeout(rconTimer);
    rconFor = null;
    const r = rcon;
    rcon = null;
    if (r) await r.end().catch(() => {});
    setStatus({ minecraft: 'offline' });
}
// Builds a level game's levels into its world the first time it opens.
let courseBuilding = false;
async function buildCourseWorld(course) {
    if (courseBuilding) return;
    courseBuilding = true;
    const Name = course.name[0].toUpperCase() + course.name.slice(1), total = course.levels;
    const start = course.progress() + 1;
    log(start > 1 ? `Building ${course.name}: carrying on from level ${start}...` : `Building ${course.name}: ${course.buildNote}...`);
    setStatus({ dropper: `building ${start - 1}/${total}` });
    try {
        // the building functions are a pack of their own, only in the world while it builds,
        // 20 levels at a time so the game never has to load all of them at once
        packNeedsReload = false;
        const batch = course.batch || 20;
        for (let from = start; from <= total; from += batch) {
            const to = Math.min(total, from + batch - 1);
            const buildPack = course.installBuild(undefined, from, to);
            await mc('reload');
            await mc(`datapack enable "${buildPack}"`).catch(() => {});
            await course.build(mc, { from, to, log, progress: n => { if (n % 5 === 0 || n === 1) setStatus({ dropper: `building ${n}/${total}` }); } });
        }
        course.markBuilt();
        course.removeBuild();
        await mc('reload').catch(() => {});
        setStatus({ dropper: 'ready' });
        log(`${Name} is built. Join Unbound in Minecraft to play.`);
    } catch (e) {
        setStatus({ dropper: 'build stopped' });
        log(`The ${course.name} build stopped (${e.message}). It starts again next time the world opens.`);
    } finally { courseBuilding = false; }
}
function mc(command) {
    // one command at a time, in order
    const run = rconQueue.then(() => rcon ? rcon.send(command.replace(/^\//, '')) : Promise.reject(new Error('Minecraft is not connected')));
    rconQueue = run.catch(() => {});
    return run;
}

// Your own game: it connects to this WebSocket server and gets a JSON message per gift action.
let wss = null;
function startGameSocket() {
    wss = new WebSocketServer({ host: '127.0.0.1', port: settings.wsPort });
    wss.on('connection', (ws, req) => {
        // Only local pages/programs: a website you visit can't connect and listen in.
        const origin = req.headers.origin;
        // (snowday://app is the Snow Day desktop app)
        if (origin && !/^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?|file:\/\/|null|snowday:\/\/app)$/i.test(origin)) return ws.close(1008, 'Not allowed');
        setStatus({ gameClients: wss.clients.size });
        log('A game connected.');
        ws.send(JSON.stringify({ type: 'hello', app: 'Gift Hype', game: activeGame()?.name || null }));
        ws.on('close', () => { setStatus({ gameClients: wss.clients.size }); log('A game disconnected.'); });
        ws.on('error', () => {});
    });
    wss.on('error', e => log(`Game connection port ${settings.wsPort} couldn't open: ${e.message}`));
}
function sendToGames(message) {
    const text = JSON.stringify(message);
    let n = 0;
    for (const ws of wss?.clients || []) if (ws.readyState === 1) { ws.send(text); n++; }
    return n;
}

// Key presses: one PowerShell process that types into whatever window is in front.
let keyProc = null;
function pressKeys(keys) {
    // for testing: write the keys to a file instead of pressing them
    if (process.env.GIFTHYPE_KEYLOG) return fs.appendFileSync(process.env.GIFTHYPE_KEYLOG, String(keys) + '\n');
    if (!keyProc || keyProc.exitCode !== null) {
        keyProc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
            'Add-Type -AssemblyName System.Windows.Forms; while (($l = [Console]::In.ReadLine()) -ne $null) { try { [System.Windows.Forms.SendKeys]::SendWait($l) } catch { } }'],
            { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
        keyProc.on('error', e => log(`Key presses don't work here: ${e.message}`));
    }
    keyProc.stdin.write(String(keys).replace(/[\r\n]/g, '') + '\n');
}

// No Minecraft name typed in: use the player who's online (the first one, if there are several).
async function onlinePlayer(game) {
    if (game.connector !== 'minecraft' || !rcon) return null;
    const reply = await mc('list').catch(() => '');
    const names = (String(reply).split(':')[1] || '').split(',').map(n => n.trim().replace(/§./g, '')).filter(Boolean);
    return names[0] || null;
}

// ---------- Running a gift ----------

const sleep = ms => new Promise(r => setTimeout(r, ms));
const fill = (text, ctx) => String(text)
    .replaceAll('{player}', ctx.player).replaceAll('{from}', ctx.from)
    .replaceAll('{gift}', ctx.gift).replaceAll('{count}', String(ctx.count));

// Stops a huge streak from flooding the game. Each action runs at most this many times per gift event.
const MAX_REPEAT = 50;

// Ready-made Minecraft actions (nuke, jail, chunk fills, kits...), in minecraft-presets.js.
const PRESETS = makePresets({ mc, log, jailFile: path.join(DATA, 'jail-cages.json') });

// Chat block delete (chatdelete.js): a block typed in the LIVE chat is removed around you when its countdown ends.
const chatDelete = makeChatDelete({
    mc, log, broadcast,
    target: async () => {
        const g = activeGame();
        if (!g || g.connector !== 'minecraft' || isDropper(g) || !rcon) return null;
        const cfg = currentMode(g).chat;
        return cfg?.on && !isChunkChat(g) && !isChatTeleport(g) ? { cfg, player: g.minecraft.player || await onlinePlayer(g) } : null;
    },
    deleteBlocks: (player, filter, chunks) => PRESETS[DELETE_BLOCKS](player, filter, chunks),
});
// Chunk Chat (chunkchat.js): on a timer, the chunk you're in turns into the block chat picked.
const isChunkChat = g => g?.connector === 'minecraft' && /chunk chat/i.test(currentMode(g)?.name || '');
// Chat Teleport (chatteleport.js): on a timer, you're teleported to the nearest block, structure or biome chat picked.
const isChatTeleport = g => g?.connector === 'minecraft' && /chat teleport/i.test(currentMode(g)?.name || '');
const chatTeleport = makeChatTeleport({
    mc, log, broadcast,
    target: async () => {
        const g = activeGame();
        if (!isChatTeleport(g) || !rcon) return null;
        const cfg = currentMode(g).chatTeleport;
        if (!cfg?.on) return null;
        const player = g.minecraft.player || await onlinePlayer(g);
        if (isSingle(g) && packNeedsReload) { packNeedsReload = false; await mc('reload'); }
        return player ? { cfg, player, pack: isSingle(g) } : null;            // the timer waits while nobody's in the world
    },
    dimOf: async player => (await PRESETS[WHERE](player)).dim.replace(/^minecraft:/, ''),
    teleport: (player, t, range) => PRESETS[TELEPORT_TO](player, t, range),
});
// Chat Teleport's box pack is made when the world opens. After its size or 3D setting changes, the
// hidden world is reopened while nobody's in it (straight away, or once you leave), so your next join
// gets the new pack.
let hudReopening = false;
setInterval(async () => {
    try {
        const g = activeGame();
        if (hudReopening || !(isChatTeleport(g) || isChunkChat(g)) || !isSingle(g) || !localServer.running() || localState !== 'ready') return;
        const hi = hudInfo(), cfg = isChunkChat(g) ? currentMode(g).chunkChat : currentMode(g).chatTeleport;
        if (!hi?.pictures || !cfg) return;
        if (hudSpot(cfg).size === hi.size && (cfg.icon3d === false ? 'flat' : '3d') === hi.mode) return;
        if (await onlinePlayer(g)) return;                  // wait till you leave
        hudReopening = true;
        log('Box settings changed: reopening the world so Minecraft gets the new box (a few seconds)');
        await disconnectMinecraft();
        await localServer.stop();
        await connectMinecraft();
    } catch (e) { log(`Couldn't reopen the world: ${e.message}`); }
    finally { hudReopening = false; }
}, 15000);
// On a server (no Unbound pack) these are the blocks that get turned: the ground, trees, water...
const CHUNK_FILTERS_SERVER = ['#minecraft:base_stone_overworld', '#minecraft:dirt', '#minecraft:sand', 'minecraft:gravel', 'minecraft:sandstone', 'minecraft:red_sandstone',
    '#minecraft:terracotta', '#minecraft:logs', '#minecraft:leaves', 'minecraft:water', 'minecraft:lava', '#minecraft:coal_ores', '#minecraft:iron_ores', '#minecraft:copper_ores',
    '#minecraft:gold_ores', '#minecraft:redstone_ores', '#minecraft:lapis_ores', '#minecraft:diamond_ores', '#minecraft:emerald_ores', 'minecraft:clay', 'minecraft:snow_block',
    'minecraft:ice', 'minecraft:packed_ice', '#minecraft:base_stone_nether', 'minecraft:end_stone', 'minecraft:obsidian'];
const chunkChat = makeChunkChat({
    mc, log, broadcast,
    target: async () => {
        const g = activeGame();
        if (!isChunkChat(g) || !rcon) return null;
        const cfg = currentMode(g).chunkChat;
        if (!cfg?.on) return null;
        const player = g.minecraft.player || await onlinePlayer(g);
        return player ? { cfg, player, pack: isSingle(g) } : null;            // the timer waits while nobody's in the world
    },
    fillChunk: async (player, block) => {
        const g = activeGame();
        if (isSingle(g) && packNeedsReload) { packNeedsReload = false; await mc('reload'); }
        return PRESETS[FILL_CHUNK](player, block, isSingle(g) ? ['#gifthype:chunk_chat'] : CHUNK_FILTERS_SERVER);
    },
});
function onChat(data) {
    const text = String(data.content || '');
    if (text.length > 60) return;
    const by = nameOf(data.user);
    if (isChunkChat(activeGame())) chunkChat.onChat(text, by).catch(e => log(`Chunk Chat: ${e.message}`));
    else if (isChatTeleport(activeGame())) chatTeleport.onChat(text, by).catch(e => log(`Chat Teleport: ${e.message}`));
    else chatDelete.onChat(text, by).catch(e => log(`Chat block delete: ${e.message}`));
}

let slotTurn = Promise.resolve();
async function runAction(game, a, ctx) {
    const times = Math.min(MAX_REPEAT, Math.max(1, (+a.times || 1) * (ctx.perCount ? ctx.count : 1)));
    const course = courseOf(game);
    if (course && course.actions.has(a.type)) {
        // the level game's own data pack does it, run as you
        if (!rcon) return log(`The ${course.name} world is not open yet.`);
        if (packNeedsReload) { packNeedsReload = false; await mc('reload'); }
        const who = /^\w{1,16}$/.test(ctx.player) ? `@a[name=${ctx.player},limit=1]` : '@a[limit=1]';
        if (a.type === 'levelWheel' && course.slots) {
            // a slot machine in the world, in front of you: it spins and stops (and moves you) by itself. One
            // at a time: the next one waits till this one's done
            const amounts = wheelAmounts(a), result = amounts[Math.floor(Math.random() * amounts.length)];
            const name = /^\w{1,16}$/.test(ctx.player) ? ctx.player : null;
            const turn = slotTurn.then(async () => {
                log(`Level slots for ${ctx.from}: ${result > 0 ? '+' : ''}${result}`);
                await mc(`execute as ${name ? `@a[name=${name},limit=1]` : '@a[limit=1]'} at @s run ${slotCommand(course.ns, result, ctx.from || '')}`).catch(e => log(`Level slots failed: ${e.message}`));
                await sleep(SLOT_MS + 400);
            });
            slotTurn = turn.catch(() => {});
            return turn;
        }
        if (a.type === 'levelWheel') {
            // the slot machine spins on the stream overlay; when it stops you go up or down that many levels
            const amounts = wheelAmounts(a), result = amounts[Math.floor(Math.random() * amounts.length)], spinMs = 4500;
            broadcast('wheel', { amounts, result, spinMs, from: ctx.from, gift: ctx.gift, image: ctx.image || null });
            log(`Level slots for ${ctx.from}: ${result > 0 ? '+' : ''}${result}`);
            await sleep(spinMs + 500);
            await mc(`execute as ${who} at @s run function ${course.ns}:${result > 0 ? 'up' : 'down'} {n:${Math.abs(result)}}`).catch(e => log(`Level slots failed: ${e.message}`));
            return;
        }
        const saveGift = giftRules(game).find(r => r.actions.some(x => x.type === 'saveReset'))?.gift;
        for (const c of course.commands(a, ctx.perCount ? Math.min(MAX_REPEAT, ctx.count) : 1, { saveGift })) {
            await mc(`execute as ${who} at @s run ${c}`).catch(e => log(`${a.type} failed: ${e.message}`));
        }
        return;
    }
    if (game.connector === 'minecraft' && game.minecraft.single && PRESETS[a.type]) {
        // your world: the Unbound data pack does it, run as you
        if (!rcon) return log('Your world is not open yet.');
        if (packNeedsReload) { packNeedsReload = false; await mc('reload'); }
        const who = /^\w{1,16}$/.test(ctx.player) ? `@a[name=${ctx.player},limit=1]` : '@a[limit=1]';
        for (const c of singleplayerCommands(a, ctx.perCount ? Math.min(MAX_REPEAT, ctx.count) : 1, MOBS)) {
            await mc(`execute as ${who} at @s run ${c}`).catch(e => log(`${a.type} failed: ${e.message}`));
        }
        return;
    }
    if (game.connector === 'bubblewrap' && /^bubble/.test(a.type)) return bubbleAction(a, ctx);
    if (game.connector === 'keepquiet' && /^kq/.test(a.type)) return kqAction(a, ctx);
    if (game.connector === 'ocean' && /^ocean/.test(a.type)) return oceanAction(a, ctx);
    if (game.connector === 'rooftop' && /^rr/.test(a.type)) return rrAction(a, ctx);
    if (game.connector === 'glider' && /^gl/.test(a.type)) return glAction(a, ctx);
    if (game.connector === 'torch' && /^lt/.test(a.type)) return ltAction(a, ctx);
    if (game.connector === 'present' && /^wp/.test(a.type)) return wpAction(a, ctx);
    if (game.connector === 'pinata' && /^pn/.test(a.type)) return pnAction(a, ctx);
    if (game.connector === 'pumpitup' && /^pu/.test(a.type)) return puAction(a, ctx);
    if (game.connector === 'washit' && /^wi/.test(a.type)) return wiAction(a, ctx);
    if (game.connector === 'shaveit' && /^sh[A-Z]/.test(a.type)) return shAction(a, ctx);
    if (game.connector === 'pores' && /^po[A-Z]/.test(a.type)) return poAction(a, ctx);
    if (a.type === 'command') {
        if (game.connector !== 'minecraft') return;
        for (let i = 0; i < times; i++) await mc(fill(a.command || '', ctx)).catch(e => log(`Command failed: ${e.message}`));
    } else if (a.type === 'message') {
        // a reset tells the game which gift saves it (shown on its SAVE? banner)
        const saver = a.name === 'reset' ? giftRules(game).find(r => r.actions.some(x => x.type === 'message' && x.name === 'save')) : null;
        const save = saver ? { name: saver.gift, image: findGift(saver.gift)?.image || saver.image || null } : undefined;
        const sent = sendToGames({ type: 'gift', action: a.name || 'gift', amount: (+a.amount || 1) * (ctx.perCount ? ctx.count : 1), gift: ctx.gift, from: ctx.from, count: ctx.count, game: game.name, image: ctx.image || null, save });
        if (!sent) log(`No game is connected to receive "${a.name}".`);
    } else if (a.type === 'keys') {
        for (let i = 0; i < times; i++) { pressKeys(a.keys || ''); if (times > 1) await sleep(Math.max(30, +a.gap || 120)); }
    } else if (PRESETS[a.type]) {
        if (game.connector !== 'minecraft') return;
        await PRESETS[a.type](a, ctx, ctx.perCount ? Math.min(MAX_REPEAT, ctx.count) : 1).catch(e => log(`${a.type} failed: ${e.message}`));
    } else if (a.type === 'wait') {
        await sleep(Math.max(0, Math.min(60000, (+a.seconds || 1) * 1000)));
    }
}

// A Bubble Wrap gift action, sent to the game's window (it listens on /api/events)
function bubbleAction(a, ctx) {
    const n = ctx.perCount ? Math.max(1, ctx.count || 1) : 1;
    const base = { from: ctx.from, gift: ctx.gift, image: ctx.image || null };
    const secs = v => Math.max(1, Math.min(3600, Math.round(+v || 30)));
    if (!status.bubble?.open) log('Bubble Wrap is not open: press Play Bubble Wrap in Unbound to get gifts in the game.');
    if (a.type === 'bubbleReset' || a.type === 'bubbleSave') return;   // the reset countdown (handleGift) does these
    if (a.type === 'bubbleAdd' || a.type === 'bubbleRemove') {
        const amount = Math.max(1, Math.min(1000000, Math.round(+a.amount || 1) * n));
        broadcast('bubble', { ...base, kind: a.type === 'bubbleAdd' ? 'add' : 'remove', amount });
    } else if (a.type === 'bubbleTool') {
        broadcast('bubble', { ...base, kind: 'tool', tool: BUBBLE_TOOLS.includes(a.tool) ? a.tool : 'steam', seconds: Math.min(3600, secs(a.seconds) * n) });
    } else if (a.type === 'bubbleRandom') {
        // the game picks it, with these chances, so it's never the tool you already have (this pick is only a fallback)
        const chances = Object.fromEntries(BUBBLE_TOOLS.map(t => [t, Math.max(0, +a[t] || 0)]));
        const total = Object.values(chances).reduce((x, y) => x + y, 0);
        for (let k = 0; k < Math.min(n, 5); k++) {
            let roll = Math.random() * (total || 1), tool = 'hand';
            if (total) for (const t of BUBBLE_TOOLS) { if ((roll -= chances[t]) < 0) { tool = t; break; } }
            log(`Random tool for ${ctx.from}`);
            // seconds 0 (the usual): you keep it until another tool is sent
            const keep = !(+a.seconds > 0);
            broadcast('bubble', { ...base, kind: 'tool', tool, seconds: keep ? 0 : secs(a.seconds), keep, spin: true, chances });
        }
    } else if (a.type === 'bubbleJail') {
        broadcast('bubble', { ...base, kind: 'jail', seconds: Math.min(3600, secs(a.seconds) * n) });
    }
}
// A Keep Quiet gift action, sent to the game's window
function kqAction(a, ctx) {
    const n = ctx.perCount ? Math.max(1, Math.min(100, ctx.count || 1)) : 1;
    const base = { from: ctx.from, gift: ctx.gift, image: ctx.image, count: ctx.count || 1 };
    if (!status.kq?.open) log('Keep Quiet is not open: press Play Keep Quiet in Unbound to get gifts in the game.');
    if (a.type === 'kqNoise') {
        broadcast('kq', { ...base, kind: 'noise', amount: Math.max(0, Math.min(100, +a.amount || 0)) * n, seconds: Math.max(0, Math.min(600, +a.seconds || 0)) * n });
    } else if (a.type === 'kqLevelUp' || a.type === 'kqLevelDown') {
        const k = Math.max(1, Math.min(99, Math.round(+a.amount || 1))) * n;
        broadcast('kq', { ...base, kind: 'level', amount: a.type === 'kqLevelUp' ? k : -k });
    }
    else if (a.type === 'kqWheel') {
        const slices = kqSlices(a);
        for (let k = 0; k < Math.min(n, 5); k++) broadcast('kq', { ...base, kind: 'wheel', slices });
    }
    // (kqReset / kqSave: the reset countdown does those)
}
// A Drink the Ocean gift action, sent to the game's window
// every gift for the game gets a number and is kept for 15 minutes, so a game that was closed,
// reloading or lost its connection catches up on what it missed (and never does one twice)
let oceanSeq = Date.now();
const oceanLog = [];
function oceanSend(ev) {
    const e = { ...ev, seq: ++oceanSeq, at: Date.now() };
    oceanLog.push(e);
    while (oceanLog.length > 3000 || (oceanLog.length && Date.now() - oceanLog[0].at > 15 * 60e3)) oceanLog.shift();
    broadcast('ocean', e);
}
function oceanAction(a, ctx) {
    const n = ctx.perCount ? Math.max(1, Math.min(100, ctx.count || 1)) : 1;
    const base = { from: ctx.from, avatar: ctx.avatar || null, gift: ctx.gift, image: ctx.image, count: ctx.count || 1 };
    if (!status.ocean?.open) log('Drink the Ocean is not open: the gift waits (up to 15 minutes) and happens when you open it (Play Drink the Ocean in Unbound).');
    const amt = (v, max) => Math.max(0, Math.min(max, Math.round(+v || 0)));
    if (a.type === 'oceanAdd') oceanSend({ ...base, kind: 'add', amount: amt(a.amount, 1e9) * n });
    // (removing water pays you too: the coins set on it, or 1 coin per 250 litres)
    else if (a.type === 'oceanRemove') oceanSend({ ...base, kind: 'remove', amount: amt(a.amount, 1e9) * n, coins: (a.coins === undefined || a.coins === null ? Math.round(amt(a.amount, 1e9) / 250) : amt(a.coins, 1e7)) * n });
    else if (a.type === 'oceanCoins') oceanSend({ ...base, kind: 'coins', amount: amt(a.amount, 1e7) * n });
    else if (a.type === 'oceanKnock') oceanSend({ ...base, kind: 'knock', times: Math.max(1, Math.min(50, amt(a.times, 50) * n)) });
    else if (a.type === 'oceanJail') oceanSend({ ...base, kind: 'jail', seconds: Math.max(1, Math.min(3600, amt(a.seconds, 3600) * n)) });
    // (oceanReset / oceanSave: the reset countdown does those)
}
// back to level 1 with only the party straw, no upgrades and no coins (a reset nobody saved, or the button)
function oceanLevel1(why, by = null, avatar = null) {
    try { writeJson(OCEAN_FILE, { level: 1, litres: null, coins: 0, owned: ['party'], straw: 'party', upg: {}, bladder: 0, drunk: 0 }); } catch { }
    oceanSend({ kind: 'level1', why: why || null, by, avatar });
    log(`Drink the Ocean: back to level 1${why ? ` (${why})` : ''}.`);
}
const oceanOptions = () => ({ bob: settings.oceanBob !== false, hud: settings.oceanHud || {}, vol: settings.oceanVol || {}, money: settings.oceanMoney ?? null });
// the game's volumes (0-100 for each kind of sound)
const cleanOceanVol = v => Object.fromEntries(['master', 'music', 'amb', 'drink', 'water', 'steps', 'coins', 'events', 'potty', 'ui'].filter(k => Number.isFinite(+v?.[k])).map(k => [k, Math.max(0, Math.min(100, Math.round(+v[k])))]));
// where each part of the game's HUD sits (moved in the game): fractions of the screen and a size
function cleanOceanHud(h) {
    const out = {}, num = (v, lo, hi) => Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : 0;
    for (const k of ['top', 'lvl', 'treasurePill', 'bar', 'carry', 'prompt', 'center', 'nextLvl', 'jail', 'reset', 'hint']) {
        const v = h?.[k]; if (!v || typeof v !== 'object') continue;
        const o = { x: num(v.x, -1, 1), y: num(v.y, -1, 1), s: num(v.s, .4, 2.5) || 1 }; if (v.off === true) o.off = true; out[k] = o;
    }
    return out;
}
let oceanSeen = 0;
setInterval(() => { if (status.ocean?.open && Date.now() - oceanSeen > 9000) setStatus({ ocean: { ...status.ocean, open: false } }); }, 3000);
function openOceanWindow() {
    const url = `http://localhost:${settings.port}/ocean`;
    if (NO_OPEN) return;
    if (!EDGE) { spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); return; }
    spawn(EDGE, [`--app=${url}`, `--user-data-dir=${path.join(ROOT, 'data', 'window')}`, '--autoplay-policy=no-user-gesture-required', '--window-size=1280,760'],
        { stdio: 'ignore', detached: true }).on('error', e => log(`Drink the Ocean's window couldn't open: ${e.message}`)).unref();
}
// A Rooftop Runner gift action, sent to the game's window. Like Drink the Ocean's, every gift gets a number
// and is kept for 15 minutes, so a game that was closed or reloading catches up (and never does one twice).
let rrSeq = Date.now();
const rrLog = [];
function rrSend(ev) {
    const e = { ...ev, seq: ++rrSeq, at: Date.now() };
    rrLog.push(e);
    while (rrLog.length > 3000 || (rrLog.length && Date.now() - rrLog[0].at > 15 * 60e3)) rrLog.shift();
    broadcast('rr', e);
}
function rrAction(a, ctx) {
    const n = ctx.perCount ? Math.max(1, Math.min(100, ctx.count || 1)) : 1;
    const base = { from: ctx.from, avatar: ctx.avatar || null, gift: ctx.gift, image: ctx.image, count: ctx.count || 1 };
    if (!status.rr?.open) log('Rooftop Runner is not open: the gift waits (up to 15 minutes) and happens when you open it (Play Rooftop Runner in Unbound).');
    const amt = (v, lo, hi, d) => Math.max(lo, Math.min(hi, Math.round(+v || d)));
    if (a.type === 'rrUp' || a.type === 'rrDown') { const k = Math.min(1000, amt(a.amount, 1, 1000, 1) * n); rrSend({ ...base, kind: 'floors', amount: a.type === 'rrUp' ? k : -k }); }
    else if (a.type === 'rrPush') rrSend({ ...base, kind: 'push', times: Math.min(10, amt(a.amount, 1, 10, 1) * n) });
    else if (a.type === 'rrSlap') rrSend({ ...base, kind: 'slap', times: Math.min(10, amt(a.amount, 1, 10, 1) * n), power: amt(a.power, 1, 10, 5) });
    else if (a.type === 'rrJail') rrSend({ ...base, kind: 'jail', seconds: Math.min(600, amt(a.seconds, 1, 600, 5) * n) });
    else if (a.type === 'rrBack') rrSend({ ...base, kind: 'back' });
    else if (a.type === 'rrCannon') rrSend({ ...base, kind: 'cannon', shots: Math.min(50, amt(a.amount, 1, 50, 1) * n) });
    else if (a.type === 'rrWheel') { const slices = rrSlices(a); for (let k = 0; k < Math.min(n, 5); k++) rrSend({ ...base, kind: 'wheel', slices }); }
    else if (a.type === 'rrWind') rrSend({ ...base, kind: 'wind', seconds: Math.min(120, amt(a.seconds, 1, 120, 6) * n) });
    else if (a.type === 'rrPigeons') rrSend({ ...base, kind: 'pigeons', seconds: Math.min(120, amt(a.seconds, 1, 120, 5) * n) });
    else if (a.type === 'rrReverse') rrSend({ ...base, kind: 'reverse', seconds: Math.min(120, amt(a.seconds, 1, 120, 8) * n) });
    // (rrReset / rrSave: the reset countdown does those)
}
// back to floor 1 (a reset nobody saved, the wheel, or the button)
function rrFloor1(why, by = null, avatar = null) {
    try { const st = readJson(RR_FILE, {}); writeJson(RR_FILE, { ...st, floor: 1, cp: false, at: Date.now() }); } catch { }
    rrSend({ kind: 'floor1', why: why || null, by, avatar });
    log(`Rooftop Runner: back to floor 1${why ? ` (${why})` : ''}.`);
}
// the wheel landed on the reset countdown, or straight back to floor 1
function rrWheelLanded(b) {
    const game = Object.values(games).find(g => g.connector === 'rooftop'); if (!game) return { ok: false };
    const from = String(b.from || 'Someone').slice(0, 60), secs = Math.max(5, Math.min(600, Math.round(+b.amount || 60)));
    if (b.kind === 'reset') {
        const ev = dropperResetGift(game, { actions: [{ type: 'rrReset', seconds: secs }] }, from, b.avatar || null);
        const rr = rulesOf(game).find(r => r.actions.some(x => x.type === 'rrReset')), f = rr && pickSound(rr.sound);
        if (ev === 'started' && f) broadcast('play', { file: f, volume: rr.volume * settings.masterVolume, id: 'reset', loopFor: dropperReset.total });
        log(`Rooftop Runner wheel (${from}): back to floor 1 in ${secs}s${ev && ev !== 'started' ? ` (${ev})` : ''}`);
        return { ok: true, event: ev };
    }
    if (b.kind === 'instant') { rrFloor1(`${from}'s wheel`, from, b.avatar || null); return { ok: true }; }
    return { ok: false };
}
// the gifts shown down the left of the game: the ones that push, slap, spin, jail or fire the cannon
function rrLegend() {
    const game = Object.values(games).find(g => g.id === settings.activeGame && g.connector === 'rooftop') || Object.values(games).find(g => g.connector === 'rooftop');
    if (!game) return [];
    const LABEL = { rrPush: 'PUSH', rrSlap: 'SLAP', rrWheel: 'SPIN WHEEL', rrJail: 'JAIL', rrBack: 'BACK', rrSave: 'SAVE', rrWind: 'WIND', rrPigeons: 'PIGEONS', rrReverse: 'REVERSE' };
    const out = [];
    for (const r of giftRules(game)) {
        const a = r.actions.find(x => LABEL[x.type]); if (!a || r.gift === 'Follow' || r.gift === '*') continue;
        out.push({ label: LABEL[a.type], image: findGift(r.gift)?.image || r.image || null, gift: r.gift });
    }
    return out.slice(0, 6);
}
const rrOptions = () => ({ bob: settings.rrBob !== false, clock: settings.rrClock !== false, legend: settings.rrLegend !== false, fov: Number.isFinite(settings.rrFov) ? settings.rrFov : 105, floors: Number.isFinite(settings.rrFloors) ? settings.rrFloors : 50 });
let rrSeen = 0;
setInterval(() => { if (status.rr?.open && Date.now() - rrSeen > 9000) setStatus({ rr: { ...status.rr, open: false } }); }, 3000);
function openRrWindow() {
    const url = `http://localhost:${settings.port}/rooftop`;
    if (NO_OPEN) return;
    if (!EDGE) { spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); return; }
    spawn(EDGE, [`--app=${url}`, `--user-data-dir=${path.join(ROOT, 'data', 'window')}`, '--autoplay-policy=no-user-gesture-required', '--window-size=1280,760', '--no-first-run', '--no-default-browser-check'],
        { stdio: 'ignore', detached: true }).on('error', e => log(`Rooftop Runner's window couldn't open: ${e.message}`)).unref();
}
// A What's in the Present? gift action, sent to the game's window (kept 15 minutes, like Last Torch's)
let wpSeq = Date.now();
const wpLog = [];
function wpSend(ev) {
    const e = { ...ev, seq: ++wpSeq, at: Date.now() };
    wpLog.push(e);
    while (wpLog.length > 3000 || (wpLog.length && Date.now() - wpLog[0].at > 15 * 60e3)) wpLog.shift();
    broadcast('wp', e);
}
function wpAction(a, ctx) {
    const n = ctx.perCount ? Math.max(1, Math.min(100, ctx.count || 1)) : 1;
    const base = { from: ctx.from, avatar: ctx.avatar || null, gift: ctx.gift, image: ctx.image, count: ctx.count || 1 };
    if (!status.wp?.open) log("What's in the Present? is not open: the gift waits (up to 15 minutes) and happens when you open it (Play What's in the Present? in Unbound).");
    const amt = (v, lo, hi, d) => Math.max(lo, Math.min(hi, Math.round(+v || d)));
    if (a.type === 'wpWrap' || a.type === 'wpTear') { const k = Math.min(1e6, amt(a.amount, 1, 1e6, 1) * n); wpSend({ ...base, kind: 'layers', amount: a.type === 'wpWrap' ? k : -k }); }
    else if (a.type === 'wpSlap') wpSend({ ...base, kind: 'slap', times: Math.min(20, amt(a.amount, 1, 20, 1) * n) });
    else if (a.type === 'wpWheel') { const slices = wpSlices(a); for (let k = 0; k < Math.min(n, 5); k++) wpSend({ ...base, kind: 'wheel', slices }); }
    else if (a.type === 'wpTool') wpSend({ ...base, kind: 'tool', tool: WP_TOOLS.includes(a.tool) ? a.tool : 'gold', seconds: amt(a.seconds, 0, 3600, 0) });
    else if (a.type === 'wpFull') wpFull(`${ctx.from}'s reset`, ctx.from, ctx.avatar || null);
    // (wpReset / wpSave: the reset countdown does those)
}
// every layer back on (a reset nobody saved, or the button)
function wpFull(why, by = null, avatar = null) {
    try { const st = readJson(WP_FILE, {}); writeJson(WP_FILE, { ...st, left: st.total || wpOptions().layers, at: Date.now() }); } catch { }
    wpSend({ kind: 'full', why: why || null, by, avatar });
    log(`What's in the Present?: every layer is back${why ? ` (${why})` : ''}.`);
}
// the gifts shown down the left of the game
function wpLegend() {
    const game = Object.values(games).find(g => g.id === settings.activeGame && g.connector === 'present') || Object.values(games).find(g => g.connector === 'present');
    if (!game) return [];
    const out = [];
    for (const r of giftRules(game)) {
        if (r.gift === 'Follow' || r.gift === '*') continue;
        const a = r.actions.find(x => /^wp(Wrap|Tear|Slap|Wheel|Save|Tool)$/.test(x.type)); if (!a) continue;
        const k = Math.max(1, Math.round(+a.amount || 1));
        const label = a.type === 'wpWrap' ? `+${k}` : a.type === 'wpTear' ? `-${k}` : a.type === 'wpSlap' ? 'SLAP' : a.type === 'wpWheel' ? 'SPIN' : a.type === 'wpSave' ? 'SAVE' : 'TOOL';
        out.push({ label, image: findGift(r.gift)?.image || r.image || null, gift: r.gift, kind: a.type });
    }
    return out.slice(0, 7);
}
const wpOptions = () => ({ layers: Number.isFinite(settings.wpLayers) ? settings.wpLayers : 1000, inside: WP_INSIDE.includes(settings.wpInside) ? settings.wpInside : 'surprise', clock: settings.wpClock !== false, legend: settings.wpLegend !== false, shake: settings.wpShake !== false, face: settings.wpFace !== false, music: Number.isFinite(settings.wpMusic) ? settings.wpMusic : 60 });
let wpSeen = 0;
setInterval(() => { if (status.wp?.open && Date.now() - wpSeen > 9000) setStatus({ wp: { ...status.wp, open: false } }); }, 3000);
function openWpWindow() {
    const url = `http://localhost:${settings.port}/present`;
    if (NO_OPEN) return;
    if (!EDGE) { spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); return; }
    spawn(EDGE, [`--app=${url}`, `--user-data-dir=${path.join(ROOT, 'data', 'window')}`, '--autoplay-policy=no-user-gesture-required', '--window-size=1280,760', '--no-first-run', '--no-default-browser-check'],
        { stdio: 'ignore', detached: true }).on('error', e => log(`What's in the Present?'s window couldn't open: ${e.message}`)).unref();
}
// A What's in the Piñata? gift action, sent to the game's window (kept 15 minutes, like the present's)
let pnSeq = Date.now();
const pnLog = [];
function pnSend(ev) {
    const e = { ...ev, seq: ++pnSeq, at: Date.now() };
    pnLog.push(e);
    while (pnLog.length > 3000 || (pnLog.length && Date.now() - pnLog[0].at > 15 * 60e3)) pnLog.shift();
    broadcast('pn', e);
}
function pnAction(a, ctx) {
    const n = ctx.perCount ? Math.max(1, Math.min(100, ctx.count || 1)) : 1;
    const base = { from: ctx.from, avatar: ctx.avatar || null, gift: ctx.gift, image: ctx.image, count: ctx.count || 1 };
    if (!status.pn?.open) log("What's in the Piñata? is not open: the gift waits (up to 15 minutes) and happens when you open it (Play What's in the Piñata? in Unbound).");
    const amt = (v, lo, hi, d) => Math.max(lo, Math.min(hi, Math.round(+v || d)));
    if (a.type === 'pnTape' || a.type === 'pnSmash') { const k = Math.min(1e6, amt(a.amount, 1, 1e6, 1) * n); pnSend({ ...base, kind: 'hits', amount: a.type === 'pnTape' ? k : -k }); }
    else if (a.type === 'pnSlap') pnSend({ ...base, kind: 'slap', times: Math.min(20, amt(a.amount, 1, 20, 1) * n) });
    else if (a.type === 'pnWheel') { const slices = pnSlices(a); for (let k = 0; k < Math.min(n, 5); k++) pnSend({ ...base, kind: 'wheel', slices }); }
    else if (a.type === 'pnTool') pnSend({ ...base, kind: 'tool', tool: PN_TOOLS.includes(a.tool) ? a.tool : 'gold', seconds: amt(a.seconds, 0, 3600, 0) });
    else if (a.type === 'pnFull') pnFull(`${ctx.from}'s reset`, ctx.from, ctx.avatar || null);
    // (pnReset / pnSave: the reset countdown does those)
}
// every layer back (a reset nobody saved, or the button): the tape gun wraps them all back on
function pnFull(why, by = null, avatar = null) {
    try { const st = readJson(PN_FILE, {}); writeJson(PN_FILE, { ...st, left: st.total || pnOptions().hits, at: Date.now() }); } catch { }
    pnSend({ kind: 'full', why: why || null, by, avatar });
    log(`What's in the Piñata?: every layer is back${why ? ` (${why})` : ''}.`);
}
// the gifts shown down the left of the game
function pnLegend() {
    const game = Object.values(games).find(g => g.id === settings.activeGame && g.connector === 'pinata') || Object.values(games).find(g => g.connector === 'pinata');
    if (!game) return [];
    const out = [];
    for (const r of giftRules(game)) {
        if (r.gift === 'Follow' || r.gift === '*') continue;
        const a = r.actions.find(x => /^pn(Tape|Smash|Slap|Wheel|Save|Tool)$/.test(x.type)); if (!a) continue;
        const k = Math.max(1, Math.round(+a.amount || 1));
        const label = a.type === 'pnTape' ? `+${k}` : a.type === 'pnSmash' ? `-${k}` : a.type === 'pnSlap' ? 'SLAP' : a.type === 'pnWheel' ? 'SPIN' : a.type === 'pnSave' ? 'SAVE' : 'TOOL';
        out.push({ label, image: findGift(r.gift)?.image || r.image || null, gift: r.gift, kind: a.type });
    }
    return out.slice(0, 7);
}
const pnOptions = () => ({ hits: Number.isFinite(settings.pnHits) ? settings.pnHits : 1000, inside: PN_INSIDE.includes(settings.pnInside) ? settings.pnInside : 'surprise', clock: settings.pnClock !== false, legend: settings.pnLegend !== false, shake: settings.pnShake !== false, music: Number.isFinite(settings.pnMusic) ? settings.pnMusic : 60 });
let pnSeen = 0;
setInterval(() => { if (status.pn?.open && Date.now() - pnSeen > 9000) setStatus({ pn: { ...status.pn, open: false } }); }, 3000);
function openPnWindow() {
    const url = `http://localhost:${settings.port}/pinata`;
    if (NO_OPEN) return;
    if (!EDGE) { spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); return; }
    spawn(EDGE, [`--app=${url}`, `--user-data-dir=${path.join(ROOT, 'data', 'window')}`, '--autoplay-policy=no-user-gesture-required', '--window-size=1280,760', '--no-first-run', '--no-default-browser-check'],
        { stdio: 'ignore', detached: true }).on('error', e => log(`What's in the Piñata?'s window couldn't open: ${e.message}`)).unref();
}
// A Pump It Up gift action, sent to the game's window (kept 15 minutes, like the piñata's)
let puSeq = Date.now();
const puLog = [];
function puSend(ev) {
    const e = { ...ev, seq: ++puSeq, at: Date.now() };
    puLog.push(e);
    while (puLog.length > 3000 || (puLog.length && Date.now() - puLog[0].at > 15 * 60e3)) puLog.shift();
    broadcast('pu', e);
}
function puAction(a, ctx) {
    const n = ctx.perCount ? Math.max(1, Math.min(100, ctx.count || 1)) : 1;
    const base = { from: ctx.from, avatar: ctx.avatar || null, gift: ctx.gift, image: ctx.image, count: ctx.count || 1 };
    if (!status.pu?.open) log('Pump It Up is not open: the gift waits (up to 15 minutes) and happens when you open it (Play Pump It Up in Unbound).');
    const amt = (v, lo, hi, d) => Math.max(lo, Math.min(hi, Math.round(+v || d)));
    // (amount: how many pumps are added to what's left, so a gift that pumps is a minus)
    if (a.type === 'puPump' || a.type === 'puOut') { const k = Math.min(1e6, amt(a.amount, 1, 1e6, 1) * n); puSend({ ...base, kind: 'pumps', amount: a.type === 'puOut' ? k : -k }); }
    else if (a.type === 'puSlap') puSend({ ...base, kind: 'slap', times: Math.min(20, amt(a.amount, 1, 20, 1) * n) });
    else if (a.type === 'puWheel') { const slices = puSlices(a); for (let k = 0; k < Math.min(n, 5); k++) puSend({ ...base, kind: 'wheel', slices }); }
    else if (a.type === 'puTool') puSend({ ...base, kind: 'tool', tool: PU_TOOLS.includes(a.tool) ? a.tool : 'golden', seconds: amt(a.seconds, 0, 3600, 0) });
    else if (a.type === 'puFull') puFull(`${ctx.from}'s reset`, ctx.from, ctx.avatar || null);
    // (puReset / puSave: the reset countdown does those)
}
// all the air out (a reset nobody saved, or the button): the goose pulls the plug and the balloon flies off
function puFull(why, by = null, avatar = null) {
    try { const st = readJson(PU_FILE, {}); writeJson(PU_FILE, { ...st, left: st.total || puOptions().pumps, at: Date.now() }); } catch { }
    puSend({ kind: 'full', why: why || null, by, avatar });
    log(`Pump It Up: all the air came out${why ? ` (${why})` : ''}.`);
}
// the gifts shown down the left of the game
function puLegend() {
    const game = Object.values(games).find(g => g.id === settings.activeGame && g.connector === 'pumpitup') || Object.values(games).find(g => g.connector === 'pumpitup');
    if (!game) return [];
    const out = [];
    for (const r of giftRules(game)) {
        if (r.gift === 'Follow' || r.gift === '*') continue;
        const a = r.actions.find(x => /^pu(Pump|Out|Slap|Wheel|Save|Tool)$/.test(x.type)); if (!a) continue;
        const k = Math.max(1, Math.round(+a.amount || 1));
        const label = a.type === 'puPump' ? `+${k} PUMP${k === 1 ? '' : 'S'}` : a.type === 'puOut' ? `LET ${k} OUT` : a.type === 'puSlap' ? 'SLAP' : a.type === 'puWheel' ? 'SPIN' : a.type === 'puSave' ? 'SAVE' : 'TOOL';
        out.push({ label, image: findGift(r.gift)?.image || r.image || null, gift: r.gift, kind: a.type });
    }
    return out.slice(0, 7);
}
const puOptions = () => ({ pumps: Number.isFinite(settings.puPumps) ? settings.puPumps : 1000, clock: settings.puClock !== false, legend: settings.puLegend !== false, shake: settings.puShake !== false, music: Number.isFinite(settings.puMusic) ? settings.puMusic : 60 });
let puSeen = 0;
setInterval(() => { if (status.pu?.open && Date.now() - puSeen > 9000) setStatus({ pu: { ...status.pu, open: false } }); }, 3000);
function openPuWindow() {
    const url = `http://localhost:${settings.port}/pumpitup`;
    if (NO_OPEN) return;
    if (!EDGE) { spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); return; }
    spawn(EDGE, [`--app=${url}`, `--user-data-dir=${path.join(ROOT, 'data', 'window')}`, '--autoplay-policy=no-user-gesture-required', '--window-size=1280,760', '--no-first-run', '--no-default-browser-check'],
        { stdio: 'ignore', detached: true }).on('error', e => log(`Pump It Up's window couldn't open: ${e.message}`)).unref();
}
// A Shave It gift action, sent to the game's window (kept 15 minutes, like the piñata's)
let shSeq = Date.now();
const shLog = [];
function shSend(ev) {
    const e = { ...ev, seq: ++shSeq, at: Date.now() };
    shLog.push(e);
    while (shLog.length > 3000 || (shLog.length && Date.now() - shLog[0].at > 15 * 60e3)) shLog.shift();
    broadcast('sh', e);
}
function shAction(a, ctx) {
    const n = ctx.perCount ? Math.max(1, Math.min(100, ctx.count || 1)) : 1;
    const base = { from: ctx.from, avatar: ctx.avatar || null, gift: ctx.gift, image: ctx.image, count: ctx.count || 1 };
    if (!status.sh?.open) log('Shave It is not open: the gift waits (up to 15 minutes) and happens when you open it (Play Shave It in Unbound).');
    const amt = (v, lo, hi, d) => Math.max(lo, Math.min(hi, Math.round(+v || d)));
    // (amount: how much wool is added to what's left, in big numbers, so a gift that shaves is a minus)
    if (a.type === 'shWool' || a.type === 'shShave') { const k = Math.min(SH_MAX, amt(a.amount, SH_UNIT, SH_MAX, SH_UNIT) * n); shSend({ ...base, kind: 'count', amount: a.type === 'shWool' ? k : -k }); }
    else if (a.type === 'shKick') shSend({ ...base, kind: 'kick', times: Math.min(20, amt(a.amount, 1, 20, 1) * n) });
    else if (a.type === 'shWheel') { const slices = shSlices(a); for (let k = 0; k < Math.min(n, 5); k++) shSend({ ...base, kind: 'wheel', slices }); }
    else if (a.type === 'shTool') shSend({ ...base, kind: 'tool', tool: SH_TOOLS.includes(a.tool) ? a.tool : 'gold', seconds: amt(a.seconds, 0, 3600, 0) });
    else if (a.type === 'shFull') shFull(`${ctx.from}'s reset`, ctx.from, ctx.avatar || null);
    // (shReset / shSave: the reset countdown does those)
}
// all the wool back (a reset nobody saved, or the button): the hair tonic pours out
function shFull(why, by = null, avatar = null) {
    try { const st = readJson(SH_FILE, {}); writeJson(SH_FILE, { ...st, left: st.total || Math.round(shOptions().count / SH_UNIT), map: '', at: Date.now() }); } catch { }
    shSend({ kind: 'full', why: why || null, by, avatar });
    log(`Shave It: all the wool grew back${why ? ` (${why})` : ''}.`);
}
// the gifts shown down the left of the game
function shLegend() {
    const game = Object.values(games).find(g => g.id === settings.activeGame && g.connector === 'shaveit') || Object.values(games).find(g => g.connector === 'shaveit');
    if (!game) return [];
    const out = [];
    for (const r of giftRules(game)) {
        if (r.gift === 'Follow' || r.gift === '*') continue;
        const a = r.actions.find(x => /^sh(Wool|Shave|Kick|Wheel|Save|Tool)$/.test(x.type)); if (!a) continue;
        const k = Math.max(SH_UNIT, Math.round(+a.amount || SH_UNIT)).toLocaleString('en-US');
        const label = a.type === 'shShave' ? `-${k}` : a.type === 'shWool' ? `+${k}` : a.type === 'shKick' ? 'KICK' : a.type === 'shWheel' ? 'SPIN' : a.type === 'shSave' ? 'SAVE' : 'TOOL';
        out.push({ label, image: findGift(r.gift)?.image || r.image || null, gift: r.gift, kind: a.type });
    }
    return out.slice(0, 7);
}
const shOptions = () => ({ count: Number.isFinite(settings.shCount) ? settings.shCount : 1e6, clock: settings.shClock !== false, legend: settings.shLegend !== false, shake: settings.shShake !== false, auto: settings.shAuto !== false, music: Number.isFinite(settings.shMusic) ? settings.shMusic : 60 });
let shSeen = 0;
setInterval(() => { if (status.sh?.open && Date.now() - shSeen > 9000) setStatus({ sh: { ...status.sh, open: false } }); }, 3000);
function openShWindow() {
    const url = `http://localhost:${settings.port}/shaveit`;
    if (NO_OPEN) return;
    if (!EDGE) { spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); return; }
    spawn(EDGE, [`--app=${url}`, `--user-data-dir=${path.join(ROOT, 'data', 'window')}`, '--autoplay-policy=no-user-gesture-required', '--window-size=1280,760', '--no-first-run', '--no-default-browser-check'],
        { stdio: 'ignore', detached: true }).on('error', e => log(`Shave It's window couldn't open: ${e.message}`)).unref();
}
// A Wash It gift action, sent to the game's window (kept 15 minutes, like the piñata's)
let wiSeq = Date.now();
const wiLog = [];
function wiSend(ev) {
    const e = { ...ev, seq: ++wiSeq, at: Date.now() };
    wiLog.push(e);
    while (wiLog.length > 3000 || (wiLog.length && Date.now() - wiLog[0].at > 15 * 60e3)) wiLog.shift();
    broadcast('wi', e);
}
function wiAction(a, ctx) {
    const n = ctx.perCount ? Math.max(1, Math.min(100, ctx.count || 1)) : 1;
    const base = { from: ctx.from, avatar: ctx.avatar || null, gift: ctx.gift, image: ctx.image, count: ctx.count || 1 };
    if (!status.wi?.open) log('Wash It is not open: the gift waits (up to 15 minutes) and happens when you open it (Play Wash It in Unbound).');
    const amt = (v, lo, hi, d) => Math.max(lo, Math.min(hi, Math.round(+v || d)));
    if (a.type === 'wiMud' || a.type === 'wiWash') { const k = Math.min(1e6, amt(a.amount, 1, 1e6, 1) * n); wiSend({ ...base, kind: 'mud', amount: a.type === 'wiMud' ? k : -k }); }
    else if (a.type === 'wiSlap') wiSend({ ...base, kind: 'slap', times: Math.min(20, amt(a.amount, 1, 20, 1) * n) });
    else if (a.type === 'wiWheel') { const slices = wiSlices(a); for (let k = 0; k < Math.min(n, 5); k++) wiSend({ ...base, kind: 'wheel', slices }); }
    else if (a.type === 'wiTool') wiSend({ ...base, kind: 'tool', tool: WI_TOOLS.includes(a.tool) ? a.tool : 'gold' });
    else if (a.type === 'wiFull') wiFull(`${ctx.from}'s mud truck`, ctx.from, ctx.avatar || null);
    // (wiReset / wiSave: the reset countdown does those)
}
// muddy all over again (a mud truck nobody stopped, or the button): only the map you're on
function wiFull(why, by = null, avatar = null) {
    if (!status.wi?.open) try { const st = readJson(WI_FILE, {}); if (st.running && !st.done) writeJson(WI_FILE, { ...st, left: st.total, exact: st.total, mask: '', at: Date.now() }); } catch { }
    wiSend({ kind: 'full', why: why || null, by, avatar });
    log(`Wash It: muddy all over again${why ? ` (${why})` : ''}.`);
}
// the gifts shown down the left of the game
function wiLegend() {
    const game = Object.values(games).find(g => g.id === settings.activeGame && g.connector === 'washit') || Object.values(games).find(g => g.connector === 'washit');
    if (!game) return [];
    const out = [];
    for (const r of giftRules(game)) {
        if (r.gift === 'Follow' || r.gift === '*') continue;
        const a = r.actions.find(x => /^wi(Mud|Wash|Slap|Wheel|Save|Tool)$/.test(x.type)); if (!a) continue;
        const k = Math.max(1, Math.round(+a.amount || 1));
        const label = a.type === 'wiMud' ? `+${k}` : a.type === 'wiWash' ? `-${k}` : a.type === 'wiSlap' ? 'SLAP' : a.type === 'wiWheel' ? 'SPIN' : a.type === 'wiSave' ? 'SAVE' : 'TOOL';
        out.push({ label, image: findGift(r.gift)?.image || r.image || null, gift: r.gift, kind: a.type });
    }
    return out.slice(0, 7);
}
const wiOptions = () => ({ mode: settings.wiMode === 'map' ? 'map' : 'levels', map: WI_MAPS.includes(settings.wiMap) ? settings.wiMap : 'lion', mud: Number.isFinite(settings.wiMud) ? settings.wiMud : 1000, clock: settings.wiClock !== false, legend: settings.wiLegend !== false, shake: settings.wiShake !== false, music: Number.isFinite(settings.wiMusic) ? settings.wiMusic : 60 });
let wiSeen = 0;
setInterval(() => { if (status.wi?.open && Date.now() - wiSeen > 9000) setStatus({ wi: { ...status.wi, open: false } }); }, 3000);
function openWiWindow() {
    const url = `http://localhost:${settings.port}/washit`;
    if (NO_OPEN) return;
    if (!EDGE) { spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); return; }
    spawn(EDGE, [`--app=${url}`, `--user-data-dir=${path.join(ROOT, 'data', 'window')}`, '--autoplay-policy=no-user-gesture-required', '--window-size=1280,760', '--no-first-run', '--no-default-browser-check'],
        { stdio: 'ignore', detached: true }).on('error', e => log(`Wash It's window couldn't open: ${e.message}`)).unref();
}
// A Pore Cleaner gift action, sent to the game's window (kept 15 minutes, like the piñata's)
let poSeq = Date.now();
const poLog = [];
function poSend(ev) {
    const e = { ...ev, seq: ++poSeq, at: Date.now() };
    poLog.push(e);
    while (poLog.length > 3000 || (poLog.length && Date.now() - poLog[0].at > 15 * 60e3)) poLog.shift();
    broadcast('po', e);
}
function poAction(a, ctx) {
    const n = ctx.perCount ? Math.max(1, Math.min(100, ctx.count || 1)) : 1;
    const base = { from: ctx.from, avatar: ctx.avatar || null, gift: ctx.gift, image: ctx.image, count: ctx.count || 1 };
    if (!status.po?.open) log('Pore Cleaner is not open: the gift waits (up to 15 minutes) and happens when you open it (Play Pore Cleaner in Unbound).');
    const amt = (v, lo, hi, d) => Math.max(lo, Math.min(hi, Math.round(+v || d)));
    if (a.type === 'poAdd' || a.type === 'poRemove') { const k = Math.min(1e6, amt(a.amount, 1, 1e6, 1) * n); poSend({ ...base, kind: 'count', amount: a.type === 'poAdd' ? k : -k }); }
    else if (a.type === 'poSneeze') poSend({ ...base, kind: 'sneeze', times: Math.min(20, amt(a.amount, 1, 20, 1) * n) });
    else if (a.type === 'poWheel') { const slices = poSlices(a); for (let k = 0; k < Math.min(n, 5); k++) poSend({ ...base, kind: 'wheel', slices }); }
    else if (a.type === 'poTool') poSend({ ...base, kind: 'tool', tool: PO_TOOLS.includes(poTool(a.tool)) ? poTool(a.tool) : 'gold', seconds: amt(a.seconds, 0, 3600, 0) });
    else if (a.type === 'poFull') poFull(`${ctx.from}'s reset`, ctx.from, ctx.avatar || null);
    // (poReset / poSave: the reset countdown does those)
}
// every blackhead back (a reset nobody saved, or the button): the greasy pizza goes over the face
function poFull(why, by = null, avatar = null) {
    if (!status.po?.open) try { const st = readJson(PO_FILE, {}); if (st.running && !st.done) writeJson(PO_FILE, { ...st, left: Math.max(st.left || 0, st.total || 0), kinds: null, at: Date.now() }); } catch { }
    poSend({ kind: 'full', why: why || null, by, avatar });
    log(`Pore Cleaner: every blackhead is back${why ? ` (${why})` : ''}.`);
}
// the gifts shown down the left of the game
function poLegend() {
    const game = Object.values(games).find(g => g.id === settings.activeGame && g.connector === 'pores') || Object.values(games).find(g => g.connector === 'pores');
    if (!game) return [];
    const out = [];
    for (const r of giftRules(game)) {
        if (r.gift === 'Follow' || r.gift === '*') continue;
        const a = r.actions.find(x => /^po(Add|Remove|Sneeze|Wheel|Save|Tool)$/.test(x.type)); if (!a) continue;
        const k = Math.max(1, Math.round(+a.amount || 1));
        const label = a.type === 'poAdd' ? `+${k}` : a.type === 'poRemove' ? `-${k}` : a.type === 'poSneeze' ? 'SNEEZE' : a.type === 'poWheel' ? 'SPIN' : a.type === 'poSave' ? 'SAVE' : 'TOOL';
        out.push({ label, image: findGift(r.gift)?.image || r.image || null, gift: r.gift, kind: a.type });
    }
    return out.slice(0, 7);
}
const poOptions = () => ({ mode: settings.poMode === 'pick' ? 'pick' : 'levels', count: Number.isFinite(settings.poCount) ? settings.poCount : 5000, face: PO_FACES.includes(settings.poFace) ? settings.poFace : 'mia', clock: settings.poClock !== false, legend: settings.poLegend !== false, shake: settings.poShake !== false, auto: settings.poAuto !== false, dish: settings.poDish !== false, music: Number.isFinite(settings.poMusic) ? settings.poMusic : 60 });
let poSeen = 0;
setInterval(() => { if (status.po?.open && Date.now() - poSeen > 9000) setStatus({ po: { ...status.po, open: false } }); }, 3000);
function openPoWindow() {
    const url = `http://localhost:${settings.port}/pores`;
    if (NO_OPEN) return;
    if (!EDGE) { spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); return; }
    spawn(EDGE, [`--app=${url}`, `--user-data-dir=${path.join(ROOT, 'data', 'window')}`, '--autoplay-policy=no-user-gesture-required', '--window-size=1280,760', '--no-first-run', '--no-default-browser-check'],
        { stdio: 'ignore', detached: true }).on('error', e => log(`Pore Cleaner's window couldn't open: ${e.message}`)).unref();
}
// A Last Torch gift action, sent to the game's window (kept 15 minutes, like Rooftop Runner's)
let ltSeq = Date.now();
const ltLog = [];
function ltSend(ev) {
    const e = { ...ev, seq: ++ltSeq, at: Date.now() };
    ltLog.push(e);
    while (ltLog.length > 3000 || (ltLog.length && Date.now() - ltLog[0].at > 15 * 60e3)) ltLog.shift();
    broadcast('lt', e);
}
function ltAction(a, ctx) {
    const n = ctx.perCount ? Math.max(1, Math.min(100, ctx.count || 1)) : 1;
    const base = { from: ctx.from, avatar: ctx.avatar || null, gift: ctx.gift, image: ctx.image, count: ctx.count || 1 };
    if (!status.lt?.open) log('Last Torch is not open: the gift waits (up to 15 minutes) and happens when you open it (Play Last Torch in Unbound).');
    const amt = (v, lo, hi, d) => Math.max(lo, Math.min(hi, Math.round(+v || d)));
    if (a.type === 'ltUp' || a.type === 'ltDown') { const k = Math.min(1000, amt(a.amount, 1, 1000, 1) * n); ltSend({ ...base, kind: 'levels', amount: a.type === 'ltUp' ? k : -k }); }
    else if (a.type === 'ltSlap') ltSend({ ...base, kind: 'slap', times: Math.min(10, amt(a.amount, 1, 10, 1) * n), power: amt(a.power, 1, 10, 5) });
    else if (a.type === 'ltWheel') { const slices = ltSlices(a); for (let k = 0; k < Math.min(n, 5); k++) ltSend({ ...base, kind: 'wheel', slices }); }
    else if (a.type === 'ltLevel1') ltLevel1(`${ctx.from}'s reset`, ctx.from, ctx.avatar || null);
    // (ltReset / ltSave: the reset countdown does those)
}
// back to level 1 (a reset nobody saved, the wheel, or the button)
function ltLevel1(why, by = null, avatar = null) {
    try { const st = readJson(LT_FILE, {}); writeJson(LT_FILE, { ...st, floor: 1, at: Date.now() }); } catch { }
    ltSend({ kind: 'level1', why: why || null, by, avatar });
    log(`Last Torch: back to level 1${why ? ` (${why})` : ''}.`);
}
function ltWheelLanded(b) {
    const game = Object.values(games).find(g => g.connector === 'torch'); if (!game) return { ok: false };
    const from = String(b.from || 'Someone').slice(0, 60), secs = Math.max(5, Math.min(600, Math.round(+b.amount || 60)));
    if (b.kind === 'reset') {
        const ev = dropperResetGift(game, { actions: [{ type: 'ltReset', seconds: secs }] }, from, b.avatar || null);
        const rr = rulesOf(game).find(r => r.actions.some(x => x.type === 'ltReset')), f = rr && pickSound(rr.sound);
        if (ev === 'started' && f) broadcast('play', { file: f, volume: rr.volume * settings.masterVolume, id: 'reset', loopFor: dropperReset.total });
        log(`Last Torch wheel (${from}): back to level 1 in ${secs}s${ev && ev !== 'started' ? ` (${ev})` : ''}`);
        return { ok: true, event: ev };
    }
    if (b.kind === 'instant') { ltLevel1(`${from}'s wheel`, from, b.avatar || null); return { ok: true }; }
    return { ok: false };
}
// the gifts shown down the left of the game
function ltLegend() {
    const game = Object.values(games).find(g => g.id === settings.activeGame && g.connector === 'torch') || Object.values(games).find(g => g.connector === 'torch');
    if (!game) return [];
    const LABEL = { ltSlap: 'GUST', ltWheel: 'SPIN WHEEL', ltSave: 'BONFIRE', ltUp: 'UP', ltDown: 'DOWN' };
    const out = [];
    for (const r of giftRules(game)) {
        const a = r.actions.find(x => LABEL[x.type]); if (!a || r.gift === 'Follow' || r.gift === '*') continue;
        out.push({ label: a.type === 'ltUp' || a.type === 'ltDown' ? `${LABEL[a.type]} ${Math.max(1, Math.round(+a.amount || 1))}` : LABEL[a.type], image: findGift(r.gift)?.image || r.image || null, gift: r.gift });
    }
    return out.slice(0, 6);
}
const ltOptions = () => ({ bob: settings.ltBob !== false, clock: settings.ltClock !== false, legend: settings.ltLegend !== false, fov: Number.isFinite(settings.ltFov) ? settings.ltFov : 100, floors: Number.isFinite(settings.ltLevels) ? settings.ltLevels : 30 });
let ltSeen = 0;
setInterval(() => { if (status.lt?.open && Date.now() - ltSeen > 9000) setStatus({ lt: { ...status.lt, open: false } }); }, 3000);
function openLtWindow() {
    const url = `http://localhost:${settings.port}/torch`;
    if (NO_OPEN) return;
    if (!EDGE) { spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); return; }
    spawn(EDGE, [`--app=${url}`, `--user-data-dir=${path.join(ROOT, 'data', 'window')}`, '--autoplay-policy=no-user-gesture-required', '--window-size=1280,760', '--no-first-run', '--no-default-browser-check'],
        { stdio: 'ignore', detached: true }).on('error', e => log(`Last Torch's window couldn't open: ${e.message}`)).unref();
}
// A Sky Glider gift action, sent to the game's window (kept 15 minutes, like Rooftop Runner's)
let glSeq = Date.now();
const glLog = [];
function glSend(ev) {
    const e = { ...ev, seq: ++glSeq, at: Date.now() };
    glLog.push(e);
    while (glLog.length > 3000 || (glLog.length && Date.now() - glLog[0].at > 15 * 60e3)) glLog.shift();
    broadcast('gl', e);
}
function glAction(a, ctx) {
    const n = ctx.perCount ? Math.max(1, Math.min(100, ctx.count || 1)) : 1;
    const base = { from: ctx.from, avatar: ctx.avatar || null, gift: ctx.gift, image: ctx.image, count: ctx.count || 1 };
    if (!status.gl?.open) log('Sky Glider is not open: the gift waits (up to 15 minutes) and happens when you open it (Play Sky Glider in Unbound).');
    const amt = (v, lo, hi, d) => Math.max(lo, Math.min(hi, Math.round(+v || d)));
    if (a.type === 'glUp' || a.type === 'glDown') { const k = Math.min(40, amt(a.amount, 1, 40, 1) * n); glSend({ ...base, kind: 'levels', amount: a.type === 'glUp' ? k : -k }); }
    else if (a.type === 'glSlap') glSend({ ...base, kind: 'slap' });
    else if (a.type === 'glAuto') glSend({ ...base, kind: 'autopilot', seconds: Math.min(300, amt(a.seconds, 1, 300, 10) * n) });
    else if (a.type === 'glWheel') { const slices = glSlices(a); for (let k = 0; k < Math.min(n, 5); k++) glSend({ ...base, kind: 'wheel', slices }); }
    else if (a.type === 'glLevel1') glLevel1(`${ctx.from}'s reset`, ctx.from, ctx.avatar || null);
    // (glReset / glSave: the reset countdown does those)
}
function glLevel1(why, by = null, avatar = null) {
    try { const st = readJson(GL_FILE, {}); writeJson(GL_FILE, { ...st, level: 1, at: Date.now() }); } catch { }
    glSend({ kind: 'level1', why: why || null, by, avatar });
    log(`Sky Glider: back to level 1${why ? ` (${why})` : ''}.`);
}
function glWheelLanded(b) {
    const game = Object.values(games).find(g => g.connector === 'glider'); if (!game) return { ok: false };
    const from = String(b.from || 'Someone').slice(0, 60), secs = Math.max(5, Math.min(600, Math.round(+b.amount || 60)));
    if (b.kind === 'reset') {
        const ev = dropperResetGift(game, { actions: [{ type: 'glReset', seconds: secs }] }, from, b.avatar || null);
        const rr = rulesOf(game).find(r => r.actions.some(x => x.type === 'glReset')), f = rr && pickSound(rr.sound);
        if (ev === 'started' && f) broadcast('play', { file: f, volume: rr.volume * settings.masterVolume, id: 'reset', loopFor: dropperReset.total });
        log(`Sky Glider wheel (${from}): back to level 1 in ${secs}s${ev && ev !== 'started' ? ` (${ev})` : ''}`);
        return { ok: true, event: ev };
    }
    if (b.kind === 'instant') { glLevel1(`${from}'s wheel`, from, b.avatar || null); return { ok: true }; }
    return { ok: false };
}
// the gifts the game shows, one at a time, top left (SLAP RESTART, AUTOPILOT...), and the reset gift (bottom right)
function glLegend() {
    const game = Object.values(games).find(g => g.id === settings.activeGame && g.connector === 'glider') || Object.values(games).find(g => g.connector === 'glider');
    if (!game) return { list: [], reset: null };
    const LABEL = { glSlap: 'SLAP RESTART', glUp: 'UP 1 LEVEL', glDown: 'DOWN LEVEL', glAuto: 'AUTOPILOT', glWheel: 'WHEEL SPIN', glReset: 'RESET', glSave: 'SAVE', glLevel1: 'RESET NO SAVE' };
    const list = []; let reset = null;
    for (const r of giftRules(game)) {
        const a = r.actions.find(x => LABEL[x.type]); if (!a || r.gift === 'Follow' || r.gift === '*') continue;
        const image = findGift(r.gift)?.image || r.image || null;
        let label = LABEL[a.type];
        if ((a.type === 'glUp' || a.type === 'glDown') && (+a.amount || 1) > 1) label = `${a.type === 'glUp' ? 'UP' : 'DOWN'} ${+a.amount} LEVELS`;
        list.push({ label, image, gift: r.gift });
        if (a.type === 'glReset' && !reset) reset = { image, gift: r.gift };
    }
    return { list: list.slice(0, 12), reset };
}
const GL_LEVELS = 20;
// The level list: one song a level, slowest first. Only the names live here: you add your own song files,
// and each goes to its level by its name (any of "match", as whole words, in the file's name).
const GL_SONG_LIST = [
    { title: 'One More Time', artist: 'Daft Punk', bpm: 123, match: ['one more time'] },
    { title: 'Titanium', artist: 'David Guetta & Sia', bpm: 126, match: ['titanium'] },
    { title: 'Levels', artist: 'Avicii', bpm: 126, match: ['levels'] },
    { title: 'We Found Love', artist: 'Rihanna & Calvin Harris', bpm: 128, match: ['we found love'] },
    { title: 'I Gotta Feeling', artist: 'Black Eyed Peas', bpm: 128, match: ['gotta feeling', 'gotta feelin'] },
    { title: 'Blue (Da Ba Dee)', artist: 'Eiffel 65', bpm: 128, match: ['da ba dee', 'dabadee', 'eiffel 65', 'eiffel65'] },
    { title: 'Animals', artist: 'Martin Garrix', bpm: 128, match: ['animals'] },
    { title: 'Give Me Everything', artist: 'Pitbull', bpm: 129, match: ['give me everything'] },
    { title: "Don't You Worry Child", artist: 'Swedish House Mafia', bpm: 129, match: ['worry child'] },
    { title: 'Party Rock Anthem', artist: 'LMFAO', bpm: 130, match: ['party rock'] },
    { title: "Boy's a liar Pt. 2", artist: 'PinkPantheress & Ice Spice', bpm: 133, match: ['boys a liar', 'boy s a liar'] },
    { title: 'Sandstorm', artist: 'Darude', bpm: 136, match: ['sandstorm', 'sand storm'] },
    { title: 'Better Off Alone', artist: 'Alice Deejay', bpm: 137, match: ['better off alone'] },
    { title: "L'Amour Toujours", artist: "Gigi D'Agostino", bpm: 139, match: ['lamour toujours', 'l amour toujours', 'amour toujours'] },
    { title: 'Zombie Nation', artist: 'Kernkraft 400', bpm: 140, match: ['zombie nation', 'kernkraft'] },
    { title: 'Everytime We Touch', artist: 'Cascada', bpm: 142, match: ['everytime we touch', 'every time we touch'] },
    { title: 'Mr. Brightside', artist: 'The Killers', bpm: 148, match: ['brightside', 'bright side'] },
    { title: 'Shake It Off', artist: 'Taylor Swift', bpm: 160, match: ['shake it off'] },
    { title: 'good 4 u', artist: 'Olivia Rodrigo', bpm: 167, match: ['good 4 u', 'good4u'] },
    { title: 'Blinding Lights', artist: 'The Weeknd', bpm: 171, match: ['blinding lights'] },
];
// which level a song file is for (by its file name or the name you gave it), or -1
const glNorm = v => ' ' + String(v || '').toLowerCase().replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
function glLevelOf(file, name) {
    const hay = glNorm(path.basename(String(file || ''), path.extname(String(file || '')))) + glNorm(name);
    let best = -1, bestLen = 0;
    GL_SONG_LIST.forEach((s, i) => { for (const m of s.match) { const k = glNorm(m); if (hay.includes(k) && k.length > bestLen) { best = i; bestLen = k.length; } } });
    return best;
}
const glSongs = () => Array.from({ length: GL_LEVELS }, (_, i) => { const f = Array.isArray(settings.glSongs) ? settings.glSongs[i] : ''; return typeof f === 'string' && soundFilePath(f) ? f : ''; });
// where the drop is in each level's song (seconds; null: the game finds it), and where the game found it
const glDrops = () => Array.from({ length: GL_LEVELS }, (_, i) => { const v = Array.isArray(settings.glDrops) ? settings.glDrops[i] : null; return Number.isFinite(v) && v >= 0 ? v : null; });
const glFound = () => { const f = settings.glFound && typeof settings.glFound === 'object' ? settings.glFound : {}; return Object.fromEntries(glSongs().filter(x => x && Number.isFinite(f[x])).map(x => [x, f[x]])); };
const glOptions = () => ({ list: GL_SONG_LIST.map(({ title, artist, bpm }) => ({ title, artist, bpm })), hear: ['pings', 'song', 'both'].includes(settings.glHear) ? settings.glHear : 'pings', drops: glDrops(), found: glFound(), songs: glSongs(), len: Number.isFinite(settings.glLen) ? settings.glLen : 45, goal: typeof settings.glGoal === 'string' ? settings.glGoal : 'BEAT ALL 20 LEVELS', vol: settings.glVol || { all: .8, fly: 1, lvl: 1, gift: 1 }, sens: Number.isFinite(settings.glSens) ? settings.glSens : 1.4 });
let glSeen = 0;
setInterval(() => { if (status.gl?.open && Date.now() - glSeen > 9000) setStatus({ gl: { ...status.gl, open: false } }); }, 3000);
function openGlWindow() {
    const url = `http://localhost:${settings.port}/glider`;
    if (NO_OPEN) return;
    if (!EDGE) { spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); return; }
    spawn(EDGE, [`--app=${url}`, `--user-data-dir=${path.join(ROOT, 'data', 'window')}`, '--autoplay-policy=no-user-gesture-required', '--window-size=1280,760', '--no-first-run', '--no-default-browser-check'],
        { stdio: 'ignore', detached: true }).on('error', e => log(`Sky Glider's window couldn't open: ${e.message}`)).unref();
}
function kqLevel1(why) {
    try { const st = readJson(KQ_FILE, {}); writeJson(KQ_FILE, { ...st, level: 1, at: Date.now() }); } catch { }
    broadcast('kq', { kind: 'level1', why: why || null });
    log(`Keep Quiet: back to level 1${why ? ` (${why})` : ''}.`);
}
// The wheel landed on something the server does: the reset countdown (it's the same one the reset gift
// starts, with its looping sound), back to level 1 at once, or the mega sound (the wheel gift's sound
// plays on, looping, for those seconds; the game does the noise itself)
function kqWheelLanded(b) {
    const game = Object.values(games).find(g => g.connector === 'keepquiet'); if (!game) return { ok: false };
    const from = String(b.from || 'Someone').slice(0, 60), secs = Math.max(1, Math.min(600, Math.round(+b.amount || 0)));
    if (b.kind === 'reset') {
        const ev = dropperResetGift(game, { actions: [{ type: 'kqReset', seconds: secs }] }, from);
        const rr = rulesOf(game).find(r => r.actions.some(x => x.type === 'kqReset')), f = rr && pickSound(rr.sound);
        if (ev === 'started' && f) broadcast('play', { file: f, volume: rr.volume * settings.masterVolume, id: 'reset', loopFor: dropperReset.total });
        log(`Keep Quiet wheel (${from}): back to level 1 in ${secs}s${ev && ev !== 'started' ? ` (${ev})` : ''}`);
        return { ok: true, event: ev };
    }
    if (b.kind === 'instant') { kqLevel1(`${from}'s wheel: instant reset`); return { ok: true }; }
    if (b.kind === 'mega') {
        const now = Date.now(); kqMegaUntil = Math.max(now, kqMegaUntil) + secs * 1000;
        const rr = findRule(game, String(b.gift || '')), f = rr && pickSound(rr.sound);
        if (f) broadcast('play', { file: f, volume: rr.volume * settings.masterVolume, id: 'kqmega', loopFor: Math.min(900, (kqMegaUntil - now) / 1000) });
        return { ok: true };
    }
    return { ok: false };
}
const kqOptions = () => ({ mic: !!settings.kqMic, sens: Number.isFinite(settings.kqSens) ? settings.kqSens : 1, bob: settings.kqBob !== false });
let kqSeen = 0, kqMegaUntil = 0;
setInterval(() => { if (status.kq?.open && Date.now() - kqSeen > 9000) setStatus({ kq: { ...status.kq, open: false } }); }, 3000);
function openKqWindow() {
    const url = `http://localhost:${settings.port}/keepquiet`;
    if (NO_OPEN) return;
    if (!EDGE) { spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); return; }
    // (its own window; the mic, if you turn it on, works without asking every time)
    spawn(EDGE, [`--app=${url}`, `--user-data-dir=${path.join(ROOT, 'data', 'window')}`, '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--window-size=1280,760', '--no-first-run', '--no-default-browser-check'],
        { stdio: 'ignore', detached: true }).on('error', e => log(`Keep Quiet's window couldn't open: ${e.message}`)).unref();
}

// a new sheet: every bubble back, 0 popped (the button, or a reset nobody saved)
function bubbleNewSheet(why) {
    fs.rmSync(BUBBLE_FILE, { force: true });
    broadcast('bubble', { kind: 'newsheet', why: why || null });
    setStatus({ bubble: { ...(status.bubble || {}), popped: 0 } });
    log(`Bubble Wrap: every bubble is back${why ? ` (${why})` : ''}, 1,000,000 to go.`);
}
// Is the game's window open? It says hello every few seconds.
const bubbleOptions = () => ({ bob: settings.bubbleBob !== false, survive: Number.isFinite(settings.bubbleSurvive) ? settings.bubbleSurvive : 15 });
let bubbleSeen = 0;
setInterval(() => { if (status.bubble?.open && Date.now() - bubbleSeen > 9000) setStatus({ bubble: { ...status.bubble, open: false } }); }, 3000);
function openBubbleWindow() {
    const url = `http://localhost:${settings.port}/bubblewrap`;
    if (NO_OPEN) return;
    if (!EDGE) { spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); return; }
    spawn(EDGE, [`--app=${url}`, `--user-data-dir=${path.join(ROOT, 'data', 'window')}`, '--autoplay-policy=no-user-gesture-required', '--window-size=1280,760', '--no-first-run', '--no-default-browser-check'],
        { stdio: 'ignore', detached: true }).on('error', e => log(`Bubble Wrap's window couldn't open: ${e.message}`)).unref();
}

function findRule(game, giftName) {
    const n = giftKey(giftName), rules = giftRules(game);
    return rules.find(r => giftKey(r.gift) === n) || rules.find(r => r.gift === '*') || null;
}

// ---------- The Dropper's reset countdown, kept in step with the game for the stream overlay ----------
// (the same rules as in the game: a shield blocks a reset, a second reset while one runs does nothing,
// a save stops it or, with no countdown, gives a shield)
let dropperReset = null, dropperShields = 0, resetTicker = null;
function resetPublic() {
    if (!dropperReset) return { active: false };
    const left = Math.max(0, Math.ceil((dropperReset.endsAt - Date.now()) / 1000));
    return { active: true, secondsLeft: Math.min(dropperReset.total, left), warn: left > dropperReset.total, total: dropperReset.total, saveGift: dropperReset.save, by: dropperReset.by, avatar: dropperReset.avatar || null };
}
// the reset and the save: the Dropper's / Wipeout's, and Bubble Wrap's (there a reset brings the whole sheet back)
const RESET_TYPES = new Set(['resetTimer', 'bubbleReset', 'kqReset', 'oceanReset', 'rrReset', 'glReset', 'ltReset', 'wpReset', 'pnReset', 'puReset', 'wiReset', 'poReset', 'shReset']), SAVE_TYPES = new Set(['saveReset', 'bubbleSave', 'kqSave', 'oceanSave', 'rrSave', 'glSave', 'ltSave', 'wpSave', 'pnSave', 'puSave', 'wiSave', 'poSave', 'shSave']);
function saveGiftOf(game) {
    const r = giftRules(game).find(x => x.actions.some(a => SAVE_TYPES.has(a.type)));
    return r ? { name: r.gift, image: findGift(r.gift)?.image || r.image || null } : null;
}
function dropperResetGift(game, rule, from, avatar = null) {
    const reset = rule.actions.find(a => RESET_TYPES.has(a.type)), save = rule.actions.some(a => SAVE_TYPES.has(a.type));
    if (reset) {
        if (dropperShields > 0) { dropperShields--; broadcast('reset', { active: false, event: 'blocked', by: from, avatar }); return 'blocked'; }
        if (dropperReset) return 'running';
        const secs = Math.max(5, Math.min(600, Math.round(+reset.seconds || 60)));
        // (Drink the Ocean: "THE KRAKEN IS COMING!" for 5 seconds first, then the countdown starts)
        const warn = game.connector === 'ocean' ? 5 : 0;
        dropperReset = { endsAt: Date.now() + (secs + warn) * 1000, total: secs, save: saveGiftOf(game), by: from, avatar, bubble: game.connector === 'bubblewrap', kq: game.connector === 'keepquiet', ocean: game.connector === 'ocean', rr: game.connector === 'rooftop', gl: game.connector === 'glider', lt: game.connector === 'torch', wp: game.connector === 'present', pn: game.connector === 'pinata', pu: game.connector === 'pumpitup', wi: game.connector === 'washit', po: game.connector === 'pores', sh: game.connector === 'shaveit' };
        clearInterval(resetTicker);
        resetTicker = setInterval(() => {
            if (!dropperReset) return clearInterval(resetTicker);
            if (Date.now() >= dropperReset.endsAt) {
                const by = dropperReset.by, av = dropperReset.avatar, bubble = dropperReset.bubble, kq = dropperReset.kq, ocean = dropperReset.ocean, rr = dropperReset.rr, gl = dropperReset.gl, lt = dropperReset.lt, wp = dropperReset.wp, pn = dropperReset.pn, pu = dropperReset.pu, wi = dropperReset.wi, po = dropperReset.po, sh = dropperReset.sh; dropperReset = null; clearInterval(resetTicker);
                broadcast('stopSound', { id: 'reset' });
                broadcast('reset', { active: false, event: 'done', by, avatar: av });
                if (bubble) bubbleNewSheet(`${by}'s reset ran out`);
                if (kq) kqLevel1(`${by}'s reset ran out`);
                if (ocean) oceanLevel1(`${by}'s reset ran out`, by, av);
                if (rr) rrFloor1(`${by}'s reset ran out`, by, av);
                if (gl) glLevel1(`${by}'s reset ran out`, by, av);
                if (lt) ltLevel1(`${by}'s reset ran out`, by, av);
                if (wp) wpFull(`${by}'s reset ran out`, by, av);
                if (pn) pnFull(`${by}'s reset ran out`, by, av);
                if (pu) puFull(`${by}'s reset ran out`, by, av);
                if (wi) wiFull(`${by}'s mud truck`, by, av);
                if (sh) shFull(`${by}'s reset ran out`, by, av);
                if (po) poFull(`${by}'s reset ran out`, by, av);
                return;
            }
            broadcast('reset', resetPublic());
        }, 1000);
        broadcast('reset', resetPublic());
        return 'started';
    }
    if (save) {
        if (dropperReset) {
            dropperReset = null; clearInterval(resetTicker);
            broadcast('stopSound', { id: 'reset' });
            broadcast('reset', { active: false, event: 'saved', by: from, avatar });
            return 'saved';
        }
        dropperShields = Math.min(3, dropperShields + 1);
        broadcast('reset', { active: false, event: 'shield', by: from, avatar });
        return 'shield';
    }
    return null;
}

async function handleGift(giftName, count, from, image, coins, avatar = null, forced = null) {
    const game = activeGame();
    // (forced: a key that was pressed, or the Test button: that rule, whatever the gift's name)
    const rule = forced || (game ? findRule(game, giftName) : null);
    const known = findGift(giftName);
    const entry = {
        time: Date.now(), gift: giftName, count, from,
        image: image || known?.image || rule?.image || null,
        coins: coins ?? known?.coins ?? null,
        did: rule ? (rule.label || rule.gift || keyName(rule.key)) : null,
        ...(known?.event ? { event: known.event } : rule?.kind === 'key' ? { event: 'key', key: rule.key } : {}),
    };
    feed.unshift(entry);
    feed.length = Math.min(feed.length, 60);
    broadcast('gift', entry);
    log(`${from} ${entry.event === 'follow' ? 'followed you' : entry.event === 'key' ? `pressed ${giftName}` : `sent ${count > 1 ? count + ' x ' : ''}${giftName}`}${rule ? ` -> ${entry.did}` : ' (nothing set up for it)'}`);
    if (!rule) return;

    const dropper = isDropper(game), resetEvent = dropper || game.connector === 'bubblewrap' || game.connector === 'keepquiet' || game.connector === 'ocean' || game.connector === 'rooftop' || game.connector === 'glider' || game.connector === 'torch' || game.connector === 'present' || game.connector === 'pinata' || game.connector === 'pumpitup' || game.connector === 'washit' || game.connector === 'pores' || game.connector === 'shaveit' ? dropperResetGift(game, rule, from, avatar) : null;
    // a reset's sound plays on (looping) for the whole countdown, until it's saved or runs out
    const soundFile = pickSound(rule.sound);
    // the part that plays: the gift's own cut (not for random sounds: each is a different file), and the
    // longest any sound may play when it has no end of its own (0 = all of it)
    const cut = !/^(random|pick):/.test(rule.sound || ''), start = cut ? rule.soundStart : 0;
    const len = cut && rule.soundEnd ? rule.soundEnd - start : settings.soundMax || 0;
    // Keep Quiet's mega sound plays on (looping) for as long as its noise lasts; more megas add on
    const mega = game.connector === 'keepquiet' ? rule.actions.find(a => a.type === 'kqNoise' && +a.seconds > 0) : null;
    let megaFor = 0;
    if (mega) { const now = Date.now(); kqMegaUntil = Math.max(now, kqMegaUntil) + Math.min(600, +mega.seconds) * (rule.perCount ? Math.max(1, Math.min(100, count)) : 1) * 1000; megaFor = Math.min(900, (kqMegaUntil - now) / 1000); }
    if (soundFile) broadcast('play', { file: soundFile, volume: rule.volume * settings.masterVolume, ...(resetEvent === 'started' ? { id: 'reset', loopFor: dropperReset.total } : megaFor ? { id: 'kqmega', loopFor: megaFor } : { start, len }) });
    if (rule.alert && (from === 'TEST' || entry.coins == null || entry.coins * count >= settings.overlay.popMinCoins)) broadcast('alert', { ...entry, label: rule.label, ...(dropper ? { dropper: true, action: dropperAlertText(rule, count).what, actionColor: dropperAlertText(rule, count).color } : {}) });

    const ctx = { player: game.minecraft.player || await onlinePlayer(game) || '@p', from, gift: giftName, count, perCount: rule.perCount, image: entry.image, avatar };
    try {
        for (const a of rule.actions) await runAction(game, a, ctx);
    } catch (e) {
        log(`Action failed: ${e.message}`);
    }
}

// ---------- Keys: press one and its rule runs, like a gift (from you) ----------
let keyCapture = 0;
const keyLast = new Map();
async function pressedKey(rule, from = null) {
    await handleGift(keyName(rule.key) || 'a key', 1, from || settings.tiktokUsername || 'You', null, null, null, rule);
}
const hotkeys = makeHotkeys({
    log,
    onKey: spec => {
        if (Date.now() < keyCapture) return;
        const game = activeGame(), rule = game && rulesOf(game).find(r => r.kind === 'key' && r.key === spec);
        if (!rule) return;
        // (held down or bounced: once every quarter of a second at most)
        const now = Date.now();
        if (now - (keyLast.get(spec) || 0) < 250) return;
        keyLast.set(spec, now);
        pressedKey(rule).catch(e => log(`Key ${keyName(spec)} failed: ${e.message}`));
    },
});
// the keys set for the game that's playing (its type that's picked)
function watchKeys() {
    const g = activeGame();
    hotkeys.set(g ? rulesOf(g).filter(r => r.kind === 'key' && r.key).map(r => r.key) : []);
}

// ---------- TikTok ----------

let tiktok = null, tiktokTimer = null;
const streaks = new Map();
// a follow: once per person, ever. Unfollowing and following again doesn't set it off again, even
// who a viewer is: TikTok's message format has changed names over time (now id / displayId, before
// userId / uniqueId), so every name is read
const userIdOf = u => { const v = u && (u.id ?? u.userId); return v != null && String(v) !== '0' && String(v) !== '' ? String(v) : null; };
const handleOf = u => { const v = u && (u.displayId || u.uniqueId); return v ? String(v).replace(/^@/, '') : null; };
const nameOf = u => (u && (u.nickname || handleOf(u))) || 'someone';
// after Unbound reconnects or restarts: everyone who has followed is kept in data/followed.json
const followedPath = path.join(DATA, 'followed.json');
const followed = new Set(readJson(followedPath, []));
let followedSave = null;
function onFollow(data) {
    // (by their id, their @handle and their secUid: any one seen before and it doesn't count again;
    // a follow with nothing to tell who it was from is ignored rather than counted twice)
    const u = data.user, ids = [userIdOf(u), handleOf(u) && `@${handleOf(u).toLowerCase()}`, u?.secUid && `s:${u.secUid}`].filter(Boolean);
    if (!ids.length) return;
    if (ids.some(id => followed.has(id))) return;
    for (const id of ids) followed.add(id);
    clearTimeout(followedSave);
    followedSave = setTimeout(() => writeJson(followedPath, [...followed].slice(-300000)), 300);
    handleGift('Follow', 1, nameOf(u), FOLLOW.image, null, avatarOf(u));
}

// a viewer's profile picture (TikTok's CDN), for the games to show next to their name
function avatarOf(u) {
    const pick = x => x && (x.urlList?.[0] || x.url?.[0] || x.urlsList?.[0]);
    const v = u && (u.profilePictureUrl || pick(u.avatarThumb) || pick(u.avatarMedium) || pick(u.avatarLarge) || pick(u.profilePicture));
    return typeof v === 'string' && /^https:\/\//.test(v) ? v : null;
}
function onGift(data) {
    const name = String(data.gift?.name || `gift ${data.giftId}`).trim().replace(/\s+/g, ' ');
    const image = data.gift?.image?.urlList?.[0] || null;
    learnGift(data.gift?.name, data.gift?.diamondCount, image);
    const repeat = data.repeatCount || 1;
    let count = repeat;
    // Streak gifts send an event per tap with a growing count: only the new taps count.
    if (data.gift?.type === 1) {
        const key = `${userIdOf(data.user) || handleOf(data.user) || nameOf(data.user)}:${data.giftId}`;
        const last = streaks.get(key) || 0;
        count = repeat >= last ? repeat - last : repeat;
        if (data.repeatEnd) streaks.delete(key);
        else streaks.set(key, repeat);
    }
    if (count > 0) handleGift(name, count, nameOf(data.user), image, data.gift?.diamondCount, avatarOf(data.user));
}

async function connectTikTok(username) {
    await disconnectTikTok();
    username = String(username || '').replace(/^@/, '').trim();
    if (!username) return;
    settings.tiktokUsername = username;
    saveSettings();
    // enableExtendedGiftInfo stays off: it needs a paid Euler Stream plan and makes connect() fail without one.
    const conn = new TikTokLiveConnection(username, {
        enableExtendedGiftInfo: false,
        processInitialData: false,
        signApiKey: settings.eulerStreamApiKey || undefined,
    });
    tiktok = conn;
    conn.on(WebcastEvent.GIFT, onGift);
    conn.on(WebcastEvent.CHAT, onChat);
    conn.on(WebcastEvent.FOLLOW, onFollow);
    conn.on('disconnected', () => {
        if (tiktok !== conn) return;
        log('TikTok disconnected. Reconnecting in 10s...');
        setStatus({ tiktok: 'connecting' });
        tiktokTimer = setTimeout(attempt, 10000);
    });
    async function attempt() {
        if (tiktok !== conn) return;
        setStatus({ tiktok: 'connecting', tiktokError: null });
        try {
            await conn.connect();
            if (tiktok !== conn) return;
            log(`Connected to @${username}'s LIVE.`);
            setStatus({ tiktok: 'connected', tiktokError: null });
        } catch (e) {
            if (tiktok !== conn) return;
            const why = `${e.constructor?.name} ${e.message}`;
            const msg = /offline/i.test(why) ? `@${username} isn't live right now`
                : /room id/i.test(why) ? `Couldn't find a live for @${username}. Check the name, and make sure you're live`
                : /rate|limit|429/i.test(why) ? 'Too many connects today. Add a free Euler Stream key in Settings'
                : e.message;
            log(`TikTok: ${msg}. Trying again in 15s...`);
            setStatus({ tiktok: 'waiting', tiktokError: msg });
            tiktokTimer = setTimeout(attempt, 15000);
        }
    }
    attempt();
}

async function disconnectTikTok() {
    clearTimeout(tiktokTimer);
    const conn = tiktok;
    tiktok = null;
    streaks.clear();
    if (conn) { await conn.disconnect().catch(() => {}); log('Disconnected from TikTok.'); }
    setStatus({ tiktok: 'offline', tiktokError: null });
}

// ---------- Parkour Paradise 3: the map, the first time ----------
// Already in your worlds: nothing to do. A zip of it in Downloads: put in place. Otherwise Hielke's page
// opens in your browser, you press Download there, and it's picked up from Downloads by itself.
let mapWaitCancelled = false;
async function getParkourMap(g) {
    if (!isParkour(g) || parkourWorld()) return;
    const done = w => { pp3Seen = { at: 0, world: null }; connectMinecraft(); return w; };
    setStatus({ play: { state: 'getting ready', step: 'Looking for Parkour Paradise 3…' } });
    if (importFromDownloads(log)) return done();
    log(`${PP3.name} (by ${PP3.by}) isn't on this PC yet: its page opened in your browser. Press Download there, and Unbound puts it in place by itself.`);
    openMapPage();
    mapWaitCancelled = false;
    setStatus({ play: { state: 'getting ready', step: 'map', page: PP3.page } });
    const w = await waitForParkourMap({ log, minutes: 20, isCancelled: () => mapWaitCancelled });
    if (!w) throw new Error(mapWaitCancelled ? 'Stopped waiting for the map' : `${PP3.name} didn't arrive in your Downloads folder. Press Play to try again (or download it from ${PP3.page})`);
    setStatus({ play: { state: 'getting ready', step: `${PP3.name} is ready. Opening it…` } });
    done(w);
}

// ---------- Play: everything ready, then Minecraft opens ----------
let playJob = null;
async function playWhenReady(g) {
    connectMinecraft();
    // the first time takes longest (Minecraft's server is downloaded, a new world is made), so it
    // waits up to 30 minutes while it's still getting there (Java, the server and the game's files can be
    // a few hundred MB), and stops at once if something's wrong
    const deadline = Date.now() + 30 * 60 * 1000;
    const FAIL = ['world open in singleplayer', 'java missing', 'world failed', 'crashed', 'world not found', 'no world picked', 'map missing', 'eula not accepted'];
    const is = s => localState === s || status.minecraft === s;
    while (status.minecraft !== 'connected' && Date.now() < deadline) {
        if (FAIL.some(is)) break;
        await sleep(500);
    }
    if (status.minecraft !== 'connected') {
        const why = is('world open in singleplayer') ? 'That world is open in Minecraft singleplayer: close it (Save and Quit to Title), then press Play again'
            : is('java missing') ? "Java couldn't be downloaded (the Activity log in Look & settings says why). Check the PC is online and press Play again"
            : is('map missing') ? `${PP3.name} isn't in your Minecraft worlds. Press Play to get it`
            : is('world not found') || is('no world picked') ? "Your world wasn't found. Pick your world again under Connects to, then press Play"
            : is('eula not accepted') ? 'Tick the Minecraft EULA box first'
            : is('crashed') ? `Minecraft's server stopped${localServer.problem() ? `: ${localServer.problem()}` : ''}. Press Play to try again; if it keeps happening, send the Activity log (Settings)`
            : is('world failed') ? (/press Play/i.test(worldError) ? worldError : `${worldError || "Your world couldn't be opened"}. Press Play to try again`)
            : localState === 'downloading' ? "Still downloading what Minecraft needs (Java, the server, only the first time). Wait a minute and press Play again"
            : "Your world is still starting (the first time takes longest). Wait a minute and press Play again";
        throw new Error(why);
    }
    // a level game's levels are built the first time (a few minutes): Minecraft opens once they are,
    // so you never join an empty sky
    const course = courseOf(g);
    if (course && !course.built()) {
        const until = Date.now() + 20 * 60 * 1000;
        while (!course.built() && Date.now() < until) {
            if (!courseBuilding && status.dropper !== 'ready') buildCourseWorld(course);
            if (status.minecraft !== 'connected') throw new Error(`The world closed while ${course.name} was being built. Press Play to carry on (it picks up where it stopped)`);
            await sleep(1000);
        }
        if (!course.built()) throw new Error(`${course.name[0].toUpperCase() + course.name.slice(1)} is still being built. Wait a minute and press Play again`);
    }
    let quick = true, mod = null;
    const ver = worldVersion(worldOf(g));
    // the Unbound HUD mod comes too (Minecraft 26.2: the Dropper, Wipeout, or your own 26.2 world): your
    // stream overlay in the game, and the game's info, all movable (Esc > Unbound)
    {
        try { mod = await installHudMod(ver, log, DATA, settings.port); if (mod) log('The Unbound HUD mod is set up: in Minecraft, press Esc, then Unbound, to move and resize your gift popups, gift list, level and the rest.'); }
        catch (e) { log(`The Unbound HUD mod couldn't be set up (${e.message}). Playing without it.`); }
    }
    try { setupLauncher(ver, mod); }
    catch (e) { quick = false; log(`Couldn't add "Unbound" to the launcher (${e.message}). In Minecraft: Multiplayer, then Unbound.`); }
    openLauncher();
    log(quick ? 'Minecraft launcher opened: press Play on "Unbound" and you go straight into your world.' : 'Minecraft launcher opened: play Minecraft, then Multiplayer, then Unbound.');
    return { ok: true, quick };
}

// ---------- HTTP ----------

function send(res, code, body, type = 'application/json') {
    res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(type === 'application/json' ? JSON.stringify(body) : body);
}
function readBody(req, limit = 1e6) {
    return new Promise((resolve, reject) => {
        const chunks = []; let size = 0;
        req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('Too big')); req.destroy(); } else chunks.push(c); });
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}

const publicState = () => ({
    settings: { ...settings, eulerStreamApiKey: settings.eulerStreamApiKey ? '••••••' : '' },
    games: Object.values(games).map(g => ({ id: g.id, name: g.name, cover: coverVersion(g), connector: g.connector, gifts: giftRules(g).length, mode: g.modes.length > 1 ? currentMode(g).name : '' })),
    game: activeGame(),
    sounds: listSounds(),
    soundGroups: soundGroups(),
    status, feed, log: recentLog.slice(-80),
    reset: resetPublic(),
    version: localVersion(ROOT),
});

function setActive(id) {
    if (!games[id]) throw new Error('No such game');
    settings.activeGame = id;
    saveSettings();
    connectMinecraft();
    watchKeys();
    broadcast('state', publicState());
    const g = games[id];
    log(`Now playing: ${g.name}${g.modes.length > 1 ? ` (${currentMode(g).name})` : ''}`);
}

const routes = {
    'GET /api/state': () => publicState(),
    // Snow Day: where it connects for gifts, and its own window
    'GET /api/snowday': () => ({ wsPort: settings.wsPort }),
    'POST /api/snowday/open': async () => ({ ok: true, state: await openSnowDay() }),
    // Opens TikTok LIVE Studio if it's on this PC (its scene files aren't documented, so the overlay
    // is added there by hand: the app copies the address and shows the clicks).
    'POST /api/live-studio/open': () => {
        const exe = findLiveStudio();
        if (!exe) return { opened: false };
        spawn(exe.endsWith('.lnk') ? 'explorer.exe' : exe, exe.endsWith('.lnk') ? [exe] : [], { detached: true, stdio: 'ignore' }).unref();
        return { opened: true };
    },
    // Updates (updater.js): is there a newer version on GitHub, and install it
    'GET /api/update/check': async () => { const u = await checkForUpdate(ROOT); setStatus({ update: u }); return u; },
    'POST /api/update/apply': async () => {
        if (updating) throw new Error('Already updating');
        updating = true;
        setStatus({ update: { ...(status.update || {}), state: 'updating' } });
        try {
            const v = await applyUpdate(ROOT, log);
            log(`Updated to version ${v}. Restarting Unbound...`);
            setStatus({ update: { current: v, latest: v, available: false, state: 'restarting' } });
            setTimeout(restartAfterUpdate, 800);
            return { ok: true, version: v };
        } catch (e) {
            updating = false;
            setStatus({ update: { ...(status.update || {}), state: 'failed', error: e.message } });
            throw new Error(`The update didn't work: ${e.message}`);
        }
    },
    'GET /api/overlay-state': async () => ({ settings: overlaySettings(), menu: giftMenu(), reset: resetPublic(), chatdel: chatDelete.list(), chunkchat: isChatTeleport(activeGame()) ? await chatTeleport.state() : await chunkChat.state() }),
    // Chunk Chat: try a block as if it was typed in chat, or change the chunk now
    'POST /api/chunkchat/try': async b => {
        const r = await chunkChat.onChat(String(b.text || ''), 'You (test)');
        if (!r.ok) throw new Error(r.why);
        return r;
    },
    'POST /api/chunkchat/now': async () => { await chunkChat.skip(); return { ok: true }; },
    // plays Chunk Chat's reveal on the stream overlay (to see how it looks)
    'POST /api/chunkchat/test-reveal': () => { broadcast('chunkreveal', { id: 'diamond_block', label: 'DIAMOND BLOCK', by: 'a viewer', votes: null, count: 23104 }); return { ok: true }; },
    // Chat Teleport: try something as if it was typed in chat, or teleport now
    'POST /api/chatteleport/try': async b => {
        const r = await chatTeleport.onChat(String(b.text || ''), 'You (test)');
        if (!r.ok) throw new Error(r.why);
        return r;
    },
    'POST /api/chatteleport/now': async () => { await chatTeleport.skip(); return { ok: true }; },
    // Chat block delete: try a block name as if it was typed in chat, or stop every countdown
    'POST /api/chatdel/try': async b => {
        const r = await chatDelete.onChat(String(b.text || ''), 'You (test)', { test: true });
        if (!r.ok) throw new Error(r.why);
        return r;
    },
    'POST /api/chatdel/clear': async () => ({ cleared: await chatDelete.clear() }),
    'GET /api/catalog': () => [FOLLOW, ...[...learned, ...catalog.filter(c => !learned.some(l => giftKey(l.name) === giftKey(c.name)))].sort((a, b) => (a.coins ?? 0) - (b.coins ?? 0) || a.name.localeCompare(b.name))],
    'POST /api/connect': async b => { await connectTikTok(b.username); return { ok: true }; },
    'POST /api/disconnect': async () => { await disconnectTikTok(); return { ok: true }; },
    'POST /api/settings': b => {
        if (typeof b.eulerStreamApiKey === 'string' && b.eulerStreamApiKey !== '••••••') settings.eulerStreamApiKey = b.eulerStreamApiKey.trim();
        if (Number.isFinite(+b.masterVolume)) settings.masterVolume = Math.max(0, Math.min(1, +b.masterVolume));
        if (['app', 'overlay'].includes(b.soundsIn)) settings.soundsIn = b.soundsIn;
        if (b.soundMax !== undefined && Number.isFinite(+b.soundMax)) settings.soundMax = Math.max(0, Math.min(120, +b.soundMax));
        if (typeof b.autoConnect === 'boolean') settings.autoConnect = b.autoConnect;
        if (typeof b.mcEula === 'boolean' && b.mcEula !== settings.mcEula) { settings.mcEula = b.mcEula; setTimeout(connectMinecraft, 50); }
        if (THEME_IDS.includes(b.theme)) settings.theme = b.theme;
        if (b.look && typeof b.look === 'object') settings.look = normalizeLook({ ...settings.look, ...b.look });
        if (b.overlay && typeof b.overlay === 'object') {
            const o = settings.overlay;
            if (['top', 'middle', 'bottom'].includes(b.overlay.position)) o.position = b.overlay.position;
            if (Number.isFinite(+b.overlay.scale)) o.scale = Math.max(0.4, Math.min(3, +b.overlay.scale));
            if (typeof b.overlay.showSender === 'boolean') o.showSender = b.overlay.showSender;
            // the overlay's shape: auto (the shape it has in your streaming app), landscape 1920 x 1080 or portrait 1080 x 1920
            if (['auto', 'landscape', 'portrait'].includes(b.overlay.canvas)) o.canvas = b.overlay.canvas;
            // every box bigger or smaller at once (percent): for phones (TikTok) things need to be bigger
            if (b.overlay.zoom !== undefined && Number.isFinite(+b.overlay.zoom)) o.zoom = Math.round(Math.max(50, Math.min(300, +b.overlay.zoom)));
            // the gift list's settings (anything starting "menu"), checked
            const menuKeys = Object.keys(b.overlay).filter(k => k.startsWith('menu'));
            // the other boxes' places (timer, block delete list, reset countdown): x, y (0-100) and size
            if (b.overlay.place && typeof b.overlay.place === 'object') {
                const n = (v, lo, hi, d) => Number.isFinite(+v) && v !== null && v !== '' ? Math.max(lo, Math.min(hi, +v)) : d;
                o.place = { ...(o.place || {}) };
                // a change can be part of a box (e.g. only its width); a field sent as null goes back to normal
                for (const k of ['popups', 'menu', 'timer', 'chatdel', 'reset', 'reveal']) {
                    const p = b.overlay.place[k];
                    if (p === null) { delete o.place[k]; continue; }
                    if (!p || typeof p !== 'object') continue;
                    const q = { ...(o.place[k] || {}), ...p }, out = {};
                    if (k !== 'menu') {                                     // the gift list keeps its place in menuX / menuY / menuScale
                        if (q.x != null) out.x = n(q.x, 0, 100, 50);
                        if (q.y != null) out.y = n(q.y, 0, 100, 50);
                        if (q.s != null) out.s = n(q.s, 0.3, 3, 1);
                    }
                    if (q.w != null && +q.w >= 100) out.w = Math.round(n(q.w, 120, 1900, 400));   // its own width, in overlay pixels
                    if (q.h != null && +q.h >= 30) out.h = Math.round(n(q.h, 30, 1000, 100));     // its own height
                    if (q.hide === true && k !== 'menu') out.hide = true;  // not on your stream (the gift list uses "menu")
                    if (Object.keys(out).length) o.place[k] = out; else delete o.place[k];
                }
            }
            const popKeys = Object.keys(b.overlay).filter(k => k.startsWith('pop'));
            if (popKeys.length) Object.assign(o, normalizePop({ ...o, ...Object.fromEntries(popKeys.map(k => [k, b.overlay[k]])) }));
            if (menuKeys.length) { const m = normalizeMenu({ ...o, ...Object.fromEntries(menuKeys.map(k => [k, b.overlay[k]])) }); for (const k of Object.keys(m)) o[k] = m[k]; }
        }
        saveSettings();
        broadcast('settings', publicState().settings);
        return { ok: true };
    },
    // Bubble Wrap: its sheet (gzipped bits, from the game), and its window
    'GET /api/bubble/state': () => { let st; try { st = JSON.parse(fs.readFileSync(BUBBLE_FILE, 'utf8')); } catch { st = { data: null }; } return { ...st, fans: readJson(BUBBLE_FANS, { at: 0, list: [] }) }; },
    'POST /api/bubble/save': b => {
        if (typeof b.data !== 'string' || b.data.length > 900000 || !/^[A-Za-z0-9+/=]*$/.test(b.data)) throw new Error('Bad sheet');
        // the top poppers this stream: [name, bubbles] (the 50 best)
        if (Array.isArray(b.fans)) writeJson(BUBBLE_FANS, { at: Date.now(), list: b.fans.slice(0, 50).filter(f => Array.isArray(f) && typeof f[0] === 'string').map(f => [f[0].slice(0, 60), Math.max(0, Math.min(1e12, Math.round(+f[1] || 0)))]) });
        writeJson(BUBBLE_FILE, { data: b.data, x: +b.x || 0, y: +b.y || 0, popped: Math.max(0, Math.min(1e12, +b.popped || 0)), sheets: Math.max(0, Math.min(1e6, Math.floor(+b.sheets || 0))), extra: Math.max(0, Math.min(1e9, Math.floor(+b.extra || 0))), at: Date.now() });
        return { ok: true };
    },
    'POST /api/bubble/hello': b => {
        bubbleSeen = Date.now();
        const next = { open: true, popped: Math.max(0, Math.min(1e12, Math.round(+b.popped || 0))), left: Math.max(0, Math.min(1e9, Math.round(+b.left || 0))), sheet: Math.max(1, Math.round(+b.sheet || 1)), tool: BUBBLE_TOOLS.includes(b.tool) ? b.tool : 'hand', top: typeof b.top === 'string' ? b.top.slice(0, 60) : null };
        if (!status.bubble?.open || status.bubble.popped !== next.popped || status.bubble.left !== next.left || status.bubble.tool !== next.tool || status.bubble.top !== next.top) setStatus({ bubble: next });
        return { ok: true };
    },
    'POST /api/bubble/open': () => { openBubbleWindow(); return { ok: true }; },
    // Keep Quiet: your level (and best / deepest), its window, its options (the mic)
    'GET /api/kq/state': () => readJson(KQ_FILE, { level: 1, best: 1, deepest: 1 }),
    'POST /api/kq/save': b => {
        const lv = v => Math.max(-1e6, Math.min(100, Math.round(+v || 0)));
        writeJson(KQ_FILE, { level: lv(b.level ?? 1), best: lv(b.best ?? 1), deepest: lv(b.deepest ?? 1), at: Date.now() });
        return { ok: true };
    },
    'POST /api/kq/hello': b => {
        kqSeen = Date.now();
        const next = { open: true, level: Math.round(+b.level || 0), best: Math.round(+b.best || 1), deepest: Math.round(+b.deepest || 1) };
        if (!status.kq?.open || status.kq.level !== next.level || status.kq.best !== next.best) setStatus({ kq: next });
        return { ok: true };
    },
    'POST /api/kq/open': () => { openKqWindow(); return { ok: true }; },
    'GET /api/ocean/state': () => readJson(OCEAN_FILE, { level: 1 }),
    'POST /api/ocean/save': b => {
        const n = (v, lo, hi, d) => Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d;
        const ids = ['party', 'sipper', 'gulper', 'hose', 'guzzler'];
        const upg = {}; for (const k of ['sip', 'bladder', 'sprint', 'flush', 'stretch']) upg[k] = Math.round(n(b.upg?.[k], 0, 5, 0));
        const owned = Array.isArray(b.owned) ? [...new Set(b.owned.filter(x => ids.includes(x)))] : ['party'];
        if (!owned.includes('party')) owned.unshift('party');
        writeJson(OCEAN_FILE, { level: Math.round(n(b.level, 1, 5, 1)), litres: b.litres === null ? null : n(b.litres, 0, 1e10, 0), coins: Math.round(n(b.coins, 0, 1e12, 0)),
            owned, straw: owned.includes(b.straw) ? b.straw : 'party', upg, bladder: n(b.bladder, 0, 1e10, 0), drunk: n(b.drunk, 0, 1e15, 0), at: Date.now() });
        return { ok: true };
    },
    'POST /api/ocean/hello': b => {
        oceanSeen = Date.now();
        const next = { open: true, level: Math.max(1, Math.min(5, Math.round(+b.level || 1))), litres: Math.max(0, Math.round(+b.litres || 0)), coins: Math.max(0, Math.round(+b.coins || 0)) };
        if (!status.ocean?.open || status.ocean.level !== next.level || Math.abs((status.ocean.litres || 0) - next.litres) > 1000 || status.ocean.coins !== next.coins) setStatus({ ocean: next });
        return { ok: true };
    },
    'POST /api/ocean/missed': b => { const after = +b.after || 0; return { seq: oceanSeq, events: after > 0 ? oceanLog.filter(e => e.seq > after) : [] }; },
    'POST /api/ocean/open': () => { openOceanWindow(); return { ok: true }; },
    'POST /api/ocean/level1': () => { oceanLevel1(); return { ok: true }; },
    'GET /api/ocean/options': () => oceanOptions(),
    'POST /api/ocean/options': b => { if (typeof b.bob === 'boolean') settings.oceanBob = b.bob; if (b.hud && typeof b.hud === 'object') settings.oceanHud = cleanOceanHud(b.hud); if (b.vol && typeof b.vol === 'object') settings.oceanVol = cleanOceanVol(b.vol); if (Number.isFinite(+b.money) && b.money !== null) settings.oceanMoney = Math.max(25, Math.min(2000, Math.round(+b.money))); saveSettings(); const o = oceanOptions(); broadcast('ocean', { kind: 'options', ...o }); return o; },
    // Rooftop Runner: the run (floor, checkpoint, clock, deaths, who trolled and who saved), its window, its options
    'GET /api/rr/state': () => ({ ...readJson(RR_FILE, { floor: 1, target: 50 }), nextTarget: rrOptions().floors }),
    'POST /api/rr/save': b => {
        const n = (v, lo, hi, d) => Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d;
        const names = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 20).map(([k, v]) => [String(k).slice(0, 60), Math.round(n(v, 0, 1e9, 0))]));
        const avs = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 40).filter(([, v]) => typeof v === 'string' && /^https?:\/\//.test(v)).map(([k, v]) => [String(k).slice(0, 60), v.slice(0, 600)]));
        const target = Math.round(n(b.target, 1, 1000, 50));
        writeJson(RR_FILE, { floor: Math.round(n(b.floor, -99, target, 1)), target, cp: !!b.cp, time: n(b.time, 0, 1e7, 0), deaths: Math.round(n(b.deaths, 0, 1e7, 0)), floorsLost: Math.round(n(b.floorsLost, 0, 1e7, 0)),
            running: !!b.running, done: !!b.done, trolls: names(b.trolls), savers: names(b.savers), avatars: avs(b.avatars), at: Date.now() });
        return { ok: true };
    },
    'POST /api/rr/hello': b => {
        rrSeen = Date.now();
        const next = { open: true, floor: Number.isFinite(+b.floor) ? Math.max(-99, Math.round(+b.floor)) : 1, target: Math.max(1, Math.round(+b.target || 50)), deaths: Math.max(0, Math.round(+b.deaths || 0)) };
        if (!status.rr?.open || status.rr.floor !== next.floor || status.rr.target !== next.target || status.rr.deaths !== next.deaths) setStatus({ rr: next });
        return { ok: true };
    },
    'POST /api/rr/missed': b => { const after = +b.after || 0; return { seq: rrSeq, events: after > 0 ? rrLog.filter(e => e.seq > after) : [] }; },
    'POST /api/rr/open': () => { openRrWindow(); return { ok: true }; },
    'POST /api/rr/floor1': () => { rrFloor1(); return { ok: true }; },
    'POST /api/rr/wheel': b => rrWheelLanded(b || {}),
    'GET /api/rr/legend': () => rrLegend(),
    'GET /api/rr/options': () => rrOptions(),
    'POST /api/rr/options': b => {
        for (const [k, s2] of [['bob', 'rrBob'], ['clock', 'rrClock'], ['legend', 'rrLegend']]) if (typeof b[k] === 'boolean') settings[s2] = b[k];
        if (b.fov !== undefined && Number.isFinite(+b.fov)) settings.rrFov = Math.max(70, Math.min(130, Math.round(+b.fov)));
        if (b.floors !== undefined && Number.isFinite(+b.floors)) settings.rrFloors = Math.max(1, Math.min(1000, Math.round(+b.floors)));
        saveSettings();
        const o = rrOptions();
        broadcast('rr', { kind: 'options', ...o });
        return o;
    },
    // What's in the Present?: the run (layers left, clock, who trolled and who saved), its window, its options
    'GET /api/wp/state': () => ({ ...readJson(WP_FILE, { left: null }), nextLayers: wpOptions().layers }),
    'POST /api/wp/save': b => {
        const n = (v, lo, hi, d) => Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d;
        const names = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 20).map(([k, v]) => [String(k).slice(0, 60), Math.round(n(v, 0, 1e9, 0))]));
        const avs = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 40).filter(([, v]) => typeof v === 'string' && /^https?:\/\//.test(v)).map(([k, v]) => [String(k).slice(0, 60), v.slice(0, 600)]));
        const total = Math.round(n(b.total, 1, 1e6, 1000));
        writeJson(WP_FILE, { left: Math.round(n(b.left, 0, 1e7, total)), total, time: n(b.time, 0, 1e7, 0), torn: Math.round(n(b.torn, 0, 1e9, 0)), wrapped: Math.round(n(b.wrapped, 0, 1e9, 0)),
            tool: WP_TOOLS.includes(b.tool) ? b.tool : 'hands', running: !!b.running, done: !!b.done, trolls: names(b.trolls), savers: names(b.savers), avatars: avs(b.avatars), at: Date.now() });
        return { ok: true };
    },
    'POST /api/wp/hello': b => {
        wpSeen = Date.now();
        const next = { open: true, left: Math.max(0, Math.round(+b.left || 0)), total: Math.max(1, Math.round(+b.total || 1000)), tool: WP_TOOLS.includes(b.tool) ? b.tool : 'hands' };
        if (!status.wp?.open || status.wp.left !== next.left || status.wp.total !== next.total || status.wp.tool !== next.tool) setStatus({ wp: next });
        return { ok: true };
    },
    'POST /api/wp/missed': b => { const after = +b.after || 0; return { seq: wpSeq, events: after > 0 ? wpLog.filter(e => e.seq > after) : [] }; },
    'POST /api/wp/open': () => { openWpWindow(); return { ok: true }; },
    'POST /api/wp/full': () => { wpFull(); return { ok: true }; },
    'GET /api/wp/legend': () => wpLegend(),
    'GET /api/wp/options': () => wpOptions(),
    'POST /api/wp/options': b => {
        for (const [k, s2] of [['clock', 'wpClock'], ['legend', 'wpLegend'], ['shake', 'wpShake'], ['face', 'wpFace']]) if (typeof b[k] === 'boolean') settings[s2] = b[k];
        if (typeof b.inside === 'string') settings.wpInside = WP_INSIDE.includes(b.inside) ? b.inside : 'surprise';
        if (b.layers !== undefined && Number.isFinite(+b.layers)) settings.wpLayers = Math.max(1, Math.min(1e6, Math.round(+b.layers)));
        if (b.music !== undefined && Number.isFinite(+b.music)) settings.wpMusic = Math.max(0, Math.min(100, Math.round(+b.music)));
        saveSettings();
        const o = wpOptions();
        broadcast('wp', { kind: 'options', ...o });
        return o;
    },
    // Wash It: the run (mode, level, map, mud left and where it is, who threw and who washed), its window, its options
    'GET /api/wi/state': () => { const o = wiOptions(); return { ...readJson(WI_FILE, { left: null }), nextMode: o.mode, nextMap: o.map, nextMud: o.mud }; },
    'POST /api/wi/save': b => {
        const n = (v, lo, hi, d) => Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d;
        const names = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 20).map(([k, v]) => [String(k).slice(0, 60), Math.round(n(v, 0, 1e9, 0))]));
        const avs = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 40).filter(([, v]) => typeof v === 'string' && /^https?:\/\//.test(v)).map(([k, v]) => [String(k).slice(0, 60), v.slice(0, 600)]));
        const total = Math.round(n(b.total, 1, 1e6, 1000)), lv = v => Math.round(n(v, 1, WI_MAPS.length, 1));
        writeJson(WI_FILE, { mode: b.mode === 'map' ? 'map' : 'levels', level: lv(b.level), startLevel: lv(b.startLevel), map: WI_MAPS.includes(b.map) ? b.map : 'lion',
            left: Math.round(n(b.left, 0, 1e7, total)), exact: n(b.exact, -1, 1e7, total), total, time: n(b.time, 0, 1e7, 0), washed: Math.round(n(b.washed, 0, 1e9, 0)), thrown: Math.round(n(b.thrown, 0, 1e9, 0)), covered: Math.round(n(b.covered, 0, 1e9, 0)),
            owe: Math.round(n(b.owe, -1e7, 1e7, 0)), mask: typeof b.mask === 'string' && /^[A-Za-z]{0,20000}$/.test(b.mask) ? b.mask : '',
            tool: WI_TOOLS.includes(b.tool) ? b.tool : 'brush', running: !!b.running, done: !!b.done, trolls: names(b.trolls), savers: names(b.savers), avatars: avs(b.avatars), at: Date.now() });
        return { ok: true };
    },
    'POST /api/wi/hello': b => {
        wiSeen = Date.now();
        const next = { open: true, left: Math.max(0, Math.round(+b.left || 0)), total: Math.max(1, Math.round(+b.total || 1000)), tool: WI_TOOLS.includes(b.tool) ? b.tool : 'brush', mode: b.mode === 'map' ? 'map' : 'levels', level: Math.max(1, Math.min(WI_MAPS.length, Math.round(+b.level || 1))), map: WI_MAPS.includes(b.map) ? b.map : 'lion' };
        if (!status.wi || Object.keys(next).some(k => status.wi[k] !== next[k])) setStatus({ wi: next });
        return { ok: true };
    },
    'POST /api/wi/missed': b => { const after = +b.after || 0; return { seq: wiSeq, events: after > 0 ? wiLog.filter(e => e.seq > after) : [] }; },
    'POST /api/wi/open': () => { openWiWindow(); return { ok: true }; },
    'POST /api/wi/full': () => { wiFull(); return { ok: true }; },
    'GET /api/wi/legend': () => wiLegend(),
    'GET /api/wi/options': () => wiOptions(),
    'POST /api/wi/options': b => {
        for (const [k, s2] of [['clock', 'wiClock'], ['legend', 'wiLegend'], ['shake', 'wiShake']]) if (typeof b[k] === 'boolean') settings[s2] = b[k];
        if (b.mud !== undefined && Number.isFinite(+b.mud)) settings.wiMud = Math.max(1, Math.min(1e6, Math.round(+b.mud)));
        if (b.music !== undefined && Number.isFinite(+b.music)) settings.wiMusic = Math.max(0, Math.min(100, Math.round(+b.music)));
        if (b.mode === 'map' || b.mode === 'levels') settings.wiMode = b.mode;
        if (WI_MAPS.includes(b.map)) settings.wiMap = b.map;
        saveSettings();
        const o = wiOptions();
        broadcast('wi', { kind: 'options', ...o });
        return o;
    },
    // What's in the Piñata?: the run (layers left, what's inside, who trolled and who saved), its window, its options
    'GET /api/pn/state': () => ({ ...readJson(PN_FILE, { left: null }), nextHits: pnOptions().hits, nextInside: pnOptions().inside }),
    'POST /api/pn/save': b => {
        const n = (v, lo, hi, d) => Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d;
        const names = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 20).map(([k, v]) => [String(k).slice(0, 60), Math.round(n(v, 0, 1e9, 0))]));
        const avs = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 40).filter(([, v]) => typeof v === 'string' && /^https?:\/\//.test(v)).map(([k, v]) => [String(k).slice(0, 60), v.slice(0, 600)]));
        const total = Math.round(n(b.total, 1, 1e6, 1000));
        writeJson(PN_FILE, { left: Math.round(n(b.left, 0, 1e7, total)), total, time: n(b.time, 0, 1e7, 0), hits: Math.round(n(b.hits, 0, 1e9, 0)), taped: Math.round(n(b.taped, 0, 1e9, 0)),
            inside: PN_INSIDE.includes(b.inside) ? b.inside : 'puppies', tool: PN_TOOLS.includes(b.tool) ? b.tool : 'fists', running: !!b.running, done: !!b.done, trolls: names(b.trolls), savers: names(b.savers), avatars: avs(b.avatars), at: Date.now() });
        return { ok: true };
    },
    'POST /api/pn/hello': b => {
        pnSeen = Date.now();
        const next = { open: true, left: Math.max(0, Math.round(+b.left || 0)), total: Math.max(1, Math.round(+b.total || 1000)), tool: PN_TOOLS.includes(b.tool) ? b.tool : 'fists' };
        if (!status.pn?.open || status.pn.left !== next.left || status.pn.total !== next.total || status.pn.tool !== next.tool) setStatus({ pn: next });
        return { ok: true };
    },
    'POST /api/pn/missed': b => { const after = +b.after || 0; return { seq: pnSeq, events: after > 0 ? pnLog.filter(e => e.seq > after) : [] }; },
    'POST /api/pn/open': () => { openPnWindow(); return { ok: true }; },
    'POST /api/pn/full': () => { pnFull(); return { ok: true }; },
    'GET /api/pn/legend': () => pnLegend(),
    'GET /api/pn/options': () => pnOptions(),
    'POST /api/pn/options': b => {
        for (const [k, s2] of [['clock', 'pnClock'], ['legend', 'pnLegend'], ['shake', 'pnShake']]) if (typeof b[k] === 'boolean') settings[s2] = b[k];
        if (b.hits !== undefined && Number.isFinite(+b.hits)) settings.pnHits = Math.max(1, Math.min(1e6, Math.round(+b.hits)));
        if (b.music !== undefined && Number.isFinite(+b.music)) settings.pnMusic = Math.max(0, Math.min(100, Math.round(+b.music)));
        if (typeof b.inside === 'string') settings.pnInside = PN_INSIDE.includes(b.inside) ? b.inside : 'surprise';
        saveSettings();
        const o = pnOptions();
        broadcast('pn', { kind: 'options', ...o });
        return o;
    },

    // Pump It Up: the run (pumps left, tool, who trolled and who saved), its window, its options
    'GET /api/pu/state': () => ({ ...readJson(PU_FILE, { left: null }), nextPumps: puOptions().pumps }),
    'POST /api/pu/save': b => {
        const n = (v, lo, hi, d) => Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d;
        const names = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 20).map(([k, v]) => [String(k).slice(0, 60), Math.round(n(v, 0, 1e9, 0))]));
        const avs = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 40).filter(([, v]) => typeof v === 'string' && /^https?:\/\//.test(v)).map(([k, v]) => [String(k).slice(0, 60), v.slice(0, 600)]));
        const total = Math.round(n(b.total, 1, 1e7, 1000));
        writeJson(PU_FILE, { left: Math.round(n(b.left, 0, 1e7, total)), total, time: n(b.time, 0, 1e7, 0), strokes: Math.round(n(b.strokes, 0, 1e9, 0)), letout: Math.round(n(b.letout, 0, 1e9, 0)), colour: Math.round(n(b.colour, 0, 99, 0)),
            tool: PU_TOOLS.includes(b.tool) ? b.tool : 'mouth', running: !!b.running, done: !!b.done, trolls: names(b.trolls), savers: names(b.savers), avatars: avs(b.avatars), at: Date.now() });
        return { ok: true };
    },
    'POST /api/pu/hello': b => {
        puSeen = Date.now();
        const next = { open: true, left: Math.max(0, Math.round(+b.left || 0)), total: Math.max(1, Math.round(+b.total || 1000)), tool: PU_TOOLS.includes(b.tool) ? b.tool : 'mouth' };
        if (!status.pu?.open || status.pu.left !== next.left || status.pu.total !== next.total || status.pu.tool !== next.tool) setStatus({ pu: next });
        return { ok: true };
    },
    'POST /api/pu/missed': b => { const after = +b.after || 0; return { seq: puSeq, events: after > 0 ? puLog.filter(e => e.seq > after) : [] }; },
    'POST /api/pu/open': () => { openPuWindow(); return { ok: true }; },
    'POST /api/pu/full': () => { puFull(); return { ok: true }; },
    'GET /api/pu/legend': () => puLegend(),
    'GET /api/pu/options': () => puOptions(),
    'POST /api/pu/options': b => {
        for (const [k, s2] of [['clock', 'puClock'], ['legend', 'puLegend'], ['shake', 'puShake']]) if (typeof b[k] === 'boolean') settings[s2] = b[k];
        if (b.pumps !== undefined && Number.isFinite(+b.pumps)) settings.puPumps = Math.max(1, Math.min(1e6, Math.round(+b.pumps)));
        if (b.music !== undefined && Number.isFinite(+b.music)) settings.puMusic = Math.max(0, Math.min(100, Math.round(+b.music)));
        saveSettings();
        const o = puOptions();
        broadcast('pu', { kind: 'options', ...o });
        return o;
    },

    // Shave It: the run (clumps left and where they are on the sheep, tool, who trolled and who saved), its window, its options
    'GET /api/sh/state': () => ({ ...readJson(SH_FILE, { left: null }), nextCount: shOptions().count }),
    'POST /api/sh/save': b => {
        const n = (v, lo, hi, d) => Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d;
        const names = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 20).map(([k, v]) => [String(k).slice(0, 60), Math.round(n(v, 0, 1e12, 0))]));
        const avs = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 40).filter(([, v]) => typeof v === 'string' && /^https?:\/\//.test(v)).map(([k, v]) => [String(k).slice(0, 60), v.slice(0, 600)]));
        const total = Math.round(n(b.total, 1, 1e6, 1000));
        writeJson(SH_FILE, { left: Math.round(n(b.left, 0, 1e6, total)), total, map: typeof b.map === 'string' && /^[0-9a-z]{1,1000}$/.test(b.map) ? b.map : '', time: n(b.time, 0, 1e7, 0), shaved: Math.round(n(b.shaved, 0, 1e9, 0)), added: Math.round(n(b.added, 0, 1e9, 0)),
            tool: SH_TOOLS.includes(b.tool) ? b.tool : 'nail', running: !!b.running, done: !!b.done, trolls: names(b.trolls), savers: names(b.savers), avatars: avs(b.avatars), at: Date.now() });
        return { ok: true };
    },
    // (status counts in big numbers, like everything the streamer sees)
    'POST /api/sh/hello': b => {
        shSeen = Date.now();
        const next = { open: true, left: Math.max(0, Math.round(+b.left || 0)) * SH_UNIT, total: Math.max(1, Math.round(+b.total || 1000)) * SH_UNIT, tool: SH_TOOLS.includes(b.tool) ? b.tool : 'nail' };
        if (!status.sh?.open || status.sh.left !== next.left || status.sh.total !== next.total || status.sh.tool !== next.tool) setStatus({ sh: next });
        return { ok: true };
    },
    'POST /api/sh/missed': b => { const after = +b.after || 0; return { seq: shSeq, events: after > 0 ? shLog.filter(e => e.seq > after) : [] }; },
    'POST /api/sh/open': () => { openShWindow(); return { ok: true }; },
    'POST /api/sh/full': () => { shFull(); return { ok: true }; },
    'GET /api/sh/legend': () => shLegend(),
    'GET /api/sh/options': () => shOptions(),
    'POST /api/sh/options': b => {
        for (const [k, s2] of [['clock', 'shClock'], ['legend', 'shLegend'], ['shake', 'shShake'], ['auto', 'shAuto']]) if (typeof b[k] === 'boolean') settings[s2] = b[k];
        if (b.count !== undefined && Number.isFinite(+b.count)) settings.shCount = Math.max(SH_UNIT, Math.min(SH_MAX, Math.round(+b.count / SH_UNIT) * SH_UNIT));
        if (b.music !== undefined && Number.isFinite(+b.music)) settings.shMusic = Math.max(0, Math.min(100, Math.round(+b.music)));
        saveSettings();
        const o = shOptions();
        broadcast('sh', { kind: 'options', ...o });
        return o;
    },

    // Pore Cleaner: the run (which level, blackheads left and of what kinds, whose face, who trolled and who saved), its window, its options
    'GET /api/po/state': () => ({ ...readJson(PO_FILE, { left: null }), nextMode: poOptions().mode, nextCount: poOptions().count, nextFace: poOptions().face }),
    'POST /api/po/save': b => {
        const n = (v, lo, hi, d) => Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d;
        const names = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 20).map(([k, v]) => [String(k).slice(0, 60), Math.round(n(v, 0, 1e9, 0))]));
        const avs = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 40).filter(([, v]) => typeof v === 'string' && /^https?:\/\//.test(v)).map(([k, v]) => [String(k).slice(0, 60), v.slice(0, 600)]));
        const total = Math.round(n(b.total, 1, 1e6, 1000)), lv = v => Math.round(n(v, 1, PO_LEVELS, 1));
        writeJson(PO_FILE, { mode: b.mode === 'levels' ? 'levels' : 'pick', level: lv(b.level), startLevel: lv(b.startLevel), kinds: Array.isArray(b.kinds) && b.kinds.length === 5 ? b.kinds.map(v => Math.round(n(v, 0, 5000, 0))) : null,
            left: Math.round(n(b.left, 0, 1e7, total)), total, time: n(b.time, 0, 1e7, 0), pulled: Math.round(n(b.pulled, 0, 1e9, 0)), added: Math.round(n(b.added, 0, 1e9, 0)),
            face: PO_FACES.includes(b.face) ? b.face : 'mia', tool: PO_TOOLS.includes(b.tool) ? b.tool : 'tweezers', running: !!b.running, done: !!b.done, trolls: names(b.trolls), savers: names(b.savers), avatars: avs(b.avatars), at: Date.now() });
        return { ok: true };
    },
    'POST /api/po/hello': b => {
        poSeen = Date.now();
        const next = { open: true, left: Math.max(0, Math.round(+b.left || 0)), total: Math.max(1, Math.round(+b.total || 500)), tool: PO_TOOLS.includes(b.tool) ? b.tool : 'tweezers', mode: b.mode === 'levels' ? 'levels' : 'pick', level: Math.max(1, Math.min(PO_LEVELS, Math.round(+b.level || 1))), face: PO_FACES.includes(b.face) ? b.face : 'mia' };
        if (!status.po || Object.keys(next).some(k => status.po[k] !== next[k])) setStatus({ po: next });
        return { ok: true };
    },
    'POST /api/po/missed': b => { const after = +b.after || 0; return { seq: poSeq, events: after > 0 ? poLog.filter(e => e.seq > after) : [] }; },
    'POST /api/po/open': () => { openPoWindow(); return { ok: true }; },
    'POST /api/po/full': () => { poFull(); return { ok: true }; },
    'GET /api/po/legend': () => poLegend(),
    'GET /api/po/options': () => poOptions(),
    'POST /api/po/options': b => {
        for (const [k, s2] of [['clock', 'poClock'], ['legend', 'poLegend'], ['shake', 'poShake'], ['auto', 'poAuto'], ['dish', 'poDish']]) if (typeof b[k] === 'boolean') settings[s2] = b[k];
        if (b.count !== undefined && Number.isFinite(+b.count)) settings.poCount = Math.max(1, Math.min(1e6, Math.round(+b.count)));
        if (b.music !== undefined && Number.isFinite(+b.music)) settings.poMusic = Math.max(0, Math.min(100, Math.round(+b.music)));
        if (b.mode === 'levels' || b.mode === 'pick') settings.poMode = b.mode;
        if (typeof b.face === 'string' && PO_FACES.includes(b.face)) settings.poFace = b.face;
        saveSettings();
        const o = poOptions();
        broadcast('po', { kind: 'options', ...o });
        return o;
    },
    // Last Torch: the run (level, clock, deaths, who trolled and who saved), its window, its options
    'GET /api/lt/state': () => ({ ...readJson(LT_FILE, { floor: 1, target: 30 }), nextTarget: ltOptions().floors }),
    'POST /api/lt/save': b => {
        const n = (v, lo, hi, d) => Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d;
        const names = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 20).map(([k, v]) => [String(k).slice(0, 60), Math.round(n(v, 0, 1e9, 0))]));
        const avs = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 40).filter(([, v]) => typeof v === 'string' && /^https?:\/\//.test(v)).map(([k, v]) => [String(k).slice(0, 60), v.slice(0, 600)]));
        const target = Math.round(n(b.target, 1, 1000, 30));
        writeJson(LT_FILE, { floor: Math.round(n(b.floor, -99, target, 1)), target, time: n(b.time, 0, 1e7, 0), deaths: Math.round(n(b.deaths, 0, 1e7, 0)), floorsLost: Math.round(n(b.floorsLost, 0, 1e7, 0)),
            running: !!b.running, done: !!b.done, trolls: names(b.trolls), savers: names(b.savers), avatars: avs(b.avatars), at: Date.now() });
        return { ok: true };
    },
    'POST /api/lt/hello': b => {
        ltSeen = Date.now();
        const next = { open: true, floor: Number.isFinite(+b.floor) ? Math.max(-99, Math.round(+b.floor)) : 1, target: Math.max(1, Math.round(+b.target || 30)), deaths: Math.max(0, Math.round(+b.deaths || 0)) };
        if (!status.lt?.open || status.lt.floor !== next.floor || status.lt.target !== next.target || status.lt.deaths !== next.deaths) setStatus({ lt: next });
        return { ok: true };
    },
    'POST /api/lt/missed': b => { const after = +b.after || 0; return { seq: ltSeq, events: after > 0 ? ltLog.filter(e => e.seq > after) : [] }; },
    'POST /api/lt/open': () => { openLtWindow(); return { ok: true }; },
    'POST /api/lt/level1': () => { ltLevel1(); return { ok: true }; },
    'POST /api/lt/wheel': b => ltWheelLanded(b || {}),
    'GET /api/lt/legend': () => ltLegend(),
    'GET /api/lt/options': () => ltOptions(),
    'POST /api/lt/options': b => {
        for (const [k, s2] of [['bob', 'ltBob'], ['clock', 'ltClock'], ['legend', 'ltLegend']]) if (typeof b[k] === 'boolean') settings[s2] = b[k];
        if (b.fov !== undefined && Number.isFinite(+b.fov)) settings.ltFov = Math.max(70, Math.min(130, Math.round(+b.fov)));
        if (b.floors !== undefined && Number.isFinite(+b.floors)) settings.ltLevels = Math.max(1, Math.min(1000, Math.round(+b.floors)));
        saveSettings();
        const o = ltOptions();
        broadcast('lt', { kind: 'options', ...o });
        return o;
    },
    // Sky Glider: the run (level, clock, crashes, who trolled and who saved), its window, its options (the songs)
    'GET /api/gl/state': () => readJson(GL_FILE, { level: 1 }),
    'POST /api/gl/save': b => {
        const n = (v, lo, hi, d) => Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d;
        const names = o => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 20).map(([k, v]) => [String(k).slice(0, 60), Math.round(n(v, 0, 1e9, 0))]));
        writeJson(GL_FILE, { level: Math.round(n(b.level, -19, GL_LEVELS, 1)), time: n(b.time, 0, 1e7, 0), deaths: Math.round(n(b.deaths, 0, 1e7, 0)), saves: Math.round(n(b.saves, 0, 1e6, 0)), running: !!b.running, done: !!b.done, trolls: names(b.trolls), savers: names(b.savers), at: Date.now() });
        return { ok: true };
    },
    'POST /api/gl/hello': b => {
        glSeen = Date.now();
        const next = { open: true, level: Number.isFinite(+b.level) ? Math.round(+b.level) : 1, deaths: Math.max(0, Math.round(+b.deaths || 0)) };
        if (!status.gl?.open || status.gl.level !== next.level || status.gl.deaths !== next.deaths) setStatus({ gl: next });
        return { ok: true };
    },
    'POST /api/gl/missed': b => { const after = +b.after || 0; return { seq: glSeq, events: after > 0 ? glLog.filter(e => e.seq > after) : [] }; },
    'POST /api/gl/open': () => { openGlWindow(); return { ok: true }; },
    'POST /api/gl/level1': () => { glLevel1(); return { ok: true }; },
    'POST /api/gl/wheel': b => glWheelLanded(b || {}),
    'GET /api/gl/legend': () => glLegend(),
    'GET /api/gl/options': () => glOptions(),
    // the game found a song's drop: remember it, so the game's page can show it
    'POST /api/gl/found': b => {
        const f = String(b?.file || ''), at = +b?.at;
        if (!soundFilePath(f) || !Number.isFinite(at) || at < 0 || at > 3600) return { ok: false };
        const old = settings.glFound && typeof settings.glFound === 'object' ? settings.glFound : {};
        const keep = Object.entries(old).filter(([k]) => k !== f).slice(-199);
        settings.glFound = Object.fromEntries([...keep, [f, Math.round(at * 10) / 10]]);
        saveSettings();
        return { ok: true };
    },
    // put song files on their levels by name: the files just added (any that match no song go on the first
    // level without one), or with no list, every song you've added that matches a level
    'POST /api/gl/match': b => {
        const names = Object.fromEntries(listSounds().filter(x => x.custom).map(x => [x.file, x.name]));
        const only = Array.isArray(b.files) ? b.files.map(String).filter(f => names[f] !== undefined) : null;
        const songs = glSongs(), placed = [];
        for (const f of only || Object.keys(names)) { const i = glLevelOf(f, names[f]); if (i >= 0) { songs[i] = f; placed.push({ file: f, level: i + 1, matched: true }); } }
        if (only) for (const f of only) if (!placed.some(x => x.file === f)) { const i = songs.indexOf(''); if (i >= 0) { songs[i] = f; placed.push({ file: f, level: i + 1, matched: false }); } }
        settings.glSongs = songs; saveSettings();
        const o = glOptions(); broadcast('gl', { kind: 'options', ...o });
        return { ...o, placed };
    },
    'POST /api/gl/options': b => {
        if (Array.isArray(b.songs)) settings.glSongs = Array.from({ length: GL_LEVELS }, (_, i) => { const f = String(b.songs[i] || ''); return soundFilePath(f) ? f : ''; });
        if (b.len !== undefined && Number.isFinite(+b.len)) settings.glLen = Math.max(0, Math.min(600, Math.round(+b.len)));
        if (Array.isArray(b.drops)) settings.glDrops = Array.from({ length: GL_LEVELS }, (_, i) => { const v = b.drops[i]; return v !== null && v !== '' && Number.isFinite(+v) && +v >= 0 && +v <= 3600 ? Math.round(+v * 10) / 10 : null; });
        if (typeof b.goal === 'string') settings.glGoal = b.goal.slice(0, 60);
        if (['pings', 'song', 'both'].includes(b.hear)) settings.glHear = b.hear;
        if (b.vol && typeof b.vol === 'object') settings.glVol = Object.fromEntries(['all', 'fly', 'lvl', 'gift'].map(k => [k, Number.isFinite(+b.vol[k]) ? Math.max(0, Math.min(1, +b.vol[k])) : 1]));
        if (b.sens !== undefined && Number.isFinite(+b.sens)) settings.glSens = Math.max(.4, Math.min(2.5, +b.sens));
        saveSettings();
        const o = glOptions();
        broadcast('gl', { kind: 'options', ...o });
        return o;
    },
    'POST /api/kq/level1': () => { kqLevel1(); return { ok: true }; },
    'POST /api/kq/wheel': b => kqWheelLanded(b || {}),
    'GET /api/kq/options': () => kqOptions(),
    'POST /api/kq/options': b => {
        if (typeof b.mic === 'boolean') settings.kqMic = b.mic;
        if (typeof b.bob === 'boolean') settings.kqBob = b.bob;
        if (b.sens !== undefined && Number.isFinite(+b.sens)) settings.kqSens = Math.max(0, Math.min(2, Math.round(+b.sens)));
        saveSettings();
        const o = kqOptions();
        broadcast('kq', { kind: 'options', ...o });
        return o;
    },
    // the game's options: bob = the view bobs as you walk (and shakes in the steamroller)
    // survive: the seconds to survive with nobody adding bubble wrap once every bubble is popped (0 = none)
    'GET /api/bubble/options': () => bubbleOptions(),
    'POST /api/bubble/options': b => {
        if (typeof b.bob === 'boolean') settings.bubbleBob = b.bob;
        if (b.survive !== undefined && Number.isFinite(+b.survive)) settings.bubbleSurvive = Math.max(0, Math.min(300, Math.round(+b.survive)));
        saveSettings();
        const o = bubbleOptions();
        broadcast('bubble', { kind: 'options', ...o });
        return o;
    },
    // a new sheet: every bubble back, 0 popped
    'POST /api/bubble/new-sheet': () => { bubbleNewSheet(); return { ok: true }; },
    'POST /api/games/new': b => {
        if (b.connector === 'bubblewrap') { const bg = makeBubbleGame(String(b.name || 'Bubble Wrap').slice(0, 60)); games[bg.id] = bg; saveGame(bg); setActive(bg.id); return { ok: true, id: bg.id }; }
        if (b.connector === 'keepquiet') { const kg = makeKqGame(String(b.name || 'Keep Quiet').slice(0, 60)); games[kg.id] = kg; saveGame(kg); setActive(kg.id); return { ok: true, id: kg.id }; }
        if (b.connector === 'glider') { const gg = makeGlGame(String(b.name || 'Sky Glider').slice(0, 60)); games[gg.id] = gg; saveGame(gg); setActive(gg.id); return { ok: true, id: gg.id }; }
        if (b.connector === 'torch') { const tg = makeLtGame(String(b.name || 'Last Torch').slice(0, 60)); games[tg.id] = tg; saveGame(tg); setActive(tg.id); return { ok: true, id: tg.id }; }
        if (b.connector === 'pinata') { const ng = makePnGame(String(b.name || "What's in the Piñata?").slice(0, 60)); games[ng.id] = ng; saveGame(ng); setActive(ng.id); return { ok: true, id: ng.id }; }
        if (b.connector === 'pumpitup') { const ug = makePuGame(String(b.name || 'Pump It Up').slice(0, 60)); games[ug.id] = ug; saveGame(ug); setActive(ug.id); return { ok: true, id: ug.id }; }
        if (b.connector === 'washit') { const ig = makeWiGame(String(b.name || 'Wash It').slice(0, 60)); games[ig.id] = ig; saveGame(ig); setActive(ig.id); return { ok: true, id: ig.id }; }
        if (b.connector === 'shaveit') { const sg = makeShGame(String(b.name || 'Shave It').slice(0, 60)); games[sg.id] = sg; saveGame(sg); setActive(sg.id); return { ok: true, id: sg.id }; }
        if (b.connector === 'pores') { const cg = makePoGame(String(b.name || 'Pore Cleaner').slice(0, 60)); games[cg.id] = cg; saveGame(cg); setActive(cg.id); return { ok: true, id: cg.id }; }
        if (b.connector === 'present') { const pg = makeWpGame(String(b.name || "What's in the Present?").slice(0, 60)); games[pg.id] = pg; saveGame(pg); setActive(pg.id); return { ok: true, id: pg.id }; }
        if (b.connector === 'rooftop') { const rg = makeRrGame(String(b.name || 'Rooftop Runner').slice(0, 60)); games[rg.id] = rg; saveGame(rg); setActive(rg.id); return { ok: true, id: rg.id }; }
        if (b.connector === 'ocean') { const og = makeOceanGame(String(b.name || 'Drink the Ocean').slice(0, 60)); games[og.id] = og; saveGame(og); setActive(og.id); return { ok: true, id: og.id }; }
        const g = normalizeGame({ id: newId(), name: b.name || 'New game', connector: b.connector || 'none', cover: /minecraft/i.test(b.name || '') && b.connector === 'minecraft' ? MINECRAFT_COVER : '', rules: [] });
        if (g.connector === 'minecraft') g.minecraft.serverFolder = findServers().find(f => f.rcon)?.folder || '';
        games[g.id] = g;
        saveGame(g);
        setActive(g.id);
        return { ok: true, id: g.id };
    },
    'POST /api/games/save': b => {
        if (!games[b.id]) throw new Error('No such game');
        // covers are changed only by uploading: keep the ones this side has
        const old = games[b.id], keepCover = m => ({ ...m, cover: old.modes.find(x => x.id === m.id)?.cover || '' });
        const g = normalizeGame({ ...b, cover: old.cover, modes: Array.isArray(b.modes) ? b.modes.map(keepCover) : b.modes });
        games[g.id] = g;
        saveGame(g);
        if (g.id === settings.activeGame) { connectMinecraft(); watchKeys(); }
        broadcast('games', publicState().games);
        return { ok: true, game: g };
    },
    'POST /api/games/delete': b => {
        if (!games[b.id]) throw new Error('No such game');
        const cover = games[b.id].cover;
        delete games[b.id];
        fs.rmSync(gamePath(b.id), { force: true });
        removeCoverIfUnused(cover);
        if (settings.activeGame === b.id) {
            settings.activeGame = Object.keys(games)[0] || null;
            saveSettings();
            connectMinecraft();
            watchKeys();
        }
        broadcast('state', publicState());
        return { ok: true };
    },
    'POST /api/games/duplicate': b => {
        const src = games[b.id];
        if (!src) throw new Error('No such game');
        const g = normalizeGame({ ...structuredClone(src), id: newId(), name: `${src.name} (copy)`, modes: src.modes.map(m => ({ ...m, rules: m.rules.map(r => ({ ...r, id: newId() })) })) });
        games[g.id] = g;
        saveGame(g);
        setActive(g.id);
        return { ok: true, id: g.id };
    },
    'POST /api/games/active': b => { setActive(b.id); return { ok: true }; },
    // while the app is waiting for you to press the key to set, keys don't go off
    'POST /api/keys/capture': b => { keyCapture = b.on ? Date.now() + 30000 : 0; return { ok: true }; },
    'POST /api/test': async b => {
        const game = activeGame();
        const rule = game && rulesOf(game).find(r => r.id === b.ruleId);
        if (!rule) throw new Error('Save the gift first');
        if (rule.kind === 'key') { await pressedKey(rule, 'TEST'); return { ok: true }; }
        const known = findGift(rule.gift);
        await handleGift(rule.gift === '*' ? 'Any gift' : rule.gift, Math.max(1, Math.min(100, +b.count || 1)), 'TEST', known?.image || rule.image, known?.coins, null, rule);
        return { ok: true };
    },
    'POST /api/sounds/add': async b => {
        const buf = await fetchClip(String(b.path || ''));
        const base = String(b.name || 'sound').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase().slice(0, 40) || 'sound';
        let name = `${base}.mp3`, i = 2;
        while (fs.existsSync(path.join(CUSTOM_SOUNDS, name))) name = `${base}-${i++}.mp3`;
        fs.writeFileSync(path.join(CUSTOM_SOUNDS, name), buf);
        log(`Added sound: ${name}`);
        broadcast('sounds', listSounds());
        return { ok: true, file: `custom/${name}` };
    },
    'POST /api/sounds/delete': b => {
        const p = soundFilePath(b.file);
        if (!p || !String(b.file).startsWith('custom/')) throw new Error('Only your own sounds can be deleted');
        fs.rmSync(p);
        settings.soundFavs = (settings.soundFavs || []).filter(f => f !== b.file);
        if (settings.soundNames) delete settings.soundNames[b.file];
        saveSettings();
        broadcast('sounds', listSounds());
        return { ok: true };
    },
    'POST /api/sounds/fav': b => {
        const favs = new Set(settings.soundFavs || []);
        if (!soundFilePath(b.file)) throw new Error('No such sound');
        if (b.on) favs.add(b.file); else favs.delete(b.file);
        settings.soundFavs = [...favs];
        saveSettings();
        broadcast('sounds', listSounds());
        return { ok: true };
    },
    // a name of your own for any sound (empty = its file name again)
    'POST /api/sounds/rename': b => {
        if (!soundFilePath(b.file)) throw new Error('No such sound');
        const names = { ...(settings.soundNames || {}) }, name = String(b.name || '').trim().slice(0, 50);
        if (name) names[b.file] = name; else delete names[b.file];
        settings.soundNames = names;
        saveSettings();
        broadcast('sounds', listSounds());
        return { ok: true };
    },
    'POST /api/sounds/refetch': async () => getSoundPack(),
    // a made-up gift, so the popup's look can be tried without a game or a gift rule
    'POST /api/overlay/test-popup': () => {
        const rose = findGift('Rose');
        broadcast('alert', { time: Date.now(), gift: 'Rose', count: 3, from: 'a viewer', image: rose?.image || null, coins: 1, label: 'This is how a gift pops up' });
        return { ok: true };
    },
    'GET /api/minecraft/worlds': () => listWorlds(),
    'POST /api/minecraft/install-pack': () => {
        const g = activeGame();
        if (!g?.minecraft.single) throw new Error('Pick a singleplayer world first');
        const st = syncPack(g);
        setStatus({ minecraft: st });
        if (st !== 'singleplayer') throw new Error(st === 'no world picked' ? 'Pick a world first' : "Couldn't put the pack into that world");
        return { ok: true };
    },
    // The Play button: open your world, wait until it's ready, then open Minecraft set to join it.
    // Play: gets everything ready (downloads, the world, a level game's levels) and then opens Minecraft by
    // itself. It answers straight away; how it's going is in status.play (the app's Play button shows it).
    'POST /api/minecraft/play': async () => {
        const g = activeGame();
        // Parkour Paradise is always played on its map, in a world opened for gifts
        if (isParkour(g) && !g.minecraft.single) { g.minecraft.single = true; saveGame(g); }
        if (!g || g.connector !== 'minecraft' || !isSingle(g)) throw new Error('Pick Singleplayer world for this game first');
        if (!settings.mcEula) throw new Error('Tick the Minecraft EULA box first');
        if (!worldOf(g) && !isParkour(g)) throw new Error('Pick your world first');
        if (!playJob) {
            setStatus({ play: { state: 'getting ready' } });
            playJob = getParkourMap(g).then(() => playWhenReady(g))
                .then(r => setStatus({ play: { state: 'opened', quick: r.quick, at: Date.now() } }), e => setStatus({ play: { state: 'failed', error: e.message, at: Date.now() } }))
                .finally(() => { playJob = null; });
        }
        return { ok: true, started: true };
    },
    'GET /api/minecraft/parkour-map': () => ({ world: findParkourMap(), name: PP3.name, by: PP3.by, page: PP3.page }),
    'POST /api/minecraft/map-open': () => { openMapPage(); return { ok: true }; },
    'POST /api/minecraft/map-cancel': () => { mapWaitCancelled = true; return { ok: true }; },
    'POST /api/minecraft/restart-world': async () => { await disconnectMinecraft(); await localServer.stop(); rconFor = null; connectMinecraft(); return { ok: true }; },
    // a level game's map back to how it was at the start: the world is closed, deleted and made again,
    // the levels built fresh, and everyone's back on level 1 with 0 fails / wipeouts (their scores are in
    // the world). Only ever the Dropper's or Wipeout's own world, which Unbound made.
    'POST /api/minecraft/reset-map': async () => {
        const g = activeGame(), course = g && courseOf(g);
        if (!course || !isSingle(g)) throw new Error("Pick the Dropper, Wipeout, Elytra Rings or Santa's Workshop first");
        if (courseBuilding) throw new Error(`${course.name[0].toUpperCase() + course.name.slice(1)} is being built right now: wait for it to finish, then reset`);
        log(`Resetting the map of ${course.name}: making the world again from the start...`);
        await disconnectMinecraft();
        await localServer.stop();
        rconFor = null;
        const dir = path.join(SAVES_DIR, course.world);
        if (path.dirname(dir) !== SAVES_DIR || !course.world) throw new Error("That world can't be reset");
        fs.rmSync(dir, { recursive: true, force: true });
        // a reset countdown or shields from before are gone too
        if (dropperReset) { dropperReset = null; clearInterval(resetTicker); broadcast('stopSound', { id: 'reset' }); broadcast('reset', { active: false }); }
        dropperShields = 0;
        setStatus({ dropper: 'building 0/' + course.levels });
        connectMinecraft();
        return { ok: true };
    },
    'GET /api/minecraft/mobs': () => Object.entries(MOBS).map(([id, m]) => ({ id, name: m.name })),
    'GET /api/minecraft/servers': () => findServers().map(({ folder, name, rcon, port, world }) => ({ folder, name, rcon, port, world })),
    'POST /api/minecraft/enable-rcon': b => { enableRcon(String(b.folder || '')); connectMinecraft(); return { ok: true }; },
    'POST /api/minecraft/test': async () => {
        await connectMinecraft();
        if (!rcon) throw new Error(`Minecraft: ${status.minecraft}`);
        const r = await mc('list');
        return { ok: true, reply: r };
    },
};

// The overlay's own address, for streaming apps that won't take "localhost" (TikTok LIVE Studio).
// localtest.me is a public name that always points to 127.0.0.1, so it's still this PC. Through it
// only the overlay works (the page, its sounds, gift pictures and the live gift events), nothing else.
const OVERLAY_HOST = 'gifthype.localtest.me';
const OVERLAY_PATHS = new Set(['/overlay', '/api/overlay-state', '/api/events', '/gift-img', '/api/overlay/view', '/img/follow.svg']);
const overlayOnly = req => String(req.headers.host || '').replace(/:\d+$/, '').toLowerCase() === OVERLAY_HOST;
// Pages only from this PC: blocks other websites (and DNS tricks) from using the app.
function allowed(req) {
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (overlayOnly(req)) {
        const p = new URL(req.url, 'http://x').pathname;
        return req.method === 'GET' && (OVERLAY_PATHS.has(p) || p.startsWith('/sounds/') || /^\/fonts\/[\w-]+\.(ttf|woff2)$/.test(p) || /^\/mc\/block\/[a-z0-9_]+\.png$/.test(p));
    }
    if (!['localhost', '127.0.0.1'].includes(host)) return false;
    const origin = req.headers.origin;
    if (req.method !== 'GET' && origin && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return false;
    return true;
}

const STATIC = { '/': 'app.html', '/overlay': 'overlay.html', '/bubblewrap': 'bubblewrap.html', '/keepquiet': 'keepquiet.html', '/ocean': 'ocean.html', '/rooftop': 'rooftop.html', '/glider': 'glider.html', '/torch': 'torch.html', '/present': 'present.html', '/pinata': 'pinata.html', '/pumpitup': 'pumpitup.html', '/washit': 'washit.html', '/pores': 'pores.html', '/shaveit': 'shaveit.html' };

// ---------- Covers ----------
const coverVersion = g => g.cover ? crypto.createHash('md5').update(g.cover).digest('hex').slice(0, 8) : '';
const IMAGE_TYPES = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };
function imageExt(buf) {
    if (buf[0] === 0xff && buf[1] === 0xd8) return '.jpg';
    if (buf.subarray(0, 4).toString('hex') === '89504e47') return '.png';
    if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return '.webp';
    if (buf.subarray(0, 3).toString() === 'GIF') return '.gif';
    return null;
}
function removeCoverIfUnused(cover) {
    if (!cover?.startsWith('file:') || Object.values(games).some(g => g.cover === cover || g.modes.some(m => m.cover === cover))) return;
    fs.rmSync(path.join(COVERS_DIR, cover.slice(5)), { force: true });
}
const coverDownloads = new Map();
async function coverFile(g) {
    if (!g.cover) return null;
    if (g.cover.startsWith('file:')) return path.join(COVERS_DIR, g.cover.slice(5));
    // Store picture: downloaded once (720 x 1080) and kept.
    const name = `store-${coverVersion(g)}.jpg`, p = path.join(COVERS_DIR, name);
    if (fs.existsSync(p)) return p;
    if (!coverDownloads.has(name)) coverDownloads.set(name, (async () => {
        const r = await fetch(`${g.cover}?w=720&h=1080`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        const buf = Buffer.from(await r.arrayBuffer());
        if (!r.ok || !imageExt(buf)) throw new Error('no picture');
        fs.mkdirSync(COVERS_DIR, { recursive: true });
        fs.writeFileSync(p, buf);
    })().finally(() => coverDownloads.delete(name)));
    await coverDownloads.get(name);
    return p;
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (!allowed(req)) return send(res, 403, { error: 'Not allowed' });

    if (STATIC[url.pathname]) return send(res, 200, fs.readFileSync(path.join(ROOT, 'public', STATIC[url.pathname])), 'text/html; charset=utf-8');
    if (url.pathname === '/icon.png') return send(res, 200, fs.readFileSync(path.join(ROOT, 'public', 'icon.png')), 'image/png');
    // Snow Day: its page, code and Blender models, and three.js (the 3D engine) from node_modules
    if (req.method === 'GET' && url.pathname === '/snowday') { res.writeHead(302, { Location: '/snowday/' + url.search }); return res.end(); }
    if (req.method === 'GET' && url.pathname === '/snowday/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
        return res.end(fs.readFileSync(path.join(ROOT, 'public', 'snowday', 'index.html')));
    }
    {
        const m = req.method === 'GET' && (/^\/snowday\/([\w-]+\.js|models\/[\w-]+\.glb)$/.exec(url.pathname) || /^\/vendor\/three\/((?:build|examples\/jsm)\/[\w./-]+\.js)$/.exec(url.pathname));
        if (m) {
            const f = url.pathname.startsWith('/vendor/') ? path.join(ROOT, 'node_modules', 'three', m[1]) : path.join(ROOT, 'public', 'snowday', m[1]);
            if (!f.includes('..') && fs.existsSync(f)) {
                res.writeHead(200, { 'Content-Type': f.endsWith('.glb') ? 'model/gltf-binary' : 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
                return res.end(fs.readFileSync(f));
            }
            return send(res, 404, { error: 'Not found' });
        }
    }
    // the resource pack the hidden server hands to Minecraft (Chat Teleport's on-screen timer box)
    // a block's 3D picture (Chunk Chat's reveal on the stream overlay)
    if (req.method === 'GET' && /^\/mc\/block\/[a-z0-9_]+\.png$/.test(url.pathname)) {
        const p = blockIconPng(url.pathname.slice('/mc/block/'.length, -4));
        if (!p) return send(res, 404, { error: 'No picture' });
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=3600' });
        return res.end(p);
    }
    if (req.method === 'GET' && url.pathname === '/mc/gifthype-hud.zip') {
        const p = hudPack();
        res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': p.data.length });
        return res.end(p.data);
    }
    if (req.method === 'GET' && /^\/fonts\/[\w-]+\.(ttf|woff2)$/.test(url.pathname)) {
        const f = path.join(ROOT, 'public', url.pathname);
        if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': url.pathname.endsWith('.woff2') ? 'font/woff2' : 'font/ttf', 'Cache-Control': 'max-age=86400', 'Access-Control-Allow-Origin': '*' }); return res.end(fs.readFileSync(f)); }
    }
    // three.js, for Bubble Wrap (kept here so the game works without the internet)
    if (req.method === 'GET' && /^\/vendor\/([\w-]+\/)*[\w.-]+\.js$/.test(url.pathname) && !url.pathname.includes('..')) {
        const f = path.join(ROOT, 'public', url.pathname);
        if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'max-age=86400' }); return res.end(fs.readFileSync(f)); }
    }
    // Bubble Wrap's 3D models (made in Blender: tools/blender/build_bubblewrap.py)
    // Keep Quiet's models and textures (tools/blender/build_keepquiet.py, tools/keepquiet/make_textures.py)
    if (req.method === 'GET' && /^\/kq\/(models\/[\w-]+\.glb|tex\/[\w-]+\.jpg)$/.test(url.pathname)) {
        const f = path.join(ROOT, 'public', url.pathname);
        if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': url.pathname.endsWith('.glb') ? 'model/gltf-binary' : 'image/jpeg', 'Cache-Control': 'max-age=3600' }); return res.end(fs.readFileSync(f)); }
    }
    // Wash It's five models (made in code: smooth shapes with their mud measured out) and the pictures of its maps
    if (req.method === 'GET' && /^\/wash\/[\w-]+\.(bin|jpg)$/.test(url.pathname)) {
        const f = path.join(ROOT, 'public', url.pathname);
        if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': url.pathname.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream', 'Cache-Control': 'max-age=3600' }); return res.end(fs.readFileSync(f)); }
    }
    // Last Torch's sounds (recordings from Freesound, all CC0: see CREDITS.txt there)
    if (req.method === 'GET' && /^\/torch\/snd\/[\w-]+\.ogg$/.test(url.pathname)) {
        const f = path.join(ROOT, 'public', url.pathname);
        if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'audio/ogg', 'Cache-Control': 'max-age=3600' }); return res.end(fs.readFileSync(f)); }
    }
    // Last Torch's textures (photos of rock, dirt, planks and stone from Poly Haven, CC0: see CREDITS.txt there)
    if (req.method === 'GET' && /^\/torch\/tex\/[\w-]+\.jpg$/.test(url.pathname)) {
        const f = path.join(ROOT, 'public', url.pathname);
        if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=3600' }); return res.end(fs.readFileSync(f)); }
    }
    // Drink the Ocean's sounds (public/ocean/snd, CC0: see CREDITS.txt there)
    if (req.method === 'GET' && /^\/ocean\/snd\/[\w-]+\.ogg$/.test(url.pathname)) {
        const f = path.join(ROOT, 'public', url.pathname);
        if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'audio/ogg', 'Cache-Control': 'max-age=3600' }); return res.end(fs.readFileSync(f)); }
    }
    if (req.method === 'GET' && /^\/models\/[\w-]+\.glb$/.test(url.pathname)) {
        const f = path.join(ROOT, 'public', url.pathname);
        if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Cache-Control': 'max-age=3600' }); return res.end(fs.readFileSync(f)); }
    }
    // Pore Cleaner's faces: shapes (.bin) and skin (.jpg)
    if (req.method === 'GET' && /^\/models\/pores-[\w-]+\.(bin|jpg)$/.test(url.pathname)) {
        const f = path.join(ROOT, 'public', url.pathname);
        if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': url.pathname.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream', 'Cache-Control': 'max-age=3600' }); return res.end(fs.readFileSync(f)); }
    }
    if (req.method === 'GET' && /^\/img\/[\w-]+\.(svg|jpg|png|webp)$/.test(url.pathname)) {
        const f = path.join(ROOT, 'public', url.pathname), ext = path.extname(url.pathname).slice(1);
        const type = { svg: 'image/svg+xml', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[ext];
        if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'max-age=3600' }); return res.end(fs.readFileSync(f)); }
    }

    if (url.pathname === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
        res.write(': hi\n\n');
        res.overlayOnly = overlayOnly(req);
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
    }

    // The stream overlay says how big it is in your streaming app (e.g. TikTok LIVE Studio), so the app can
    // show you, and the editor can be that shape too
    if (req.method === 'GET' && url.pathname === '/api/overlay/view') {
        const w = Math.round(+url.searchParams.get('w')), h = Math.round(+url.searchParams.get('h'));
        if (w >= 50 && h >= 50 && w <= 10000 && h <= 10000 && (status.overlayView?.w !== w || status.overlayView?.h !== h)) setStatus({ overlayView: { w, h } });
        return send(res, 200, { ok: true });
    }

    // Sound files
    if (req.method === 'GET' && url.pathname.startsWith('/sounds/')) {
        const p = soundFilePath(decodeURIComponent(url.pathname.slice('/sounds/'.length)));
        if (!p) return send(res, 404, { error: 'Not found' });
        // parts of the file too (Range), so a sound can start partway through (a gift's cut)
        const buf = fs.readFileSync(p), head = { 'Content-Type': SOUND_TYPES[path.extname(p).toLowerCase()], 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
        const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
        if (m && (m[1] !== '' || m[2] !== '')) {
            const start = m[1] === '' ? Math.max(0, buf.length - +m[2]) : +m[1], end = m[1] !== '' && m[2] !== '' ? Math.min(+m[2], buf.length - 1) : buf.length - 1;
            if (start >= buf.length || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${buf.length}` }); return res.end(); }
            res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${buf.length}`, 'Content-Length': end - start + 1 });
            return res.end(buf.subarray(start, end + 1));
        }
        res.writeHead(200, { ...head, 'Content-Length': buf.length });
        return res.end(buf);
    }

    // Upload a sound: raw file in the body, its name in ?name=
    if (req.method === 'POST' && url.pathname === '/api/sounds/upload') {
        if (!/^application\/octet-stream/i.test(req.headers['content-type'] || '')) return send(res, 400, { error: 'Bad upload' });
        try {
            const original = String(url.searchParams.get('name') || 'sound');
            const ext = path.extname(original).toLowerCase();
            if (!SOUND_TYPES[ext]) throw new Error('Use an .mp3, .wav, .ogg or .m4a file');
            const base = path.basename(original, ext).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'sound';
            let name = `${base}${ext}`, i = 2;
            while (fs.existsSync(path.join(CUSTOM_SOUNDS, name))) name = `${base}-${i++}${ext}`;
            const data = await readBody(req, 15e6);
            if (!data.length) throw new Error('That file is empty');
            fs.writeFileSync(path.join(CUSTOM_SOUNDS, name), data);
            log(`Added sound: ${name}`);
            broadcast('sounds', listSounds());
            return send(res, 200, { ok: true, file: `custom/${name}` });
        } catch (e) {
            return send(res, 400, { error: e.message });
        }
    }

    // Find sounds online: GET /api/sounds/search?q=fahh, and a preview of one before adding it
    if (req.method === 'GET' && url.pathname === '/api/sounds/search') {
        try { return send(res, 200, await searchClips(url.searchParams.get('q'))); } catch (e) { return send(res, 502, { error: e.message }); }
    }
    if (req.method === 'GET' && url.pathname === '/sound-preview') {
        try {
            const buf = await fetchClip(url.searchParams.get('p') || '');
            res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'max-age=86400' });
            return res.end(buf);
        } catch (e) { return send(res, 404, { error: e.message }); }
    }

    // Game covers
    if (req.method === 'GET' && url.pathname.startsWith('/cover/')) {
        const g = games[url.pathname.slice('/cover/'.length)];
        try {
            // a type's own cover (?mode=), or the game's
            const m = g && url.searchParams.get('mode') && g.modes.find(x => x.id === url.searchParams.get('mode'));
            const p = m ? (m.cover ? path.join(COVERS_DIR, m.cover.slice(5)) : null) : g && await coverFile(g);
            if (!p || !fs.existsSync(p)) return send(res, 404, { error: 'No cover' });
            const buf = fs.readFileSync(p);
            res.writeHead(200, { 'Content-Type': IMAGE_TYPES[imageExt(buf)] || 'application/octet-stream', 'Cache-Control': 'max-age=86400' });
            return res.end(buf);
        } catch {
            return send(res, 502, { error: 'Cover unavailable' });
        }
    }

    // Upload a cover: the picture in the body, ?id=<game>. ?remove=1 takes the cover off.
    if (req.method === 'POST' && url.pathname === '/api/games/cover') {
        const g = games[url.searchParams.get('id')];
        if (!g) return send(res, 400, { error: 'No such game' });
        // with ?mode= it's that type's cover
        const m = url.searchParams.get('mode') ? g.modes.find(x => x.id === url.searchParams.get('mode')) : null;
        if (url.searchParams.get('mode') && !m) return send(res, 400, { error: 'No such type' });
        const holder = m || g;
        try {
            const old = holder.cover;
            if (url.searchParams.get('remove')) holder.cover = '';
            else {
                if (!/^application\/octet-stream/i.test(req.headers['content-type'] || '')) throw new Error('Bad upload');
                const buf = await readBody(req, 8e6);
                const ext = imageExt(buf);
                if (!ext) throw new Error('Use a .jpg, .png, .webp or .gif picture');
                const name = `${g.id}-${newId()}${ext}`;
                fs.mkdirSync(COVERS_DIR, { recursive: true });
                fs.writeFileSync(path.join(COVERS_DIR, name), buf);
                holder.cover = `file:${name}`;
            }
            saveGame(g);
            removeCoverIfUnused(old);
            broadcast('state', publicState());
            return send(res, 200, { ok: true });
        } catch (e) {
            return send(res, 400, { error: e.message === 'Too big' ? 'That picture is too big (8 MB max)' : e.message });
        }
    }

    // Gift pictures through here: TikTok's image server doesn't always allow other pages to load them.
    if (url.pathname === '/gift-img') {
        const u = url.searchParams.get('u') || '';
        let target;
        try { target = new URL(u); } catch { return send(res, 400, { error: 'Bad url' }); }
        if (target.protocol !== 'https:' || !/(^|\.)(tiktokcdn\.com|tiktokcdn-us\.com|tiktokcdn-eu\.com|ibyteimg\.com|byteimg\.com)$/i.test(target.hostname)) return send(res, 400, { error: 'Not a TikTok picture' });
        try {
            const r = await fetch(target, { headers: { 'User-Agent': 'Mozilla/5.0' } });
            if (!r.ok) return send(res, 404, { error: 'Not found' });
            res.writeHead(200, { 'Content-Type': r.headers.get('content-type') || 'image/webp', 'Cache-Control': 'public, max-age=604800' });
            return res.end(Buffer.from(await r.arrayBuffer()));
        } catch {
            return send(res, 502, { error: 'Picture unavailable' });
        }
    }

    const route = routes[`${req.method} ${url.pathname}`];
    if (!route) return send(res, 404, { error: 'Not found' });
    try {
        let body = {};
        if (req.method === 'POST') {
            if (!/^application\/json/i.test(req.headers['content-type'] || '')) return send(res, 400, { error: 'Send JSON' });
            const raw = (await readBody(req)).toString('utf8');
            body = raw ? JSON.parse(raw) : {};
        }
        send(res, 200, await route(body));
    } catch (e) {
        send(res, 400, { error: e.message });
    }
});

// ---------- App window ----------

// After an update: close the world and the window, and start Unbound again (the new version)
let updating = false, appWindow = null;
async function restartAfterUpdate() {
    if (localServer.running()) { log('Saving your world...'); await localServer.stop(); }
    if (!process.env.GIFTHYPE_NO_RESTART) {
        const script = path.join(DATA, 'restart.cmd');
        fs.writeFileSync(script, '@echo off\r\nping -n 3 127.0.0.1 >nul\r\nstart "" wscript "%~dp0..\\Gift Hype.vbs"\r\n');
        spawn('cmd', ['/c', script], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true }).unref();
    }
    appWindow?.removeAllListeners('exit');
    try { appWindow?.kill(); } catch { }
    setTimeout(() => process.exit(0), 300);
}
const appUrl = () => `http://localhost:${settings.port}/`;
const EDGE = ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe']
    .find(p => fs.existsSync(p));

// Opens the app in its own window (Edge app mode, own profile so sounds can play without a click).
// Returns the window process, so the app can close when the window closes.
function openWindow() {
    if (NO_OPEN) return null;
    if (!EDGE) {
        spawn('cmd', ['/c', 'start', '', appUrl()], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
        return null;
    }
    return spawn(EDGE, [
        `--app=${appUrl()}`,
        `--user-data-dir=${path.join(ROOT, 'data', 'window')}`,
        '--autoplay-policy=no-user-gesture-required',
        '--window-size=1400,900',
        '--no-first-run', '--no-default-browser-check',
    ], { stdio: 'ignore' });
}

// Snow Day is a desktop app of its own (snowday/main.cjs, on Electron). Closing it never closes Unbound.
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
let snowDayDownload = null;
async function openSnowDay() {
    if (!fs.existsSync(ELECTRON)) {
        // npm doesn't always fetch Electron's program files: the first time, Unbound gets them itself (~100 MB)
        const installer = path.join(ROOT, 'node_modules', 'electron', 'install.js');
        if (!fs.existsSync(installer)) throw new Error('Snow Day needs one more download: run Setup.bat again (or restart Unbound after an update)');
        if (snowDayDownload) throw new Error('Snow Day is still downloading (first time only). It opens by itself when it\'s ready');
        log('Downloading Snow Day (first time only, about 100 MB)...');
        snowDayDownload = new Promise(done => spawn(process.execPath, [installer], { cwd: path.dirname(installer), windowsHide: true, stdio: 'ignore' }).on('exit', done).on('error', done));
        snowDayDownload.then(() => {
            snowDayDownload = null;
            if (fs.existsSync(ELECTRON)) openSnowDay().catch(e => log(`Snow Day: ${e.message}`));
            else log("Snow Day couldn't download. Check the internet connection and press Play Snow Day again.");
        });
        return 'downloading';
    }
    spawn(ELECTRON, [path.join(ROOT, 'snowday')], { cwd: ROOT, detached: true, stdio: 'ignore' }).unref();
    log('Snow Day is opening.');
    return 'opening';
}

server.on('error', async e => {
    if (e.code !== 'EADDRINUSE') throw e;
    // Already running: just show its window.
    console.log('Unbound is already running, opening its window.');
    openWindow();
    setTimeout(() => process.exit(0), 1500);
});

server.listen(settings.port, '127.0.0.1', () => {
    log(`Unbound is running: ${appUrl()}   Overlay for OBS / TikTok LIVE Studio: http://${OVERLAY_HOST}:${settings.port}/overlay`);
    watchKeys();
    // The overlay's address (and "localhost") also mean this PC's IPv6 address, ::1, which browsers and
    // TikTok LIVE Studio often try first: answer there too, or the overlay loads but never gets a gift.
    // Still this PC only. Skipped quietly if the PC has IPv6 turned off.
    const server6 = http.createServer(server.listeners('request')[0]);
    server6.on('error', () => {});
    server6.listen(settings.port, '::1');
    // new TikTok gifts (a new campaign) are added to the list
    setTimeout(refreshGifts, 3000);
    // Gift Hype is now Unbound: the new look once, and the desktop icon gets the new name (Windows)
    if (settings.brand !== 'unbound') {
        settings.brand = 'unbound';
        settings.theme = 'unbound';
        saveSettings();
        if (process.platform === 'win32' && !NO_OPEN) {
            try { spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'make-shortcut.ps1')], { stdio: 'ignore', windowsHide: true, detached: true }).unref(); } catch { }
        }
    }
    startGameSocket();
    connectMinecraft();
    getSoundPack().catch(e => log(`Starter sounds: ${e.message}`));
    if (settings.autoConnect && settings.tiktokUsername) connectTikTok(settings.tiktokUsername);
    const win = appWindow = openWindow();
    // Is there a newer version? A little after opening, then every 15 minutes while it's open (an
    // update published while Unbound is running shows up without restarting it). Said once per version.
    let toldAbout = null;
    const lookForUpdate = () => checkForUpdate(ROOT).then(u => {
        setStatus({ update: u });
        if (u.available && toldAbout !== u.latest) { toldAbout = u.latest; log(`Update available: version ${u.latest} (you have ${u.current}). Press Update in the bar at the top.`); }
    }).catch(() => {});
    setTimeout(lookForUpdate, 6000);
    setInterval(lookForUpdate, 15 * 60 * 1000);
    // Close the app when its window is closed.
    win?.on('exit', async () => {
        log('Window closed, Unbound is stopping.');
        if (localServer.running()) { log('Saving your world...'); await localServer.stop(); }
        setTimeout(() => process.exit(0), 300);
    });
});

process.on('uncaughtException', e => log(`Error: ${e.message}`));
process.on('unhandledRejection', e => log(`Error: ${e?.message || e}`));
