import { BODY_MORPH_KEYS, BODY_PRESETS, type BodyMorphKey } from '../actors/BodyMorphBaker';
import type { AutoCastProfile, BaseMeshId, FaceMode } from '../quickcast/AutoCast';
import {
  DEFAULT_SKIN_DETAILS,
  FACE_SCULPT_SLIDERS,
  SKIN_DETAIL_SLIDERS,
  listFaceSculptGroups,
} from '../quickcast/FaceSculptPresets';
import type { ReferenceImageEntry } from '../quickcast/ReferenceGallery';
import type { HairStyleOption } from '../quickcast/HairStyleSwitcher';
import type { WardrobeSlot } from '../types/actor';

export interface DetectedWardrobeSlotInfo {
  slot: WardrobeSlot;
  visible: boolean;
  color: string;
  opacity?: number;
}

export interface CastMemberOption {
  actorId: string;
  label: string;
  isUser?: boolean;
}

export interface ConfirmCastModalCallbacks {
  onConfirm: (profile: AutoCastProfile) => void;
  onResetToScan: () => AutoCastProfile;
  onImportCustomGlb: () => void;
  onSelectCastMember?: (actorId: string) => AutoCastProfile;
  onCreateCharacter?: () => void;
  onDeleteCharacter?: (actorId: string) => void;
  onSetUserCharacter?: (actorId: string) => void;
  onGetReferences?: (actorId: string) => ReferenceImageEntry[];
  onAddReference?: (actorId: string, file: File) => ReferenceImageEntry;
  onRemoveReference?: (actorId: string, refId: string) => void;
  onToggleOverlay?: (entry: ReferenceImageEntry | null, visible: boolean) => void;
  onRescanWithReferences?: (
    actorId: string,
    refs: ReferenceImageEntry[],
  ) => Promise<AutoCastProfile> | AutoCastProfile;
  onGetWardrobeSlots?: (actorId: string) => DetectedWardrobeSlotInfo[];
  onUpdateWardrobeSlot?: (
    actorId: string,
    slot: WardrobeSlot,
    patch: { visible?: boolean; color?: string; opacity?: number },
  ) => void;
  onGetFaceMorphCount?: (actorId: string) => number;
  onGetHairStyles?: (actorId: string) => HairStyleOption[];
  onChange?: (profile: AutoCastProfile, dressed: boolean) => void;
  onClose?: () => void;
}

/**
 * Multi-Character Confirm Cast Modal (PRD v1.3 §3.1):
 * - Cast Switcher strip across characters in the active chat.
 * - Per-character Reference Gallery (thumbnail switcher, Add/Remove, Re-scan, Overlay toggle).
 * - Quick Adjustments: base mesh, body preset, height, palette swatches, hair tint, face mode.
 * - Dressed <-> Underwear quick toggle.
 * - Fine-Tune Proportions (collapsed accordion).
 * - Actions: Confirm & Save, Reset, Import Custom .vrm / .glb.
 */
export class ConfirmCastModal {
  readonly root: HTMLDivElement;
  private profile: AutoCastProfile;
  private castMembers: CastMemberOption[];
  private selectedRefId: string | null = null;
  private overlayVisible = false;
  private dressed = true;
  private refScanStatus: { text: string; ok: boolean } | null = null;
  private readonly callbacks: ConfirmCastModalCallbacks;

  constructor(
    container: HTMLElement,
    initialProfile: AutoCastProfile,
    callbacks: ConfirmCastModalCallbacks,
    castMembers: CastMemberOption[] = [],
  ) {
    this.profile = structuredClone(initialProfile);
    this.castMembers =
      castMembers.length > 0
        ? castMembers
        : [{ actorId: initialProfile.actorId, label: initialProfile.actorId }];
    this.callbacks = callbacks;

    const initialRefs = this.callbacks.onGetReferences?.(this.profile.actorId) ?? [];
    this.selectedRefId = initialRefs[0]?.id ?? null;

    this.root = document.createElement('div');
    this.root.className = 'limelight-modal-backdrop';
    // Dock card to the right edge so the turntable + ReferenceOverlay stay visible on the left!
    this.root.style.cssText =
      'position:absolute;inset:0;display:flex;align-items:center;justify-content:flex-end;background:rgba(8,10,16,0.22);z-index:80;padding:12px;pointer-events:none;';

    this.render();
    container.appendChild(this.root);
  }

