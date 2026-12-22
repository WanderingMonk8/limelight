import { BODY_MORPH_KEYS, BODY_PRESETS, type BodyMorphKey } from '../actors/BodyMorphBaker';
import type { AutoCastProfile, BaseMeshId, FaceMode } from '../quickcast/AutoCast';

export interface ConfirmCastModalCallbacks {
  onConfirm: (profile: AutoCastProfile) => void;
  onResetToScan: () => AutoCastProfile;
  onImportCustomGlb: () => void;
  onChange?: (profile: AutoCastProfile, dressed: boolean) => void;
  onClose?: () => void;
}

/**
 * Lightweight Post-Scan Confirm Cast modal (PRD Section 3.1):
 * - Quick Adjustments (visible): Base mesh, body preset, height, complexion, hair tint, face mode.
 * - Dressed <-> Underwear quick toggle.
 * - Fine-Tune Proportions (collapsed accordion) for individual body morph sliders.
 * - Actions: Confirm & Save, Reset to Scan, Import Custom .glb Instead.
 */
export class ConfirmCastModal {
  readonly root: HTMLDivElement;
  private profile: AutoCastProfile;
  private dressed = true;
  private readonly callbacks: ConfirmCastModalCallbacks;

  constructor(
    container: HTMLElement,
    initialProfile: AutoCastProfile,
    callbacks: ConfirmCastModalCallbacks,
  ) {
    this.profile = structuredClone(initialProfile);
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.className = 'limelight-modal-backdrop';
    this.root.style.cssText =
      'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(8,10,16,0.68);backdrop-filter:blur(8px);z-index:80;padding:16px;';

    this.render();
    container.appendChild(this.root);
  }

  private render(): void {
    this.root.innerHTML = '';

    const card = document.createElement('div');
    card.style.cssText =
      'width:min(360px,100%);max-height:92%;overflow-y:auto;background:#161b29;border:1px solid rgba(255,255,255,0.16);border-radius:14px;padding:16px;color:#eef1f7;font-size:12px;box-shadow:0 24px 64px rgba(0,0,0,0.6);';

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;';
    const title = document.createElement('div');
    title.style.cssText = 'font-size:14px;font-weight:700;';
    title.textContent = `Confirm Cast — ${this.profile.actorId}`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.style.cssText =
      'background:none;border:none;color:#9aa6be;font-size:20px;cursor:pointer;line-height:1;';
    closeBtn.addEventListener('click', () => this.dispose());
    header.append(title, closeBtn);
    card.appendChild(header);

    // Dressed <-> Underwear toggle
    const clothToggle = document.createElement('button');
    clothToggle.type = 'button';
    clothToggle.textContent = this.dressed ? 'Clothing: Dressed (toggle)' : 'Clothing: Base / Underwear (toggle)';
    clothToggle.style.cssText =
      'width:100%;margin-bottom:10px;padding:7px;border-radius:8px;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.06);color:#e6ebf5;cursor:pointer;';
    clothToggle.addEventListener('click', () => {
      this.dressed = !this.dressed;
      clothToggle.textContent = this.dressed ? 'Clothing: Dressed (toggle)' : 'Clothing: Base / Underwear (toggle)';
      this.emitChange();
    });
    card.appendChild(clothToggle);

    // Base mesh select
    card.appendChild(
      this.makeSelect('Base Mesh', ['fem_base', 'masc_base', 'neutral_base'], this.profile.baseMesh, (v) => {
        this.profile.baseMesh = v as BaseMeshId;
        this.emitChange();
      }),
    );

    // Body preset select
    card.appendChild(
      this.makeSelect('Body Preset', Object.keys(BODY_PRESETS), this.profile.bodyPreset, (v) => {
        this.profile.bodyPreset = v;
        const preset = BODY_PRESETS[v];
        if (preset) {
          this.profile.bodyMorphs = { ...preset.morphs } as Record<string, number>;
          this.profile.heightMeters = preset.defaultHeightMeters;
        }
        this.emitChange();
        this.render();
      }),
    );

    // Height slider
    card.appendChild(
      this.makeRange('Height (m)', 1.35, 2.15, 0.01, this.profile.heightMeters, (v) => {
        this.profile.heightMeters = v;
        this.emitChange();
      }),
    );

    // Face mode select
    card.appendChild(
      this.makeSelect('Face Mode', ['portrait_map', 'procedural'], this.profile.faceMode, (v) => {
        this.profile.faceMode = v as FaceMode;
        this.emitChange();
      }),
    );

    // Skin complexion & hair tint swatches
    const colorRow = document.createElement('div');
    colorRow.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;';
    colorRow.appendChild(
      this.makeColor('Skin Tone', this.profile.complexion.baseHex, (hex) => {
        this.profile.complexion.baseHex = hex;
        this.emitChange();
      }),
    );
    colorRow.appendChild(
      this.makeColor('Hair Tint', this.profile.hairTint, (hex) => {
        this.profile.hairTint = hex;
        this.emitChange();
      }),
    );
    card.appendChild(colorRow);

    // Collapsed Fine-Tune Proportions accordion
    const details = document.createElement('details');
    details.style.cssText =
      'margin:10px 0;padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.1);background:rgba(0,0,0,0.2);';
    const summary = document.createElement('summary');
    summary.textContent = 'Fine-Tune Proportions';
    summary.style.cssText = 'cursor:pointer;font-weight:600;color:#b8c6e0;';
    details.appendChild(summary);

    const slidersWrap = document.createElement('div');
    slidersWrap.style.marginTop = '8px';
    for (const key of BODY_MORPH_KEYS) {
      const current = this.profile.bodyMorphs[key] ?? 0;
      slidersWrap.appendChild(
        this.makeRange(key.replace(/_/g, ' '), -1, 1, 0.05, current, (val) => {
          this.profile.bodyMorphs[key as BodyMorphKey] = val;
          this.emitChange();
        }),
      );
    }
    details.appendChild(slidersWrap);
    card.appendChild(details);

    // Action buttons
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;margin-top:12px;';
    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.textContent = 'Confirm & Save';
    confirmBtn.style.cssText =
      'flex:1;padding:8px 10px;border:none;border-radius:8px;background:#4c7ae0;color:#fff;font-weight:600;cursor:pointer;';
    confirmBtn.addEventListener('click', () => {
      this.profile.confirmed = true;
      this.callbacks.onConfirm(structuredClone(this.profile));
      this.dispose();
    });

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.textContent = 'Reset';
    resetBtn.style.cssText =
      'padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.18);background:transparent;color:#d6dceb;cursor:pointer;';
    resetBtn.addEventListener('click', () => {
      this.profile = structuredClone(this.callbacks.onResetToScan());
      this.emitChange();
      this.render();
    });

    actions.append(confirmBtn, resetBtn);
    card.appendChild(actions);

    const importBtn = document.createElement('button');
    importBtn.type = 'button';
    importBtn.textContent = 'Import Custom .glb Instead';
    importBtn.style.cssText =
      'width:100%;margin-top:8px;padding:6px;border:none;background:transparent;color:#8eb4ff;text-decoration:underline;cursor:pointer;';
    importBtn.addEventListener('click', () => {
      this.dispose();
      this.callbacks.onImportCustomGlb();
    });
    card.appendChild(importBtn);

    this.root.appendChild(card);
  }

