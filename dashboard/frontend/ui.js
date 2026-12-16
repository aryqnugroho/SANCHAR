// Keep controls and SVG elements alive during telemetry refreshes.
export function patchHTML(root, html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  function patch(parent, incoming) {
    [...incoming.childNodes].forEach((next, index) => {
      const current = parent.childNodes[index];
      if (!current) return parent.append(next.cloneNode(true));
      if (current.nodeType !== next.nodeType || current.nodeName !== next.nodeName ||
          (current.id || '') !== (next.id || '')) {
        current.replaceWith(next.cloneNode(true));
        return;
      }
      if (next.nodeType === Node.TEXT_NODE || next.nodeType === Node.COMMENT_NODE) {
        if (current.nodeValue !== next.nodeValue) current.nodeValue = next.nodeValue;
        return;
      }
      const focused = current === document.activeElement;
      for (const attr of [...current.attributes]) {
        if (!next.hasAttribute(attr.name)) current.removeAttribute(attr.name);
      }
      for (const attr of [...next.attributes]) {
        if (current.getAttribute(attr.name) !== attr.value) current.setAttribute(attr.name, attr.value);
      }
      if (current.hasAttribute('data-preserve-dom')) return;
      patch(current, next);
      if (!focused && ['INPUT', 'SELECT', 'TEXTAREA'].includes(current.tagName) && current.value !== next.value) {
        current.value = next.value;
      }
    });
    while (parent.childNodes.length > incoming.childNodes.length) parent.lastChild.remove();
  }
  patch(root, template.content);
}

export function continuous(previous, point, step = false) {
  return previous && previous[2] === point[2] && previous[3] === point[3] && point[0] >= previous[0] &&
    (point.length >= 5 && previous.length >= 5 ? previous[4] === point[4] : step || point[0] - previous[0] <= 5);
}

export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const finite = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
