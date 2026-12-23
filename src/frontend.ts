import { LimelightController } from './LimelightController';
import type { GraphicsPresetId, LlmConnectionOption, LumiverseSpindleContext } from './types/stage';

interface RawConnectionItem {
  id?: string;
  name?: string;
  label?: string;
  model?: string;
  provider?: string;
  supports_vision?: boolean;
  supportsVision?: boolean;
  vision?: boolean;
}

/**
 * Fetches real configured LLM & Decision connections from Lumiverse's REST API
 * (`/api/v1/connections` and `/api/v1/decision-connections`).
 */
async function fetchLumiverseLlmConnections(): Promise<LlmConnectionOption[]> {
  if (typeof fetch !== 'function') return [];
  const results = new Map<string, LlmConnectionOption>();

  const loadEndpoint = async (url: string, tag: string) => {
    try {
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) return;
      const body = (await res.json()) as { data?: RawConnectionItem[]; items?: RawConnectionItem[] } | RawConnectionItem[];
      const list = Array.isArray(body) ? body : body.data ?? body.items ?? [];
      for (const item of list) {
        if (!item?.id) continue;
        const baseName = item.name ?? item.label ?? item.model ?? item.id;
        const providerPart = item.provider ? ` (${item.provider})` : '';
        const supportsVision = Boolean(
          item.supportsVision ||
            item.supports_vision ||
            item.vision ||
            /vision|gpt-4o|gpt-4\.1|gemini|claude-3|claude-4|llava|vl/i.test(`${baseName} ${item.model ?? ''}`),
        );
        if (!results.has(item.id)) {
          results.set(item.id, {
            id: item.id,
            label: `${baseName}${providerPart}${tag}`,
            supportsVision,
          });
        }
      }
    } catch {
      // Endpoint unavailable or offline — ignore cleanly
    }
  };

  await Promise.all([
    loadEndpoint('/api/v1/connections?limit=100', ''),
    loadEndpoint('/api/v1/decision-connections?limit=100', ' · Decision'),
  ]);

  return Array.from(results.values());
}

interface SpindleDrawerTabHandle {
  root: HTMLElement;
  tabId?: string;
  setBadge?: (text: string | null) => void;
  activate?: () => void;
  destroy?: () => void;
  onActivate?: (handler: () => void) => () => void;
}

interface SpindleFrontendContextLike extends LumiverseSpindleContext {
  getActiveChat?: () => { chatId?: string | null };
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

    const subChatSwitched = ctx.events.on('CHAT_SWITCHED', (raw: unknown) => {
      const switchedId = (raw as { chatId?: string | null } | undefined)?.chatId;
      void ctrl.switchChat(switchedId?.trim() || 'default');
    });
    if (typeof subChatSwitched === 'function') unsubEvents.push(subChatSwitched);
  };

  const mountInto = (target: HTMLElement) => {
    if (controller) controller.dispose();
    target.style.display = 'flex';
    target.style.flexDirection = 'column';
    target.style.height = '100%';
    target.style.minHeight = '420px';

    const initialChatId = options.chatId ?? ctx.getActiveChat?.()?.chatId ?? 'default';

    controller = new LimelightController({
      container: target,
      context: {
        ...ctx,
        listLlmConnections: ctx.listLlmConnections ?? fetchLumiverseLlmConnections,
      },
      preset: options.preset ?? 'balanced',
      chatId: initialChatId || 'default',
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
          // Refresh live connection list whenever the user opens the Limelight tab
          void Promise.resolve((ctx.listLlmConnections ?? fetchLumiverseLlmConnections)()).then((list) => {
            if (list.length > 0) controller?.setAvailableLlmConnections(list);
          });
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
