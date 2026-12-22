import {
  createDefaultOverlayTransform,
  type OverlayTransformState,
  type ReferenceGallery,
  type ReferenceImageEntry,
} from '../quickcast/ReferenceGallery';

/**
 * Pure web UI click-through reference tracing overlay layered directly over the
 * Three.js `<canvas>`. Never rendered into the 3D scene or exported in PNG snapshots.
 */
export class ReferenceOverlay {
  readonly layer: HTMLDivElement;
  readonly img: HTMLImageElement;
  readonly toolbar: HTMLDivElement;

  private readonly gallery: ReferenceGallery;
  private activeRef: ReferenceImageEntry | null = null;
  private visible = false;
  private locked = true; // Click-through enabled by default so turntable orbit works immediately
  private transform: OverlayTransformState = createDefaultOverlayTransform();

  private readonly lockBtn: HTMLButtonElement;
  private readonly opacitySlider: HTMLInputElement;
  private readonly rotateSlider: HTMLInputElement;
  private readonly flipHBtn: HTMLButtonElement;
  private readonly flipVBtn: HTMLButtonElement;

  constructor(stageHost: HTMLElement, gallery: ReferenceGallery) {
    this.gallery = gallery;

    // Floating image container — completely outside WebGL canvas
    this.layer = document.createElement('div');
    this.layer.className = 'limelight-ref-overlay';
    this.layer.style.cssText =
      'display:none;position:absolute;inset:0;overflow:hidden;z-index:18;align-items:center;justify-content:center;pointer-events:none;touch-action:none;';

    this.img = document.createElement('img');
    this.img.draggable = false;
    this.img.alt = 'Reference overlay';
    this.img.style.cssText =
      'max-width:90%;max-height:90%;object-fit:contain;transform-origin:center center;user-select:none;will-change:transform,opacity;';
    this.layer.appendChild(this.img);

    // Compact toolbar floating at top-left of viewport when overlay is active
    this.toolbar = document.createElement('div');
    this.toolbar.className = 'limelight-ref-toolbar';
    this.toolbar.style.cssText =
      'display:none;position:absolute;left:12px;bottom:58px;z-index:38;gap:6px;flex-wrap:wrap;align-items:center;padding:6px 8px;border-radius:9px;border:1px solid rgba(255,255,255,0.16);background:rgba(15,19,30,0.86);backdrop-filter:blur(10px);color:#e2e8f0;font-size:11px;pointer-events:auto;';
    this.toolbar.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.toolbar.addEventListener('click', (e) => e.stopPropagation());

    this.lockBtn = this.makeBtn('Locked (Click-Through)', () => {
      this.setLocked(!this.locked);
    });

    const opLabel = document.createElement('label');
    opLabel.style.cssText = 'display:inline-flex;align-items:center;gap:4px;';
    opLabel.textContent = 'α';
    this.opacitySlider = document.createElement('input');
    this.opacitySlider.type = 'range';
    this.opacitySlider.min = '0.1';
    this.opacitySlider.max = '1';
    this.opacitySlider.step = '0.02';
    this.opacitySlider.value = '0.4';
    this.opacitySlider.style.width = '68px';
    this.opacitySlider.addEventListener('input', () => {
      this.updateTransform({ opacity: parseFloat(this.opacitySlider.value) });
    });
    opLabel.appendChild(this.opacitySlider);

    const rotLabel = document.createElement('label');
    rotLabel.style.cssText = 'display:inline-flex;align-items:center;gap:4px;';
    rotLabel.textContent = '↻';
    this.rotateSlider = document.createElement('input');
    this.rotateSlider.type = 'range';
    this.rotateSlider.min = '-180';
    this.rotateSlider.max = '180';
    this.rotateSlider.step = '1';
    this.rotateSlider.value = '0';
    this.rotateSlider.style.width = '64px';
    this.rotateSlider.addEventListener('input', () => {
      this.updateTransform({ rotateDeg: parseFloat(this.rotateSlider.value) });
    });
    rotLabel.appendChild(this.rotateSlider);

    this.flipHBtn = this.makeBtn('Flip H', () => {
      this.updateTransform({ flipX: !this.transform.flipX });
    });
    this.flipVBtn = this.makeBtn('Flip V', () => {
      this.updateTransform({ flipY: !this.transform.flipY });
    });
    const resetBtn = this.makeBtn('Reset', () => {
      if (this.activeRef) {
        this.transform = this.gallery.resetOverlayTransform(this.activeRef.id);
      } else {
        this.transform = createDefaultOverlayTransform();
      }
      this.syncControls();
      this.applyTransform();
    });
    const hideBtn = this.makeBtn('Hide', () => this.setVisible(false));

    this.toolbar.append(
      this.lockBtn,
      opLabel,
      rotLabel,
      this.flipHBtn,
      this.flipVBtn,
      resetBtn,
      hideBtn,
    );

    this.installFreeTransform();
    stageHost.appendChild(this.layer);
    stageHost.appendChild(this.toolbar);
  }

