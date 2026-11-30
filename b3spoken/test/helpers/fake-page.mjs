// The fake page shared by the session tests and the app's apply test: a small DOM model behind the fake DevTools script.
export const PUBLIC_IP = '93.184.216.34';
export const PAGE_URL = 'https://boards.greenhouse.io/acme/jobs/4242#app';

function matches(el, sel) {
  const s = String(sel).trim();
  if (s.includes(',')) return s.split(',').map(x => x.trim().toLowerCase()).includes(el.tag.toLowerCase());
  let m;
  if ((m = s.match(/^#(.+)$/))) return el.id === m[1];
  if ((m = s.match(/^\[([a-z-]+)="(.*)"\]$/))) {
    if (m[1] === 'id') return el.id === m[2];
    if (m[1] === 'name') return el.name === m[2];
    if (m[1] === 'data-automation-id') return el.automationId === m[2];
    if (m[1] === 'aria-label') return el.label === m[2];
    return false;
  }
  return s.toLowerCase() === el.tag.toLowerCase();
}

export function fakePage(spec, { url = PAGE_URL, frameId = 'F1', remoteIP = PUBLIC_IP, deaf = false } = {}) {
  let nextNode = 100, nextBackend = 900;
  const els = spec.map(s => ({
    tag: (s.tag ?? 'input').toLowerCase(),
    type: s.type ?? ((s.tag ?? 'input') === 'input' ? 'text' : ''),
    id: s.id ?? '', name: s.name ?? '', automationId: s.automationId ?? '', label: s.label ?? '',
    autocomplete: s.autocomplete ?? '', required: !!s.required, maxlength: s.maxlength ?? null,
    role: s.role ?? '', hasPopup: s.hasPopup ?? '', ariaAutocomplete: s.ariaAutocomplete ?? '',
    src: s.src ?? '', w: s.w ?? 240, h: s.h ?? 32, value: s.value ?? '', visible: s.visible !== false,
    nodeId: nextNode++, backendNodeId: nextBackend++,
  }));
  const api = {
    els, url, frameId, remoteIP, deaf, frameNavigated: true, fake: null,
    focused: null, typed: [], files: [], navigations: 0,
    find: sel => els.find(e => matches(e, sel)),
    write(sel, text) { api.find(sel).value = text; },
    remap(sel) { const e = api.find(sel); e.nodeId = nextNode++; e.backendNodeId = nextBackend++; },
    patch(sel, over) { Object.assign(api.find(sel), over); },
    // What the browser reports after a navigation: the document's own response (carrying the resolved address it
    // actually came from), the frame tree update, then load.
    settle() {
      setTimeout(() => {
        if (api.remoteIP !== null) {
          api.fake?.emit('Network.responseReceived', {
            requestId: 'R1', frameId: api.frameId, type: 'Document',
            response: { url: api.url, status: 200, remoteIPAddress: api.remoteIP },
          });
        }
        if (api.frameNavigated) api.fake?.emit('Page.frameNavigated', { frame: { id: api.frameId, url: api.url } });
        // A real browser also reports every embedded frame it loads (a CAPTCHA, a tag manager), with its parent.
        // The fixtures put an iframe in the page spec, so each one is reported here.
        if (api.frameNavigated) {
          els.filter(e => e.tag === 'iframe' && e.src).forEach((e, i) => {
            api.fake?.emit('Page.frameNavigated', { frame: { id: `SF${i + 1}`, parentId: api.frameId, url: e.src } });
          });
        }
        api.fake?.emit('Page.loadEventFired', { timestamp: 1 });
      }, 0);
    },
  };
  const byNode = id => els.find(e => e.nodeId === id);
  const attrs = e => {
    const a = [];
    const push = (k, v) => { if (v !== '' && v !== null && v !== undefined) a.push(k, String(v)); };
    push('id', e.id); push('name', e.name);
    if (e.tag === 'input') push('type', e.type);
    push('autocomplete', e.autocomplete);
    if (e.required) a.push('required', '');
    if (e.maxlength !== null) push('maxlength', e.maxlength);
    push('data-automation-id', e.automationId);
    push('src', e.src); push('aria-haspopup', e.hasPopup); push('aria-autocomplete', e.ariaAutocomplete);
    return a;
  };
  const roleOf = e => e.role || (e.tag === 'select' ? 'combobox' : e.tag === 'iframe' ? 'Iframe' : 'textbox');
  const axNodes = () => els.map((e, i) => ({
    nodeId: String(i + 1), backendDOMNodeId: e.backendNodeId, ignored: !e.visible,
    role: { type: 'role', value: roleOf(e) },
    name: { type: 'computedString', value: e.label },
    value: { type: 'computedString', value: e.value },
    properties: [
      ...(e.required ? [{ name: 'required', value: { type: 'boolean', value: true } }] : []),
      ...(e.hasPopup ? [{ name: 'hasPopup', value: { type: 'token', value: e.hasPopup } }] : []),
      ...(e.ariaAutocomplete ? [{ name: 'autocomplete', value: { type: 'token', value: e.ariaAutocomplete } }] : []),
      ...(e.visible ? [] : [{ name: 'hidden', value: { type: 'boolean', value: true } }]),
    ],
    childIds: [],
  }));
  const script = {
    'Target.getTargets': () => ({ targetInfos: [{ targetId: 'T1', type: 'page', url: api.url, attached: false }] }),
    'Target.attachToTarget': { sessionId: 'S1' },
    'Page.enable': {}, 'Network.enable': {}, 'Accessibility.enable': {},
    'Page.getFrameTree': () => ({ frameTree: { frame: { id: api.frameId, url: api.url } } }),
    'Page.navigate': () => { api.navigations++; api.settle(); return { frameId: api.frameId, loaderId: 'L1' }; },
    'DOM.getDocument': () => ({ root: { nodeId: 1, backendNodeId: 1, documentURL: api.url } }),
    'DOM.querySelectorAll': p => ({ nodeIds: els.filter(e => matches(e, p.selector)).map(e => e.nodeId) }),
    'DOM.querySelector': p => ({ nodeId: (els.find(e => matches(e, p.selector)) ?? {}).nodeId ?? 0 }),
    'DOM.describeNode': p => {
      const e = byNode(p.nodeId);
      return e ? { node: { nodeId: e.nodeId, backendNodeId: e.backendNodeId, nodeName: e.tag.toUpperCase(), attributes: attrs(e) } }
        : { error: { message: 'Could not find node with given id' } };
    },
    'DOM.getBoxModel': p => {
      const e = byNode(p.nodeId);
      return e && e.visible ? { model: { width: e.w, height: e.h, content: [0, 0, e.w, 0, e.w, e.h, 0, e.h] } }
        : { error: { message: 'Could not compute box model' } };
    },
    'DOM.scrollIntoViewIfNeeded': {},
    'DOM.focus': p => { api.focused = byNode(p.nodeId) ?? null; return {}; },
    'Input.insertText': p => { api.typed.push(p.text); if (api.focused && !api.deaf) api.focused.value += p.text; return {}; },
    'Accessibility.getFullAXTree': () => ({ nodes: axNodes() }),
    'DOM.setFileInputFiles': p => {
      api.files.push({ nodeId: p.nodeId, files: p.files });
      const e = byNode(p.nodeId);
      if (e) e.value = (p.files ?? []).map(f => String(f).split(/[\\/]/).pop()).join(', ');
      return {};
    },
  };
  return { api, script };
}

