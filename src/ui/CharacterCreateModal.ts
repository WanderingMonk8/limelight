import type { BodyMorphWeights } from '../actors/BodyMorphBaker';
import {
  CHARACTER_BODY_SLIDERS,
  applySliderValuesToMorphs,
  type ScannedCharacterCandidate,
} from '../quickcast/CardScanner';

export interface ExistingCastChoice {
  actorId: string;
  displayName: string;
}

export interface CharacterCreateResult {
  mode: 'create' | 'replace';
  actorId: string;
  displayName: string;
  heightMeters: number;
  isUser: boolean;
  file: File | null;
  referenceImageFile?: File | null;
  bodyMorphs?: BodyMorphWeights;
}

export interface CharacterCreateModalOptions {
  /** Optional dropped/selected `.vrm` / `.glb` file. Null when creating without a file. */
  file?: File | null;
  existingCast: ExistingCastChoice[];
  /** Optional callback invoked when the user clicks "Scan Card". */
  onScanCard?: () => ScannedCharacterCandidate[];
  onSubmit: (result: CharacterCreateResult) => void;
  onCancel?: () => void;
}

/**
 * Generates a clean, stable `actorId` slug from a display name (used to map
 * Director actions and `custom_voice` speech segments).
 */
export function slugifyActorId(name: string, existingIds: Set<string> = new Set()): string {
  const base =
    name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'character';

  if (!existingIds.has(base)) return base;
  let n = 2;
  while (existingIds.has(`${base}_${n}`)) n++;
  return `${base}_${n}`;
}

