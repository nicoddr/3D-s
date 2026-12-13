import { DIE_PRESETS, getPresetById } from '../presets.js';
import { loadEmoticonFromFile } from '../emoticons.js';

const PRESET_SHORT_LABELS = {
  porcelain: 'Porcelain',
  crystal: 'Crystal',
  obsidian: 'Obsidian',
  gold: 'Gold',
  acrylic: 'Acrylic',
};

export class GlassUI {
  constructor({
    emoticons,
    initialState,
    onRoll,
    onConfigChange,
    onPreviewFace,
    onDrawerToggle,
    onMuteToggle,
    onHapticsToggle,
    onUiInteract,
  }) {
    this.emoticons = emoticons;
    this.state = {
      presetId: initialState.presetId,
      displayMode: initialState.displayMode,
      singleFaces: new Map(initialState.singleFaces),
      pipFaces: new Map(initialState.pipFaces),
      muted: Boolean(initialState.muted),
      hapticsEnabled: initialState.hapticsEnabled !== false,
    };

    this.callbacks = {
      onRoll,
      onConfigChange,
      onPreviewFace,
      onDrawerToggle,
      onMuteToggle,
      onHapticsToggle,
      onUiInteract,
    };

    this.drawerOpen = false;
    this.isRolling = false;
    this.currentFaceNumber = 6;
    this.selectedTarget = initialState.displayMode === 'pips' ? 'all' : 6;

    this.#bindElements();
    this.#renderPresets();
    this.#renderFaceTabs();
    this.#renderEmoticonGrid();
    this.#syncSegmentedMode();
    this.#syncMuteButton();
    this.#syncHapticsSwitch();
    this.setResult(6, false);
    this.#attachEvents();
  }

  #bindElements() {
    this.rollBtn = document.getElementById('roll-btn');
    this.chooseDieBtn = document.getElementById('choose-die-btn');
    this.closeDrawerBtn = document.getElementById('close-drawer-btn');
    this.drawerEl = document.getElementById('customizer-drawer');
    this.muteBtn = document.getElementById('mute-btn');
    this.muteIconOn = document.getElementById('mute-icon-on');
    this.muteIconOff = document.getElementById('mute-icon-off');

    this.quickModeBtn = document.getElementById('quick-mode-btn');
    this.quickModeLabel = document.getElementById('quick-mode-label');

    this.resultPill = document.getElementById('result-pill');
    this.resultThumb = document.getElementById('result-thumb');
    this.resultKicker = document.getElementById('result-kicker');
    this.resultLabel = document.getElementById('result-label');

