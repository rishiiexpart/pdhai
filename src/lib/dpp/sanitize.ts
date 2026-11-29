const ALLOWED_TAGS = new Set([
  "B", "I", "U", "STRONG", "EM", "BR", "P", "UL", "OL", "LI", "SPAN", "SUB", "SUP",
  "TABLE", "THEAD", "TBODY", "TR", "TD", "TH", "DIV", "CODE",
]);
const DROP_WITH_CONTENT = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "TEMPLATE", "NOSCRIPT", "SVG", "MATH"]);

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function cleanChildren(parent: Node, doc: Document) {
  for (const child of Array.from(parent.childNodes)) {
    if (child.nodeType === 3) continue;
    if (child.nodeType !== 1) {
      parent.removeChild(child);
      continue;
    }
    const el = child as Element;
    if (DROP_WITH_CONTENT.has(el.tagName.toUpperCase())) {
      parent.removeChild(el);
      continue;
    }
    cleanChildren(el, doc);
    if (!ALLOWED_TAGS.has(el.tagName.toUpperCase())) {
      while (el.firstChild) parent.insertBefore(el.firstChild, el);
      parent.removeChild(el);
      continue;
    }
    // Only the determinant/matrix helper class from the primer is kept; every other attribute is dropped.
    const keepDt = el.getAttribute("class") === "dt";
    for (const name of Array.from(el.getAttributeNames())) el.removeAttribute(name);
    if (keepDt) el.setAttribute("class", "dt");
  }
}

/**
 * Model replies can contain text copied from an uploaded file, so they are treated as untrusted:
 * only a small formatting whitelist survives and no attributes (handlers, styles, links) are kept.
 */
export function sanitizeRichText(input: string): string {
  const text = input ?? "";
  const hasTags = /<\/?[a-z][^>]*>/i.test(text);
  if (typeof DOMParser === "undefined") return escapeHtml(text).replace(/\n/g, "<br>");
  const source = hasTags ? text : escapeHtml(text).replace(/\n/g, "<br>");
  const doc = new DOMParser().parseFromString(`<body>${source}</body>`, "text/html");
  cleanChildren(doc.body, doc);
  return doc.body.innerHTML;
}
