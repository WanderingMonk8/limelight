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
    let lastTriggeredMessageId: string | null = null;
    let lastTriggeredAt = 0;

    const readMessageTextFromDom = (messageId: string): string => {
      if (typeof document === 'undefined') return '';
      const escaped = messageId.replace(/"/g, '\\"');
      const el =
        document.querySelector(`[data-message-id="${escaped}"]`) ??
        document.querySelector(`[data-id="${escaped}"]`);
      return el?.textContent?.trim() ?? '';
    };

    const fetchMessageText = async (chatId: string | null, messageId: string): Promise<string> => {
      if (chatId && typeof fetch === 'function') {
        const encodedChat = encodeURIComponent(chatId);
        const encodedMsg = encodeURIComponent(messageId);
        const urls = [
          `/api/v1/chats/${encodedChat}/messages/${encodedMsg}`,
          `/api/v1/chats/${encodedChat}/messages`,
        ];
        for (const url of urls) {
          try {
            const res = await fetch(url, { credentials: 'include' });
            if (!res.ok) continue;
            const body = (await res.json()) as unknown;
            if (Array.isArray(body)) {
              const found = body.find((m) => String((m as { id?: unknown }).id) === messageId) as
                | { content?: string; text?: string; mes?: string }
                | undefined;
              const txt = found?.content ?? found?.text ?? found?.mes;
              if (txt && String(txt).trim()) return String(txt).trim();
            } else if (body && typeof body === 'object') {
              const obj = body as {
                content?: string;
                text?: string;
                mes?: string;
                data?: unknown;
                messages?: Array<{ id?: unknown; content?: string; text?: string; mes?: string }>;
              };
              const direct = obj.content ?? obj.text ?? obj.mes;
              if (direct && String(direct).trim()) return String(direct).trim();
              const list = Array.isArray(obj.messages)
                ? obj.messages
                : Array.isArray(obj.data)
                  ? obj.data
                  : null;
              if (list) {
                const found = list.find((m) => String((m as { id?: unknown }).id) === messageId) as
                  | { content?: string; text?: string; mes?: string }
                  | undefined;
                const txt = found?.content ?? found?.text ?? found?.mes;
                if (txt && String(txt).trim()) return String(txt).trim();
              }
            }
          } catch {
            // Try next fallback
          }
        }
      }
      return readMessageTextFromDom(messageId);
    };

    const onMsg = (raw: unknown) => {
      const payload = raw as
        | {
            messageId?: string;
            id?: string;
            chatId?: string;
            swipeId?: string | number;
            content?: string;
            text?: string;
            is_user?: boolean;
            isUser?: boolean;
            error?: boolean;
            aborted?: boolean;
          }
        | undefined;
      if (payload?.is_user || payload?.isUser || payload?.error || payload?.aborted) return;
      const rawId = payload?.messageId ?? payload?.id;
      if (!rawId) return;
      const messageId = String(rawId);

      // Avoid double-triggering when both GENERATION_ENDED and CHARACTER_MESSAGE_RENDERED fire
      const now = Date.now();
      if (messageId === lastTriggeredMessageId && now - lastTriggeredAt < 2000) return;
      lastTriggeredMessageId = messageId;
      lastTriggeredAt = now;

      const inlineText = payload?.content ?? payload?.text;
      const chatId = payload?.chatId ?? ctx.getActiveChat?.()?.chatId ?? null;
      const swipeId = payload?.swipeId !== undefined ? String(payload.swipeId) : '0';

      if (inlineText && String(inlineText).trim()) {
        void ctrl.handleIncomingMessage({
          messageId,
          swipeId,
          text: String(inlineText),
        });
      } else {
        void fetchMessageText(chatId, messageId).then((fetched) => {
          void ctrl.handleIncomingMessage({
            messageId,
            swipeId,
            text: fetched,
          });
        });
      }
    };

    const subRendered = ctx.events.on('CHARACTER_MESSAGE_RENDERED', onMsg);
    if (typeof subRendered === 'function') unsubEvents.push(subRendered);
    const subEnded = ctx.events.on('GENERATION_ENDED', onMsg);
    if (typeof subEnded === 'function') unsubEvents.push(subEnded);

    const fetchLastAssistantMessage = async (
      chatId: string | null,
    ): Promise<{ messageId: string; swipeId: string; text: string } | null> => {
      if (chatId && typeof fetch === 'function') {
        const url = `/api/v1/chats/${encodeURIComponent(chatId)}/messages`;
        try {
          const res = await fetch(url, { credentials: 'include' });
          if (res.ok) {
            const body = (await res.json()) as unknown;
            const list = Array.isArray(body)
              ? body
              : body && typeof body === 'object'
                ? Array.isArray((body as { messages?: unknown }).messages)
                  ? ((body as { messages: unknown[] }).messages)
                  : Array.isArray((body as { data?: unknown }).data)
                    ? ((body as { data: unknown[] }).data)
                    : null
                : null;
            if (list && list.length > 0) {
              for (let i = list.length - 1; i >= 0; i -= 1) {
                const m = list[i] as {
                  id?: unknown;
                  messageId?: unknown;
                  swipeId?: unknown;
                  role?: string;
                  is_user?: boolean;
                  isUser?: boolean;
                  content?: string;
                  text?: string;
                  mes?: string;
                };
                if (!m || m.is_user || m.isUser || m.role === 'user') continue;
                const id = m.id ?? m.messageId;
                const txt = String(m.content ?? m.text ?? m.mes ?? '').trim();
                if (id && txt) {
                  return {
                    messageId: String(id),
                    swipeId: m.swipeId !== undefined ? String(m.swipeId) : '0',
                    text: txt,
                  };
                }
              }
            }
          }
        } catch {
          // Fall back to DOM/pending message
        }
      }
      if (typeof document !== 'undefined') {
        const nodes = document.querySelectorAll('[data-message-id], [data-id]');
        for (let i = nodes.length - 1; i >= 0; i -= 1) {
          const el = nodes[i] as HTMLElement;
          const id = el.getAttribute('data-message-id') ?? el.getAttribute('data-id');
          const txt = el.textContent?.trim() ?? '';
          if (id && txt) {
            return { messageId: id, swipeId: '0', text: txt };
          }
        }
      }
      const pending = ctrl.getPendingMessage();
      if (pending) {
        return {
          messageId: pending.messageId,
          swipeId: pending.swipeId ?? '0',
          text: pending.text,
        };
      }
      return null;
    };

    const unsubReload = ctrl.bus.on('limelight:reload-last-message', () => {
      lastTriggeredMessageId = null;
      lastTriggeredAt = 0;
      const chatId = ctx.getActiveChat?.()?.chatId ?? null;
      void fetchLastAssistantMessage(chatId).then((msg) => {
        if (!msg) return;
        ctrl.clearMessageCache(msg.messageId);
        void ctrl.handleIncomingMessage(msg, { forceFullPipeline: true });
      });
    });
    if (typeof unsubReload === 'function') unsubEvents.push(unsubReload);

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
