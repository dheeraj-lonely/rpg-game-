import React, { useEffect, useRef, useState, useCallback } from 'react';

// ─────────────────────────────────────────────────────────────
//  CONSTANTS
// ─────────────────────────────────────────────────────────────
const CANVAS_W = 480;
const CANVAS_H = 270;
const GROUND_Y = 228;
const GRAVITY = 0.58;
const MOVE_SPEED = 2.6;
const JUMP_VELOCITY = -10.5;
const MAX_HP = 100;
const ROUND_TIME = 99;

// ─────────────────────────────────────────────────────────────
//  TYPES
// ─────────────────────────────────────────────────────────────
export type WeaponType = 'KATANA' | 'BO_STAFF' | 'DUAL_SAI';
export type GameMode = '1P_CPU' | '2P_LOCAL';

type FighterState =
  | 'IDLE'
  | 'WALK'
  | 'JUMP'
  | 'CROUCH'
  | 'BLOCK'
  | 'ATTACK'
  | 'HITSTUN'
  | 'KNOCKDOWN';

type AttackType = 'FAST' | 'HEAVY' | 'SWEEP';

interface AttackData {
  name: AttackType;
  startup: number;
  active: number;
  recovery: number;
  damage: number;
  chipDamage: number;
  hitstun: number;
  knockbackX: number;
  knockbackY: number;
  hitstop: number;
  low: boolean;
  box: { offsetX: number; offsetY: number; w: number; h: number };
}

interface WeaponSpec {
  id: WeaponType;
  label: string;
  tagline: string;
  attacks: Record<AttackType, AttackData>;
}

// ─────────────────────────────────────────────────────────────
//  WEAPON SPECS
// ─────────────────────────────────────────────────────────────
const WEAPONS: Record<WeaponType, WeaponSpec> = {
  KATANA: {
    id: 'KATANA',
    label: 'Katana',
    tagline: 'Balanced reach, crisp slashes, reliable frame data',
    attacks: {
      FAST:  { name:'FAST',  startup:5,  active:4, recovery:9,  damage:9,  chipDamage:2, hitstun:14, knockbackX:3.2, knockbackY:0,    hitstop:3, low:false, box:{offsetX:14,offsetY:-44,w:38,h:20} },
      HEAVY: { name:'HEAVY', startup:12, active:5, recovery:16, damage:18, chipDamage:4, hitstun:22, knockbackX:6.5, knockbackY:-3.5, hitstop:6, low:false, box:{offsetX:16,offsetY:-52,w:46,h:34} },
      SWEEP: { name:'SWEEP', startup:8,  active:5, recovery:14, damage:12, chipDamage:2, hitstun:18, knockbackX:4.5, knockbackY:-4.2, hitstop:4, low:true,  box:{offsetX:12,offsetY:-16,w:42,h:16} },
    },
  },
  BO_STAFF: {
    id: 'BO_STAFF',
    label: 'Bo Staff',
    tagline: 'Long zoning reach and sweeping knockdowns, slower heavy wind-up',
    attacks: {
      FAST:  { name:'FAST',  startup:6,  active:5, recovery:11, damage:8,  chipDamage:2, hitstun:15, knockbackX:3.8, knockbackY:0,    hitstop:3, low:false, box:{offsetX:18,offsetY:-46,w:54,h:18} },
      HEAVY: { name:'HEAVY', startup:15, active:6, recovery:18, damage:20, chipDamage:5, hitstun:24, knockbackX:7.8, knockbackY:-4.0, hitstop:7, low:false, box:{offsetX:20,offsetY:-54,w:62,h:32} },
      SWEEP: { name:'SWEEP', startup:9,  active:6, recovery:15, damage:13, chipDamage:3, hitstun:19, knockbackX:5.2, knockbackY:-4.6, hitstop:4, low:true,  box:{offsetX:16,offsetY:-16,w:58,h:16} },
    },
  },
  DUAL_SAI: {
    id: 'DUAL_SAI',
    label: 'Dual Sai',
    tagline: 'Blazing startup and tight recovery for rushdown pressure, shorter range',
    attacks: {
      FAST:  { name:'FAST',  startup:3, active:4, recovery:6,  damage:7,  chipDamage:2, hitstun:13, knockbackX:2.4, knockbackY:0,    hitstop:2, low:false, box:{offsetX:10,offsetY:-43,w:28,h:22} },
      HEAVY: { name:'HEAVY', startup:9, active:5, recovery:12, damage:15, chipDamage:3, hitstun:20, knockbackX:5.2, knockbackY:-3.0, hitstop:5, low:false, box:{offsetX:12,offsetY:-50,w:34,h:30} },
      SWEEP: { name:'SWEEP', startup:6, active:4, recovery:10, damage:10, chipDamage:2, hitstun:16, knockbackX:3.6, knockbackY:-3.8, hitstop:3, low:true,  box:{offsetX:10,offsetY:-15,w:32,h:15} },
    },
  },
};

// ─────────────────────────────────────────────────────────────
//  RUNTIME INTERFACES
// ─────────────────────────────────────────────────────────────
interface Particle {
  x: number; y: number;
  vx: number; vy: number;
  life: number; maxLife: number;
  color: string; size: number;
}

interface SlashTrail {
  x1: number; y1: number;
  x2: number; y2: number;
  life: number; color: string;
}

interface Fighter {
  id: 'P1' | 'P2';
  label: string;
  weapon: WeaponType;
  x: number; y: number;
  vx: number; vy: number;
  facing: 1 | -1;
  hp: number;
  state: FighterState;
  stateFrame: number;
  currentAttack: AttackData | null;
  hasHitThisAttack: boolean;
  comboCount: number;
  comboTimer: number;
  eyeColor: string;
  aiCooldown: number;
}

// ─────────────────────────────────────────────────────────────
//  PROCEDURAL SOUND SYNTHESIZER
// ─────────────────────────────────────────────────────────────
class SoundFX {
  private ctx: AudioContext | null = null;