export function suggestNameFromFile(file: File | null | undefined): string {
  if (!file) return '';
  return file.name
    .replace(/\.(vrm|glb|gltf)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Lightweight modal triggered whenever a user drags/drops a model file OR clicks
 * `+ New Character`. Allows creating & naming a new character (supporting unlimited
 * cast members) or replacing an existing character's model cleanly.
 */
export class CharacterCreateModal {
  readonly root: HTMLDivElement;
  private mode: 'create' | 'replace' = 'create';
  private selectedReplaceId: string;
  private referenceImageFile: File | null = null;
  private bodyMorphs: BodyMorphWeights = {};
  private readonly options: CharacterCreateModalOptions;

  constructor(container: HTMLElement, options: CharacterCreateModalOptions) {
    this.options = options;
    this.selectedReplaceId = options.existingCast[0]?.actorId ?? '';

    this.root = document.createElement('div');
    this.root.className = 'limelight-char-create-backdrop';
    this.root.style.cssText =
      'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(8,10,16,0.68);backdrop-filter:blur(8px);z-index:95;padding:16px;';
    this.root.addEventListener('pointerdown', (e) => e.stopPropagation());

    this.render();
    container.appendChild(this.root);
  }

  private render(): void {
    this.root.innerHTML = '';

    const card = document.createElement('div');
    card.style.cssText =
      'width:min(340px,100%);background:#161b29;border:1px solid rgba(255,255,255,0.16);border-radius:14px;padding:16px;color:#eef1f7;font-size:12px;box-shadow:0 24px 64px rgba(0,0,0,0.6);';

    const title = document.createElement('div');
    title.style.cssText = 'font-size:14px;font-weight:700;margin-bottom:4px;';
    title.textContent = this.options.file ? 'Import Model to Cast' : 'Add New Character';
    card.appendChild(title);

    const sub = document.createElement('div');
    sub.style.cssText = 'font-size:11px;color:#9aa6be;margin-bottom:12px;word-break:break-word;';
    sub.textContent = this.options.file
      ? `File: ${this.options.file.name}`
      : 'Creates a starter placeholder actor you can customize or replace with a .vrm/.glb later.';
    card.appendChild(sub);

    // Mode toggle (only offer Replace if at least one character already exists)
    if (this.options.existingCast.length > 0 && this.options.file) {
      const modeRow = document.createElement('div');
      modeRow.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:12px;';

      const makeModeBtn = (m: 'create' | 'replace', label: string) => {
        const active = this.mode === m;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = label;
        btn.style.cssText = `padding:6px 8px;border-radius:7px;border:1px solid ${
          active ? 'rgba(130,168,255,0.6)' : 'rgba(255,255,255,0.14)'
        };background:${active ? 'rgba(82,122,224,0.38)' : 'rgba(255,255,255,0.05)'};color:#eef1f7;font-size:11px;font-weight:600;cursor:pointer;`;
        btn.addEventListener('click', () => {
          this.mode = m;
          this.render();
        });
        return btn;
      };

      modeRow.append(makeModeBtn('create', '+ New Character'), makeModeBtn('replace', 'Replace Existing'));
      card.appendChild(modeRow);
    }

    const nameInput = document.createElement('input');
    const heightInput = document.createElement('input');
    const replaceSelect = document.createElement('select');

    if (this.mode === 'create') {
      const nameLabel = document.createElement('label');
      nameLabel.style.cssText = 'display:block;margin-bottom:10px;';
      const nt = document.createElement('span');
      nt.style.cssText = 'display:block;color:#9aa6be;margin-bottom:3px;';
      nt.textContent = 'Character Name (used to map speech & actions)';
      nameInput.type = 'text';
      nameInput.placeholder = 'e.g. Aria, Marcus, Elena';
      nameInput.value = suggestNameFromFile(this.options.file);
      nameInput.style.cssText =
        'width:100%;box-sizing:border-box;padding:7px 9px;border-radius:7px;border:1px solid rgba(255,255,255,0.16);background:#0f1320;color:#eef1f7;font-size:12px;';
      nameLabel.append(nt, nameInput);
      card.appendChild(nameLabel);
    } else {
      const selLabel = document.createElement('label');
      selLabel.style.cssText = 'display:block;margin-bottom:10px;';
      const st = document.createElement('span');
      st.style.cssText = 'display:block;color:#9aa6be;margin-bottom:3px;';
      st.textContent = 'Select Character to Replace';
      replaceSelect.style.cssText =
        'width:100%;box-sizing:border-box;padding:7px 9px;border-radius:7px;border:1px solid rgba(255,255,255,0.16);background:#0f1320;color:#eef1f7;font-size:12px;';
      for (const ch of this.options.existingCast) {
        const opt = document.createElement('option');
        opt.value = ch.actorId;
        opt.textContent = `${ch.displayName} (${ch.actorId})`;
        opt.selected = ch.actorId === this.selectedReplaceId;
        replaceSelect.appendChild(opt);
      }
      replaceSelect.addEventListener('change', () => {
        this.selectedReplaceId = replaceSelect.value;
      });
      selLabel.append(st, replaceSelect);
      card.appendChild(selLabel);
    }

    const hLabel = document.createElement('label');
    hLabel.style.cssText = 'display:block;margin-bottom:10px;';
    const ht = document.createElement('span');
    ht.style.cssText = 'display:block;color:#9aa6be;margin-bottom:3px;';
    ht.textContent = 'Height (meters)';
    heightInput.type = 'number';
    heightInput.min = '1.2';
    heightInput.max = '2.3';
    heightInput.step = '0.01';
    heightInput.value = '1.70';
    heightInput.style.cssText =
      'width:100%;box-sizing:border-box;padding:7px 9px;border-radius:7px;border:1px solid rgba(255,255,255,0.16);background:#0f1320;color:#eef1f7;font-size:12px;';
    hLabel.append(ht, heightInput);
    card.appendChild(hLabel);

    const userRow = document.createElement('label');
    userRow.style.cssText =
      'display:flex;align-items:center;gap:8px;margin-bottom:10px;color:#d6dceb;font-size:11px;cursor:pointer;';
    const userCheckbox = document.createElement('input');
    userCheckbox.type = 'checkbox';
    const userText = document.createElement('span');
    userText.textContent = 'Designate as User Character (persona)';
    userRow.append(userCheckbox, userText);
    card.appendChild(userRow);

    // Optional Scan Card shortcut + reference image picker
    const toolsRow = document.createElement('div');
    toolsRow.style.cssText = 'display:flex;gap:6px;margin-bottom:10px;';
    if (this.options.onScanCard && this.mode === 'create') {
      const scanBtn = document.createElement('button');
      scanBtn.type = 'button';
      scanBtn.textContent = 'Scan Card';
      scanBtn.style.cssText =
        'padding:6px 8px;border-radius:7px;border:1px solid rgba(130,168,255,0.45);background:rgba(82,122,224,0.22);color:#dbe6ff;font-size:11px;font-weight:600;cursor:pointer;';
      scanBtn.addEventListener('click', () => {
        const scanned = this.options.onScanCard?.() ?? [];
        const first = scanned[0];
        if (!first) return;
        nameInput.value = first.displayName;
        heightInput.value = first.profile.heightMeters.toFixed(2);
        userCheckbox.checked = first.isUserPersona;
        this.bodyMorphs = applySliderValuesToMorphs(this.bodyMorphs, first.profile.bodyMorphs);
      });
      toolsRow.appendChild(scanBtn);
    }

    const refLabel = document.createElement('label');
    refLabel.style.cssText =
      'flex:1;padding:6px 8px;border-radius:7px;border:1px dashed rgba(255,255,255,0.22);background:rgba(255,255,255,0.04);color:#c2cce0;font-size:11px;text-align:center;cursor:pointer;';
    refLabel.textContent = this.referenceImageFile
      ? `Ref: ${this.referenceImageFile.name}`
      : 'Import Reference Image';
    const refInput = document.createElement('input');
    refInput.type = 'file';
    refInput.accept = 'image/*';
    refInput.style.display = 'none';
    refInput.addEventListener('change', () => {
      const picked = refInput.files?.[0] ?? null;
      this.referenceImageFile = picked;
      refLabel.textContent = picked ? `Ref: ${picked.name}` : 'Import Reference Image';
    });
    refLabel.appendChild(refInput);
    toolsRow.appendChild(refLabel);
    card.appendChild(toolsRow);

    // Collapsible Skyrim-style body sliders
    const details = document.createElement('details');
    details.style.cssText = 'margin-bottom:12px;';
    const summary = document.createElement('summary');
    summary.textContent = 'Body Shape Sliders';
    summary.style.cssText = 'cursor:pointer;color:#b6c2dc;font-size:11px;font-weight:600;margin-bottom:6px;';
    details.appendChild(summary);
    for (const spec of CHARACTER_BODY_SLIDERS) {
      const row = document.createElement('label');
      row.style.cssText = 'display:grid;grid-template-columns:1fr 120px;align-items:center;gap:8px;margin-bottom:4px;font-size:10px;color:#9aa6be;';
      const lbl = document.createElement('span');
      lbl.textContent = spec.label;
      const range = document.createElement('input');
      range.type = 'range';
      range.min = String(spec.min);
      range.max = String(spec.max);
      range.step = String(spec.step);
      range.value = String(this.bodyMorphs[spec.key] ?? spec.defaultValue);
      range.addEventListener('input', () => {
        this.bodyMorphs = applySliderValuesToMorphs(this.bodyMorphs, {
          [spec.key]: parseFloat(range.value),
        });
      });
      row.append(lbl, range);
      details.appendChild(row);
    }
    card.appendChild(details);

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;';

    const submitBtn = document.createElement('button');
    submitBtn.type = 'button';
    submitBtn.textContent = this.mode === 'replace' ? 'Replace Model' : 'Add to Cast';
    submitBtn.style.cssText =
      'flex:1;padding:8px 10px;border:none;border-radius:8px;background:#4c7ae0;color:#fff;font-weight:600;cursor:pointer;';
    submitBtn.addEventListener('click', () => {
      const heightMeters = Math.max(1.2, Math.min(2.3, parseFloat(heightInput.value) || 1.7));
      const existingIds = new Set(this.options.existingCast.map((c) => c.actorId));
      if (this.mode === 'replace') {
        const chosen = this.options.existingCast.find((c) => c.actorId === this.selectedReplaceId);
        if (!chosen) return;
        this.dispose();
        this.options.onSubmit({
          mode: 'replace',
          actorId: chosen.actorId,
          displayName: chosen.displayName,
          heightMeters,
          isUser: userCheckbox.checked,
          file: this.options.file ?? null,
          referenceImageFile: this.referenceImageFile,
          bodyMorphs: { ...this.bodyMorphs },
        });
      } else {
        const displayName = nameInput.value.trim() || `Character ${this.options.existingCast.length + 1}`;
        const actorId =
          userCheckbox.checked && !existingIds.has('user')
            ? 'user'
            : slugifyActorId(displayName, existingIds);
        this.dispose();
        this.options.onSubmit({
          mode: 'create',
          actorId,
          displayName,
          heightMeters,
          isUser: userCheckbox.checked,
          file: this.options.file ?? null,
          referenceImageFile: this.referenceImageFile,
          bodyMorphs: { ...this.bodyMorphs },
        });
      }
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.style.cssText =
      'padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.18);background:transparent;color:#d6dceb;cursor:pointer;';
    cancelBtn.addEventListener('click', () => {
      this.dispose();
      this.options.onCancel?.();
    });

    actions.append(submitBtn, cancelBtn);
    card.appendChild(actions);
    this.root.appendChild(card);

    if (this.mode === 'create') {
      nameInput.focus();
      nameInput.select();
    }
  }

  dispose(): void {
    this.root.remove();
  }
}