  private emitChange(): void {
    this.callbacks.onChange?.(structuredClone(this.profile), this.dressed);
  }

  private makeSelect(
    label: string,
    options: string[],
    value: string,
    onChange: (v: string) => void,
  ): HTMLLabelElement {
    const wrap = document.createElement('label');
    wrap.style.cssText = 'display:block;margin-bottom:8px;';
    const txt = document.createElement('span');
    txt.style.cssText = 'display:block;margin-bottom:3px;color:#9aa6be;';
    txt.textContent = label;
    const sel = document.createElement('select');
    sel.style.cssText =
      'width:100%;padding:6px 8px;border-radius:7px;border:1px solid rgba(255,255,255,0.14);background:#0f1320;color:#eef1f7;';
    for (const opt of options) {
      const o = document.createElement('option');
      o.value = opt;
      o.textContent = opt.replace(/_/g, ' ');
      o.selected = opt === value;
      sel.appendChild(o);
    }
    sel.addEventListener('change', () => onChange(sel.value));
    wrap.append(txt, sel);
    return wrap;
  }

  private makeRange(
    label: string,
    min: number,
    max: number,
    step: number,
    value: number,
    onChange: (v: number) => void,
  ): HTMLLabelElement {
    const wrap = document.createElement('label');
    wrap.style.cssText = 'display:block;margin-bottom:8px;';
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;justify-content:space-between;color:#9aa6be;margin-bottom:2px;';
    const nameEl = document.createElement('span');
    nameEl.textContent = label;
    const valEl = document.createElement('span');
    valEl.textContent = value.toFixed(2);
    row.append(nameEl, valEl);

    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);
    input.style.width = '100%';
    input.addEventListener('input', () => {
      const n = parseFloat(input.value);
      valEl.textContent = n.toFixed(2);
      onChange(n);
    });
    wrap.append(row, input);
    return wrap;
  }

  private makeColor(label: string, value: string, onChange: (hex: string) => void): HTMLLabelElement {
    const wrap = document.createElement('label');
    wrap.style.cssText = 'display:block;';
    const txt = document.createElement('span');
    txt.style.cssText = 'display:block;margin-bottom:3px;color:#9aa6be;';
    txt.textContent = label;
    const input = document.createElement('input');
    input.type = 'color';
    input.value = value;
    input.style.cssText = 'width:100%;height:28px;border:none;border-radius:6px;background:none;cursor:pointer;';
    input.addEventListener('input', () => onChange(input.value));
    wrap.append(txt, input);
    return wrap;
  }

  dispose(): void {
    this.root.remove();
    this.callbacks.onClose?.();
  }
}