  private render(): void {
    this.root.innerHTML = '';

    const card = document.createElement('div');
    card.style.cssText =
      'pointer-events:auto;width:min(320px,100%);max-height:94%;overflow-y:auto;background:rgba(22,27,41,0.94);backdrop-filter:blur(12px);border:1px solid rgba(255,255,255,0.16);border-radius:14px;padding:14px;color:#eef1f7;font-size:12px;box-shadow:0 24px 64px rgba(0,0,0,0.6);';
    card.addEventListener('pointerdown', (e) => e.stopPropagation());

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;';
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

    // Multi-character Cast Switcher strip (always visible when creating/managing cast)
    if (this.callbacks.onSelectCastMember || this.callbacks.onCreateCharacter) {
      const strip = document.createElement('div');
      strip.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;margin-bottom:10px;align-items:center;';
      for (const member of this.castMembers) {
        const active = member.actorId === this.profile.actorId;
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.textContent = member.isUser ? `★ ${member.label} (User)` : member.label;
        tab.style.cssText = `padding:4px 9px;border-radius:999px;border:1px solid ${
          active ? 'rgba(130,168,255,0.6)' : member.isUser ? 'rgba(250,204,21,0.45)' : 'rgba(255,255,255,0.14)'
        };background:${active ? 'rgba(82,122,224,0.45)' : 'rgba(255,255,255,0.05)'};color:${
          member.isUser ? '#fde68a' : '#eef1f7'
        };font-size:11px;cursor:pointer;`;
        tab.addEventListener('click', () => {
          if (!this.callbacks.onSelectCastMember) return;
          this.profile = structuredClone(this.callbacks.onSelectCastMember(member.actorId));
          const refs = this.callbacks.onGetReferences?.(member.actorId) ?? [];
          this.selectedRefId = refs[0]?.id ?? null;
          this.callbacks.onToggleOverlay?.(refs[0] ?? null, this.overlayVisible);
          this.emitChange();
          this.render();
        });
        strip.appendChild(tab);
      }

      if (this.callbacks.onCreateCharacter) {
        const plusBtn = document.createElement('button');
        plusBtn.type = 'button';
        plusBtn.textContent = '+ New';
        plusBtn.style.cssText =
          'padding:4px 9px;border-radius:999px;border:1px dashed rgba(130,168,255,0.55);background:rgba(82,122,224,0.12);color:#b8d0ff;font-size:11px;cursor:pointer;';
        plusBtn.addEventListener('click', () => {
          this.dispose();
          this.callbacks.onCreateCharacter?.();
        });
        strip.appendChild(plusBtn);
      }

      if (this.castMembers.length > 1 && this.callbacks.onDeleteCharacter) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.title = `Remove ${this.profile.actorId}`;
        delBtn.textContent = '🗑';
        delBtn.style.cssText =
          'margin-left:auto;padding:3px 6px;border-radius:6px;border:1px solid rgba(255,100,100,0.35);background:rgba(200,50,50,0.18);color:#ffb4b4;font-size:11px;cursor:pointer;';
        delBtn.addEventListener('click', () => {
          const targetId = this.profile.actorId;
          this.dispose();
          this.callbacks.onDeleteCharacter?.(targetId);
        });
        strip.appendChild(delBtn);
      }

      card.appendChild(strip);

      if (this.callbacks.onSetUserCharacter) {
        const currentMember = this.castMembers.find((m) => m.actorId === this.profile.actorId);
        const isCurrentUser = Boolean(currentMember?.isUser);
        const userBtn = document.createElement('button');
        userBtn.type = 'button';
        userBtn.textContent = isCurrentUser ? '★ Designated User Character' : '☆ Set as User Character';
        userBtn.style.cssText = `width:100%;margin-bottom:8px;padding:5px 8px;border-radius:7px;border:1px solid ${
          isCurrentUser ? 'rgba(250,204,21,0.5)' : 'rgba(255,255,255,0.14)'
        };background:${isCurrentUser ? 'rgba(250,204,21,0.14)' : 'rgba(255,255,255,0.04)'};color:${
          isCurrentUser ? '#fde68a' : '#d6dceb'
        };font-size:11px;font-weight:600;cursor:pointer;`;
        userBtn.addEventListener('click', () => {
          this.castMembers = this.castMembers.map((m) => ({
            ...m,
            isUser: m.actorId === this.profile.actorId,
          }));
          this.callbacks.onSetUserCharacter?.(this.profile.actorId);
          this.render();
        });
        card.appendChild(userBtn);
      }
    }

