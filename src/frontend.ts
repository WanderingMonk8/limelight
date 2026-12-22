import { LimelightController } from './LimelightController';
import type { GraphicsPresetId, LumiverseSpindleContext } from './types/stage';

interface SpindleDrawerTabHandle {
  root: HTMLElement;
  tabId?: string;
  setBadge?: (text: string | null) => void;
  activate?: () => void;
  destroy?: () => void;
  onActivate?: (handler: () => void) => () => void;
}

interface SpindleFrontendContextLike extends LumiverseSpindleContext {
  ui?: {
    registerDrawerTab?: (options: {
      id: string;
      title: string;
      shortName?: string;
      description?: string;
      keywords?: string[];
      headerTitle?: string;
      iconSvg?: string;
    }) => SpindleDrawerTabHandle;
  };
}

export interface LimelightActivationOptions {
  container?: HTMLElement;
  preset?: GraphicsPresetId;
  chatId?: string;
}

const LIMELIGHT_ICON_SVG =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><polygon points="10 9 16 12 10 15 10 9"/></svg>';

/**
 * Official Lumiverse Spindle frontend entry point (`setup(ctx)`).
 * Registers the Limelight drawer tab, mounts the on-demand Three.js stage
 * and slim PlaybackWidget inside `tab.root`, and cleans up all GPU/event resources on teardown.
 */
export function setup(
  ctx: SpindleFrontendContextLike,
  options: LimelightActivationOptions = {},
): () => void {
  let controller: LimelightController | null = null;
  let tabHandle: SpindleDrawerTabHandle | null = null;
  let unsubActivate: (() => void) | null = null;
  const unsubEvents: Array<() => void> = [];

  const bindHostEvents = (ctrl: LimelightController) => {
    const onMsg = (raw: unknown) => {
      const payload = raw as
        | { messageId?: string; id?: string; swipeId?: string | number; content?: string; text?: string }
        | undefined;
      const messageId = payload?.messageId ?? payload?.id;
      const text = payload?.content ?? payload?.text;
      if (!messageId || !text) return;
      void ctrl.handleIncomingMessage({
        messageId: String(messageId),
        swipeId: payload?.swipeId !== undefined ? String(payload.swipeId) : '0',
        text: String(text),
      });
    };

    const subRendered = ctx.events.on('CHARACTER_MESSAGE_RENDERED', onMsg);
    if (typeof subRendered === 'function') unsubEvents.push(subRendered);
    const subEnded = ctx.events.on('GENERATION_ENDED', onMsg);
    if (typeof subEnded === 'function') unsubEvents.push(subEnded);
  };

  const mountInto = (target: HTMLElement) => {
    if (controller) controller.dispose();
    target.style.display = 'flex';
    target.style.flexDirection = 'column';
    target.style.height = '100%';
    target.style.minHeight = '420px';

    controller = new LimelightController({
      container: target,
      context: ctx,
      preset: options.preset ?? 'balanced',
      chatId: options.chatId,
    });
    bindHostEvents(controller);
  };

  if (options.container) {
    mountInto(options.container);
  } else if (ctx.ui?.registerDrawerTab) {
    tabHandle = ctx.ui.registerDrawerTab({
      id: 'stage',
      title: 'Limelight Stage',
      shortName: 'Limelight',
      description: 'Directed 3D roleplay cutscene stage synced with Chat Voice',
      keywords: ['limelight', '3d', 'cutscene', 'stage', 'avatar', 'glb'],
      headerTitle: 'Limelight',
      iconSvg: LIMELIGHT_ICON_SVG,
    });

    const mountRoot = document.createElement('div');
    mountRoot.style.width = '100%';
    mountRoot.style.height = '100%';
    mountRoot.style.minHeight = '420px';
    tabHandle.root.appendChild(mountRoot);

    mountInto(mountRoot);

    if (tabHandle.onActivate) {
      unsubActivate = tabHandle.onActivate(() => {
        if (controller) {
          controller.stage.setSize(
            controller.widget.stageHost.clientWidth,
            controller.widget.stageHost.clientHeight,
          );
          controller.stage.renderOnce();
        }
      });
    }
  } else if (typeof document !== 'undefined') {
    const fallback = document.createElement('div');
    fallback.style.width = '100%';
    fallback.style.height = '420px';
    mountInto(fallback);
  }

  return () => {
    for (const unsub of unsubEvents) unsub();
    unsubEvents.length = 0;
    unsubActivate?.();
    unsubActivate = null;
    controller?.dispose();
    controller = null;
    tabHandle?.destroy?.();
    tabHandle = null;
  };
}

/** Alias kept for compatibility with earlier callers. */
export const activate = setup;

export default setup;