  setReference(entry: ReferenceImageEntry | null, autoShow = true): void {
    this.activeRef = entry;
    if (!entry) {
      this.img.removeAttribute('src');
      this.setVisible(false);
      return;
    }
    this.img.src = entry.url;
    this.transform = this.gallery.getOverlayTransform(entry.id);
    this.syncControls();
    this.applyTransform();
    if (autoShow) this.setVisible(true);
  }

  getActiveReference(): ReferenceImageEntry | null {
    return this.activeRef;
  }

  isVisible(): boolean {
    return this.visible;
  }

  setVisible(visible: boolean): void {
    this.visible = visible && Boolean(this.activeRef);
    this.layer.style.display = this.visible ? 'flex' : 'none';
    this.toolbar.style.display = this.visible ? 'flex' : 'none';
    this.applyPointerEvents();
  }

  isLocked(): boolean {
    return this.locked;
  }

  setLocked(locked: boolean): void {
    this.locked = locked;
    this.lockBtn.textContent = locked ? 'Locked (Click-Through)' : 'Unlocked (Drag/Zoom)';
    this.lockBtn.style.background = locked
      ? 'rgba(82,122,224,0.35)'
      : 'rgba(234,179,8,0.28)';
    this.applyPointerEvents();
  }

  private applyPointerEvents(): void {
    this.layer.style.pointerEvents = this.visible && !this.locked ? 'auto' : 'none';
    this.layer.style.cursor = this.locked ? 'default' : 'grab';
  }

  private updateTransform(patch: Partial<OverlayTransformState>): void {
    if (this.activeRef) {
      this.transform = this.gallery.setOverlayTransform(this.activeRef.id, patch);
    } else {
      this.transform = { ...this.transform, ...patch };
    }
    this.syncControls();
    this.applyTransform();
  }

  private syncControls(): void {
    this.opacitySlider.value = String(this.transform.opacity);
    this.rotateSlider.value = String(this.transform.rotateDeg);
    this.flipHBtn.style.opacity = this.transform.flipX ? '1' : '0.75';
    this.flipVBtn.style.opacity = this.transform.flipY ? '1' : '0.75';
  }

  private applyTransform(): void {
    const t = this.transform;
    const sx = t.flipX ? -t.scale : t.scale;
    const sy = t.flipY ? -t.scale : t.scale;
    this.img.style.opacity = String(t.opacity);
    this.img.style.transform = `translate(${t.translateX}px, ${t.translateY}px) rotate(${t.rotateDeg}deg) scale(${sx}, ${sy})`;
  }

  private installFreeTransform(): void {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origTX = 0;
    let origTY = 0;

    this.layer.addEventListener('pointerdown', (e) => {
      if (this.locked || !this.visible || e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      origTX = this.transform.translateX;
      origTY = this.transform.translateY;
      this.layer.style.cursor = 'grabbing';
      this.layer.setPointerCapture?.(e.pointerId);
    });

    this.layer.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      e.stopPropagation();
      this.updateTransform({
        translateX: origTX + (e.clientX - startX),
        translateY: origTY + (e.clientY - startY),
      });
    });

    const endDrag = (e: PointerEvent) => {
      if (!dragging) return;
      e.stopPropagation();
      dragging = false;
      this.layer.style.cursor = this.locked ? 'default' : 'grab';
      this.layer.releasePointerCapture?.(e.pointerId);
    };
    this.layer.addEventListener('pointerup', endDrag);
    this.layer.addEventListener('pointercancel', endDrag);

    this.layer.addEventListener(
      'wheel',
      (e) => {
        if (this.locked || !this.visible) return;
        e.preventDefault();
        e.stopPropagation();
        const factor = e.deltaY < 0 ? 1.08 : 0.92;
        this.updateTransform({ scale: this.transform.scale * factor });
      },
      { passive: false },
    );
  }

  private makeBtn(label: string, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.style.cssText =
      'padding:3px 7px;border-radius:6px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.08);color:#eef1f7;font-size:10px;font-weight:600;cursor:pointer;';
    btn.addEventListener('click', onClick);
    return btn;
  }

  dispose(): void {
    this.layer.remove();
    this.toolbar.remove();
  }
}