    // Per-character Reference Gallery & Overlay toggle
    if (this.callbacks.onGetReferences) {
      const refs = this.callbacks.onGetReferences(this.profile.actorId);
      const refBox = document.createElement('div');
      refBox.style.cssText =
        'margin-bottom:10px;padding:8px;border-radius:9px;border:1px solid rgba(255,255,255,0.1);background:rgba(0,0,0,0.2);';

      const refHeader = document.createElement('div');
      refHeader.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;';
      const refTitle = document.createElement('span');
      refTitle.style.cssText = 'font-size:11px;font-weight:600;color:#b8c6e0;';
      refTitle.textContent = `References (${refs.length})`;

      const addInput = document.createElement('input');
      addInput.type = 'file';
      addInput.accept = 'image/*';
      addInput.style.display = 'none';
      addInput.addEventListener('change', () => {
        const file = addInput.files?.[0];
        if (file && this.callbacks.onAddReference) {
          const added = this.callbacks.onAddReference(this.profile.actorId, file);
          this.selectedRefId = added.id;
          this.overlayVisible = true;
          this.callbacks.onToggleOverlay?.(added, true);
          this.render();
          // Also auto-sample palette from the newly added reference image
          if (this.callbacks.onRescanWithReferences) {
            this.refScanStatus = { text: 'Analyzing with Vision LLM…', ok: true };
            this.render();
            const allRefs = this.callbacks.onGetReferences?.(this.profile.actorId) ?? [added];
            void Promise.resolve(this.callbacks.onRescanWithReferences(this.profile.actorId, allRefs)).then(
              (updated) => {
                this.profile = structuredClone(updated);
                this.emitChange();
                this.render();
              },
            );
          }
        }
        addInput.value = '';
      });

      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.textContent = '+ Add Ref';
      addBtn.style.cssText =
        'padding:2px 7px;border-radius:6px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.08);color:#e6ebf5;font-size:10px;cursor:pointer;';
      addBtn.addEventListener('click', () => addInput.click());
      refHeader.append(refTitle, addBtn, addInput);
      refBox.appendChild(refHeader);

      if (refs.length > 0) {
        const thumbRow = document.createElement('div');
        thumbRow.style.cssText = 'display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;';
        for (const entry of refs) {
          const selected = entry.id === this.selectedRefId;
          const wrap = document.createElement('div');
          wrap.style.cssText = `position:relative;flex:0 0 42px;height:42px;border-radius:6px;overflow:hidden;border:2px solid ${
            selected ? '#6f9bff' : 'rgba(255,255,255,0.14)'
          };cursor:pointer;`;
          const im = document.createElement('img');
          im.src = entry.url;
          im.alt = entry.label;
          im.style.cssText = 'width:100%;height:100%;object-fit:cover;';
          wrap.addEventListener('click', () => {
            this.selectedRefId = entry.id;
            this.callbacks.onToggleOverlay?.(entry, this.overlayVisible);
            this.render();
          });
          wrap.appendChild(im);

          if (!entry.isPrimary && this.callbacks.onRemoveReference) {
            const rm = document.createElement('button');
            rm.type = 'button';
            rm.textContent = '×';
            rm.style.cssText =
              'position:absolute;top:0;right:0;width:15px;height:15px;border:none;background:rgba(0,0,0,0.75);color:#fff;font-size:10px;line-height:1;cursor:pointer;padding:0;';
            rm.addEventListener('click', (e) => {
              e.stopPropagation();
              this.callbacks.onRemoveReference?.(this.profile.actorId, entry.id);
              const remaining = this.callbacks.onGetReferences?.(this.profile.actorId) ?? [];
              this.selectedRefId = remaining[0]?.id ?? null;
              this.callbacks.onToggleOverlay?.(remaining[0] ?? null, this.overlayVisible);
              this.render();
            });
            wrap.appendChild(rm);
          }
          thumbRow.appendChild(wrap);
        }
        refBox.appendChild(thumbRow);

        const activeRef = refs.find((r) => r.id === this.selectedRefId) ?? refs[0];
        const refActions = document.createElement('div');
        refActions.style.cssText = 'display:flex;gap:6px;margin-top:6px;';

        const overlayBtn = document.createElement('button');
        overlayBtn.type = 'button';
        overlayBtn.textContent = this.overlayVisible ? 'Hide Overlay' : 'Show Overlay';
        overlayBtn.style.cssText =
          'flex:1;padding:4px 6px;border-radius:6px;border:1px solid rgba(130,168,255,0.4);background:rgba(82,122,224,0.28);color:#eef1f7;font-size:10px;font-weight:600;cursor:pointer;';
        overlayBtn.addEventListener('click', () => {
          this.overlayVisible = !this.overlayVisible;
          this.callbacks.onToggleOverlay?.(activeRef, this.overlayVisible);
          this.render();
        });
        refActions.appendChild(overlayBtn);

        if (this.callbacks.onRescanWithReferences) {
          const rescanBtn = document.createElement('button');
          rescanBtn.type = 'button';
          rescanBtn.textContent = 'Re-scan';
          rescanBtn.style.cssText =
            'padding:4px 8px;border-radius:6px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.06);color:#d6dceb;font-size:10px;cursor:pointer;';
          rescanBtn.addEventListener('click', () => {
            rescanBtn.textContent = 'Scanning…';
            void Promise.resolve(
              this.callbacks.onRescanWithReferences!(this.profile.actorId, refs),
            ).then((updated) => {
              this.profile = structuredClone(updated);
              this.emitChange();
              this.render();
            });
          });
          refActions.appendChild(rescanBtn);
        }
        refBox.appendChild(refActions);
      }
      card.appendChild(refBox);
      if (this.refScanStatus) {
        const statusEl = document.createElement('div');
        statusEl.style.cssText = `margin-top:-6px;margin-bottom:8px;padding:4px 7px;border-radius:6px;font-size:10px;line-height:1.3;color:${
          this.refScanStatus.ok ? '#86efac' : '#fbbf24'
        };background:${
          this.refScanStatus.ok ? 'rgba(34,197,94,0.12)' : 'rgba(251,191,36,0.12)'
        };border:1px solid ${
          this.refScanStatus.ok ? 'rgba(34,197,94,0.3)' : 'rgba(251,191,36,0.3)'
        };`;
        statusEl.textContent = this.refScanStatus.text;
        card.appendChild(statusEl);
      }
    }

