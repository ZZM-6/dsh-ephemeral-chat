/**
 * dsh-ephemeral-chat — Client half.
 *
 * Adds a native right-sidebar tab ("临时对话" / "Quick Chat") and a small
 * toolbar that appears when text is selected inside the main conversation.
 * The tab sees only what the user sends to it, plus the message containing
 * the selection when the user explicitly turns on the context switch.
 */
window.__ModuleLoader__.load({
  id: 'dsh-ephemeral-chat',
  factory(require) {
    const React = require('react');
    const ReactDOM = require('react-dom');
    const h = React.createElement;
    const { useState, useEffect, useRef } = React;

    const TAB_ID = 'dsh-ephemeral-chat';
    const TAB_KIND = 'dsh-ephemeral-chat';
    const CHANNEL = '/dsh-ephemeral-chat';
    const MAX_CONTEXT_CHARS = 8000;
    const CONTEXT_PREF_KEY = 'dsh-ephemeral-chat:include-context';

    const DICT = {
      en: {
        tabTitle: 'Quick Chat',
        headerSub: 'Uses your current default model',
        guideTitle: 'Quick Chat',
        launcher: 'Quick Chat',
        launcherAria: 'Explain the selected text in a temporary side chat',
        newChat: 'New chat',
        selectionLabel: 'Selected passage',
        contextLabel: 'Include context',
        contextHint: 'Adds the message containing the selection',
        contextPreview: 'Preview the context to send',
        contextChars: 'chars',
        emptyTitle: 'A small chat, separate from the main thread',
        emptyText: 'Select text in the main conversation, then click “Quick Chat” to ask about it here.',
        emptyTip: 'This chat does not read the main conversation, its files or its tools. The message containing your selection is sent only when “Include context” is on.',
        placeholder: 'Ask a question…',
        send: 'Send',
        stop: 'Stop',
        thinking: 'Thinking',
        you: 'You',
        assistant: 'Side assistant',
        errorPrefix: 'Request failed:',
        errorGeneric: 'The request failed.',
        errorConnection: 'The DSH connection is not available. Reload DSH and try again.',
        errorNoModel: 'No model is configured. Choose a default model in DSH first.',
        errorInvalid: 'The request was not valid.',
        errorEmpty: 'The model returned an empty answer.',
        errorCancelled: 'The request was cancelled.',
        errorAuth: 'DSH rejected this request. Reload DSH and try again.',
        dismiss: 'Dismiss',
        hint: 'Enter to send · Shift+Enter for a new line',
        footNote: 'Not part of the main thread',
      },
      zh: {
        tabTitle: '临时对话',
        headerSub: '使用当前默认模型',
        guideTitle: '临时对话',
        launcher: '临时对话',
        launcherAria: '为选中的文字开启一个临时侧边对话',
        newChat: '新对话',
        selectionLabel: '当前选区',
        contextLabel: '带上下文',
        contextHint: '附带选中位置所在消息',
        contextPreview: '查看将发送的上下文',
        contextChars: '字符',
        emptyTitle: '一个独立于主对话的小对话',
        emptyText: '在主对话里选中不认识的词或句子，点击「临时对话」，就可以在这里提问。',
        emptyTip: '这里不会读取主对话、文件或工具。只有打开「带上下文」后，才会把选中位置所在的消息作为参考一起发送。',
        placeholder: '问点什么…',
        send: '发送',
        stop: '停止',
        thinking: '思考中',
        you: '你',
        assistant: '临时助手',
        errorPrefix: '请求失败：',
        errorGeneric: '请求失败。',
        errorConnection: 'DSH 连接不可用，请刷新 DSH 后重试。',
        errorNoModel: '还没有可用的模型。请先在 DSH 里设置默认模型。',
        errorInvalid: '请求内容不合法。',
        errorEmpty: '模型返回了空内容。',
        errorCancelled: '请求已取消。',
        errorAuth: 'DSH 拒绝了这次请求，请刷新 DSH 后重试。',
        dismiss: '关闭',
        hint: 'Enter 发送 · Shift+Enter 换行',
        footNote: '不写入主对话',
      },
    };

    function translate(locale, key) {
      const active = String(locale || 'en').toLowerCase();
      const dict = active.startsWith('zh') ? DICT.zh : DICT.en;
      return dict[key] ?? DICT.en[key] ?? key;
    }

    function questionFor(text, locale) {
      const active = String(locale || 'en').toLowerCase();
      return active.startsWith('zh')
        ? `“${text}”是什么意思？`
        : `What does "${text}" mean?`;
    }

    function createLocaleStore(ctx) {
      const read = () => {
        try {
          return String(ctx.locale?.getLocale?.().active ?? 'en');
        } catch {
          return 'en';
        }
      };
      let current = read();
      const listeners = new Set();
      let unsubscribe;
      try {
        if (typeof ctx.locale?.subscribe === 'function') {
          const off = ctx.locale.subscribe(() => {
            const next = read();
            if (next === current) return;
            current = next;
            for (const listener of Array.from(listeners)) {
              try {
                listener();
              } catch {
                /* keep notifying the others */
              }
            }
          });
          if (typeof off === 'function') unsubscribe = off;
        }
      } catch {
        /* fall back to the language detected at apply time */
      }
      return {
        get: () => current,
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        dispose() {
          try {
            unsubscribe?.();
          } catch {
            /* ignore */
          }
          listeners.clear();
        },
      };
    }

    function useLocale(store) {
      const [, force] = React.useReducer((value) => value + 1, 0);
      useEffect(() => store.subscribe(force), [store]);
      return store.get();
    }

    function createRequestId() {
      try {
        if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
      } catch {
        /* fall through */
      }
      return `ec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    }

    // -------------------------------------------------------- context capture

    // Kept only in this page's memory so the captured message never leaks into
    // the right-sidebar's persisted navigation params.
    let pendingSelectionContext = { requestId: '', text: '' };

    function rememberSelectionContext(requestId, text) {
      pendingSelectionContext = {
        requestId,
        text: typeof text === 'string' ? text.slice(0, MAX_CONTEXT_CHARS) : '',
      };
    }

    function pendingContextFor(requestId) {
      return pendingSelectionContext.requestId === requestId
        ? pendingSelectionContext.text
        : '';
    }

    function readContextPreference() {
      try {
        return window.localStorage?.getItem(CONTEXT_PREF_KEY) === 'on';
      } catch {
        return false;
      }
    }

    function writeContextPreference(value) {
      try {
        window.localStorage?.setItem(CONTEXT_PREF_KEY, value ? 'on' : 'off');
      } catch {
        /* preference persistence is best effort */
      }
    }

    function captureSelectionContext(selection) {
      try {
        const anchor = selection.anchorNode;
        const focus = selection.focusNode;
        const anchorEl = anchor?.nodeType === 1 ? anchor : anchor?.parentElement;
        const focusEl = focus?.nodeType === 1 ? focus : focus?.parentElement;
        const node =
          anchorEl?.closest?.('[data-slot="conversation.chat.node"]') ||
          focusEl?.closest?.('[data-slot="conversation.chat.node"]');
        if (!node) return '';

        const clone = node.cloneNode(true);
        clone
          .querySelectorAll?.(
            'button, [role="button"], svg, script, style, [data-dsh-ephemeral-chat]',
          )
          .forEach((element) => element.remove());
        const raw = String(clone.textContent || '')
          .replace(/\r\n?/g, '\n')
          .replace(/[ \t]+\n/g, '\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
        if (!raw) return '';
        if (raw.length <= MAX_CONTEXT_CHARS) return raw;

        const selected = String(selection.toString?.() || '').trim();
        let position = selected ? raw.indexOf(selected) : -1;
        if (position < 0 && selected.length > 40) {
          position = raw.indexOf(selected.slice(0, 40));
        }
        if (position < 0) return `${raw.slice(0, MAX_CONTEXT_CHARS - 1)}…`;

        const budget = MAX_CONTEXT_CHARS;
        let start = Math.max(0, position - Math.floor(budget / 2));
        let end = Math.min(raw.length, start + budget);
        start = Math.max(0, end - budget);
        const prefix = start > 0 ? '…' : '';
        const suffix = end < raw.length ? '…' : '';
        const bodyBudget = budget - prefix.length - suffix.length;
        return `${prefix}${raw.slice(start, end).slice(0, bodyBudget)}${suffix}`;
      } catch {
        return '';
      }
    }

    // --------------------------------------------------------------- streaming

    function makeFailure(code, message) {
      const failure = new Error(message);
      failure.code = code;
      return failure;
    }

    function getStreamFetch() {
      try {
        const transport = globalThis.__DSH_TRANSPORT__;
        if (transport && typeof transport.fetch === 'function') {
          return transport.fetch.bind(transport);
        }
      } catch {
        /* fall through to the page fetch */
      }
      if (typeof globalThis.fetch === 'function') {
        return globalThis.fetch.bind(globalThis);
      }
      return null;
    }

    async function streamChatRequest({ messages, context, signal, onDelta }) {
      const fetchFn = getStreamFetch();
      if (!fetchFn) {
        throw makeFailure('stream-unavailable', 'Streaming fetch is unavailable.');
      }

      let response;
      try {
        response = await fetchFn(`${CHANNEL}/stream`.slice(1), {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'text/event-stream',
          },
          body: JSON.stringify({
            type: 'client-request',
            rpcId: createRequestId(),
            method: 'chat',
            payload: context ? { messages, context } : { messages },
          }),
          signal,
          credentials: 'same-origin',
        });
      } catch (error) {
        if (signal?.aborted) throw error;
        throw makeFailure(
          'stream-unavailable',
          error?.message || 'The streaming request failed.',
        );
      }

      if (!response?.ok) {
        const status = response?.status;
        if (status === 404 || status === 405 || status === 415) {
          throw makeFailure('stream-unavailable', `HTTP ${status}`);
        }
        if (status === 401 || status === 403) {
          throw makeFailure('unauthorized', `HTTP ${status}`);
        }
        throw makeFailure('upstream-error', `HTTP ${status || 'error'}`);
      }

      const contentType = String(response.headers?.get?.('content-type') || '');
      if (!contentType.toLowerCase().includes('text/event-stream') || !response.body) {
        throw makeFailure('stream-unavailable', 'The host did not return an event stream.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let text = '';
      let done = false;

      try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          buffer = `${buffer}${decoder.decode(chunk.value, { stream: true })}`.replace(
            /\r\n/g,
            '\n',
          );
          let boundary;
          while ((boundary = buffer.indexOf('\n\n')) !== -1) {
            const frame = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            const data = frame
              .split('\n')
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5).replace(/^ /, ''))
              .join('\n');
            if (!data) continue;

            let event;
            try {
              event = JSON.parse(data);
            } catch {
              continue;
            }
            if (!event || typeof event !== 'object') continue;

            if (event.type === 'delta' && typeof event.text === 'string') {
              text += event.text;
              if (typeof onDelta === 'function') onDelta(event.text);
            } else if (event.type === 'done') {
              done = true;
              if (typeof event.text === 'string') text = event.text;
            } else if (event.type === 'error') {
              try {
                await reader.cancel();
              } catch {
                /* the stream may already be closed */
              }
              throw makeFailure(
                event.error?.code || 'upstream-error',
                event.error?.message || 'The model request failed.',
              );
            }
          }
        }
      } finally {
        try {
          reader.releaseLock();
        } catch {
          /* ignore */
        }
      }

      if (signal?.aborted) throw makeFailure('aborted', 'The request was cancelled.');
      if (!done) {
        throw makeFailure('upstream-error', 'The answer stream ended before completion.');
      }
      const answer = text.trim();
      if (!answer) throw makeFailure('empty-answer', 'The model returned an empty answer.');
      return answer;
    }

    async function requestAnswer({ connection, messages, context, signal, onDelta }) {
      try {
        return await streamChatRequest({ messages, context, signal, onDelta });
      } catch (failure) {
        if (signal?.aborted) throw failure;
        if (failure?.code !== 'stream-unavailable') throw failure;
      }

      if (!connection?.rpc || typeof connection.rpc.call !== 'function') {
        throw makeFailure('no-connection', 'The DSH connection is unavailable.');
      }
      const result = await connection.rpc.call(
        CHANNEL,
        'chat',
        context ? { messages, context } : { messages },
        signal,
      );
      if (!result || result.ok !== true) {
        throw makeFailure(
          result?.error?.code || 'upstream-error',
          result?.error?.message || 'The request failed.',
        );
      }
      const answer = typeof result.value?.text === 'string' ? result.value.text.trim() : '';
      if (!answer) throw makeFailure('empty-answer', 'The model returned an empty answer.');
      return answer;
    }

    // ------------------------------------------------------------------ icons

    function ChatIcon(props) {
      const size = props?.size ?? 16;
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 16 16',
          fill: 'none',
          className: props?.className,
          'aria-hidden': 'true',
        },
        h('path', {
          d: 'M2.4 3.1h11.2v7.7H7.3L4.1 13.2v-2.4H2.4z',
          stroke: 'currentColor',
          strokeWidth: 1.3,
          strokeLinejoin: 'round',
        }),
        h('circle', { cx: 5.25, cy: 6.95, r: 0.85, fill: 'currentColor' }),
        h('circle', { cx: 8, cy: 6.95, r: 0.85, fill: 'currentColor' }),
        h('circle', { cx: 10.75, cy: 6.95, r: 0.85, fill: 'currentColor' }),
      );
    }

    function SendIcon() {
      return h(
        'svg',
        { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
        h('path', {
          d: 'M8 13V3M4 6.5 8 2.5l4 4',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      );
    }

    function StopIcon() {
      return h(
        'svg',
        { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
        h('rect', { x: 4.2, y: 4.2, width: 7.6, height: 7.6, rx: 1.2, fill: 'currentColor' }),
      );
    }

    // --------------------------------------------------------------- markdown

    function safeHref(raw) {
      if (typeof raw !== 'string' || !raw) return null;
      try {
        const url = new URL(raw, window.location.origin);
        if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:') {
          return url.href;
        }
      } catch {
        /* invalid URL */
      }
      return null;
    }

    function renderInline(text, prefix) {
      const source = String(text ?? '');
      const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\([^)\s]+\))/g;
      const parts = [];
      let last = 0;
      let index = 0;
      let match;
      while ((match = pattern.exec(source))) {
        if (match.index > last) parts.push(source.slice(last, match.index));
        const token = match[0];
        const key = `${prefix}-${index++}`;
        if (token.startsWith('`')) {
          parts.push(h('code', { key, className: 'dsh-ec-inline-code' }, token.slice(1, -1)));
        } else if (token.startsWith('**')) {
          parts.push(h('strong', { key }, token.slice(2, -2)));
        } else if (token.startsWith('[')) {
          const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
          const href = safeHref(link?.[2]);
          if (link && href) {
            parts.push(
              h(
                'a',
                {
                  key,
                  className: 'dsh-ec-link',
                  href,
                  target: '_blank',
                  rel: 'noopener noreferrer',
                },
                link[1],
              ),
            );
          } else {
            parts.push(token);
          }
        } else {
          parts.push(h('em', { key }, token.slice(1, -1)));
        }
        last = pattern.lastIndex;
      }
      if (last < source.length) parts.push(source.slice(last));
      return parts;
    }

    function tableSeparator(line) {
      return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line ?? '');
    }

    function tableStart(lines, index) {
      const line = lines[index] ?? '';
      return line.includes('|') && tableSeparator(lines[index + 1] ?? '');
    }

    function tableCells(line) {
      let text = String(line ?? '').trim();
      if (text.startsWith('|')) text = text.slice(1);
      if (text.endsWith('|')) text = text.slice(0, -1);
      return text.split('|').map((cell) => cell.trim());
    }

    function blockStart(line) {
      return (
        /^\s*```/.test(line) ||
        /^\s{0,3}#{1,6}\s+/.test(line) ||
        /^\s{0,3}>\s?/.test(line) ||
        /^\s*(?:[-*+]|\d+[.)])\s+/.test(line) ||
        /^\s{0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/.test(line)
      );
    }

    /**
     * A deliberately small Markdown renderer for assistant answers. It returns
     * React elements (no dangerouslySetInnerHTML), so model output cannot inject
     * markup or script into the DSH shell.
     */
    function renderMarkdown(text) {
      const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
      const nodes = [];
      let i = 0;
      let key = 0;
      const nextKey = () => `md-${key++}`;

      while (i < lines.length) {
        const line = lines[i];
        if (!line.trim()) {
          i++;
          continue;
        }

        const fence = /^\s*```/.exec(line);
        if (fence) {
          const language = line.replace(/^\s*```/, '').trim().split(/\s+/)[0] || '';
          i++;
          const code = [];
          while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i++]);
          if (i < lines.length) i++;
          nodes.push(
            h(
              'div',
              { key: nextKey(), className: 'dsh-ec-code-wrap' },
              language ? h('div', { className: 'dsh-ec-code-lang' }, language) : null,
              h('pre', { className: 'dsh-ec-pre' }, h('code', null, code.join('\n'))),
            ),
          );
          continue;
        }

        const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
        if (heading) {
          const level = Math.min(6, heading[1].length + 2);
          nodes.push(
            h(
              `h${level}`,
              { key: nextKey(), className: `dsh-ec-h dsh-ec-h${heading[1].length}` },
              renderInline(heading[2], nextKey()),
            ),
          );
          i++;
          continue;
        }

        if (/^\s{0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/.test(line)) {
          nodes.push(h('hr', { key: nextKey(), className: 'dsh-ec-hr' }));
          i++;
          continue;
        }

        if (tableStart(lines, i)) {
          const header = tableCells(lines[i]);
          const aligns = tableCells(lines[i + 1]).map((cell) => {
            const left = cell.startsWith(':');
            const right = cell.endsWith(':');
            if (left && right) return 'center';
            if (right) return 'right';
            return 'left';
          });
          i += 2;
          const rows = [];
          while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
            const cells = tableCells(lines[i]);
            rows.push(
              h(
                'tr',
                { key: nextKey() },
                cells.map((cell, column) =>
                  h(
                    'td',
                    {
                      key: `${column}`,
                      style: { textAlign: aligns[column] || 'left' },
                    },
                    renderInline(cell, nextKey()),
                  ),
                ),
              ),
            );
            i++;
          }
          nodes.push(
            h(
              'div',
              { key: nextKey(), className: 'dsh-ec-table-wrap' },
              h(
                'table',
                { className: 'dsh-ec-table' },
                h(
                  'thead',
                  null,
                  h(
                    'tr',
                    null,
                    header.map((cell, column) =>
                      h(
                        'th',
                        {
                          key: `${column}`,
                          style: { textAlign: aligns[column] || 'left' },
                        },
                        renderInline(cell, nextKey()),
                      ),
                    ),
                  ),
                ),
                h('tbody', null, rows),
              ),
            ),
          );
          continue;
        }

        if (/^\s{0,3}>\s?/.test(line)) {
          const quoted = [];
          while (i < lines.length && /^\s{0,3}>\s?/.test(lines[i])) {
            quoted.push(lines[i].replace(/^\s{0,3}>\s?/, ''));
            i++;
          }
          nodes.push(
            h(
              'blockquote',
              { key: nextKey(), className: 'dsh-ec-quote' },
              renderMarkdown(quoted.join('\n')),
            ),
          );
          continue;
        }

        const listStart = /^\s*([-*+]|\d+[.)])\s+/.exec(line);
        if (listStart) {
          const ordered = /^\d/.test(listStart[1]);
          const items = [];
          while (i < lines.length) {
            const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
            if (!item) break;
            const itemOrdered = /\d/.test(item[2]);
            if (itemOrdered !== ordered && items.length > 0) break;
            const indentWidth = item[1].replace(/\t/g, '  ').length;
            const indent = Math.min(4, Math.floor(indentWidth / 2));
            let content = item[3];
            i++;
            while (
              i < lines.length &&
              lines[i].trim() &&
              !/^\s*(?:[-*+]|\d+[.)])\s+/.test(lines[i]) &&
              !blockStart(lines[i]) &&
              !tableStart(lines, i)
            ) {
              content += `\n${lines[i].trim()}`;
              i++;
            }
            items.push(
              h(
                'li',
                {
                  key: nextKey(),
                  className: 'dsh-ec-li',
                  style: indent ? { marginLeft: `${indent * 12}px` } : undefined,
                },
                renderInline(content, nextKey()),
              ),
            );
          }
          if (items.length > 0) {
            nodes.push(
              h(
                ordered ? 'ol' : 'ul',
                { key: nextKey(), className: 'dsh-ec-list' },
                items,
              ),
            );
            continue;
          }
        }

        const paragraph = [line];
        i++;
        while (
          i < lines.length &&
          lines[i].trim() &&
          !blockStart(lines[i]) &&
          !tableStart(lines, i)
        ) {
          paragraph.push(lines[i]);
          i++;
        }
        nodes.push(
          h(
            'p',
            { key: nextKey(), className: 'dsh-ec-p' },
            renderInline(paragraph.join('\n'), nextKey()),
          ),
        );
      }

      return nodes;
    }

    // ------------------------------------------------------------------- CSS

    const CSS = `
.dsh-ec-side-root {
  display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden;
  background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsw-alias-label-primary, #1f2328);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif);
  font-size: 13px; line-height: 1.5; position: relative;
}
.dsh-ec-side-root *, .dsh-ec-launcher * { box-sizing: border-box; }
.dsh-ec-head {
  display: flex; align-items: center; gap: 8px; flex-shrink: 0;
  padding: 9px 11px; border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.25));
}
.dsh-ec-head-title { display: flex; align-items: center; gap: 7px; flex: 1; min-width: 0; }
.dsh-ec-head-title > svg { flex: none; color: var(--dsw-alias-brand-primary, #4f7cff); }
.dsh-ec-head-text { display: flex; flex-direction: column; min-width: 0; gap: 1px; }
.dsh-ec-head-name {
  font-size: 13px; font-weight: 600; line-height: 1.25;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.dsh-ec-head-sub {
  font-size: 10px; line-height: 1.3; color: var(--dsw-alias-label-secondary, #6b7280);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.dsh-ec-new {
  flex: none; border: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.25));
  background: transparent; color: var(--dsw-alias-label-secondary, #6b7280);
  border-radius: 6px; font: inherit; font-size: 11px; line-height: 1.2;
  padding: 4px 8px; cursor: pointer; transition: background .15s, color .15s, border-color .15s;
}
.dsh-ec-new:hover {
  color: var(--dsw-alias-label-primary, #1f2328);
  border-color: var(--dsw-alias-border-l2, rgba(128,128,128,.45));
  background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.1));
}
.dsh-ec-selection {
  flex-shrink: 0; margin: 9px 11px 0; padding: 7px 9px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.25));
  border-left: 2px solid var(--dsw-alias-brand-primary, #4f7cff);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1, #f7f8fa);
}
.dsh-ec-selection-label {
  font-size: 10px; letter-spacing: .04em; text-transform: uppercase;
  color: var(--dsw-alias-label-secondary, #6b7280); margin-bottom: 3px;
}
.dsh-ec-selection-text {
  max-height: 82px; overflow: auto; white-space: pre-wrap; word-break: break-word;
  line-height: 1.5; font-size: 12px;
}
.dsh-ec-context { flex-shrink: 0; margin: 6px 11px 0; }
.dsh-ec-context-row {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 6px 8px; border: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.25));
  border-radius: 6px; background: transparent;
}
.dsh-ec-context-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.dsh-ec-context-label { font-size: 12px; font-weight: 600; line-height: 1.35; }
.dsh-ec-context-hint {
  font-size: 10px; line-height: 1.35; color: var(--dsw-alias-label-secondary, #6b7280);
}
.dsh-ec-switch {
  position: relative; flex: none; width: 30px; height: 17px; padding: 0; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.45));
  border-radius: 999px; background: transparent;
  transition: background .15s, border-color .15s;
}
.dsh-ec-switch:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #4f7cff); outline-offset: 2px; }
.dsh-ec-switch-knob {
  position: absolute; top: 2px; left: 2px; width: 11px; height: 11px; border-radius: 50%;
  background: var(--dsw-alias-label-secondary, #6b7280); transition: transform .15s, background .15s;
}
.dsh-ec-switch-on {
  background: var(--dsw-alias-brand-primary, #4f7cff);
  border-color: var(--dsw-alias-brand-primary, #4f7cff);
}
.dsh-ec-switch-on .dsh-ec-switch-knob { transform: translateX(13px); background: #fff; }
.dsh-ec-context-details {
  margin-top: 4px; font-size: 11px; line-height: 1.5;
  color: var(--dsw-alias-label-secondary, #6b7280);
}
.dsh-ec-context-details summary { cursor: pointer; user-select: none; padding: 0 2px; }
.dsh-ec-context-preview {
  max-height: 180px; margin-top: 4px; padding: 7px 9px; overflow: auto;
  white-space: pre-wrap; word-break: break-word;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.25));
  border-radius: 6px; background: var(--dsw-alias-bg-layer-1, #f7f8fa);
  color: var(--dsw-alias-label-primary, #1f2328);
}
.dsh-ec-messages {
  flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column;
  gap: 14px; padding: 12px 11px 8px; scrollbar-width: thin;
}
.dsh-ec-empty {
  flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 8px; padding: 22px 12px; text-align: center;
  color: var(--dsw-alias-label-secondary, #6b7280);
}
.dsh-ec-empty-icon { color: var(--dsw-alias-brand-primary, #4f7cff); opacity: .82; margin-bottom: 3px; }
.dsh-ec-empty-title { font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary, #1f2328); }
.dsh-ec-empty-text { font-size: 12px; line-height: 1.65; max-width: 250px; }
.dsh-ec-empty-tip {
  margin-top: 4px; max-width: 270px; padding: 8px 10px; text-align: left;
  font-size: 11px; line-height: 1.6;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.25));
  border-radius: 8px; background: var(--dsw-alias-bg-layer-1, #f7f8fa);
}
.dsh-ec-msg { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dsh-ec-msg-user { align-items: flex-end; }
.dsh-ec-msg-assistant { align-items: stretch; }
.dsh-ec-msg-role {
  font-size: 10px; line-height: 1.2; letter-spacing: .05em; text-transform: uppercase;
  color: var(--dsw-alias-label-secondary, #6b7280); padding: 0 2px;
}
.dsh-ec-bubble {
  max-width: 92%; padding: 8px 10px; border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.25));
  background: var(--dsw-alias-bg-layer-1, #f7f8fa);
  line-height: 1.6; white-space: pre-wrap; word-break: break-word;
  border-bottom-right-radius: 4px;
}
.dsh-ec-answer { line-height: 1.65; word-break: break-word; padding: 0 2px; min-width: 0; }
.dsh-ec-answer > :first-child { margin-top: 0; }
.dsh-ec-answer > :last-child { margin-bottom: 0; }
.dsh-ec-p { margin: 0 0 8px; white-space: pre-wrap; }
.dsh-ec-h { margin: 10px 0 6px; line-height: 1.4; font-weight: 650; }
.dsh-ec-h1 { font-size: 15px; }
.dsh-ec-h2 { font-size: 14px; }
.dsh-ec-h3, .dsh-ec-h4, .dsh-ec-h5, .dsh-ec-h6 { font-size: 13px; }
.dsh-ec-link { color: var(--dsw-alias-brand-primary, #4f7cff); text-decoration: underline; text-underline-offset: 2px; word-break: break-all; }
.dsh-ec-inline-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px; padding: 1px 4px; border-radius: 4px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.25));
  background: var(--dsw-alias-bg-layer-1, #f7f8fa);
}
.dsh-ec-code-wrap {
  margin: 8px 0; border: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.25));
  border-radius: 7px; overflow: hidden; background: var(--dsw-alias-bg-layer-1, #f7f8fa);
}
.dsh-ec-code-lang {
  padding: 4px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.25));
  font-size: 10px; letter-spacing: .04em; text-transform: uppercase;
  color: var(--dsw-alias-label-secondary, #6b7280);
}
.dsh-ec-pre {
  margin: 0; padding: 8px 10px; overflow-x: auto; white-space: pre; tab-size: 2;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px; line-height: 1.55;
}
.dsh-ec-list { margin: 6px 0 8px; padding-left: 20px; }
.dsh-ec-li { margin: 3px 0; white-space: pre-wrap; }
.dsh-ec-quote {
  margin: 8px 0; padding: 3px 10px;
  border-left: 2px solid var(--dsw-alias-border-l2, rgba(128,128,128,.45));
  color: var(--dsw-alias-label-secondary, #6b7280);
}
.dsh-ec-hr { border: 0; border-top: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.25)); margin: 10px 0; }
.dsh-ec-table-wrap {
  margin: 8px 0; overflow-x: auto;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.25)); border-radius: 6px;
}
.dsh-ec-table { border-collapse: collapse; width: 100%; min-width: max-content; font-size: 12px; }
.dsh-ec-table th, .dsh-ec-table td {
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.25));
  border-right: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.25));
  padding: 5px 8px; vertical-align: top;
}
.dsh-ec-table th:last-child, .dsh-ec-table td:last-child { border-right: 0; }
.dsh-ec-table tr:last-child td { border-bottom: 0; }
.dsh-ec-table th { background: var(--dsw-alias-bg-layer-1, #f7f8fa); font-weight: 600; }
.dsh-ec-thinking {
  display: inline-flex; align-items: center; gap: 6px; padding: 3px 2px;
  font-size: 12px; color: var(--dsw-alias-label-secondary, #6b7280);
}
.dsh-ec-dots { display: inline-flex; gap: 3px; align-items: center; }
.dsh-ec-dot {
  width: 4px; height: 4px; border-radius: 50%; background: currentColor;
  animation: dsh-ec-pulse 1.2s ease-in-out infinite;
}
@keyframes dsh-ec-pulse { 0%, 80%, 100% { opacity: .25; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-1px); } }
.dsh-ec-error {
  flex-shrink: 0; margin: 0 11px 8px; padding: 7px 9px; display: flex; align-items: flex-start; gap: 8px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary, #d14343) 35%, transparent);
  border-radius: 7px;
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #d14343) 9%, transparent);
  color: var(--dsw-alias-state-error-primary, #d14343);
  font-size: 11px; line-height: 1.55;
}
.dsh-ec-error-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.dsh-ec-error-x {
  flex: none; border: 0; background: transparent; color: inherit; cursor: pointer;
  font: inherit; font-size: 15px; line-height: 1; padding: 0 1px;
}
.dsh-ec-composer {
  flex-shrink: 0; border-top: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.25));
  padding: 8px 10px 9px;
}
.dsh-ec-input-wrap {
  display: flex; align-items: flex-end; gap: 6px; padding: 6px 6px 6px 10px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,.25));
  border-radius: 10px; background: var(--dsw-alias-bg-layer-1, #f7f8fa);
  transition: border-color .15s, box-shadow .15s;
}
.dsh-ec-input-wrap:focus-within {
  border-color: var(--dsw-alias-brand-primary, #4f7cff);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary, #4f7cff) 14%, transparent);
}
.dsh-ec-input {
  flex: 1; min-width: 0; max-height: 160px; border: 0; outline: 0; resize: none;
  background: transparent; color: var(--dsw-alias-label-primary, #1f2328);
  font: inherit; line-height: 1.5; padding: 2px 0;
}
.dsh-ec-input::placeholder { color: var(--dsw-alias-label-secondary, #6b7280); }
.dsh-ec-input:disabled { opacity: .75; }
.dsh-ec-send {
  flex: none; width: 28px; height: 28px; border: 0; border-radius: 8px;
  background: var(--dsw-alias-brand-primary, #4f7cff); color: #fff;
  display: inline-flex; align-items: center; justify-content: center;
  cursor: pointer; transition: opacity .15s, transform .1s;
}
.dsh-ec-send:hover:not(:disabled) { transform: translateY(-1px); }
.dsh-ec-send:disabled { opacity: .35; cursor: default; }
.dsh-ec-send.dsh-ec-stop { background: var(--dsw-alias-label-secondary, #6b7280); }
.dsh-ec-foot {
  display: flex; justify-content: space-between; gap: 8px; margin-top: 6px;
  font-size: 10px; line-height: 1.3; color: var(--dsw-alias-label-secondary, #6b7280);
}
.dsh-ec-launcher {
  position: fixed; z-index: 90; display: flex; animation: dsh-ec-in .12s ease-out;
}
.dsh-ec-launcher-btn {
  display: inline-flex; align-items: center; gap: 5px; height: 30px; padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.45));
  border-radius: 8px; background: var(--dsw-alias-bg-overlay, #fff);
  color: var(--dsw-alias-label-primary, #1f2328);
  font: inherit; font-size: 12px; line-height: 1; white-space: nowrap; cursor: pointer;
  box-shadow: 0 6px 20px rgba(0,0,0,.22);
}
.dsh-ec-launcher-btn:hover {
  border-color: var(--dsw-alias-brand-primary, #4f7cff);
  color: var(--dsw-alias-brand-primary, #4f7cff);
}
@keyframes dsh-ec-in { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: translateY(0); } }
`;

    // ------------------------------------------------------------- error text

    function describeError(error, locale) {
      const code = error?.code;
      const t = (key) => translate(locale, key);
      if (code === 'no-connection') return t('errorConnection');
      if (code === 'unauthorized') return t('errorAuth');
      if (code === 'no-model') return t('errorNoModel');
      if (code === 'empty-answer') return t('errorEmpty');
      if (code === 'aborted') return t('errorCancelled');
      if (code === 'invalid-request') {
        return [t('errorInvalid'), error?.message || ''].filter(Boolean).join(' ');
      }
      return `${t('errorPrefix')} ${error?.message || t('errorGeneric')}`;
    }

    // -------------------------------------------------------- sidebar tab UI

    function EphemeralChatBody(props) {
      const ctx = props.ctx;
      const info = props.useTabInfo?.();
      const locale = useLocale(props.localeStore);
      const t = (key) => translate(locale, key);

      const navigation = info?.tab?.navigation;
      const params = navigation && typeof navigation.params === 'object' ? navigation.params : {};
      const requestedSelection = typeof params.selection === 'string' ? params.selection : '';
      const requestId = typeof params.requestId === 'string' ? params.requestId : '';
      const visible = info?.tab?.visible === true;

      const [messages, setMessages] = useState([]);
      const [input, setInput] = useState('');
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      const [selectionText, setSelectionText] = useState('');
      const [streamingText, setStreamingText] = useState('');
      const [contextText, setContextText] = useState('');
      const [includeContext, setIncludeContext] = useState(readContextPreference);

      const messagesRef = useRef(null);
      const inputRef = useRef(null);
      const abortRef = useRef(null);
      const runRef = useRef(0);
      const lastRequestRef = useRef(null);

      // A new selection click updates the existing tab's navigation params and
      // revision. requestId is unique per click, so this resets the thread.
      useEffect(() => {
        if (!requestId || lastRequestRef.current === requestId) return;
        lastRequestRef.current = requestId;
        const controller = abortRef.current;
        abortRef.current = null;
        runRef.current += 1;
        if (controller) controller.abort();
        setBusy(false);
        setError('');
        setMessages([]);
        setStreamingText('');
        setContextText(pendingContextFor(requestId));
        setSelectionText(requestedSelection);
        setInput(requestedSelection ? questionFor(requestedSelection, locale) : '');
      }, [requestId]);

      useEffect(
        () => () => {
          runRef.current += 1;
          const controller = abortRef.current;
          abortRef.current = null;
          if (controller) controller.abort();
        },
        [],
      );

      useEffect(() => {
        if (!visible) return;
        const element = inputRef.current;
        if (element) element.focus({ preventScroll: true });
      }, [visible, requestId]);

      useEffect(() => {
        const element = messagesRef.current;
        if (element) element.scrollTop = element.scrollHeight;
      }, [messages, streamingText, busy, error]);

      useEffect(() => {
        const element = inputRef.current;
        if (!element) return;
        element.style.height = 'auto';
        element.style.height = `${Math.min(element.scrollHeight, 160)}px`;
      }, [input]);

      function newChat() {
        const controller = abortRef.current;
        abortRef.current = null;
        runRef.current += 1;
        if (controller) controller.abort();
        setBusy(false);
        setError('');
        setMessages([]);
        setStreamingText('');
        setContextText('');
        setSelectionText('');
        setInput('');
      }

      function toggleContext() {
        if (!contextText) return;
        setIncludeContext((previous) => {
          const next = !previous;
          writeContextPreference(next);
          return next;
        });
      }

      function stop() {
        const controller = abortRef.current;
        abortRef.current = null;
        if (controller) controller.abort();
      }

      async function send() {
        const text = input.trim();
        if (!text || busy || abortRef.current) return;

        const previousMessages = messages;
        const nextMessages = [...previousMessages, { role: 'user', content: text }];
        const runId = ++runRef.current;
        const controller = new AbortController();
        abortRef.current = controller;
        const context = includeContext && contextText ? contextText : undefined;
        let received = '';

        setMessages(nextMessages);
        setStreamingText('');
        setInput('');
        setBusy(true);
        setError('');

        try {
          const answer = await requestAnswer({
            connection: ctx.get?.('connection'),
            messages: nextMessages,
            context,
            signal: controller.signal,
            onDelta: (delta) => {
              if (runId !== runRef.current || controller.signal.aborted) return;
              received += delta;
              setStreamingText(received);
            },
          });
          if (runId !== runRef.current) return;
          setMessages([...nextMessages, { role: 'assistant', content: answer }]);
          setStreamingText('');
          setBusy(false);
        } catch (failure) {
          if (runId !== runRef.current) return;
          if (controller.signal.aborted) {
            if (received.trim()) {
              setMessages([...nextMessages, { role: 'assistant', content: received.trim() }]);
            } else {
              setMessages(previousMessages);
              setInput(text);
            }
            setStreamingText('');
            setBusy(false);
            setError('');
            return;
          }
          if (received.trim()) {
            setMessages([...nextMessages, { role: 'assistant', content: received.trim() }]);
            setStreamingText('');
            setBusy(false);
            setError(describeError(failure, locale));
            return;
          }
          setMessages(previousMessages);
          setStreamingText('');
          setInput(text);
          setBusy(false);
          setError(describeError(failure, locale));
        } finally {
          if (runId === runRef.current) setStreamingText('');
          if (abortRef.current === controller) abortRef.current = null;
        }
      }

      function onKeyDown(event) {
        if (
          event.key === 'Enter' &&
          !event.shiftKey &&
          !event.nativeEvent?.isComposing &&
          event.keyCode !== 229
        ) {
          event.preventDefault();
          void send();
        }
      }

      const empty =
        messages.length === 0 && !busy
          ? h(
              'div',
              { className: 'dsh-ec-empty' },
              h(ChatIcon, { size: 36, className: 'dsh-ec-empty-icon' }),
              h('div', { className: 'dsh-ec-empty-title' }, t('emptyTitle')),
              h('div', { className: 'dsh-ec-empty-text' }, t('emptyText')),
              h('div', { className: 'dsh-ec-empty-tip' }, t('emptyTip')),
            )
          : null;

      const renderedMessages = messages.map((message, index) => {
        const isUser = message.role === 'user';
        return h(
          'div',
          {
            key: `msg-${index}`,
            className: `dsh-ec-msg ${isUser ? 'dsh-ec-msg-user' : 'dsh-ec-msg-assistant'}`,
          },
          h('div', { className: 'dsh-ec-msg-role' }, isUser ? t('you') : t('assistant')),
          isUser
            ? h('div', { className: 'dsh-ec-bubble' }, message.content)
            : h('div', { className: 'dsh-ec-answer' }, renderMarkdown(message.content)),
        );
      });

      const streamingMessage = streamingText
        ? h(
            'div',
            { className: 'dsh-ec-msg dsh-ec-msg-assistant' },
            h('div', { className: 'dsh-ec-msg-role' }, t('assistant')),
            h('div', { className: 'dsh-ec-answer' }, renderMarkdown(streamingText)),
          )
        : null;

      const thinking = busy && !streamingText
        ? h(
            'div',
            { className: 'dsh-ec-msg dsh-ec-msg-assistant' },
            h('div', { className: 'dsh-ec-msg-role' }, t('assistant')),
            h(
              'div',
              { className: 'dsh-ec-thinking' },
              h('span', null, t('thinking')),
              h(
                'span',
                { className: 'dsh-ec-dots', 'aria-hidden': 'true' },
                [0, 1, 2].map((dot) =>
                  h('span', {
                    key: dot,
                    className: 'dsh-ec-dot',
                    style: { animationDelay: `${dot * 0.15}s` },
                  }),
                ),
              ),
            ),
          )
        : null;

      const errorBanner = error
        ? h(
            'div',
            { className: 'dsh-ec-error', role: 'alert' },
            h('span', { className: 'dsh-ec-error-text' }, error),
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-ec-error-x',
                'aria-label': t('dismiss'),
                title: t('dismiss'),
                onClick: () => setError(''),
              },
              '×',
            ),
          )
        : null;

      const selectionCard = selectionText
        ? h(
            'div',
            { className: 'dsh-ec-selection' },
            h('div', { className: 'dsh-ec-selection-label' }, t('selectionLabel')),
            h('div', { className: 'dsh-ec-selection-text', title: selectionText }, selectionText),
          )
        : null;

      const contextPanel = contextText
        ? h(
            'div',
            { className: 'dsh-ec-context' },
            h(
              'div',
              { className: 'dsh-ec-context-row' },
              h(
                'div',
                { className: 'dsh-ec-context-text' },
                h('span', { className: 'dsh-ec-context-label' }, t('contextLabel')),
                h('span', { className: 'dsh-ec-context-hint' }, t('contextHint')),
              ),
              h(
                'button',
                {
                  type: 'button',
                  role: 'switch',
                  className: `dsh-ec-switch${includeContext ? ' dsh-ec-switch-on' : ''}`,
                  'aria-checked': includeContext,
                  'aria-label': t('contextLabel'),
                  title: t('contextHint'),
                  onClick: toggleContext,
                },
                h('span', { className: 'dsh-ec-switch-knob', 'aria-hidden': 'true' }),
              ),
            ),
            h(
              'details',
              { className: 'dsh-ec-context-details' },
              h(
                'summary',
                null,
                `${t('contextPreview')} (${contextText.length} ${t('contextChars')})`,
              ),
              h('div', { className: 'dsh-ec-context-preview' }, contextText),
            ),
          )
        : null;

      return h(
        'div',
        { className: 'dsh-ec-side-root', 'data-dsh-ephemeral-chat': 'chat' },
        h(
          'div',
          { className: 'dsh-ec-head' },
          h(
            'div',
            { className: 'dsh-ec-head-title' },
            h(ChatIcon, { size: 15 }),
            h(
              'div',
              { className: 'dsh-ec-head-text' },
              h('div', { className: 'dsh-ec-head-name' }, t('tabTitle')),
              h('div', { className: 'dsh-ec-head-sub' }, t('headerSub')),
            ),
          ),
          h(
            'button',
            { type: 'button', className: 'dsh-ec-new', onClick: newChat },
            t('newChat'),
          ),
        ),
        selectionCard,
        contextPanel,
        h(
          'div',
          { className: 'dsh-ec-messages', ref: messagesRef, role: 'log', 'aria-live': 'polite' },
          empty,
          renderedMessages,
          streamingMessage,
          thinking,
        ),
        errorBanner,
        h(
          'div',
          { className: 'dsh-ec-composer' },
          h(
            'div',
            { className: 'dsh-ec-input-wrap' },
            h('textarea', {
              ref: inputRef,
              className: 'dsh-ec-input',
              rows: 1,
              value: input,
              placeholder: t('placeholder'),
              disabled: busy,
              'aria-label': t('placeholder'),
              onChange: (event) => setInput(event.target.value),
              onKeyDown,
            }),
            h(
              'button',
              {
                type: 'button',
                className: `dsh-ec-send${busy ? ' dsh-ec-stop' : ''}`,
                disabled: busy ? false : !input.trim(),
                'aria-label': busy ? t('stop') : t('send'),
                title: busy ? t('stop') : t('send'),
                onClick: busy ? stop : () => void send(),
              },
              busy ? h(StopIcon) : h(SendIcon),
            ),
          ),
          h(
            'div',
            { className: 'dsh-ec-foot' },
            h('span', null, t('hint')),
            h('span', null, t('footNote')),
          ),
        ),
      );
    }

    // ------------------------------------------------------ selection toolbar

    function SelectionLauncher(props) {
      const locale = useLocale(props.localeStore);
      const t = (key) => translate(locale, key);
      const [state, setState] = useState({
        visible: false,
        text: '',
        context: '',
        top: 0,
        left: 0,
      });
      const onAskRef = useRef(props.onAsk);
      onAskRef.current = props.onAsk;

      useEffect(() => {
        let timer = null;

        const hide = () => {
          setState((previous) => (previous.visible ? { ...previous, visible: false } : previous));
        };

        const update = () => {
          const selection = window.getSelection?.();
          if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
            hide();
            return;
          }
          const text = selection.toString().trim();
          if (!text) {
            hide();
            return;
          }
          const anchor = selection.anchorNode;
          const focus = selection.focusNode;
          const anchorEl = anchor?.nodeType === 1 ? anchor : anchor?.parentElement;
          const focusEl = focus?.nodeType === 1 ? focus : focus?.parentElement;
          if (!anchorEl || !focusEl) {
            hide();
            return;
          }
          if (
            anchorEl.closest('[data-dsh-ephemeral-chat]') ||
            focusEl.closest('[data-dsh-ephemeral-chat]')
          ) {
            hide();
            return;
          }
          if (
            !anchorEl.closest('[data-conversation-scroll]') ||
            !focusEl.closest('[data-conversation-scroll]')
          ) {
            hide();
            return;
          }
          if (
            anchorEl.closest('input, textarea, [contenteditable="true"], [role="textbox"]') ||
            focusEl.closest('input, textarea, [contenteditable="true"], [role="textbox"]')
          ) {
            hide();
            return;
          }
          let rect;
          try {
            rect = selection.getRangeAt(0).getBoundingClientRect();
          } catch {
            hide();
            return;
          }
          if (!rect || (rect.width === 0 && rect.height === 0)) {
            hide();
            return;
          }
          const buttonWidth = 116;
          const buttonHeight = 32;
          const gap = 7;
          const left = Math.min(
            Math.max(8, rect.left + rect.width / 2 - buttonWidth / 2),
            Math.max(8, window.innerWidth - buttonWidth - 8),
          );
          let top = rect.top - buttonHeight - gap;
          if (top < 8) top = Math.min(window.innerHeight - buttonHeight - 8, rect.bottom + gap);
          top = Math.max(8, top);
          const context = captureSelectionContext(selection);
          setState({ visible: true, text, context, top, left });
        };

        const schedule = () => {
          clearTimeout(timer);
          timer = setTimeout(update, 0);
        };

        const onPointerUp = (event) => {
          if (event.target?.closest?.('[data-dsh-ephemeral-chat]')) return;
          schedule();
        };
        const onPointerDown = (event) => {
          if (event.target?.closest?.('[data-dsh-ephemeral-chat]')) return;
          hide();
        };
        const onKeyUp = (event) => {
          if (event.key === 'Escape') {
            hide();
            return;
          }
          schedule();
        };
        const onSelectionChange = () => {
          const selection = window.getSelection?.();
          if (!selection || selection.rangeCount === 0 || selection.isCollapsed) hide();
        };
        const onScroll = (event) => {
          if (event.target?.closest?.('[data-dsh-ephemeral-chat]')) return;
          hide();
        };
        const onResize = () => hide();

        document.addEventListener('pointerup', onPointerUp, true);
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('keyup', onKeyUp, true);
        document.addEventListener('selectionchange', onSelectionChange);
        window.addEventListener('scroll', onScroll, true);
        window.addEventListener('resize', onResize);

        return () => {
          clearTimeout(timer);
          document.removeEventListener('pointerup', onPointerUp, true);
          document.removeEventListener('pointerdown', onPointerDown, true);
          document.removeEventListener('keyup', onKeyUp, true);
          document.removeEventListener('selectionchange', onSelectionChange);
          window.removeEventListener('scroll', onScroll, true);
          window.removeEventListener('resize', onResize);
        };
      }, []);

      if (!state.visible) return null;

      const open = (event) => {
        event.preventDefault();
        event.stopPropagation();
        const text = state.text;
        const context = state.context;
        if (!text) return;
        setState((previous) => ({ ...previous, visible: false }));
        try {
          window.getSelection?.()?.removeAllRanges?.();
        } catch {
          /* ignore */
        }
        onAskRef.current?.(text, context);
      };

      return h(
        'div',
        {
          className: 'dsh-ec-launcher',
          'data-dsh-ephemeral-chat': 'launcher',
          style: { top: `${state.top}px`, left: `${state.left}px` },
        },
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-ec-launcher-btn',
            'aria-label': t('launcherAria'),
            title: t('launcherAria'),
            onMouseDown: (event) => event.preventDefault(),
            onClick: open,
          },
          h(ChatIcon, { size: 14 }),
          h('span', null, t('launcher')),
        ),
      );
    }

    // --------------------------------------------------------------- mounting

    function apply(ctx) {
      const style = document.createElement('style');
      style.setAttribute('data-dsh-ephemeral-chat', 'style');
      style.textContent = CSS;
      document.head.appendChild(style);

      const localeStore = createLocaleStore(ctx);
      ctx.effect(() => () => localeStore.dispose(), 'dsh-ephemeral-chat: locale');
      ctx.effect(
        () => () => {
          style.remove();
        },
        'dsh-ephemeral-chat: style',
      );

      ctx.inject(['sidebarRight', 'sidebarRightTabs'], (nativeCtx) => {
        nativeCtx.effect(() => {
          const tabs = nativeCtx.get('sidebarRightTabs');
          const sidebar = nativeCtx.get('sidebarRight');
          if (!tabs || !sidebar) return () => {};

          const disposeType = tabs.register({
            id: TAB_ID,
            kind: TAB_KIND,
            keepMounted: true,
            priority: 'extension',
            title: () => translate(localeStore.get(), 'tabTitle'),
            guide: [
              {
                id: 'dsh-ephemeral-chat-guide',
                order: 85,
                title: () => translate(localeStore.get(), 'guideTitle'),
                icon: ChatIcon,
              },
            ],
          });

          const disposeBody = ctx.slots.register(
            {
              name: 'sidebar.right.pane.tab',
              key: TAB_ID,
              inject: () => ({ ctx, localeStore }),
            },
            EphemeralChatBody,
          );

          const host = document.createElement('div');
          host.setAttribute('data-dsh-ephemeral-chat', 'launcher-host');
          document.body.appendChild(host);
          const root =
            typeof ReactDOM.createRoot === 'function' ? ReactDOM.createRoot(host) : null;
          const onAsk = (text, context) => {
            const requestId = createRequestId();
            rememberSelectionContext(requestId, context);
            try {
              sidebar.openTab(TAB_KIND, {
                params: { selection: text, requestId },
              });
            } catch (error) {
              console.warn(
                '[dsh-ephemeral-chat] Could not open the side chat:',
                error?.message ?? error,
              );
            }
          };
          const element = h(SelectionLauncher, { localeStore, onAsk });
          if (root) root.render(element);
          else ReactDOM.render(element, host);

          return () => {
            try {
              if (root) root.unmount();
              else ReactDOM.unmountComponentAtNode?.(host);
            } catch {
              /* ignore */
            }
            host.remove();
            try {
              disposeBody?.();
            } catch {
              /* ignore */
            }
            try {
              disposeType?.();
            } catch {
              /* ignore */
            }
          };
        }, 'dsh-ephemeral-chat: sidebar tab + selection launcher');
      });
    }

    return {
      inject: ['slots', 'locale'],
      apply,
    };
  },
});
