window.__ModuleLoader__.load({
  id: 'dsh-todo-ledger',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const TYPE_ID = 'dsh-todo-ledger:ledger';
    const KIND = 'todo-ledger';
    const ROUTE = '/todo-ledger/projection';
    const ORDER = ['doing', 'todo', 'review', 'blocked'];
    const VISIBLE_REFRESH_MS = 5000;

    const TONE = {
      doing: '#3b82f6',
      todo: '#94a3b8',
      review: '#a855f7',
      blocked: '#ef4444',
      accept: 'var(--dsw-alias-state-success-primary)',
      error: 'var(--dsw-alias-state-error-primary)',
    };

    const LOCALE_NAMESPACE = 'todo-ledger-panel';
    const MESSAGES = {
      zh: {
        title: '待办账本',
        description: '当前目录的账本：进行中、待办、待复核、受阻',
        loading: '正在读取账本…',
        absent: '当前目录没有 .todo/、_todo/ 或 todo/ 账本',
        ambiguous: '未找到可选择的账本，或搜索未完成。请刷新重试。',
        inconsistent: '账本不一致：队列、索引与任务详情对不上',
        error: '读取账本失败',
        stale: '下面是上一次成功读取的结果，正在重试…',
        noSession: '选择一个会话后查看其目录的账本',
        unbound: '此会话目录尚不可用；会话加载后将自动重试',
        empty: '此账本没有已登记的未完成任务；已归档任务不在此显示',
        refresh: '刷新',
        accept: '通过',
        accepting: '处理中…',
        acceptFailed: '接受失败',
        archive: '归档',
        delete: '删除',
        archiveHint: '将任务标记为放弃，保留归档记录。',
        deleteHint: '永久删除任务，不保留归档记录。此操作无法撤销。',
        reason: '原因（选填）',
        confirmArchive: '确认归档',
        confirmDelete: '确认删除',
        cancel: '取消',
        saving: '处理中…',
        archiveFailed: '归档失败',
        deleteFailed: '删除失败',
        invalid: '请检查原因和插件版本。',
        changed: '任务状态已变更，请刷新后重试。',
        missing: '任务已不存在，请刷新。',
        retry: '请刷新账本并核对任务状态。',
        doing: '进行中',
        todo: '待办',
        review: '待复核',
        blocked: '受阻',
        launcher: 'Todo',
        launcherLabel: '打开待办账本浮窗',
        close: '关闭',
        move: '移动窗口',
        resize: '调整窗口大小',
        expandSection: '展开这一组',
        collapseSection: '折叠这一组',
        jumpTo: '跳到',
        chooseProject: '选择项目',
        switchProject: '切换项目',
        currentProgress: '当前进展',
        ledgerCount: '{count} 个账本',
        workspaceGroup: '工作区',
        subprojectGroup: '子项目',
        selectionLost: '所选项目已不可用，请重新选择。',
        unknownCount: '数量未知',
        currentProject: '当前项目',
        incompleteSearch: '扫描未完成，已发现 {count} 个账本；部分项目可能未列出。',
      },
      en: {
        title: 'Todo ledger',
        description: "This directory's ledger: in progress, to do, awaiting review, blocked",
        loading: 'Reading the ledger…',
        absent: 'No .todo/, _todo/ or todo/ ledger in this directory',
        ambiguous: 'No selectable ledger was found, or the search is incomplete. Refresh to retry.',
        inconsistent: 'Ledger is inconsistent: queue, index and task files disagree',
        error: 'Could not read the ledger',
        stale: 'Showing the last successful read; retrying…',
        noSession: 'Select a conversation to view its directory’s ledger',
        unbound: 'This session directory is not available yet; retrying as the session loads',
        empty: 'No active tasks registered in this ledger; archived tasks are not shown',
        refresh: 'Refresh',
        accept: 'Accept',
        accepting: 'Accepting…',
        acceptFailed: 'Could not accept',
        archive: 'Archive',
        delete: 'Delete',
        archiveHint: 'Mark this task as dropped and keep an archive record.',
        deleteHint: 'Permanently delete this task without an archive record. This cannot be undone.',
        reason: 'Reason (optional)',
        confirmArchive: 'Confirm archive',
        confirmDelete: 'Confirm delete',
        cancel: 'Cancel',
        saving: 'Working…',
        archiveFailed: 'Could not archive',
        deleteFailed: 'Could not delete',
        invalid: 'Check the reason and plugin version.',
        changed: 'Task status changed. Refresh before retrying.',
        missing: 'Task no longer exists. Refresh the ledger.',
        retry: 'Refresh the ledger and check the task status.',
        doing: 'In progress',
        todo: 'To do',
        review: 'Awaiting review',
        blocked: 'Blocked',
        launcher: 'Todo',
        launcherLabel: 'Open the Todo ledger window',
        close: 'Close',
        move: 'Move window',
        resize: 'Resize window',
        expandSection: 'Expand this group',
        collapseSection: 'Collapse this group',
        jumpTo: 'Jump to',
        chooseProject: 'Choose a project',
        switchProject: 'Switch project',
        currentProgress: 'Current progress',
        ledgerCount: '{count} ledgers',
        workspaceGroup: 'Workspace',
        subprojectGroup: 'Subprojects',
        selectionLost: 'The selected project is unavailable. Choose another.',
        unknownCount: 'Count unavailable',
        currentProject: 'Current project',
        incompleteSearch: 'Scan incomplete: {count} ledgers found; some projects may be missing.',
      },
    };
    let localeService = null;
    let localeTranslate = null;

    function translate(key, values) {
      let value;
      if (typeof localeTranslate === 'function') {
        try {
          const translated = localeTranslate(key);
          if (typeof translated === 'string' && translated !== key) value = translated;
        } catch {}
      }
      if (value === undefined) value = MESSAGES.en[key] ?? key;
      if (values && typeof value === 'string') {
        for (const [name, replacement] of Object.entries(values)) value = value.replaceAll(`{${name}}`, String(replacement));
      }
      return value;
    }

    function useLocaleRevision() {
      const [, setRevision] = React.useState(0);
      React.useEffect(() => {
        if (typeof localeService?.subscribe !== 'function') return undefined;
        return localeService.subscribe(() => setRevision((value) => value + 1));
      }, []);
    }

    async function load(sessionId, projectRoot, signal) {
      const params = new URLSearchParams();
      if (sessionId) params.set('sessionId', sessionId);
      if (projectRoot) params.set('project', projectRoot);
      const query = params.size > 0 ? `?${params.toString()}` : '';
      const response = await fetch(`${ROUTE}${query}`, { signal, headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    }

    function relativeProjectPath(root, cwd) {
      if (typeof root !== 'string' || typeof cwd !== 'string') return '';
      const normalize = value => value.replaceAll('\\', '/').replace(/\/+$/, '');
      const target = normalize(root);
      const base = normalize(cwd);
      if (target.toLowerCase() === base.toLowerCase()) return '.';
      if (target.toLowerCase().startsWith(`${base.toLowerCase()}/`)) return target.slice(base.length + 1);
      return target;
    }

    function projectCountText(project) {
      const counts = project?.counts;
      if (!counts) return translate('unknownCount');
      const parts = ORDER.filter(status => (counts[status] ?? 0) > 0).map(status => `${translate(status)} ${counts[status]}`);
      return parts.length > 0 ? parts.join(' · ') : '0';
    }

    const sharedSelections = {};
    const selectionListeners = new Set();

    function getSharedSelection(sessionId) {
      return sessionId && Object.hasOwn(sharedSelections, sessionId) ? sharedSelections[sessionId] : null;
    }

    function setSharedSelection(sessionId, root) {
      if (!sessionId) return;
      const current = getSharedSelection(sessionId);
      const next = root ?? null;
      if (current === next) return;
      if (next === null) delete sharedSelections[sessionId];
      else sharedSelections[sessionId] = next;
      for (const listener of [...selectionListeners]) listener();
    }

    function subscribeSelections(listener) {
      selectionListeners.add(listener);
      return () => selectionListeners.delete(listener);
    }

    const styles = {
      shell: { display: 'flex', flexDirection: 'column', gap: '8px', padding: '10px 12px', minHeight: 0, minWidth: 0, flex: '1 1 auto', fontSize: '12px', color: 'var(--dsw-alias-label-primary)' },
      header: { display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 },
      counts: { display: 'flex', gap: '6px', flexWrap: 'wrap', flexShrink: 0, fontVariantNumeric: 'tabular-nums' },
      chip: { padding: '1px 6px', borderRadius: '999px', background: 'var(--dsw-alias-bg-layer-2)', border: '1px solid var(--dsw-alias-border-l1)', cursor: 'pointer' },
      body: { display: 'flex', flexDirection: 'column', gap: '10px', flex: '1 1 auto', minHeight: 0, overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain', scrollbarGutter: 'stable', paddingRight: 4 },
      sectionTitle: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', textTransform: 'uppercase', letterSpacing: '.04em', fontSize: '10px', fontWeight: 600, color: 'var(--dsw-alias-label-secondary)' },
      sectionToggle: { width: '100%', background: 'transparent', border: 0, padding: 0, font: 'inherit', cursor: 'pointer', textAlign: 'left' },
      chevron: { width: '10px', flexShrink: 0, opacity: 0.8 },
      sectionLabel: { display: 'flex', alignItems: 'center', gap: '5px', flex: '1 1 auto', minWidth: 0 },
      dot: { width: '7px', height: '7px', borderRadius: '50%', display: 'inline-block' },
      countPill: { padding: '0 6px', borderRadius: '999px', fontSize: '10px', fontWeight: 600, background: 'var(--dsw-alias-bg-layer-2)' },
      list: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '4px' },
      item: { display: 'flex', flexDirection: 'column', gap: '1px', padding: '3px 6px', borderRadius: '6px', background: 'var(--dsw-alias-bg-layer-2)', border: '1px solid var(--dsw-alias-border-l1)' },
      itemTitle: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      itemMeta: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '4px', overflowWrap: 'anywhere' },
      buttons: { display: 'flex', flexWrap: 'wrap', gap: '4px', marginLeft: 'auto' },
      reason: { minWidth: 0, padding: '4px', font: 'inherit', color: 'inherit', borderRadius: 4, background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid var(--dsw-alias-border-l1)' },
      accept: { background: 'transparent', border: '1px solid var(--dsw-alias-border-l1)', borderRadius: '999px', padding: '0 8px', font: 'inherit', fontSize: '10px', cursor: 'pointer' },
      slug: { color: 'var(--dsw-alias-label-secondary)', fontSize: '10px', fontFamily: 'var(--dsw-alias-font-mono, ui-monospace, monospace)' },
      projectPicker: { display: 'flex', flexDirection: 'column', gap: '4px' },
      projectControl: { width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: '4px', color: 'inherit', cursor: 'pointer', textAlign: 'left', font: 'inherit', boxSizing: 'border-box' },
      projectName: { minWidth: 0, overflowWrap: 'anywhere' },
      projectMeta: { color: 'var(--dsw-alias-label-secondary)', fontSize: '10px' },
      groupLabel: { color: 'var(--dsw-alias-label-secondary)', fontSize: '10px', fontWeight: 600, letterSpacing: '.04em', textTransform: 'uppercase' },
      projectCounts: { flexShrink: 0, textAlign: 'right' },
      progressButton: { border: 0, background: 'transparent', color: 'inherit', font: 'inherit', padding: 0, textAlign: 'left', cursor: 'pointer', width: '100%' },
      progress: { marginTop: '4px', paddingBlock: '4px', borderTop: '1px solid var(--dsw-alias-border-l1)', color: 'var(--dsw-alias-label-secondary)', overflowWrap: 'anywhere' },
      note: { color: 'var(--dsw-alias-label-secondary)', padding: '6px 0', flexShrink: 0 },
      footer: { display: 'flex', justifyContent: 'space-between', gap: '8px', color: 'var(--dsw-alias-label-secondary)', fontSize: '10px', flexShrink: 0, paddingRight: 16 },
      path: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', direction: 'rtl', textAlign: 'left' },
      action: { background: 'transparent', border: '0', padding: 0, color: 'inherit', font: 'inherit', textDecoration: 'underline', cursor: 'pointer' },
    };

    const LAYOUT_KEY = 'dsh-todo-ledger:floating-layout';
    const LEGACY_POSITION_KEY = 'dsh-todo-ledger:floating-position';
    const WINDOW_WIDTH = 360;
    const WINDOW_HEIGHT = 420;
    const MIN_WIDTH = 240;
    const MIN_HEIGHT = 180;
    const WINDOW_MARGIN = 12;

    function clampLayout(layout) {
      const maxWidth = Math.max(MIN_WIDTH, window.innerWidth - 2 * WINDOW_MARGIN);
      const maxHeight = Math.max(MIN_HEIGHT, window.innerHeight - 2 * WINDOW_MARGIN);
      const width = Math.min(maxWidth, Math.max(MIN_WIDTH, Number.isFinite(layout.width) ? layout.width : WINDOW_WIDTH));
      const height = Math.min(maxHeight, Math.max(MIN_HEIGHT, Number.isFinite(layout.height) ? layout.height : WINDOW_HEIGHT));
      const maxX = Math.max(WINDOW_MARGIN, window.innerWidth - width - WINDOW_MARGIN);
      const maxY = Math.max(WINDOW_MARGIN, window.innerHeight - height - WINDOW_MARGIN);
      return {
        x: Math.min(maxX, Math.max(WINDOW_MARGIN, layout.x)),
        y: Math.min(maxY, Math.max(WINDOW_MARGIN, layout.y)),
        width,
        height,
      };
    }

    function initialLayout() {
      const fallback = { x: (window.innerWidth - Math.min(WINDOW_WIDTH, window.innerWidth)) / 2, y: (window.innerHeight - Math.min(WINDOW_HEIGHT, window.innerHeight)) / 2, width: WINDOW_WIDTH, height: WINDOW_HEIGHT };
      for (const key of [LAYOUT_KEY, LEGACY_POSITION_KEY]) {
        try {
          const stored = JSON.parse(window.localStorage.getItem(key));
          if (stored && Number.isFinite(stored.x) && Number.isFinite(stored.y)) return clampLayout({ ...fallback, ...stored });
        } catch {}
      }
      return clampLayout(fallback);
    }

    function saveLayout(layout) {
      try {
        window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      } catch {}
    }

    function BookIcon() {
      return h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
        h('path', { d: 'M12 6c-2.4-1.5-5.3-1.8-9-1v13c3.7-.8 6.6-.5 9 1 2.4-1.5 5.3-1.8 9-1V5c-3.7-.8-6.6-.5-9 1Z' }),
        h('path', { d: 'M12 6v13' }));
    }

    const ledgerResources = new Map();
    const floatingListeners = new Set();
    let floatingRequest = null;
    let floatingRequestSequence = 0;

    function updateFloatingRequest(request) {
      floatingRequest = request;
      for (const listener of floatingListeners) {
        try {
          listener(request);
        } catch {}
      }
    }

    function useFloatingRequest() {
      const [request, setRequest] = React.useState(floatingRequest);
      React.useEffect(() => {
        floatingListeners.add(setRequest);
        return () => floatingListeners.delete(setRequest);
      }, []);
      return request;
    }

    const foregroundListeners = new Set();
    let foregroundSessionId = null;

    function publishForegroundSession(sessionId) {
      const next = typeof sessionId === 'string' && sessionId.length > 0 ? sessionId : null;
      if (next === foregroundSessionId) return;
      foregroundSessionId = next;
      for (const listener of foregroundListeners) {
        try {
          listener(next);
        } catch {}
      }
    }

    function useForegroundSession() {
      const [sessionId, setSessionId] = React.useState(foregroundSessionId);
      React.useEffect(() => {
        foregroundListeners.add(setSessionId);
        setSessionId(foregroundSessionId);
        return () => foregroundListeners.delete(setSessionId);
      }, []);
      return sessionId;
    }

    const RETRY_START_MS = 1000;
    const RETRY_MAX_MS = 10000;

    function getLedgerResource(sessionId, projectRoot) {
      const key = typeof sessionId === 'string' ? JSON.stringify([sessionId, projectRoot ?? null]) : '';
      const existing = ledgerResources.get(key);
      if (existing) return existing;

      const resource = {
        key,
        sessionId,
        state: key ? { phase: 'loading' } : { phase: 'ready', data: { kind: 'no-session' } },
        listeners: new Set(),
        references: 0,
        timer: null,
        controller: null,
        inFlight: false,
        requestToken: 0,
        disposed: false,
        lastData: null,
        retryTimer: null,
        retryDelay: RETRY_START_MS,
      };

      const publish = (state) => {
        if (state.phase === 'ready') resource.lastData = state.data;
        resource.state = state;
        for (const listener of resource.listeners) {
          try {
            listener(state);
          } catch {}
        }
      };

      const clearRetry = () => {
        if (resource.retryTimer === null) return;
        clearTimeout(resource.retryTimer);
        resource.retryTimer = null;
      };

      const scheduleRetry = () => {
        if (resource.disposed || resource.references === 0 || resource.retryTimer !== null) return;
        const delay = resource.retryDelay;
        resource.retryDelay = Math.min(resource.retryDelay * 2, RETRY_MAX_MS);
        resource.retryTimer = setTimeout(() => {
          resource.retryTimer = null;
          void read();
        }, delay);
      };

      const read = async () => {
        if (!key || resource.inFlight || resource.references === 0 || resource.disposed) return;
        resource.inFlight = true;
        const token = ++resource.requestToken;
        const controller = new AbortController();
        resource.controller = controller;
        try {
          const data = await load(resource.sessionId, projectRoot, controller.signal);
          if (!resource.disposed && resource.requestToken === token) {
            resource.retryDelay = RETRY_START_MS;
            clearRetry();
            publish({ phase: 'ready', data });
          }
        } catch (error) {
          if (!resource.disposed && resource.requestToken === token && error?.name !== 'AbortError') {
            publish({
              phase: 'error',
              message: String(error?.message ?? error),
              stale: resource.lastData !== null,
              data: resource.lastData,
            });
            scheduleRetry();
          }
        } finally {
          if (resource.requestToken === token) {
            resource.controller = null;
            resource.inFlight = false;
          }
        }
      };

      resource.refresh = (afterWrite = false) => {
        if (afterWrite && resource.inFlight) {
          resource.controller?.abort();
          resource.inFlight = false;
        }
        void read();
      };
      resource.onReconnect = () => {
        void read();
      };
      resource.onVisibility = () => {
        if (typeof document === 'undefined' || document.visibilityState !== 'hidden') void read();
      };
      resource.subscribe = (listener) => {
        resource.listeners.add(listener);
        resource.references += 1;
        listener(resource.state);
        if (key && resource.references === 1) {
          resource.disposed = false;
          ledgerResources.set(key, resource);
          void read();
          resource.timer = setInterval(() => {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
            void read();
          }, VISIBLE_REFRESH_MS);
          if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('online', resource.onReconnect);
          if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') document.addEventListener('visibilitychange', resource.onVisibility);
        }
        return () => {
          resource.listeners.delete(listener);
          resource.references = Math.max(0, resource.references - 1);
          if (resource.references !== 0) return;
          resource.disposed = true;
          clearRetry();
          if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') window.removeEventListener('online', resource.onReconnect);
          if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') document.removeEventListener('visibilitychange', resource.onVisibility);
          if (resource.timer !== null) clearInterval(resource.timer);
          resource.timer = null;
          resource.requestToken += 1;
          resource.controller?.abort();
          resource.controller = null;
          resource.inFlight = false;
          if (ledgerResources.get(key) === resource) ledgerResources.delete(key);
        };
      };

      ledgerResources.set(key, resource);
      return resource;
    }

    function useLedger(sessionId, projectRoot) {
      const resource = React.useMemo(() => getLedgerResource(sessionId, projectRoot), [sessionId, projectRoot]);
      const [, setState] = React.useState(resource.state);
      const refresh = React.useCallback(() => resource.refresh(), [resource]);
      const afterWrite = React.useCallback(() => ledgerResources.get(resource.key)?.refresh(true), [resource]);

      React.useEffect(() => resource.subscribe(setState), [resource]);

      React.useEffect(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined;
        const wake = () => {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
          resource.refresh();
        };
        window.addEventListener('focus', wake);
        window.addEventListener('pageshow', wake);
        const canWatchDocument = typeof document !== 'undefined' && typeof document.addEventListener === 'function';
        if (canWatchDocument) document.addEventListener('visibilitychange', wake);
        return () => {
          window.removeEventListener('focus', wake);
          window.removeEventListener('pageshow', wake);
          if (canWatchDocument) document.removeEventListener('visibilitychange', wake);
        };
      }, [resource]);

      return { state: resource.state, refresh, afterWrite };
    }

    function TaskActions({ task, sessionId, root, onAccept, accepting, afterWrite }) {
      const [action, setAction] = React.useState(null);
      const [reason, setReason] = React.useState('');
      const [error, setError] = React.useState(null);
      const [saving, setSaving] = React.useState(false);
      const busy = React.useRef(false);
      const triggerRef = React.useRef(null);
      const confirmationRef = React.useRef(null);
      const deleting = action === 'delete';
      const cancel = () => {
        setAction(null);
        setReason('');
        setError(null);
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(() => triggerRef.current?.focus?.());
      };
      const submit = async () => {
        if (!sessionId || !action || busy.current || accepting) return;
        busy.current = true;
        setSaving(true);
        setError(null);
        try {
          const response = await fetch('/todo-ledger/complete', {
            method: 'POST',
            headers: { accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, confirmed: true, reason: reason.trim(), taskSlug: task.slug, sessionId, expectedRoot: root, expectedStatus: task.status }),
          });
          const result = await response.json();
          if (!response.ok || result?.ok !== true) {
            const kind = result?.kind;
            setError(kind === 'stale' ? 'changed' : ['invalid', 'missing', 'absent', 'unbound'].includes(kind) ? kind : 'retry');
            if (['stale', 'missing', 'absent'].includes(kind)) afterWrite();
            return;
          }
          cancel();
          afterWrite();
        } catch {
          setError('retry');
        } finally {
          busy.current = false;
          setSaving(false);
        }
      };
      const button = (key, onClick, color = 'inherit', disabled = false) => h('button', {
        type: 'button', onClick, disabled: disabled || saving || accepting || !sessionId,
        ref: ['archive', 'delete', 'accept', 'accepting'].includes(key) ? triggerRef : undefined,
        style: { ...styles.accept, color, opacity: disabled || saving || accepting ? 0.6 : 1 },
      }, translate(key));
      if (!action) return h('span', { style: styles.buttons },
        task.status === 'review' ? button(accepting ? 'accepting' : 'accept', () => onAccept(task.slug), TONE.accept) : null,
        button('archive', () => setAction('archive')),
        button('delete', () => setAction('delete'), TONE.error));
      return h('span', { ref: confirmationRef, role: 'alertdialog', 'aria-label': translate(deleting ? 'confirmDelete' : 'confirmArchive'), 'aria-live': 'polite', style: { display: 'flex', flexDirection: 'column', gap: 5, width: '100%', paddingBlock: 4 } },
        h('span', { style: { color: deleting ? TONE.error : 'inherit' } }, translate(deleting ? 'deleteHint' : 'archiveHint')),
        h('input', {
          type: 'text', style: styles.reason, autoFocus: true, disabled: saving,
          placeholder: translate('reason'), 'aria-label': translate('reason'), value: reason,
          onChange: (event) => setReason(event.target.value),
          onKeyDown: (event) => {
            event.stopPropagation();
            if (event.key === 'Escape' && !event.nativeEvent?.isComposing && !saving) cancel();
            if (event.key === 'Enter') event.preventDefault();
          },
        }),
        error ? h('span', { role: 'alert', style: { color: TONE.error } }, `${translate(deleting ? 'deleteFailed' : 'archiveFailed')}: ${translate(error)}`) : null,
        h('span', { style: styles.buttons }, button('cancel', cancel),
          button(saving ? 'saving' : deleting ? 'confirmDelete' : 'confirmArchive', submit, deleting ? TONE.error : 'inherit')));
    }

    function Section({ status, tasks, sessionId, root, afterWrite, onAccept, pending, collapsed, onToggle, expandedTasks, onToggleTask, headerRef }) {
      if (tasks.length === 0) return null;
      const tone = TONE[status] ?? TONE.todo;
      return h(
        'div',
        { 'data-todo-ledger-section': status },
        h(
          'button',
          {
            type: 'button',
            ref: headerRef,
            'data-todo-ledger-section-header': status,
            'aria-expanded': collapsed === true ? 'false' : 'true',
            'aria-controls': `todo-ledger-list-${status}`,
            title: collapsed === true ? translate('expandSection') : translate('collapseSection'),
            onClick: () => onToggle(status),
            style: { ...styles.sectionTitle, ...styles.sectionToggle },
          },
          h('span', { style: styles.chevron }, collapsed === true ? '▸' : '▾'),
          h('span', { style: styles.sectionLabel }, h('span', { style: { ...styles.dot, background: tone } }), translate(status)),
          h('span', { style: { ...styles.countPill, color: tone } }, String(tasks.length)),
        ),
        collapsed === true
          ? null
          : h(
              'ul',
              { id: `todo-ledger-list-${status}`, style: styles.list },
              tasks.map((task) => {
                const taskKey = JSON.stringify([sessionId, root, task.slug]);
                const expanded = expandedTasks[taskKey] === true;
                return h(
                  'li',
                  { key: task.slug, style: { ...styles.item, borderLeft: `2px solid ${tone}` }, title: `${task.description} · ${task.slug}` },
                  task.progress
                    ? h('button', {
                        type: 'button',
                        style: styles.progressButton,
                        'aria-expanded': expanded,
                        'aria-controls': `todo-ledger-progress-${task.slug}`,
                        onClick: () => onToggleTask(task.slug),
                      }, h('span', { style: { ...styles.itemTitle, display: 'block' } }, `${expanded ? '▾' : '▸'} ${task.description}`))
                    : h('span', { style: styles.itemTitle }, task.description),
                  h('span', { style: styles.itemMeta },
                    h('span', { style: styles.slug }, task.slug),
                    h(TaskActions, {
                      key: JSON.stringify([sessionId, root, task.slug, status]),
                      task, sessionId, root, onAccept, accepting: pending[taskKey] === true, afterWrite,
                    })),
                  expanded && task.progress
                    ? h('div', { id: `todo-ledger-progress-${task.slug}`, style: styles.progress }, h('div', { style: styles.sectionTitle }, translate('currentProgress')), task.progress)
                    : null,
                );
              }),
            ),
      );
    }

    function Panel(props) {
      useLocaleRevision();
      const [pending, setPending] = React.useState({});
      const [collapsed, setCollapsed] = React.useState({});
      const [expandedTasks, setExpandedTasks] = React.useState({});
      const [, setSelectionRevision] = React.useState(0);
      const [pickerOpen, setPickerOpen] = React.useState({});
      const [selectionNotices, setSelectionNotices] = React.useState({});
      const [panelErrors, setPanelErrors] = React.useState({});
      const bodyRef = React.useRef(null);
      const switchRef = React.useRef(null);
      const emptySwitchRef = React.useRef(null);
      const pickerTriggerRef = React.useRef(null);
      const savedScrollRef = React.useRef(null);
      const headerRefs = React.useRef({});
      const lastDiscoveryRef = React.useRef({ sessionId: null, projects: [], cwd: undefined, incomplete: false });
      const sessionId = typeof props?.sessionId === 'string' ? props.sessionId : undefined;
      const selectedProject = getSharedSelection(sessionId);

      React.useEffect(() => subscribeSelections(() => setSelectionRevision((value) => value + 1)), []);

      const { state, refresh, afterWrite } = useLedger(sessionId, selectedProject ?? undefined);
      const data = state.data ?? null;
      const tasks = Array.isArray(data?.tasks) ? data.tasks : [];
      const counts = data?.counts ?? {};
      const projectChoices = Array.isArray(data?.projectChoices) ? data.projectChoices : Array.isArray(data?.projects) ? data.projects : [];

      const cached = lastDiscoveryRef.current.sessionId === (sessionId ?? null) ? lastDiscoveryRef.current : null;
      const hasDiscovery = data !== null && (Array.isArray(data?.projectChoices) || Array.isArray(data?.projects));
      const knownProjects = hasDiscovery ? projectChoices : (cached?.projects ?? []);
      const knownCwd = data?.cwd ?? cached?.cwd;
      const incomplete = hasDiscovery ? data.incomplete === true : cached?.incomplete === true;
      const activeRoot = selectedProject ?? data?.projectSelection ?? data?.root ?? undefined;
      const displayRoot = data?.root ?? activeRoot;
      const currentProject = knownProjects.find((project) => project.root === activeRoot);
      const pickerAuto = data?.kind === 'ambiguous' && knownProjects.length > 0 && !displayRoot;
      const pickerState = sessionId ? pickerOpen[sessionId] : undefined;
      const pickerVisible = pickerState === true || (pickerState !== false && (pickerAuto || data?.selectionInvalid === true));
      const showSwitcher = knownProjects.length > 1 || incomplete || data?.selectionInvalid === true || pickerVisible;
      const errorKey = JSON.stringify([sessionId ?? '', displayRoot ?? null]);
      const actionError = sessionId ? panelErrors[errorKey] ?? null : null;

      React.useEffect(() => {
        if (!sessionId || !data?.selectionInvalid) return;
        if (selectedProject !== null) setSharedSelection(sessionId, null);
        setPickerOpen((current) => (current[sessionId] === true ? current : { ...current, [sessionId]: true }));
        setSelectionNotices((current) => (current[sessionId] === true ? current : { ...current, [sessionId]: true }));
      }, [sessionId, data?.selectionInvalid, selectedProject]);

      React.useEffect(() => {
        if (!data || (data.cwd === undefined && projectChoices.length === 0)) return;
        lastDiscoveryRef.current = {
          sessionId: sessionId ?? null,
          projects: projectChoices,
          cwd: data.cwd,
          incomplete: data.incomplete === true,
        };
      }, [sessionId, data, projectChoices.length]);

      const sectionKey = (status) => JSON.stringify([sessionId ?? '', displayRoot ?? '', 'section', status]);
      const toggleSection = (status) => {
        const key = sectionKey(status);
        setCollapsed((current) => ({ ...current, [key]: current[key] !== true }));
      };
      const toggleTask = (slug) => {
        const key = JSON.stringify([sessionId, displayRoot, slug]);
        setExpandedTasks((current) => ({ ...current, [key]: current[key] !== true }));
      };
      const runFrame = (callback) => {
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(callback);
        else callback();
      };
      const jumpToSection = (status) => {
        const key = sectionKey(status);
        const scroll = () => {
          const scroller = bodyRef.current;
          const header = headerRefs.current[status];
          if (!scroller || !header) return;
          scroller.scrollTop += header.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
        };
        setCollapsed((current) => (current[key] === true ? { ...current, [key]: false } : current));
        runFrame(scroll);
      };

      const accept = React.useCallback(async (slug) => {
        if (!sessionId || !displayRoot) return;
        const projectRoot = displayRoot;
        const pendingKey = JSON.stringify([sessionId, projectRoot, slug]);
        const targetErrorKey = JSON.stringify([sessionId, projectRoot]);
        setPanelErrors((current) => ({ ...current, [targetErrorKey]: null }));
        setPending((current) => ({ ...current, [pendingKey]: true }));
        try {
          const query = new URLSearchParams({ slug });
          query.set('expectedRoot', projectRoot);
          query.set('sessionId', sessionId);
          const response = await fetch(`${ROUTE.replace('projection', 'complete')}?${query.toString()}`, { headers: { accept: 'application/json' } });
          const body = await response.json().catch(() => ({}));
          if (!response.ok || body.ok !== true) {
            const failure = body.kind === 'stale' ? 'changed' : ['invalid', 'missing', 'absent', 'unbound'].includes(body.kind) ? body.kind : body.message ?? `HTTP ${response.status}`;
            setPanelErrors((current) => ({ ...current, [targetErrorKey]: `${translate('acceptFailed')}: ${translate(failure)}` }));
            if (['stale', 'missing', 'absent', 'invalid'].includes(body.kind)) refresh();
            return;
          }
          refresh();
        } catch (error) {
          setPanelErrors((current) => ({ ...current, [targetErrorKey]: `${translate('acceptFailed')}: ${error?.message ?? error}` }));
        } finally {
          setPending((current) => {
            if (!Object.hasOwn(current, pendingKey)) return current;
            const next = { ...current };
            delete next[pendingKey];
            return next;
          });
        }
      }, [sessionId, displayRoot, refresh]);

      const openPicker = (triggerRef) => {
        if (!sessionId) return;
        if (bodyRef.current) savedScrollRef.current = bodyRef.current.scrollTop;
        pickerTriggerRef.current = triggerRef?.current ?? switchRef.current;
        setPickerOpen((current) => ({ ...current, [sessionId]: true }));
      };
      const closePicker = () => {
        if (!sessionId) return;
        setPickerOpen((current) => ({ ...current, [sessionId]: false }));
        setSelectionNotices((current) => (current[sessionId] ? { ...current, [sessionId]: false } : current));
        runFrame(() => {
          if (bodyRef.current && savedScrollRef.current !== null) bodyRef.current.scrollTop = savedScrollRef.current;
          (pickerTriggerRef.current ?? switchRef.current)?.focus?.();
        });
      };
      const togglePicker = () => {
        if (!sessionId) return;
        if (pickerVisible) closePicker();
        else openPicker(switchRef);
      };
      const selectProject = (root) => {
        if (!sessionId || typeof root !== 'string') return;
        if (root === activeRoot && !data?.selectionInvalid && data?.kind !== 'ambiguous') {
          closePicker();
          return;
        }
        setSharedSelection(sessionId, root);
        setPickerOpen((current) => ({ ...current, [sessionId]: false }));
        setSelectionNotices((current) => (current[sessionId] ? { ...current, [sessionId]: false } : current));
        setPending({});
        setExpandedTasks({});
        setCollapsed({});
        setPanelErrors({});
        pickerTriggerRef.current = null;
        savedScrollRef.current = 0;
        runFrame(() => {
          if (bodyRef.current) bodyRef.current.scrollTop = 0;
          switchRef.current?.focus?.();
        });
      };
      const handleKeyDown = (event) => {
        if (!pickerVisible || event.key !== 'Escape' || event.nativeEvent?.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        closePicker();
      };

      let note = null;
      if (state.phase === 'loading' && data === null) note = translate('loading');
      else if (state.phase === 'error' && (state.stale !== true || data === null)) note = `${translate('error')}: ${state.message}`;
      else if (data === null) note = translate('error');
      else if (data.kind === 'absent') note = translate('absent');
      else if (data.kind === 'ambiguous') {
        if (!pickerVisible) note = knownProjects.length > 0 ? translate('chooseProject') : translate('ambiguous');
      } else if (data.kind === 'inconsistent') note = translate('inconsistent');
      else if (data.kind === 'no-session') note = translate('noSession');
      else if (data.kind === 'unbound') note = translate('unbound');
      else if (data.kind === 'error') note = `${translate('error')}: ${data.message ?? ''}`;
      else if (data.kind === 'ready' && tasks.length === 0 && !pickerVisible) note = translate('empty');
      const emptyState = !pickerVisible && data?.kind === 'ready' && tasks.length === 0 && data !== null;
      const errorNote = state.phase === 'error' || data?.kind === 'error' || data?.kind === 'inconsistent';

      const renderProject = (project) => {
        const name = project.name || project.root || '';
        const isCurrent = project.root === activeRoot;
        const normalized = String(name).toLocaleLowerCase();
        const duplicateName = knownProjects.filter((other) => String(other.name || other.root || '').toLocaleLowerCase() === normalized).length > 1;
        const relative = duplicateName ? relativeProjectPath(project.root, knownCwd) : '';
        const countText = projectCountText(project);
        const aria = [name, relative, countText, project.root, isCurrent ? translate('currentProject') : null].filter(Boolean).join(', ');
        return h('button', {
          type: 'button',
          key: project.root,
          style: { ...styles.item, ...styles.projectControl, fontWeight: isCurrent ? 600 : undefined },
          title: project.root,
          'aria-label': aria,
          'aria-current': isCurrent ? 'true' : undefined,
          'data-todo-ledger-project': project.root,
          onClick: () => selectProject(project.root),
        },
        h('span', { style: { ...styles.projectName, flex: '1 1 auto' } },
          h('span', { style: { display: 'block' } }, `${isCurrent ? '✓ ' : ''}${name}`),
          duplicateName && relative ? h('span', { style: { ...styles.projectMeta, display: 'block' } }, relative) : null),
        h('span', { style: { ...styles.projectMeta, ...styles.projectCounts } }, countText));
      };
      const renderGroup = (key, label, items) => items.length === 0 ? null : h('div', { key, style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
        h('span', { style: styles.groupLabel }, label),
        ...items.map(renderProject));
      const picker = h('div', { id: 'todo-ledger-project-picker', role: 'group', 'aria-label': translate('chooseProject'), style: styles.projectPicker },
        h('div', { style: styles.sectionTitle },
          h('span', null, translate('chooseProject')),
          h('button', { type: 'button', style: styles.action, onClick: closePicker, 'data-todo-ledger-project-cancel': '' }, translate('cancel'))),
        renderGroup('workspace-projects', translate('workspaceGroup'), knownProjects.filter((project) => project.root === knownCwd)),
        renderGroup('subproject-projects', translate('subprojectGroup'), knownProjects.filter((project) => project.root !== knownCwd)),
        knownProjects.length === 0 ? h('span', { key: 'no-projects', style: styles.note }, translate('ambiguous')) : null);

      const switcher = showSwitcher
        ? h('button', {
            ref: switchRef,
            type: 'button',
            style: { ...styles.item, ...styles.projectControl },
            'aria-expanded': pickerVisible,
            'aria-controls': 'todo-ledger-project-picker',
            'data-todo-ledger-project-switch': '',
            title: currentProject?.root ?? displayRoot ?? '',
            onClick: togglePicker,
          },
          h('span', { style: { ...styles.projectName, flex: '1 1 auto' } }, currentProject?.name ?? translate('chooseProject')),
          h('span', { style: { ...styles.projectMeta, flexShrink: 0 } }, `· ${translate('ledgerCount', { count: knownProjects.length })} ${pickerVisible ? '▴' : '▾'}`))
        : null;
      const countChips = ORDER.filter((status) => (counts[status] ?? 0) > 0).map((status) => h('button', {
        type: 'button',
        key: status,
        style: { ...styles.chip, color: TONE[status] ?? TONE.todo, cursor: 'pointer', font: 'inherit', fontSize: '12px' },
        title: `${translate('jumpTo')} ${translate(status)}`,
        'aria-label': `${translate('jumpTo')} ${translate(status)}`,
        'data-todo-ledger-chip': status,
        onClick: () => jumpToSection(status),
      }, `${translate(status)} ${counts[status]}`));
      const staleBanner = state.phase === 'error' && data !== null
        ? h('div', { style: { ...styles.note, color: TONE.error }, 'data-todo-ledger-stale': '' }, translate('stale'))
        : null;
      const selectionNotice = Boolean(sessionId && (selectionNotices[sessionId] === true || data?.selectionInvalid === true));
      const selectionBanner = selectionNotice
        ? h('div', { style: styles.note, role: 'status', 'data-todo-ledger-selection-lost': '' }, translate('selectionLost'))
        : null;
      const incompleteNotice = incomplete
        ? h('div', { style: styles.note, role: 'status', 'data-todo-ledger-incomplete': '' }, translate('incompleteSearch', { count: knownProjects.length }))
        : null;
      const body = h('div', { ref: bodyRef, style: styles.body },
        pickerVisible
          ? picker
          : note === null
            ? ORDER.map((status) => h(Section, {
                key: status,
                status,
                tasks: tasks.filter((task) => task.status === status),
                sessionId,
                root: displayRoot,
                afterWrite,
                onAccept: accept,
                pending,
                collapsed: collapsed[sectionKey(status)] === true,
                onToggle: toggleSection,
                expandedTasks,
                onToggleTask: toggleTask,
                headerRef: (node) => {
                  headerRefs.current[status] = node;
                },
              }))
            : h('div', { style: errorNote ? { ...styles.note, color: TONE.error } : styles.note, 'data-todo-ledger-empty': emptyState ? '' : undefined },
                note,
                emptyState ? h('span', { style: { display: 'inline-flex', gap: '8px', marginLeft: '8px' } },
                  showSwitcher ? h('button', { ref: emptySwitchRef, type: 'button', style: styles.action, onClick: () => openPicker(emptySwitchRef), 'data-todo-ledger-empty-switch': '' }, translate('switchProject')) : null,
                  h('button', { type: 'button', style: styles.action, onClick: () => refresh() }, translate('refresh'))) : null));

      return h('div', { style: styles.shell, 'data-todo-ledger-panel': '', onKeyDown: handleKeyDown },
        switcher,
        !pickerVisible && countChips.length > 0 ? h('div', { style: styles.header }, h('div', { style: styles.counts }, countChips)) : null,
        staleBanner,
        selectionBanner,
        incompleteNotice,
        body,
        actionError === null ? null : h('div', { style: { ...styles.note, color: TONE.error }, role: 'alert' }, actionError),
        h('div', { style: styles.footer },
          h('span', { style: styles.path, title: displayRoot ?? data?.cwd ?? '' }, displayRoot ?? data?.cwd ?? ''),
          h('button', { type: 'button', style: styles.action, onClick: () => refresh() }, translate('refresh'))));
    }

    function ComposerLauncher({ sessionId }) {
      useLocaleRevision();
      const foreground = useForegroundSession();
      React.useEffect(() => {
        publishForegroundSession(sessionId);
      }, [sessionId]);
      const request = useFloatingRequest();
      const [highlighted, setHighlighted] = React.useState(false);
      const expanded = Boolean(request) && (foreground === null || foreground === sessionId);
      return h('button', {
        type: 'button',
        'data-todo-ledger-launcher': '',
        'aria-label': translate('launcherLabel'),
        'aria-expanded': expanded,
        onClick: () => updateFloatingRequest(expanded ? null : { sessionId, token: ++floatingRequestSequence }),
        onMouseEnter: () => setHighlighted(true),
        onMouseLeave: () => setHighlighted(false),
        onFocus: () => setHighlighted(true),
        onBlur: () => setHighlighted(false),
        style: { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '2px 8px', border: 0, borderRadius: 6, background: expanded || highlighted ? 'var(--dsw-alias-interactive-bg-hover)' : 'transparent', color: 'var(--dsw-alias-label-secondary)', opacity: expanded || highlighted ? 1 : 0.8, font: 'inherit', fontSize: '13px', fontWeight: 400, fontVariantNumeric: 'normal', letterSpacing: 'normal', lineHeight: 'inherit', cursor: 'pointer' },
      }, h(BookIcon), translate('launcher'));
    }

    function FloatingOverlay() {
      useLocaleRevision();
      const request = useFloatingRequest();
      const foreground = useForegroundSession();
      const [layout, setLayout] = React.useState(initialLayout);
      const layoutRef = React.useRef(layout);
      const dragRef = React.useRef(null);
      const resizeRef = React.useRef(null);
      layoutRef.current = layout;

      React.useEffect(() => {
        const onResize = () => setLayout((current) => clampLayout(current));
        const onMove = (event) => {
          const drag = dragRef.current;
          if (drag && drag.pointerId === event.pointerId) {
            const next = clampLayout({ ...layoutRef.current, x: drag.x + event.clientX - drag.clientX, y: drag.y + event.clientY - drag.clientY });
            layoutRef.current = next;
            setLayout(next);
            return;
          }
          const resize = resizeRef.current;
          if (resize && resize.pointerId === event.pointerId) {
            const next = clampLayout({ ...layoutRef.current, width: resize.width + event.clientX - resize.clientX, height: resize.height + event.clientY - resize.clientY });
            layoutRef.current = next;
            setLayout(next);
          }
        };
        const onEnd = (event) => {
          const active = dragRef.current?.pointerId === event.pointerId || resizeRef.current?.pointerId === event.pointerId;
          if (!active) return;
          dragRef.current = null;
          resizeRef.current = null;
          saveLayout(layoutRef.current);
        };
        window.addEventListener('resize', onResize);
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onEnd);
        window.addEventListener('pointercancel', onEnd);
        return () => {
          window.removeEventListener('resize', onResize);
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onEnd);
          window.removeEventListener('pointercancel', onEnd);
          dragRef.current = null;
          resizeRef.current = null;
        };
      }, []);

      if (!request) return null;
      const close = () => {
        if (floatingRequest?.token === request.token) updateFloatingRequest(null);
      };
      const moveByKeyboard = (event) => {
        const deltas = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] };
        const delta = deltas[event.key];
        if (!delta) return;
        event.preventDefault();
        const next = clampLayout({ ...layoutRef.current, x: layoutRef.current.x + delta[0], y: layoutRef.current.y + delta[1] });
        layoutRef.current = next;
        setLayout(next);
        saveLayout(next);
      };
      const startResize = (event) => {
        if (event.button !== 0) return;
        resizeRef.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, width: layoutRef.current.width, height: layoutRef.current.height };
        event.preventDefault();
      };
      const resizeByKeyboard = (event) => {
        const deltas = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] };
        const delta = deltas[event.key];
        if (!delta) return;
        event.preventDefault();
        const next = clampLayout({ ...layoutRef.current, width: layoutRef.current.width + delta[0], height: layoutRef.current.height + delta[1] });
        layoutRef.current = next;
        setLayout(next);
        saveLayout(next);
      };
      return h('div', {
        'data-todo-ledger-overlay': '',
        style: { position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 80 },
      }, h('section', {
        role: 'region',
        'aria-label': translate('title'),
        style: { position: 'absolute', left: layout.x, top: layout.y, width: layout.width, height: layout.height, display: 'flex', flexDirection: 'column', overflow: 'hidden', pointerEvents: 'auto', borderRadius: 14, border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)', boxShadow: '0 12px 40px rgba(0, 0, 0, 0.28), 0 2px 8px rgba(0, 0, 0, 0.12)' },
      }, h('div', {
        style: { display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderBottom: '1px solid var(--dsw-alias-border-l1)' },
      }, h('div', {
        role: 'button', tabIndex: 0, 'aria-label': translate('move'), title: translate('move'),
        onKeyDown: moveByKeyboard,
        onPointerDown: (event) => {
          if (event.button !== 0) return;
          dragRef.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, x: layoutRef.current.x, y: layoutRef.current.y };
          event.preventDefault();
        },
        style: { display: 'flex', flex: 1, alignItems: 'center', gap: 7, minWidth: 0, cursor: 'grab', touchAction: 'none', userSelect: 'none', fontWeight: 600 },
      }, h(BookIcon), translate('title')), h('button', {
        type: 'button', 'aria-label': translate('close'), title: translate('close'), onClick: close,
        style: { border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 18 },
      }, '×')), h('div', { style: { flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' } }, h(Panel, { key: request.token, sessionId: foreground })), h('div', {
        role: 'separator',
        tabIndex: 0,
        'aria-orientation': 'horizontal',
        'aria-label': translate('resize'),
        title: translate('resize'),
        'data-todo-ledger-resize': '',
        onKeyDown: resizeByKeyboard,
        onPointerDown: startResize,
        style: { position: 'absolute', right: 0, bottom: 0, width: 16, height: 16, display: 'flex', alignItems: 'flex-end', justifyContent: 'flex-end', padding: 3, cursor: 'nwse-resize', touchAction: 'none', color: 'var(--dsw-alias-label-secondary)', opacity: 0.6 },
      }, h('svg', { width: 10, height: 10, viewBox: '0 0 10 10', 'aria-hidden': 'true' },
        h('path', { d: 'M9 1 1 9M9 5 5 9', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round', fill: 'none' })))));
    }

    return {
      name: 'todo-ledger-panel',
      inject: ['slots'],
      apply(ctx) {
        ctx.inject(['locale'], (owner) => {
          const service = owner.get('locale');
          if (service === undefined) return;
          owner.effect(
            () => {
              const disposers = [];
              localeService = service;
              try {
                const dispose = service.register(LOCALE_NAMESPACE, 'en', MESSAGES.en);
                if (typeof dispose === 'function') disposers.push(dispose);
              } catch {}
              try {
                const dispose = service.register(LOCALE_NAMESPACE, 'zh', MESSAGES.zh);
                if (typeof dispose === 'function') disposers.push(dispose);
              } catch {}
              try {
                localeTranslate = service.bind(LOCALE_NAMESPACE);
              } catch {
                localeTranslate = null;
              }
              return () => {
                for (const dispose of disposers.reverse()) {
                  try {
                    dispose();
                  } catch {}
                }
                if (localeService === service) {
                  localeService = null;
                  localeTranslate = null;
                }
              };
            },
            'todo-ledger.locale',
          );
        });

        ctx.inject(['sidebarRightTabs'], (owner) => {
          const tabs = owner.get('sidebarRightTabs');
          if (tabs === undefined) return;
          owner.effect(
            () =>
              tabs.register({
                id: TYPE_ID,
                kind: KIND,
                title: () => translate('title'),
                icon: () => h(BookIcon),
                guide: [{ order: 100, title: () => translate('title'), description: () => translate('description') }],
              }),
            'todo-ledger.tab-type',
          );
        });

        ctx.slots.inject('conversation.composer.dock', () =>
          ctx.slots.register(
            {
              name: 'conversation.composer.dock',
              id: 'dsh-todo-ledger:launcher',
              order: 2,
            },
            ComposerLauncher,
          ),
        );

        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register(
            { name: 'shell.overlay', id: 'dsh-todo-ledger:floating' },
            FloatingOverlay,
          ),
        );

        ctx.slots.inject('sidebar.right.pane.tab', () =>
          ctx.slots.register(
            {
              name: 'sidebar.right.pane.tab',
              key: TYPE_ID,
            },
            Panel,
          ),
        );
      },
    };
  },
});