    // Dressed <-> Underwear toggle
    const clothToggle = document.createElement('button');
    clothToggle.type = 'button';
    clothToggle.textContent = this.dressed
      ? 'Clothing: Dressed (toggle)'
      : 'Clothing: Base / Underwear (toggle)';
    clothToggle.style.cssText =
      'width:100%;margin-bottom:10px;padding:7px;border-radius:8px;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.06);color:#e6ebf5;cursor:pointer;';
    clothToggle.addEventListener('click', () => {
      this.dressed = !this.dressed;
      clothToggle.textContent = this.dressed
        ? 'Clothing: Dressed (toggle)'
        : 'Clothing: Base / Underwear (toggle)';
      this.emitChange();
    });
    card.appendChild(clothToggle);

    // Live sub-mesh Wardrobe Slot controls (multi-layer toggling, tint, legwear opacity)
    if (this.callbacks.onGetWardrobeSlots && this.callbacks.onUpdateWardrobeSlot) {
      const slots = this.callbacks.onGetWardrobeSlots(this.profile.actorId);
      const slotBox = document.createElement('div');
      slotBox.style.cssText =
        'margin-bottom:10px;padding:8px;border-radius:9px;border:1px solid rgba(255,255,255,0.1);background:rgba(0,0,0,0.2);';
      const heading = document.createElement('div');
      heading.style.cssText = 'font-size:11px;font-weight:600;color:#b8c6e0;margin-bottom:6px;';
      heading.textContent = `Wardrobe Layers (${slots.length})`;
      slotBox.appendChild(heading);

      if (slots.length === 0) {
        const hint = document.createElement('div');
        hint.style.cssText = 'font-size:10px;color:#8f9bb4;line-height:1.4;';
        hint.textContent =
          'No separate clothing layers detected. Split clothing by material in Blender or name meshes with slot keywords (top, bottom, dress, shoes, etc.).';
        slotBox.appendChild(hint);
      } else {
        for (const info of slots) {
          const row = document.createElement('div');
          row.style.cssText = 'display:flex;align-items:center;gap:6px;margin-bottom:4px;';
          const toggle = document.createElement('input');
          toggle.type = 'checkbox';
          toggle.checked = info.visible;
          toggle.addEventListener('change', () => {
            this.callbacks.onUpdateWardrobeSlot?.(this.profile.actorId, info.slot, {
              visible: toggle.checked,
            });
            this.render();
          });
          const lbl = document.createElement('span');
          lbl.style.cssText = 'flex:1;font-size:11px;text-transform:capitalize;';
          lbl.textContent = info.slot.replace(/_/g, ' ');
          const picker = document.createElement('input');
          picker.type = 'color';
          picker.value = info.color;
          picker.style.cssText = 'width:26px;height:20px;border:none;background:none;cursor:pointer;padding:0;';
          picker.addEventListener('input', () => {
            this.callbacks.onUpdateWardrobeSlot?.(this.profile.actorId, info.slot, {
              color: picker.value,
            });
          });
          row.append(toggle, lbl, picker);
          slotBox.appendChild(row);

          if (info.slot === 'legwear') {
            const opRow = document.createElement('label');
            opRow.style.cssText = 'display:flex;align-items:center;gap:6px;margin:0 0 4px 20px;font-size:10px;color:#9aa6be;';
            opRow.textContent = 'Sheer';
            const opInput = document.createElement('input');
            opInput.type = 'range';
            opInput.min = '0.2';
            opInput.max = '1';
            opInput.step = '0.05';
            opInput.value = String(info.opacity ?? 0.65);
            opInput.style.flex = '1';
            opInput.addEventListener('input', () => {
              this.callbacks.onUpdateWardrobeSlot?.(this.profile.actorId, info.slot, {
                opacity: parseFloat(opInput.value),
              });
            });
            opRow.appendChild(opInput);
            slotBox.appendChild(opRow);
          }
        }
      }
      card.appendChild(slotBox);
    }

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
      this.makeSelect('Face Mode', ['procedural', 'portrait_map'], this.profile.faceMode, (v) => {
        this.profile.faceMode = v as FaceMode;
        this.emitChange();
      }),
    );

    // Hairstyle slider (Skyrim-style index stepper across embedded hairstyles + Bald)
    if (this.callbacks.onGetHairStyles) {
      const hairOptions = this.callbacks.onGetHairStyles(this.profile.actorId);
      const currentRaw = (this.profile.hairAsset || 'none').replace(/^hair_/i, '').toLowerCase();
      let curIdx = hairOptions.findIndex((o) => o.id.toLowerCase() === currentRaw);
      if (curIdx < 0) curIdx = 0;

      const wrap = document.createElement('label');
      wrap.style.cssText = 'display:block;margin-bottom:8px;';
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;color:#9aa6be;margin-bottom:2px;';
      const lbl = document.createElement('span');
      lbl.textContent = `Hairstyle (${Math.max(0, hairOptions.length - 1)} available)`;
      const valEl = document.createElement('span');
      valEl.style.color = '#eef1f7';
      valEl.textContent = hairOptions[curIdx]?.label ?? 'Bald';
      row.append(lbl, valEl);

      const input = document.createElement('input');
      input.type = 'range';
      input.min = '0';
      input.max = String(Math.max(0, hairOptions.length - 1));
      input.step = '1';
      input.value = String(curIdx);
      input.disabled = hairOptions.length <= 1;
      input.style.width = '100%';
      input.addEventListener('input', () => {
        const idx = parseInt(input.value, 10);
        const opt = hairOptions[idx] ?? { id: 'none', label: 'Bald' };
        valEl.textContent = opt.label;
        this.profile.hairAsset = opt.id;
        if (this.profile.modularPicks) this.profile.modularPicks.hair = opt.id;
        this.emitChange();
      });

      wrap.append(row, input);
      if (hairOptions.length <= 1) {
        const hint = document.createElement('div');
        hint.style.cssText = 'font-size:10px;color:#fbbf24;margin-top:2px;';
        hint.textContent = 'Re-upload the latest base .glb from assets/models/ to unlock 10 hairstyles.';
        wrap.appendChild(hint);
      }
      card.appendChild(wrap);
    }

    // Anime Palette Swatches (skin, blush, iris, hair)
    const colorRow = document.createElement('div');
    colorRow.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;';
    colorRow.appendChild(
      this.makeColor('Skin Tone', this.profile.palette?.skinHex ?? this.profile.complexion.baseHex, (hex) => {
        this.profile.complexion.baseHex = hex;
        if (this.profile.palette) this.profile.palette.skinHex = hex;
        this.emitChange();
      }),
    );
    colorRow.appendChild(
      this.makeColor('Hair Tint', this.profile.palette?.hairBaseHex ?? this.profile.hairTint, (hex) => {
        this.profile.hairTint = hex;
        if (this.profile.palette) this.profile.palette.hairBaseHex = hex;
        this.emitChange();
      }),
    );
    colorRow.appendChild(
      this.makeColor('Iris Color', this.profile.palette?.irisPrimaryHex ?? this.profile.eyeColor, (hex) => {
        this.profile.eyeColor = hex;
        if (this.profile.palette) this.profile.palette.irisPrimaryHex = hex;
        this.emitChange();
      }),
    );
    colorRow.appendChild(
      this.makeColor('Blush Tint', this.profile.palette?.blushHex ?? '#f2a6a6', (hex) => {
        if (this.profile.palette) this.profile.palette.blushHex = hex;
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
      const minVal =
        key === 'chest_size' || key === 'breast_size'
          ? 0
          : key === 'buttock_size'
            ? -0.5
            : -1;
      const maxVal =
        key === 'chest_size' || key === 'breast_size' || key === 'buttock_size'
          ? 2.0
          : key === 'stomach_size'
            ? 1.5
            : 1.0;
      slidersWrap.appendChild(
        this.makeRange(key.replace(/_/g, ' '), minVal, maxVal, 0.05, Math.max(minVal, current), (val) => {
          this.profile.bodyMorphs[key as BodyMorphKey] = val;
          this.emitChange();
        }),
      );
    }
    details.appendChild(slidersWrap);
    card.appendChild(details);

    // Collapsed Skyrim-style Face Sculpting accordion (grouped by feature)
    const faceDetails = document.createElement('details');
    faceDetails.style.cssText =
      'margin:10px 0;padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.1);background:rgba(0,0,0,0.2);';
    const faceSummary = document.createElement('summary');
    const faceMorphCount = this.callbacks.onGetFaceMorphCount?.(this.profile.actorId);
    faceSummary.textContent =
      typeof faceMorphCount === 'number'
        ? `Face Sculpting (${faceMorphCount}/${FACE_SCULPT_SLIDERS.length})`
        : 'Face Sculpting';
    faceSummary.style.cssText = 'cursor:pointer;font-weight:600;color:#b8c6e0;';
    faceDetails.appendChild(faceSummary);

    const faceWrap = document.createElement('div');
    faceWrap.style.marginTop = '8px';
    if (faceMorphCount === 0) {
      const warn = document.createElement('div');
      warn.style.cssText =
        'font-size:10px;color:#fbbf24;background:rgba(251,191,36,0.12);border:1px solid rgba(251,191,36,0.3);border-radius:6px;padding:6px;margin-bottom:6px;line-height:1.35;';
      warn.textContent =
        'Loaded model has 0 face-sculpt shape keys. Re-upload the latest base .glb from assets/models/ to enable facial morphing.';
      faceWrap.appendChild(warn);
    }
    if (!this.profile.faceMorphs) this.profile.faceMorphs = {};
    for (const group of listFaceSculptGroups()) {
      const gLabel = document.createElement('div');
      gLabel.textContent = group;
      gLabel.style.cssText =
        'font-size:10px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#7e92b8;margin:6px 0 4px;';
      faceWrap.appendChild(gLabel);
      for (const spec of FACE_SCULPT_SLIDERS.filter((s) => s.group === group)) {
        const cur = this.profile.faceMorphs[spec.key] ?? spec.defaultValue;
        faceWrap.appendChild(
          this.makeRange(spec.label, spec.min, spec.max, spec.step, cur, (val) => {
            this.profile.faceMorphs[spec.key] = val;
            this.emitChange();
          }),
        );
      }
    }
    faceDetails.appendChild(faceWrap);
    card.appendChild(faceDetails);

    // Collapsed Skin Details & Makeup accordion (layered onto clean, freckle-free base models)
    const skinDetailsBox = document.createElement('details');
    skinDetailsBox.style.cssText =
      'margin:10px 0;padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.1);background:rgba(0,0,0,0.2);';
    const skinSummary = document.createElement('summary');
    skinSummary.textContent = 'Skin Details & Makeup';
    skinSummary.style.cssText = 'cursor:pointer;font-weight:600;color:#b8c6e0;';
    skinDetailsBox.appendChild(skinSummary);

    const skinWrap = document.createElement('div');
    skinWrap.style.marginTop = '8px';
    if (!this.profile.skinDetails) {
      this.profile.skinDetails = { ...DEFAULT_SKIN_DETAILS };
    }
    for (const spec of SKIN_DETAIL_SLIDERS) {
      const cur = this.profile.skinDetails[spec.key] ?? DEFAULT_SKIN_DETAILS[spec.key];
      skinWrap.appendChild(
        this.makeRange(spec.label, spec.min, spec.max, spec.step, cur, (val) => {
          if (!this.profile.skinDetails) {
            this.profile.skinDetails = { ...DEFAULT_SKIN_DETAILS };
          }
          this.profile.skinDetails[spec.key] = val;
          this.emitChange();
        }),
      );
    }
    skinDetailsBox.appendChild(skinWrap);
    card.appendChild(skinDetailsBox);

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
    importBtn.textContent = 'Import Custom .vrm / .glb';
    importBtn.style.cssText =
      'width:100%;margin-top:8px;padding:6px;border:none;background:transparent;color:#8eb4ff;text-decoration:underline;cursor:pointer;';
    importBtn.addEventListener('click', () => {
      this.dispose();
      this.callbacks.onImportCustomGlb();
    });
    card.appendChild(importBtn);

    this.root.appendChild(card);
  }

  setRefScanStatus(text: string, ok: boolean): void {
    this.refScanStatus = { text, ok };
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
    this.callbacks.onToggleOverlay?.(null, false);
    this.root.remove();
    this.callbacks.onClose?.();
  }
}