  private init() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx?.state === 'suspended') this.ctx.resume();
  }

  playSlash(heavy = false, weapon: WeaponType = 'KATANA') {
    this.init();
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = weapon === 'BO_STAFF' ? 'triangle' : 'sawtooth';
    const base = weapon === 'DUAL_SAI' ? 540 : weapon === 'BO_STAFF' ? 280 : 420;
    const dur = heavy ? 0.19 : 0.1;
    osc.frequency.setValueAtTime(heavy ? base * 0.65 : base, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(65, this.ctx.currentTime + dur);
    gain.gain.setValueAtTime(0.11, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
    osc.connect(gain); gain.connect(this.ctx.destination);
    osc.start(); osc.stop(this.ctx.currentTime + dur + 0.01);
  }

  playHit(heavy = false) {
    this.init();
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(heavy ? 130 : 180, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(35, this.ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.18, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.14);
    osc.connect(gain); gain.connect(this.ctx.destination);
    osc.start(); osc.stop(this.ctx.currentTime + 0.15);
  }

  playBlock() {
    this.init();
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(880, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(320, this.ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.14, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.08);
    osc.connect(gain); gain.connect(this.ctx.destination);
    osc.start(); osc.stop(this.ctx.currentTime + 0.09);
  }

  playVoice(victory: boolean) {
    this.init();
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    if (victory) {
      osc.frequency.setValueAtTime(440, this.ctx.currentTime);
      osc.frequency.setValueAtTime(550, this.ctx.currentTime + 0.12);
      osc.frequency.setValueAtTime(660, this.ctx.currentTime + 0.24);
    } else {
      osc.frequency.setValueAtTime(300, this.ctx.currentTime);
      osc.frequency.setValueAtTime(220, this.ctx.currentTime + 0.15);
      osc.frequency.setValueAtTime(150, this.ctx.currentTime + 0.3);
    }
    gain.gain.setValueAtTime(0.2, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.5);
    osc.connect(gain); gain.connect(this.ctx.destination);
    osc.start(); osc.stop(this.ctx.currentTime + 0.55);
  }
}

const sfx = new SoundFX();

// ─────────────────────────────────────────────────────────────
//  FACTORY
// ─────────────────────────────────────────────────────────────
function makeFighter(
  id: 'P1' | 'P2',
  label: string,
  weapon: WeaponType,
  x: number,
  facing: 1 | -1,
  eyeColor: string
): Fighter {
  return {
    id, label, weapon, x, y: GROUND_Y,
    vx: 0, vy: 0, facing, hp: MAX_HP,
    state: 'IDLE', stateFrame: 0,
    currentAttack: null, hasHitThisAttack: false,
    comboCount: 0, comboTimer: 0,
    eyeColor, aiCooldown: 20,
  };
}

// ─────────────────────────────────────────────────────────────
//  DRAWING HELPERS (pure — no React state touched)
// ─────────────────────────────────────────────────────────────
function drawBackground(c: CanvasRenderingContext2D, frame: number) {
  // Sky gradient
  const sky = c.createLinearGradient(0, 0, 0, GROUND_Y);
  sky.addColorStop(0,    '#1a0b1c');
  sky.addColorStop(0.42, '#6b1d2f');
  sky.addColorStop(0.84, '#d9532f');
  sky.addColorStop(1,    '#f59e0b');
  c.fillStyle = sky;
  c.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Glowing sun halo
  const sunX = 240, sunY = 128;
  const sunGrad = c.createRadialGradient(sunX, sunY, 20, sunX, sunY, 60);
  sunGrad.addColorStop(0,   '#fff9c4');
  sunGrad.addColorStop(0.4, '#fde68a');
  sunGrad.addColorStop(1,   'transparent');
  c.fillStyle = sunGrad;
  c.beginPath(); c.arc(sunX, sunY, 60, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#fde68a';
  c.beginPath(); c.arc(sunX, sunY, 36, 0, Math.PI * 2); c.fill();

  // Distant mountains (parallax layer 1)
  const mx = Math.sin(frame * 0.002) * 1.5;
  c.fillStyle = '#2d1122';
  c.beginPath();
  c.moveTo(-10 + mx, GROUND_Y);
  c.lineTo(-10 + mx, 155);
  c.lineTo(95 + mx,  110);
  c.lineTo(190 + mx, 160);
  c.lineTo(310 + mx, 98);
  c.lineTo(420 + mx, 150);
  c.lineTo(CANVAS_W + 10 + mx, 125);
  c.lineTo(CANVAS_W + 10 + mx, GROUND_Y);
  c.fill();

  // Near mountains (parallax layer 2)
  c.fillStyle = '#1a0812';
  c.beginPath();
  c.moveTo(-10, GROUND_Y);
  c.lineTo(-10, 185);
  c.lineTo(60,  175);
  c.lineTo(130, 162);
  c.lineTo(240, 170);
  c.lineTo(360, 158);
  c.lineTo(440, 175);
  c.lineTo(CANVAS_W + 10, 180);
  c.lineTo(CANVAS_W + 10, GROUND_Y);
  c.fill();

  // Bamboo stalks (parallax layer 3)
  const stalks = [36, 62, 118, 360, 412, 446];
  stalks.forEach((sx, idx) => {
    const sway = Math.sin(frame * 0.02 + idx * 1.1) * 1.6;
    const bx = Math.round(sx + sway);
    c.fillStyle = '#180912';
    c.fillRect(bx, 20, 4, GROUND_Y - 20);
    // Nodes
    c.fillStyle = '#3b1528';
    for (let ny = 40; ny < GROUND_Y; ny += 32) {
      c.fillRect(bx - 1, ny, 6, 2);
    }
    // Leaves
    c.fillStyle = '#1f0e18';
    c.fillRect(bx - 8, 55 + idx * 12, 10, 3);
    c.fillRect(bx + 4, 65 + idx * 10, 9, 3);
  });

  // Dojo architectural elements
  c.fillStyle = '#0c060a';
  c.fillRect(0, 0, CANVAS_W, 14);           // top eave shadow band
  c.fillRect(18, 14, 12, GROUND_Y - 14);    // left pillar
  c.fillRect(CANVAS_W - 30, 14, 12, GROUND_Y - 14); // right pillar

  // Lanterns
  drawLantern(c, 44, 60, frame);
  drawLantern(c, CANVAS_W - 44, 60, frame + 30);

  // Floor
  c.fillStyle = '#12080d';
  c.fillRect(0, GROUND_Y, CANVAS_W, CANVAS_H - GROUND_Y);
  // Floor planks
  c.fillStyle = '#1c0d16';
  for (let px = 0; px < CANVAS_W; px += 36) {
    c.fillRect(px, GROUND_Y, 1, CANVAS_H - GROUND_Y);
  }
  // Floor edge highlight
  c.fillStyle = '#451a2b';
  c.fillRect(0, GROUND_Y, CANVAS_W, 2);
  // Floor sheen
  c.fillStyle = 'rgba(245,158,11,0.04)';
  c.fillRect(0, GROUND_Y + 2, CANVAS_W, 8);
}

function drawLantern(c: CanvasRenderingContext2D, x: number, y: number, frame: number) {
  const flicker = 0.85 + Math.sin(frame * 0.18) * 0.15;
  // Glow
  const glow = c.createRadialGradient(x, y + 6, 0, x, y + 6, 18);
  glow.addColorStop(0,   `rgba(240,160,40,${0.35 * flicker})`);
  glow.addColorStop(1,   'transparent');
  c.fillStyle = glow;
  c.fillRect(x - 18, y - 6, 36, 28);
  // Body
  c.fillStyle = '#080408';
  c.fillRect(x - 4, y, 8, 12);
  c.fillStyle = `rgba(255,180,60,${0.7 * flicker})`;
  c.fillRect(x - 3, y + 1, 6, 10);
  // Cap
  c.fillStyle = '#080408';
  c.fillRect(x - 5, y - 2, 10, 3);
  c.fillRect(x - 1, y - 5, 2, 4);
}

function drawWeapon(
  c: CanvasRenderingContext2D,
  weapon: WeaponType,
  eyeColor: string,
  handX: number,
  handY: number,
  angle: number
) {
  c.save();
  c.translate(handX, handY);
  c.rotate(angle);

  if (weapon === 'KATANA') {
    // Handle
    c.fillStyle = '#2a1010';
    c.fillRect(-6, -1, 10, 3);
    // Guard
    c.fillStyle = '#050507';
    c.fillRect(-1, -3, 3, 7);
    // Blade
    c.fillStyle = '#050507';
    c.fillRect(2, -1, 32, 3);
    // Edge highlight
    c.fillStyle = eyeColor;
    c.fillRect(4, -1, 28, 1);
    // Tip
    c.fillStyle = eyeColor;
    c.fillRect(32, 0, 2, 1);
  } else if (weapon === 'BO_STAFF') {
    c.fillStyle = '#1a0a08';
    c.fillRect(-26, -2, 72, 4);
    c.fillStyle = eyeColor;
    c.fillRect(-24, -1, 5, 2);
    c.fillRect(42, -1, 5, 2);
    // Tape wrap
    c.fillStyle = '#2a1010';
    c.fillRect(-4, -2, 8, 4);
  } else if (weapon === 'DUAL_SAI') {
    // Upper sai
    c.fillStyle = '#050507';
    c.fillRect(-2, -1, 20, 2);
    c.fillRect(1, -4, 2, 8);
    c.fillStyle = eyeColor;
    c.fillRect(4, -1, 14, 1);
    // Lower sai (offset)
    c.fillStyle = '#050507';
    c.fillRect(-4, 5, 16, 2);
    c.fillStyle = eyeColor;
    c.fillRect(-2, 5, 12, 1);
  }

  c.restore();
}

function drawShadowFighter(c: CanvasRenderingContext2D, f: Fighter, frame: number) {
  c.save();
  c.translate(Math.round(f.x), Math.round(f.y));
  c.scale(f.facing, 1);

  const isCrouching = f.state === 'CROUCH' || f.state === 'BLOCK';
  const isKnockdown = f.state === 'KNOCKDOWN';
  const isHitstun   = f.state === 'HITSTUN';
  const breathe = Math.sin(frame * 0.12) * 1.3;

  // Ground shadow
  c.fillStyle = 'rgba(0,0,0,0.5)';
  c.fillRect(-16, -3, 32, 5);

  if (isKnockdown) {
    // Fallen body silhouette
    c.fillStyle = '#050507';
    c.fillRect(-26, -10, 48, 10);
    c.fillRect(-18, -16, 16, 7);
    c.fillStyle = f.eyeColor;
    c.fillRect(10, -8, 3, 2);
    c.restore();
    return;
  }

  // Hitstun flash
  if (isHitstun && Math.floor(f.stateFrame / 2) % 2 === 0) {
    c.globalAlpha = 0.55;
  }

  const hipY      = isCrouching ? -16 : -24 + breathe;
  const shoulderY = isCrouching ? -30 : -44 + breathe;
  const headY     = isCrouching ? -40 : -56 + breathe;

  c.lineCap = 'square';

  // ── Legs ──────────────────────────────────────────────────
  const stride  = f.state === 'WALK'
    ? Math.sin(frame * 0.35) * 7 : 0;
  const airSpread = f.state === 'JUMP' ? 6 : 0;

  c.strokeStyle = '#050507';
  c.lineWidth = 5;

  // Back leg
  c.beginPath();
  c.moveTo(-2, hipY);
  c.lineTo(-8 - stride - airSpread, -12 - airSpread * 0.4);
  c.lineTo(-10 - stride - airSpread, 0);
  c.stroke();

  // Front leg / Sweep kick
  c.beginPath();
  c.moveTo(2, hipY);
  if (f.state === 'ATTACK' && f.currentAttack?.name === 'SWEEP') {
    const p = Math.min(1, f.stateFrame / (f.currentAttack.startup + f.currentAttack.active));
    c.lineTo(10 + p * 20, -6 - p * 2);
    c.lineTo(14 + p * 28, -2 + p * 2);
  } else {
    c.lineTo(8 + stride + airSpread, -12 - airSpread * 0.4);
    c.lineTo(10 + stride + airSpread, 0);
  }
  c.stroke();

  // ── Torso ─────────────────────────────────────────────────
  c.lineWidth = 10;
  c.strokeStyle = '#050507';
  c.beginPath();
  c.moveTo(0, hipY);
  c.lineTo(isCrouching ? 5 : 2, shoulderY);
  c.stroke();

  // ── Head ──────────────────────────────────────────────────
  c.fillStyle = '#050507';
  c.fillRect(-6, headY, 12, 12);

  // Ninja headband tails
  const tailWave = Math.sin(frame * 0.25) * 2.5;
  c.fillRect(-12, headY + 2, 7, 2);
  c.fillRect(-16, headY + 3 + tailWave * 0.5, 5, 2);

  // Glowing eyes
  c.fillStyle = f.eyeColor;
  c.fillRect(2, headY + 4, 4, 2);

  // ── Arm & Weapon ──────────────────────────────────────────
  c.strokeStyle = '#050507';
  c.lineWidth = 4;

  let swordAngle = -0.65;
  let handX = 8;
  let handY = shoulderY + 6;

  if (f.state === 'BLOCK') {
    handX = 12; handY = shoulderY + 2; swordAngle = -1.45;
  } else if (f.state === 'ATTACK' && f.currentAttack) {
    const atk = f.currentAttack;
    if (f.stateFrame < atk.startup) {
      // Wind-up telegraph
      handX = -7; handY = shoulderY - 7; swordAngle = -2.3;
    } else if (f.stateFrame < atk.startup + atk.active) {
      // Active strike
      handX = 17;
      handY = atk.low ? -12 : shoulderY + 8;
      swordAngle = atk.name === 'HEAVY' ? 0.4 : 0.05;
    } else {
      // Recovery
      handX = 13; handY = shoulderY + 13; swordAngle = 0.7;
    }
  }

  // Arm
  c.beginPath();
  c.moveTo(2, shoulderY + 2);
  c.lineTo(handX, handY);
  c.stroke();

  drawWeapon(c, f.weapon, f.eyeColor, handX, handY, swordAngle);

  c.globalAlpha = 1;
  c.restore();
}

function drawHUD(
  c: CanvasRenderingContext2D,
  p1: Fighter, p2: Fighter,
  timer: number
) {
  // ── Health bars ───────────────────────────────────────────
  // Frames
  c.fillStyle = '#09090b';
  c.fillRect(20, 16, 174, 14);
  c.fillRect(CANVAS_W - 194, 16, 174, 14);

  // P1 bar fills right-to-left toward center
  const p1Pct = Math.max(0, p1.hp / MAX_HP);
  const p1W = Math.round(p1Pct * 170);
  // Danger flash
  c.fillStyle = p1Pct < 0.25 ? (Math.floor(timer * 4) % 2 === 0 ? '#f87171' : '#ef4444') : '#22d3ee';
  c.fillRect(22 + (170 - p1W), 18, p1W, 10);

  // P2 bar fills left-to-right
  const p2Pct = Math.max(0, p2.hp / MAX_HP);
  const p2W = Math.round(p2Pct * 170);
  c.fillStyle = p2Pct < 0.25 ? (Math.floor(timer * 4) % 2 === 0 ? '#f87171' : '#ef4444') : '#f43f5e';
  c.fillRect(CANVAS_W - 192, 18, p2W, 10);

  // Segmented grid
  c.fillStyle = '#09090b';
  for (let i = 1; i < 10; i++) {
    c.fillRect(22 + i * 17, 18, 1, 10);
    c.fillRect(CANVAS_W - 192 + i * 17, 18, 1, 10);
  }

  // HP bar borders
  c.strokeStyle = '#6b7280';
  c.lineWidth = 1;
  c.strokeRect(21, 17, 172, 12);
  c.strokeRect(CANVAS_W - 193, 17, 172, 12);

  // ── Timer box ─────────────────────────────────────────────
  const timerSec = Math.ceil(timer);
  c.fillStyle = '#09090b';
  c.fillRect(CANVAS_W / 2 - 22, 11, 44, 24);
  c.strokeStyle = timerSec <= 10 ? '#ef4444' : '#f59e0b';
  c.lineWidth = 1;
  c.strokeRect(CANVAS_W / 2 - 22, 11, 44, 24);
  c.fillStyle = timerSec <= 10 ? '#fca5a5' : '#fef3c7';
  c.font = 'bold 14px monospace';
  c.textAlign = 'center';
  c.fillText(String(timerSec).padStart(2, '0'), CANVAS_W / 2, 28);

  // ── Labels ────────────────────────────────────────────────
  c.font = 'bold 7px monospace';
  c.textAlign = 'left';
  c.fillStyle = '#a5f3fc';
  c.fillText(`${p1.label} [${WEAPONS[p1.weapon].label.toUpperCase()}]`, 22, 13);
  c.textAlign = 'right';
  c.fillStyle = '#fecdd3';
  c.fillText(`${p2.label} [${WEAPONS[p2.weapon].label.toUpperCase()}]`, CANVAS_W - 22, 13);

  // ── Combo counters ────────────────────────────────────────
  if (p1.comboCount > 1) {
    c.textAlign = 'left';
    c.fillStyle = '#22d3ee';
    c.font = 'bold 10px monospace';
    c.fillText(`${p1.comboCount} HITS!`, 24, 46);
  }
  if (p2.comboCount > 1) {
    c.textAlign = 'right';
    c.fillStyle = '#f43f5e';
    c.font = 'bold 10px monospace';
    c.fillText(`${p2.comboCount} HITS!`, CANVAS_W - 24, 46);
  }
}

// ─────────────────────────────────────────────────────────────
//  MAIN COMPONENT
// ─────────────────────────────────────────────────────────────
export default function ShadowDuel() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [gamePhase, setGamePhase] = useState<'START' | 'FIGHT' | 'ROUND_OVER' | 'MATCH_OVER'>('START');
  const [gameMode,  setGameMode]  = useState<GameMode>('1P_CPU');
  const [p1Weapon,  setP1Weapon]  = useState<WeaponType>('KATANA');
  const [p2Weapon,  setP2Weapon]  = useState<WeaponType>('BO_STAFF');
  const [roundNumber, setRoundNumber] = useState(1);
  const [scores,    setScores]    = useState({ p1: 0, p2: 0 });
  const [bannerText, setBannerText] = useState('');

  // ── Shared mutable state (not React-reactive on purpose) ──
  const G = useRef({
    phase:       'START' as 'START' | 'FIGHT' | 'ROUND_OVER' | 'MATCH_OVER',
    mode:        '1P_CPU' as GameMode,
    timer:       ROUND_TIME,
    frameCount:  0,
    hitstop:     0,
    shake:       0,
    keys:        {} as Record<string, boolean>,
    particles:   [] as Particle[],
    trails:      [] as SlashTrail[],
    p1:          makeFighter('P1', 'SHADOW (P1)', 'KATANA',  135, 1,  '#22d3ee'),
    p2:          makeFighter('P2', 'RONIN (CPU)', 'BO_STAFF', 345, -1, '#f43f5e'),
    // callbacks set in loop so we can call React state setters
    onRoundEnd:  (_winner: 'P1' | 'P2' | 'DRAW') => {},
  });

  // ── Keyboard handler ──────────────────────────────────────
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      G.current.keys[k] = true;
      G.current.keys[e.key] = true; // preserve raw for arrow keys

      if (G.current.phase !== 'FIGHT') return;

      const p1 = G.current.p1;
      if (['IDLE','WALK','CROUCH','BLOCK'].includes(p1.state)) {
        if (k === 'j') doTriggerAttack(p1, 'FAST');
        else if (k === 'k') doTriggerAttack(p1, 'HEAVY');
        else if (k === 'l') doTriggerAttack(p1, 'SWEEP');
      }

      if (G.current.mode === '2P_LOCAL') {
        const p2 = G.current.p2;
        if (['IDLE','WALK','CROUCH','BLOCK'].includes(p2.state)) {
          if (k === ','  || e.key === '1') doTriggerAttack(p2, 'FAST');
          if (k === '.'  || e.key === '2') doTriggerAttack(p2, 'HEAVY');
          if (k === '/'  || e.key === '3') doTriggerAttack(p2, 'SWEEP');
        }
      }
    };
    const up = (e: KeyboardEvent) => {
      G.current.keys[e.key.toLowerCase()] = false;
      G.current.keys[e.key] = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup',   up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, []);

  // ── Helper: trigger attack ─────────────────────────────────
  function doTriggerAttack(fighter: Fighter, type: AttackType) {
    const attack = WEAPONS[fighter.weapon].attacks[type];
    fighter.state          = 'ATTACK';
    fighter.stateFrame     = 0;
    fighter.currentAttack  = attack;
    fighter.hasHitThisAttack = false;
    fighter.vx             = fighter.facing * (type === 'HEAVY' ? 1.8 : 0.8);
    sfx.playSlash(type === 'HEAVY', fighter.weapon);
  }

  // ── Spawn particles ────────────────────────────────────────
  function spawnSparks(x: number, y: number, color: string, count: number) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.2 + Math.random() * 3.8;
      G.current.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.2,
        life: 14 + Math.floor(Math.random() * 10),
        maxLife: 24,
        color,
        size: Math.random() > 0.5 ? 2 : 1,
      });
    }
  }

  // ── Enter dojo (new match) ─────────────────────────────────
  const enterDojo = useCallback(() => {
    const s = G.current;
    s.mode   = gameMode;
    const p2Name = gameMode === '2P_LOCAL' ? 'KAGE (P2)' : 'RONIN (CPU)';
    s.p1 = makeFighter('P1', 'SHADOW (P1)', p1Weapon, 135,  1,  '#22d3ee');
    s.p2 = makeFighter('P2', p2Name,        p2Weapon, 345, -1,  '#f43f5e');
    s.timer     = ROUND_TIME;
    s.hitstop   = 0;
    s.shake     = 0;
    s.particles = [];
    s.trails    = [];
    s.phase     = 'FIGHT';
    setScores({ p1: 0, p2: 0 });
    setRoundNumber(1);
    setBannerText('ROUND 1  —  FIGHT!');
    setGamePhase('FIGHT');
    setTimeout(() => setBannerText(''), 1300);
  }, [gameMode, p1Weapon, p2Weapon]);

  // ── Main game loop ─────────────────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf: number;

    // ── movement input helper ──
    const applyMovement = (
      f: Fighter, opp: Fighter,
      left: boolean, right: boolean, up: boolean, down: boolean
    ) => {
      if (!['IDLE','WALK','CROUCH','BLOCK'].includes(f.state)) return;
      const holdBack      = (f.facing === 1 && left)  || (f.facing === -1 && right);
      const oppAttacking  = opp.state === 'ATTACK';
      if (up && f.y >= GROUND_Y) {
        f.state = 'JUMP';
        f.vy    = JUMP_VELOCITY;
        f.vx    = (right ? 1 : left ? -1 : 0) * MOVE_SPEED;
      } else if (down) {
        f.state = holdBack && oppAttacking ? 'BLOCK' : 'CROUCH';
        f.vx    = 0;
      } else if (holdBack && oppAttacking) {
        f.state = 'BLOCK';
        f.vx    = -f.facing * (MOVE_SPEED * 0.55);
      } else if (left)  { f.state = 'WALK'; f.vx = -MOVE_SPEED; }
      else if (right)   { f.state = 'WALK'; f.vx =  MOVE_SPEED; }
      else              { f.state = 'IDLE'; f.vx = 0; }
    };

    // ── hit check ──
    const checkHit = (attacker: Fighter, defender: Fighter, atk: AttackData) => {
      const hitX = attacker.facing === 1
        ? attacker.x + atk.box.offsetX
        : attacker.x - atk.box.offsetX - atk.box.w;
      const hitY = attacker.y + atk.box.offsetY;

      const hurtW = 22;
      const hurtH = (defender.state === 'CROUCH' || defender.state === 'BLOCK') ? 36 : 54;
      const hurtX = defender.x - hurtW / 2;
      const hurtY = defender.y - hurtH;

      const hit =
        hitX              < hurtX + hurtW &&
        hitX + atk.box.w  > hurtX         &&
        hitY              < hurtY + hurtH  &&
        hitY + atk.box.h  > hurtY;

      if (!hit) return;

      attacker.hasHitThisAttack = true;
      const impactX = defender.x;
      const impactY = hitY + atk.box.h / 2;

      const isBlocking = defender.state === 'BLOCK'
        || (defender.state === 'CROUCH' && atk.low);

      if (isBlocking) {
        defender.hp = Math.max(0, defender.hp - atk.chipDamage);
        defender.vx = attacker.facing * (atk.knockbackX * 0.4);
        G.current.hitstop = 2;
        spawnSparks(impactX, impactY, '#fbbf24', 8);
        sfx.playBlock();
      } else {
        defender.hp = Math.max(0, defender.hp - atk.damage);
        defender.vx = attacker.facing * atk.knockbackX;
        defender.vy = atk.knockbackY;
        defender.stateFrame = 0;
        defender.state = atk.knockbackY < -3 ? 'KNOCKDOWN' : 'HITSTUN';
        attacker.comboCount++;
        attacker.comboTimer = 75;
        G.current.hitstop = atk.hitstop;
        G.current.shake   = atk.name === 'HEAVY' ? 5 : 2;
        spawnSparks(impactX, impactY, attacker.eyeColor, atk.name === 'HEAVY' ? 18 : 10);
        sfx.playHit(atk.name === 'HEAVY');
      }

      if (defender.hp <= 0 && G.current.phase === 'FIGHT') {
        G.current.onRoundEnd(attacker.id);
      }
    };

    // ── AI ──
    const updateAI = (ai: Fighter, player: Fighter) => {
      if (ai.aiCooldown > 0) { ai.aiCooldown--; return; }
      if (!['IDLE','WALK','CROUCH','BLOCK'].includes(ai.state)) return;

      const dist  = Math.abs(player.x - ai.x);
      const reach = WEAPONS[ai.weapon].attacks.FAST.box.w + 30;

      // Reactive block
      if (player.state === 'ATTACK' && dist < reach + 16 && Math.random() < 0.62) {
        ai.state = 'BLOCK'; ai.vx = 0; ai.aiCooldown = 10; return;
      }
      // Punish recovery
      if (
        player.state === 'ATTACK' && player.currentAttack &&
        player.stateFrame > player.currentAttack.startup + player.currentAttack.active &&
        dist < reach + 10
      ) {
        doTriggerAttack(ai, Math.random() < 0.6 ? 'FAST' : 'SWEEP');
        ai.aiCooldown = 18; return;
      }
      // Spacing
      if (dist > reach + 10) {
        ai.state = 'WALK'; ai.vx = ai.facing * (MOVE_SPEED * 0.9);
      } else if (dist < 28) {
        ai.state = 'WALK'; ai.vx = -ai.facing * (MOVE_SPEED * 0.72); ai.aiCooldown = 12;
      } else {
        ai.vx = 0;
        const r = Math.random();
        if      (r < 0.40) { doTriggerAttack(ai, 'FAST');  ai.aiCooldown = 16; }
        else if (r < 0.65) { doTriggerAttack(ai, 'SWEEP'); ai.aiCooldown = 22; }
        else if (r < 0.82) { doTriggerAttack(ai, 'HEAVY'); ai.aiCooldown = 28; }
        else               { ai.state = 'IDLE'; ai.aiCooldown = 14; }
      }
    };

    // ── fighter tick ──
    const updateFighter = (f: Fighter, opp: Fighter) => {
      f.stateFrame++;
      if (f.comboTimer > 0) { f.comboTimer--; if (f.comboTimer === 0) f.comboCount = 0; }

      // Auto-face
      if (f.y >= GROUND_Y && ['IDLE','WALK','CROUCH','BLOCK'].includes(f.state)) {
        f.facing = opp.x >= f.x ? 1 : -1;
      }

      const keys = G.current.keys;
      if (G.current.phase === 'FIGHT') {
        if (f.id === 'P1') {
          applyMovement(f, opp,
            !!keys['a'], !!keys['d'], !!keys['w'], !!keys['s']);
        } else if (G.current.mode === '2P_LOCAL') {
          applyMovement(f, opp,
            !!keys['arrowleft']  || !!keys['ArrowLeft'],
            !!keys['arrowright'] || !!keys['ArrowRight'],
            !!keys['arrowup']    || !!keys['ArrowUp'],
            !!keys['arrowdown']  || !!keys['ArrowDown']);
        } else {
          updateAI(f, opp);
        }
      }

      // Attack state machine
      if (f.state === 'ATTACK' && f.currentAttack) {
        const atk   = f.currentAttack;
        const total = atk.startup + atk.active + atk.recovery;

        // Spawn trail on first active frame
        if (f.stateFrame === atk.startup) {
          G.current.trails.push({
            x1: f.x + f.facing * 12,
            y1: atk.low ? f.y - 10 : f.y - 48,
            x2: f.x + f.facing * (16 + atk.box.w),
            y2: atk.low ? f.y - 4  : f.y - 20,
            life: 10,
            color: f.eyeColor,
          });
        }

        if (f.stateFrame >= atk.startup && f.stateFrame < atk.startup + atk.active && !f.hasHitThisAttack) {
          checkHit(f, opp, atk);
        }
        if (f.stateFrame >= total) {
          f.state = 'IDLE'; f.currentAttack = null; f.vx = 0;
        }
      } else if (f.state === 'HITSTUN') {
        if (f.stateFrame >= 16) f.state = 'IDLE';
      } else if (f.state === 'KNOCKDOWN') {
        if (f.y >= GROUND_Y && f.stateFrame >= 32) f.state = 'IDLE';
      }

      // Physics
      f.x += f.vx; f.y += f.vy;
      if (f.y < GROUND_Y) { f.vy += GRAVITY; }
      else {
        f.y = GROUND_Y; f.vy = 0;
        if (f.state === 'JUMP') f.state = 'IDLE';
      }
      if (f.y >= GROUND_Y && f.state !== 'WALK') f.vx *= 0.76;
      f.x = Math.max(28, Math.min(CANVAS_W - 28, f.x));
    };

    // ── round end callback (must be re-set each loop so closures are fresh) ──
    G.current.onRoundEnd = (winner: 'P1' | 'P2' | 'DRAW') => {
      G.current.phase = 'ROUND_OVER';
      sfx.playVoice(winner === 'P1');

      setScores((prev) => {
        const next = {
          p1: prev.p1 + (winner === 'P1' ? 1 : 0),
          p2: prev.p2 + (winner === 'P2' ? 1 : 0),
        };
        if (next.p1 >= 2 || next.p2 >= 2) {
          G.current.phase = 'MATCH_OVER';
          setGamePhase('MATCH_OVER');
          const p2Name = G.current.mode === '2P_LOCAL' ? 'P2 WINS' : 'DEFEAT';
          setBannerText(next.p1 >= 2 ? 'VICTORY — SHADOW MASTER' : `${p2Name} — FALLEN WARRIOR`);
        } else {
          setGamePhase('ROUND_OVER');
          const roundLabel = winner === 'P1' ? 'ROUND WON' : winner === 'P2' ? 'ROUND LOST' : 'TIME OVER';
          setBannerText(roundLabel);
          setTimeout(() => {
            setRoundNumber((rn) => {
              const next2 = rn + 1;
              G.current.mode = G.current.mode; // keep
              const p2n = G.current.mode === '2P_LOCAL' ? 'KAGE (P2)' : 'RONIN (CPU)';
              G.current.p1 = makeFighter('P1', 'SHADOW (P1)', G.current.p1.weapon, 135,  1,  '#22d3ee');
              G.current.p2 = makeFighter('P2', p2n,           G.current.p2.weapon, 345, -1,  '#f43f5e');
              G.current.timer    = ROUND_TIME;
              G.current.hitstop  = 0;
              G.current.shake    = 0;
              G.current.particles= [];
              G.current.trails   = [];
              G.current.phase    = 'FIGHT';
              setBannerText(`ROUND ${next2}  —  FIGHT!`);
              setGamePhase('FIGHT');
              setTimeout(() => setBannerText(''), 1300);
              return next2;
            });
          }, 2200);
        }
        return next;
      });
    };

    // ── render loop ──
    const tick = () => {
      const s = G.current;
      s.frameCount++;

      if (s.hitstop > 0) {
        s.hitstop--;
      } else {
        if (s.phase === 'FIGHT') {
          if (s.frameCount % 60 === 0 && s.timer > 0) {
            s.timer--;
            if (s.timer <= 0) {
              const w = s.p1.hp > s.p2.hp ? 'P1' : s.p2.hp > s.p1.hp ? 'P2' : 'DRAW';
              s.onRoundEnd(w);
            }
          }
          updateFighter(s.p1, s.p2);
          updateFighter(s.p2, s.p1);
        }

        s.particles.forEach(p => { p.x += p.vx; p.y += p.vy; p.vy += 0.15; p.life--; });
        s.particles = s.particles.filter(p => p.life > 0);
        s.trails.forEach(t => t.life--);
        s.trails = s.trails.filter(t => t.life > 0);
      }

      // ── draw ──
      ctx.save();
      ctx.imageSmoothingEnabled = false;

      if (s.shake > 0) {
        const dx = Math.round((Math.random() - 0.5) * s.shake * 2);
        const dy = Math.round((Math.random() - 0.5) * s.shake * 2);
        ctx.translate(dx, dy);
        s.shake = Math.max(0, s.shake - 0.4);
      }

      drawBackground(ctx, s.frameCount);
      drawShadowFighter(ctx, s.p1, s.frameCount);
      drawShadowFighter(ctx, s.p2, s.frameCount);

      // Weapon slash trails
      s.trails.forEach(t => {
        ctx.strokeStyle = t.color;
        ctx.lineWidth   = t.life > 5 ? 3 : 1;
        ctx.globalAlpha = t.life / 10;
        ctx.beginPath(); ctx.moveTo(t.x1, t.y1); ctx.lineTo(t.x2, t.y2); ctx.stroke();
        ctx.globalAlpha = 1;
      });

      // Pixel sparks
      s.particles.forEach(p => {
        ctx.fillStyle = p.color;
        ctx.globalAlpha = p.life / p.maxLife;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      });
      ctx.globalAlpha = 1;

      drawHUD(ctx, s.p1, s.p2, s.timer);

      ctx.restore();
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  // We intentionally re-run this effect only when roundNumber changes so the loop
  // captures fresh closure references. All mutable game state lives in G.current.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundNumber]);

  // ─────────────────────────────────────────────────────────
  //  RENDER
  // ─────────────────────────────────────────────────────────
  const weaponList: WeaponType[] = ['KATANA', 'BO_STAFF', 'DUAL_SAI'];

  return (
    <div
      style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'center', minHeight: '100vh',
        background: '#09090b', color: '#fdf4dc',
        fontFamily: "'Press Start 2P', ui-monospace, monospace",
        userSelect: 'none', padding: '16px',
      }}
    >
      {/* ── Top win-indicator strip ─────────────────────── */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        width: '100%', maxWidth: 960, marginBottom: 8, padding: '0 8px',
        fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ color: '#22d3ee', fontWeight: 'bold' }}>P1 WINS:</span>
          {[0, 1].map(i => (
            <span key={i} style={{
              width: 10, height: 10, display: 'inline-block',
              border: '1px solid #22d3ee',
              background: scores.p1 > i ? '#22d3ee' : 'transparent',
            }} />
          ))}
        </div>
        <div style={{ color: '#f59e0b', fontWeight: 'bold', fontSize: 9 }}>
          ROUND {roundNumber} • {gameMode === '2P_LOCAL' ? '2P LOCAL' : '1P VS CPU'}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ color: '#f43f5e', fontWeight: 'bold' }}>
            {gameMode === '2P_LOCAL' ? 'P2' : 'CPU'} WINS:
          </span>
          {[0, 1].map(i => (
            <span key={i} style={{
              width: 10, height: 10, display: 'inline-block',
              border: '1px solid #f43f5e',
              background: scores.p2 > i ? '#f43f5e' : 'transparent',
            }} />
          ))}
        </div>
      </div>

      {/* ── Canvas viewport ─────────────────────────────── */}
      <div style={{
        position: 'relative', width: '100%', maxWidth: 960,
        aspectRatio: '16/9', border: '4px solid #27272a',
        boxShadow: '0 0 40px rgba(0,0,0,0.9)', background: '#000',
        overflow: 'hidden',
      }}>
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          style={{ width: '100%', height: '100%', display: 'block', imageRendering: 'pixelated' }}
        />

        {/* Round / KO banner */}
        {bannerText && gamePhase === 'FIGHT' && (
          <div style={{
            position: 'absolute', inset: 0, display: 'flex', alignItems: 'center',
            justifyContent: 'center', pointerEvents: 'none',
          }}>
            <div style={{
              padding: '8px 24px', background: 'rgba(0,0,0,0.82)',
              borderTop: '2px solid #f59e0b', borderBottom: '2px solid #f59e0b',
              color: '#fcd34d', fontSize: 'clamp(14px,3.5vw,28px)',
              fontWeight: 900, letterSpacing: '0.15em', textTransform: 'uppercase',
            }}>
              {bannerText}
            </div>
          </div>
        )}

        {/* ── START SCREEN ───────────────────────────────── */}
        {gamePhase === 'START' && (
          <div style={{
            position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.92)',
            display: 'flex', flexDirection: 'column', alignItems: 'center',
            justifyContent: 'center', padding: 24, overflowY: 'auto',
          }}>
            <h1 style={{
              fontSize: 'clamp(22px,5vw,46px)', margin: '0 0 4px',
              background: 'linear-gradient(to bottom, #fcd34d, #dc2626)',
              WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
              letterSpacing: '-0.03em', fontWeight: 900,
            }}>
              SHADOW DUEL
            </h1>
            <p style={{ color: '#71717a', fontSize: 9, letterSpacing: '0.15em', marginBottom: 20 }}>
              SELECT MODE &amp; ARMORY BEFORE ENTERING
            </p>

            {/* Mode toggle */}
            <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
              {(['1P_CPU', '2P_LOCAL'] as GameMode[]).map(m => (
                <button key={m} onClick={() => setGameMode(m)} style={{
                  padding: '6px 16px', fontSize: 9, fontFamily: 'inherit',
                  fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase',
                  cursor: 'pointer', transition: 'all 0.15s',
                  background: gameMode === m ? '#f59e0b' : '#18181b',
                  color: gameMode === m ? '#09090b' : '#a1a1aa',
                  border: gameMode === m ? '1px solid #fef3c7' : '1px solid #3f3f46',
                }}>
                  {m === '1P_CPU' ? '1P vs CPU' : '2P LOCAL'}
                </button>
              ))}
            </div>

            {/* Weapon pickers */}
            <div style={{
              display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))',
              gap: 12, width: '100%', maxWidth: 680, marginBottom: 24,
            }}>
              {/* P1 */}
              <div style={{
                background: '#0d0d12', border: '1px solid rgba(34,211,238,0.35)',
                padding: 12, textAlign: 'left',
              }}>
                <div style={{ color: '#22d3ee', fontSize: 8, fontWeight: 700, marginBottom: 8, letterSpacing: '0.1em' }}>
                  PLAYER 1 WEAPON
                </div>
                <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                  {weaponList.map(w => (
                    <button key={w} onClick={() => setP1Weapon(w)} style={{
                      flex: 1, padding: '5px 2px', fontSize: 7, fontFamily: 'inherit',
                      fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase',
                      cursor: 'pointer',
                      background: p1Weapon === w ? '#22d3ee' : '#0a0a10',
                      color: p1Weapon === w ? '#09090b' : '#d4d4d8',
                      border: p1Weapon === w ? '1px solid #cffafe' : '1px solid #3f3f46',
                    }}>
                      {WEAPONS[w].label}
                    </button>
                  ))}
                </div>
                <p style={{ color: '#71717a', fontSize: 8, lineHeight: 1.6, margin: 0 }}>
                  {WEAPONS[p1Weapon].tagline}
                </p>
              </div>

              {/* P2 / CPU */}
              <div style={{
                background: '#0d0d12', border: '1px solid rgba(244,63,94,0.35)',
                padding: 12, textAlign: 'left',
              }}>
                <div style={{ color: '#f43f5e', fontSize: 8, fontWeight: 700, marginBottom: 8, letterSpacing: '0.1em' }}>
                  {gameMode === '2P_LOCAL' ? 'PLAYER 2 WEAPON' : 'CPU RIVAL WEAPON'}
                </div>
                <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                  {weaponList.map(w => (
                    <button key={w} onClick={() => setP2Weapon(w)} style={{
                      flex: 1, padding: '5px 2px', fontSize: 7, fontFamily: 'inherit',
                      fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase',
                      cursor: 'pointer',
                      background: p2Weapon === w ? '#f43f5e' : '#0a0a10',
                      color: p2Weapon === w ? '#fff' : '#d4d4d8',
                      border: p2Weapon === w ? '1px solid #fecdd3' : '1px solid #3f3f46',
                    }}>
                      {WEAPONS[w].label}
                    </button>
                  ))}
                </div>
                <p style={{ color: '#71717a', fontSize: 8, lineHeight: 1.6, margin: 0 }}>
                  {WEAPONS[p2Weapon].tagline}
                </p>
              </div>
            </div>

            <button onClick={enterDojo} style={{
              padding: '10px 32px', fontSize: 11, fontFamily: 'inherit',
              fontWeight: 900, letterSpacing: '0.15em', textTransform: 'uppercase',
              cursor: 'pointer', background: '#f59e0b',
              color: '#09090b', border: '2px solid #fef3c7',
              transition: 'background 0.15s',
            }}
              onMouseEnter={e => (e.currentTarget.style.background = '#fbbf24')}
              onMouseLeave={e => (e.currentTarget.style.background = '#f59e0b')}
            >
              ENTER THE DOJO
            </button>
          </div>
        )}

        {/* ── MATCH OVER SCREEN ──────────────────────────── */}
        {gamePhase === 'MATCH_OVER' && (
          <div style={{
            position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.88)',
            display: 'flex', flexDirection: 'column', alignItems: 'center',
            justifyContent: 'center', padding: 24,
          }}>
            <h2 style={{
              fontSize: 'clamp(14px,4vw,32px)', color: '#f59e0b',
              letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: 28,
            }}>
              {bannerText}
            </h2>
            <div style={{ display: 'flex', gap: 12 }}>
              <button onClick={() => {
                G.current.mode = gameMode;
                const p2n = gameMode === '2P_LOCAL' ? 'KAGE (P2)' : 'RONIN (CPU)';
                G.current.p1 = makeFighter('P1', 'SHADOW (P1)', G.current.p1.weapon, 135,  1,  '#22d3ee');
                G.current.p2 = makeFighter('P2', p2n,           G.current.p2.weapon, 345, -1,  '#f43f5e');
                G.current.timer = ROUND_TIME; G.current.hitstop = 0; G.current.shake = 0;
                G.current.particles = []; G.current.trails = []; G.current.phase = 'FIGHT';
                setScores({ p1: 0, p2: 0 }); setRoundNumber(1);
                setBannerText('ROUND 1  —  FIGHT!'); setGamePhase('FIGHT');
                setTimeout(() => setBannerText(''), 1300);
              }} style={{
                padding: '8px 24px', fontSize: 10, fontFamily: 'inherit',
                fontWeight: 900, letterSpacing: '0.12em', textTransform: 'uppercase',
                cursor: 'pointer', background: '#dc2626', color: '#fff',
                border: '2px solid #fca5a5',
              }}>
                REMATCH
              </button>
              <button onClick={() => setGamePhase('START')} style={{
                padding: '8px 24px', fontSize: 10, fontFamily: 'inherit',
                fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase',
                cursor: 'pointer', background: '#27272a', color: '#fcd34d',
                border: '1px solid #3f3f46',
              }}>
                CHANGE WEAPONS
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── Arcade controls strip ───────────────────────── */}
      <div style={{
        width: '100%', maxWidth: 960, marginTop: 10,
        display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
        gap: 8, background: 'rgba(24,24,27,0.95)',
        border: '1px solid #27272a', padding: '10px 14px', fontSize: 10,
        color: '#71717a',
      }}>
        <div>
          <span style={{ color: '#22d3ee', fontWeight: 'bold' }}>P1 · </span>
          <span style={{ color: '#fcd34d' }}>[WASD]</span> Move / Crouch / Block
        </div>
        <div>
          <span style={{ color: '#22d3ee' }}>[J]</span> Fast ·{' '}
          <span style={{ color: '#22d3ee' }}>[K]</span> Heavy ·{' '}
          <span style={{ color: '#22d3ee' }}>[L]</span> Sweep
        </div>
        {gameMode === '2P_LOCAL' ? (
          <>
            <div>
              <span style={{ color: '#f43f5e', fontWeight: 'bold' }}>P2 · </span>
              <span style={{ color: '#fcd34d' }}>[ARROWS]</span> Move / Crouch / Block
            </div>
            <div>
              <span style={{ color: '#f43f5e' }}>[,/1]</span> Fast ·{' '}
              <span style={{ color: '#f43f5e' }}>[./2]</span> Heavy ·{' '}
              <span style={{ color: '#f43f5e' }}>[//3]</span> Sweep
            </div>
          </>
        ) : (
          <div style={{ gridColumn: 'span 2' }}>
            <span style={{ color: '#f43f5e', fontWeight: 'bold' }}>CPU · </span>
            Adapts spacing · blocks incoming strikes · punishes whiffed recovery
          </div>
        )}
      </div>
    </div>
  );
}