    this.presetListEl = document.getElementById('preset-list');
    this.activePresetNameEl = document.getElementById('active-preset-name');
    this.segmentedControl = document.querySelector('.segmented-control');
    this.segmentedOptions = Array.from(document.querySelectorAll('.segmented-option'));
    this.faceTabsEl = document.getElementById('face-tabs');
    this.emoticonGridEl = document.getElementById('emoticon-grid');
    this.shuffleBtn = document.getElementById('shuffle-btn');
    this.addEmoticonBtn = document.getElementById('add-emoticon-btn');
    this.addEmoticonInput = document.getElementById('add-emoticon-input');
    this.hapticsSwitch = document.getElementById('haptics-switch');
  }

  #attachEvents() {
    this.rollBtn.addEventListener('click', () => {
      this.callbacks.onUiInteract?.();
      this.callbacks.onRoll?.();
    });

    this.chooseDieBtn.addEventListener('click', () => {
      this.callbacks.onUiInteract?.();
      this.setDrawerOpen(!this.drawerOpen);
    });

    this.closeDrawerBtn.addEventListener('click', () => {
      this.callbacks.onUiInteract?.();
      this.setDrawerOpen(false);
    });

    this.muteBtn.addEventListener('click', () => {
      this.state.muted = !this.state.muted;
      this.#syncMuteButton();
      this.callbacks.onMuteToggle?.(this.state.muted);
      if (!this.state.muted) {
        this.callbacks.onUiInteract?.();
      }
    });

    this.quickModeBtn.addEventListener('click', () => {
      this.callbacks.onUiInteract?.();
      const nextMode = this.state.displayMode === 'single' ? 'pips' : 'single';
      this.#setDisplayMode(nextMode);
    });

    for (const btn of this.segmentedOptions) {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode;
        if (mode && mode !== this.state.displayMode) {
          this.callbacks.onUiInteract?.();
          this.#setDisplayMode(mode);
        }
      });
    }

    this.shuffleBtn.addEventListener('click', () => {
      this.callbacks.onUiInteract?.();
      this.#shuffleFaces();
    });

    this.addEmoticonBtn?.addEventListener('click', () => {
      this.callbacks.onUiInteract?.();
      this.addEmoticonInput?.click();
    });

    this.addEmoticonInput?.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (files.length === 0) return;

      const added = (await Promise.all(files.map((f) => loadEmoticonFromFile(f)))).filter(Boolean);
      if (added.length === 0) return;

      this.emoticons.push(...added);
      this.#assignEmoticon(added[0].id);
    });

    this.hapticsSwitch?.addEventListener('click', () => {
      this.state.hapticsEnabled = !this.state.hapticsEnabled;
      this.#syncHapticsSwitch();
      this.callbacks.onHapticsToggle?.(this.state.hapticsEnabled);
      this.callbacks.onUiInteract?.();
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !e.repeat) {
        const tag = document.activeElement?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && document.activeElement !== this.rollBtn) {
          e.preventDefault();
          this.callbacks.onUiInteract?.();
          this.callbacks.onRoll?.();
        }
      } else if (e.key === 'Escape' && this.drawerOpen) {
        this.setDrawerOpen(false);
      } else if ((e.key === 'm' || e.key === 'M') && !e.metaKey && !e.ctrlKey) {
        this.muteBtn.click();
      }
    });
  }

  getActiveFaceMap() {
    const map = new Map();
    const source = this.state.displayMode === 'pips' ? this.state.pipFaces : this.state.singleFaces;
    for (let f = 1; f <= 6; f++) {
      const id = source.get(f);
      const emot = this.emoticons.find((e) => e.id === id) || this.emoticons[0];
      map.set(f, emot);
    }
    return map;
  }

  getSerializableState() {
    const mapToObj = (m) => {
      const o = {};
      for (const [k, v] of m.entries()) o[k] = v;
      return o;
    };
    return {
      presetId: this.state.presetId,
      displayMode: this.state.displayMode,
      singleFaces: mapToObj(this.state.singleFaces),
      pipFaces: mapToObj(this.state.pipFaces),
      muted: this.state.muted,
      hapticsEnabled: this.state.hapticsEnabled,
    };
  }

  setDrawerOpen(open) {
    this.drawerOpen = Boolean(open);
    this.drawerEl.classList.toggle('is-open', this.drawerOpen);
    this.drawerEl.setAttribute('aria-hidden', String(!this.drawerOpen));
    this.chooseDieBtn.setAttribute('aria-expanded', String(this.drawerOpen));
    this.callbacks.onDrawerToggle?.(this.drawerOpen);
  }

  setRolling(rolling) {
    this.isRolling = Boolean(rolling);
    this.rollBtn.classList.toggle('is-rolling', this.isRolling);
    this.rollBtn.disabled = this.isRolling;
    this.resultPill.classList.toggle('is-rolling', this.isRolling);
    if (this.isRolling) {
      this.resultKicker.textContent = 'Rolling';
      this.resultLabel.textContent = 'In Motion…';
    }
  }

  setResult(faceNumber, fromRoll = true) {
    this.currentFaceNumber = faceNumber;
    const faceMap = this.getActiveFaceMap();
    const emot = faceMap.get(faceNumber) || this.emoticons[0];
    if (emot) {
      this.resultThumb.src = emot.url;
      this.resultThumb.alt = emot.label;
    }

    this.resultKicker.textContent = fromRoll ? `Rolled ${faceNumber}` : `Face ${faceNumber}`;
    if (this.state.displayMode === 'pips') {
      this.resultLabel.textContent = emot ? `${faceNumber}× ${emot.label}` : `Pip ${faceNumber}`;
    } else {
      this.resultLabel.textContent = emot ? emot.label : `Face ${faceNumber}`;
    }
  }

  #syncMuteButton() {
    this.muteBtn.setAttribute('aria-pressed', String(this.state.muted));
    const label = this.state.muted ? 'Unmute sound (M)' : 'Mute sound (M)';
    this.muteBtn.setAttribute('aria-label', label);
    this.muteBtn.setAttribute('title', label);
    this.muteIconOn.hidden = this.state.muted;
    this.muteIconOff.hidden = !this.state.muted;
  }

  #syncHapticsSwitch() {
    if (!this.hapticsSwitch) return;
    this.hapticsSwitch.setAttribute('aria-checked', String(this.state.hapticsEnabled));
  }

  #syncSegmentedMode() {
    const isPips = this.state.displayMode === 'pips';
    this.segmentedControl.classList.toggle('is-pips', isPips);
    for (const btn of this.segmentedOptions) {
      btn.setAttribute('aria-selected', String(btn.dataset.mode === this.state.displayMode));
    }
    this.quickModeLabel.textContent = isPips ? 'Pips' : 'Single';
  }

  #setDisplayMode(mode) {
    this.state.displayMode = mode;
    if (mode === 'pips') {
      this.selectedTarget = 'all';
    } else if (this.selectedTarget === 'all') {
      this.selectedTarget = this.currentFaceNumber || 6;
    }
    this.#syncSegmentedMode();
    this.#renderFaceTabs();
    this.#renderEmoticonGrid();
    this.setResult(this.currentFaceNumber, false);
    this.#emitConfigChange();
  }

  #renderPresets() {
    this.presetListEl.innerHTML = '';
    const active = getPresetById(this.state.presetId);
    this.activePresetNameEl.textContent = active.name;

    for (const preset of DIE_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `preset-btn${preset.id === this.state.presetId ? ' is-active' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(preset.id === this.state.presetId));
      btn.setAttribute('title', `${preset.name} — ${preset.subtitle}`);

      const swatch = document.createElement('span');
      swatch.className = 'preset-swatch';
      swatch.style.background = preset.swatchBg;
      swatch.style.border = `1px solid ${preset.swatchBorder}`;

      const name = document.createElement('span');
      name.className = 'preset-short';
      name.textContent = PRESET_SHORT_LABELS[preset.id] || preset.name;

      btn.append(swatch, name);
      btn.addEventListener('click', () => {
        if (this.state.presetId === preset.id) return;
        this.callbacks.onUiInteract?.();
        this.state.presetId = preset.id;
        this.#renderPresets();
        this.#emitConfigChange();
      });

      this.presetListEl.appendChild(btn);
    }
  }

  #renderFaceTabs() {
    this.faceTabsEl.innerHTML = '';
    const activeMap = this.getActiveFaceMap();

    const makeTab = (targetValue, labelText, thumbUrl) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isActive = this.selectedTarget === targetValue;
      btn.className = `face-tab${isActive ? ' is-active' : ''}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(isActive));
      btn.setAttribute(
        'title',
        targetValue === 'all' ? 'Apply selected emoticon to all 6 faces' : `Customize face ${targetValue}`,
      );

      if (thumbUrl) {
        const img = document.createElement('img');
        img.className = 'face-tab-thumb';
        img.src = thumbUrl;
        img.alt = '';
        btn.appendChild(img);
      }

      const span = document.createElement('span');
      span.textContent = labelText;
      btn.appendChild(span);

      btn.addEventListener('click', () => {
        this.callbacks.onUiInteract?.();
        this.selectedTarget = targetValue;
        this.#renderFaceTabs();
        this.#renderEmoticonGrid();
        if (typeof targetValue === 'number') {
          this.callbacks.onPreviewFace?.(targetValue);
          this.setResult(targetValue, false);
        }
      });
      return btn;
    };

    this.faceTabsEl.appendChild(makeTab('all', 'All', null));
    for (let f = 1; f <= 6; f++) {
      const emot = activeMap.get(f);
      this.faceTabsEl.appendChild(makeTab(f, String(f), emot?.url));
    }
  }

  #getSelectedEmoticonId() {
    const store = this.state.displayMode === 'pips' ? this.state.pipFaces : this.state.singleFaces;
    if (this.selectedTarget === 'all') {
      const values = Array.from(store.values());
      const allSame = values.every((v) => v === values[0]);
      return allSame ? values[0] : null;
    }
    return store.get(this.selectedTarget) || null;
  }

  #renderEmoticonGrid() {
    this.emoticonGridEl.innerHTML = '';
    const selectedId = this.#getSelectedEmoticonId();

    for (const emot of this.emoticons) {
      const card = document.createElement('button');
      card.type = 'button';
      const isSelected = selectedId === emot.id;
      card.className = `emoticon-card${isSelected ? ' is-selected' : ''}`;
      card.setAttribute('role', 'option');
      card.setAttribute('aria-selected', String(isSelected));
      card.setAttribute('title', `Apply ${emot.label}`);

      const img = document.createElement('img');
      img.className = 'emoticon-img';
      img.src = emot.url;
      img.alt = emot.label;
      img.loading = 'lazy';

      const name = document.createElement('span');
      name.className = 'emoticon-name';
      name.textContent = emot.label;

      card.append(img, name);
      card.addEventListener('click', () => {
        this.callbacks.onUiInteract?.();
        this.#assignEmoticon(emot.id);
      });

      this.emoticonGridEl.appendChild(card);
    }
  }

  #assignEmoticon(emotId) {
    const store = this.state.displayMode === 'pips' ? this.state.pipFaces : this.state.singleFaces;
    if (this.selectedTarget === 'all') {
      for (let f = 1; f <= 6; f++) store.set(f, emotId);
    } else {
      store.set(this.selectedTarget, emotId);
      this.callbacks.onPreviewFace?.(this.selectedTarget);
    }

    this.#renderFaceTabs();
    this.#renderEmoticonGrid();
    this.setResult(this.currentFaceNumber, false);
    this.#emitConfigChange();
  }

  #shuffleFaces() {
    if (this.emoticons.length === 0) return;
    const pool = [...this.emoticons];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    const store = this.state.displayMode === 'pips' ? this.state.pipFaces : this.state.singleFaces;
    for (let f = 1; f <= 6; f++) {
      const chosen = pool[(f - 1) % pool.length];
      store.set(f, chosen.id);
    }

    this.#renderFaceTabs();
    this.#renderEmoticonGrid();
    this.setResult(this.currentFaceNumber, false);
    this.#emitConfigChange();
  }

  #emitConfigChange() {
    this.callbacks.onConfigChange?.({
      presetId: this.state.presetId,
      displayMode: this.state.displayMode,
      faceEmoticons: this.getActiveFaceMap(),
      serializable: this.getSerializableState(),
    });
  }
}
