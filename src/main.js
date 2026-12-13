import './styles.css';
import { loadEmoticonLibrary } from './emoticons.js';
import { getPresetById } from './presets.js';
import { DiceScene } from './scene/DiceScene.js';
import { SoundEngine } from './audio/soundEngine.js';
import { hapticImpact, hapticRoll, hapticSettle, hapticTick, setHapticsEnabled } from './audio/haptics.js';
import { GlassUI } from './ui/GlassUI.js';

const STORAGE_KEY = 'studio3dDice.v1';

function buildInitialState(emoticons) {
  const validIds = new Set(emoticons.map((e) => e.id));
  const fallbackAt = (idx) => emoticons[idx % emoticons.length]?.id || '';

  // Curate crisp initial defaults: 6 distinct emoticons for single mode, 1 iconic emoticon for pips
  const singleFaces = new Map();
  const pipFaces = new Map();

  // Order faces so top (6), front-left (3), front-right (2) showcase distinct faces right on load
  const defaultSingleOrder = [
    fallbackAt(0), // 1
    fallbackAt(3), // 2 (front-right)
    fallbackAt(6), // 3 (front-left)
    fallbackAt(1), // 4
    fallbackAt(5), // 5
    fallbackAt(8), // 6 (top hero)
  ];

  for (let f = 1; f <= 6; f++) {
    singleFaces.set(f, defaultSingleOrder[f - 1]);
    pipFaces.set(f, fallbackAt(5)); // Heart Eyes / iconic sticker default for pips
  }

  let presetId = 'porcelain';
  let displayMode = 'single';
  let muted = false;
  let hapticsEnabled = true;

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved.presetId) presetId = getPresetById(saved.presetId).id;
      if (saved.displayMode === 'single' || saved.displayMode === 'pips') {
        displayMode = saved.displayMode;
      }
      if (typeof saved.muted === 'boolean') muted = saved.muted;
      if (typeof saved.hapticsEnabled === 'boolean') hapticsEnabled = saved.hapticsEnabled;

      if (saved.singleFaces) {
        for (let f = 1; f <= 6; f++) {
          const id = saved.singleFaces[f];
          if (id && validIds.has(id)) singleFaces.set(f, id);
        }
      }
      if (saved.pipFaces) {
        for (let f = 1; f <= 6; f++) {
          const id = saved.pipFaces[f];
          if (id && validIds.has(id)) pipFaces.set(f, id);
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }

  return { presetId, displayMode, singleFaces, pipFaces, muted, hapticsEnabled };
}

function saveState(serializable) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
  } catch {
    // Ignore storage quota/privacy errors
  }
}

async function bootstrap() {
  const canvas = document.getElementById('dice-canvas');
  const emoticons = await loadEmoticonLibrary();
  const initialState = buildInitialState(emoticons);

  const sound = new SoundEngine();
  sound.setMuted(initialState.muted);
  setHapticsEnabled(initialState.hapticsEnabled);

  let ui;

  const scene = new DiceScene({
    canvas,
    onRollStart: () => {
      sound.unlock();
      sound.playWhoosh();
      hapticRoll();
      ui?.setRolling(true);
    },
    onImpact: (intensity, audioProfile) => {
      sound.playImpact(intensity, audioProfile);
      hapticImpact(intensity);
    },
    onRollComplete: (winningFace) => {
      sound.playSettleChime();
      hapticSettle();
      ui?.setRolling(false);
      ui?.setResult(winningFace, true);
    },
  });

  ui = new GlassUI({
    emoticons,
    initialState,
    onRoll: () => {
      scene.roll();
    },
    onConfigChange: ({ presetId, displayMode, faceEmoticons, serializable }) => {
      scene.applyConfiguration({ presetId, displayMode, faceEmoticons });
      saveState(serializable);
    },
    onPreviewFace: (faceNumber) => {
      scene.previewFace(faceNumber);
    },
    onDrawerToggle: (open) => {
      scene.setDrawerOpen(open);
    },
    onMuteToggle: (muted) => {
      sound.setMuted(muted);
      saveState(ui.getSerializableState());
    },
    onHapticsToggle: (enabled) => {
      setHapticsEnabled(enabled);
      saveState(ui.getSerializableState());
    },
    onUiInteract: () => {
      sound.unlock();
      sound.playUiTick();
      hapticTick();
    },
  });

  scene.applyConfiguration({
    presetId: initialState.presetId,
    displayMode: initialState.displayMode,
    faceEmoticons: ui.getActiveFaceMap(),
  });
}

bootstrap();
