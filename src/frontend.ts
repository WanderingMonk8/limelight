import { LimelightController } from './LimelightController';
import type { GraphicsPresetId, LumiverseSpindleContext } from './types/stage';

interface SpindlePanelLike {
  mount?: (fn: (container: HTMLElement) => (() => void) | void) => () => void;
  element?: HTMLElement;
}

interface SpindleFrontendContextLike extends LumiverseSpindleContext {
  ui?: {
    registerTab?: (opts: { id: string; label: string; icon?: string }) => SpindlePanelLike | {
      setContent?: (el: HTMLElement) => void;
      onActivate?: (fn: () => void) => () => void;
      element?: HTMLElement;
    };
  };
}

export interface LimelightActivationOptions {
  container?: HTMLElement;
  preset?: GraphicsPresetId;
  chatId?: string;
}

/**
 * Lumiverse Spindle frontend activation entry point.
 * Mounts Limelight's slim PlaybackWidget & on-demand Three.js stage,
 * wired to the host's `ctx.events` and `ctx.storage`.
 */
export function activate(
  ctx: SpindleFrontendContextLike,
  options: LimelightActivationOptions = {},
): () => void {
  const hostContainer =
    options.container ??
    (typeof document !== 'undefined' ? document.createElement('div') : null);

  if (!hostContainer) {
    return () => {};
  }

  if (!options.container && typeof document !== 'undefined') {
    hostContainer.style.width = '100%';
    hostContainer.style.height = '420px';
  }

  let controller: LimelightController | null = null;
  const mountInto = (target: HTMLElement) => {
    if (controller) controller.dispose();
    controller = new LimelightController({
      container: target,
      context: ctx,
      preset: options.preset ?? 'balanced',
      chatId: options.chatId,
    });
  };

  if (options.container) {
    mountInto(options.container);
  } else if (ctx.ui?.registerTab) {
    const tab = ctx.ui.registerTab({ id: 'limelight', label: 'Limelight' }) as {
      element?: HTMLElement;
      setContent?: (el: HTMLElement) => void;
      onActivate?: (fn: () => void) => () => void;
    };
    if (tab.element) {
      mountInto(tab.element);
    } else if (tab.setContent) {
      tab.setContent(hostContainer);
      mountInto(hostContainer);
    }
  } else {
    mountInto(hostContainer);
  }

  return () => {
    controller?.dispose();
    controller = null;
  };
}

export default activate;
