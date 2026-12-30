const HTML_NS = "http://www.w3.org/1999/xhtml";
const SVG_NS = "http://www.w3.org/2000/svg";
const SVG_OVERFLOW_TAGS = /^(svg|foreignObject|symbol|marker|pattern)$/;
const NON_RENDERED_TAGS = /^(script|style|template|link|meta|noscript)$/;
const NON_CLIPPING_DISPLAY =
  /^(inline|table-(row|row-group|header-group|footer-group|column|column-group)|ruby(-base|-text|-base-container|-text-container)?)$/;
const NON_TRANSFORMABLE_DISPLAY =
  /^(inline|table-column(-group)?|ruby(-base|-text|-base-container|-text-container)?)$/;
const RADIUS_TOKEN = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?(?:px|%)$/;
const PAINT_CONTAIN = /\b(paint|content|strict)\b/;
const CB_CONTAIN = /\b(paint|layout|content|strict)\b/;
const INLINE_CB_WILL_CHANGE =
  /\b(filter|backdrop-filter|-webkit-backdrop-filter)\b/;
const TRANSFORM_CB_WILL_CHANGE =
  /\b(transform|translate|rotate|scale|perspective)\b/;
const CONTAIN_WILL_CHANGE = /\bcontain\b/;

function protoGetter(proto, prop) {
  for (let p = proto; p; p = Object.getPrototypeOf(p)) {
    const desc = Object.getOwnPropertyDescriptor(p, prop);
    if (desc && typeof desc.get === "function") return desc.get;
  }
  return null;
}

const getDocEl = protoGetter(Document.prototype, "documentElement");
const getDocBody = protoGetter(Document.prototype, "body");
const docElementsFromPoint = Document.prototype.elementsFromPoint;
const docQuerySelectorAll = Document.prototype.querySelectorAll;
const getNodeType = protoGetter(Node.prototype, "nodeType");
const getParentNode = protoGetter(Node.prototype, "parentNode");
const getParentElement = protoGetter(Node.prototype, "parentElement");
const getFirstElementChild = protoGetter(
  Element.prototype,
  "firstElementChild"
);
const getNextElementSibling = protoGetter(
  Element.prototype,
  "nextElementSibling"
);
const getAssignedSlot = protoGetter(Element.prototype, "assignedSlot");
const getNamespaceURI = protoGetter(Element.prototype, "namespaceURI");
const getLocalName = protoGetter(Element.prototype, "localName");
const getClientLeft = protoGetter(Element.prototype, "clientLeft");
const getClientTop = protoGetter(Element.prototype, "clientTop");
const getClientWidth = protoGetter(Element.prototype, "clientWidth");
const getClientHeight = protoGetter(Element.prototype, "clientHeight");
const getShadowRoot = protoGetter(Element.prototype, "shadowRoot");
const getOffsetWidth = protoGetter(HTMLElement.prototype, "offsetWidth");
const getOffsetHeight = protoGetter(HTMLElement.prototype, "offsetHeight");
const getInert = protoGetter(HTMLElement.prototype, "inert");
const getShadowHost =
  typeof ShadowRoot === "function"
    ? protoGetter(ShadowRoot.prototype, "host")
    : null;
const shadowElementsFromPoint =
  typeof ShadowRoot === "function"
    ? ShadowRoot.prototype.elementsFromPoint
    : null;
const shadowQuerySelectorAll =
  typeof ShadowRoot === "function"
    ? ShadowRoot.prototype.querySelectorAll
    : null;
const getBoundingClientRect = Element.prototype.getBoundingClientRect;
const getClientRects = Element.prototype.getClientRects;
const svgGetScreenCTM =
  typeof SVGGraphicsElement === "function" && SVGGraphicsElement.prototype
    ? SVGGraphicsElement.prototype.getScreenCTM
    : null;
const getOwnerSVGElement =
  typeof SVGElement === "function" && SVGElement.prototype
    ? protoGetter(SVGElement.prototype, "ownerSVGElement")
    : null;
const hasAttribute = Element.prototype.hasAttribute;
const matchesSelector = Element.prototype.matches;
const checkVisibility = Element.prototype.checkVisibility;
const getRootNode = Node.prototype.getRootNode;

const docEl = getDocEl ? getDocEl.call(document) : document.documentElement;
const docBody = getDocBody ? getDocBody.call(document) : document.body;

function nodeTypeOf(node) {
  return getNodeType ? getNodeType.call(node) : node.nodeType;
}

function namespaceURIOf(el) {
  return getNamespaceURI ? getNamespaceURI.call(el) : el.namespaceURI;
}

function isSvgElement(el) {
  return namespaceURIOf(el) === SVG_NS;
}

function isNestedSvg(el) {
  if (!isSvgElement(el) || localNameOf(el) !== "svg") return false;
  if (getOwnerSVGElement) {
    try {
      return getOwnerSVGElement.call(el) != null;
    } catch {
      return false;
    }
  }
  const parent = getParentElement
    ? getParentElement.call(el)
    : el.parentElement;
  return Boolean(
    parent && isSvgElement(parent) && localNameOf(parent) !== "foreignObject"
  );
}

function localNameOf(el) {
  return getLocalName ? getLocalName.call(el) : el.localName;
}

function canApplyContainment(el, style) {
  if (style.display === "contents") return false;
  if (isSvgElement(el)) return localNameOf(el) === "svg";
  return !NON_CLIPPING_DISPLAY.test(style.display);
}

function hasPaintContainment(el, style) {
  if (!canApplyContainment(el, style)) return false;
  return (
    PAINT_CONTAIN.test(style.contain || "") ||
    style.contentVisibility === "auto"
  );
}

function isFixedContainingBlock(el, style) {
  if (el === docEl || style.display === "contents") return false;
  if (
    (style.filter && style.filter !== "none") ||
    (style.backdropFilter && style.backdropFilter !== "none") ||
    (style.webkitBackdropFilter && style.webkitBackdropFilter !== "none") ||
    INLINE_CB_WILL_CHANGE.test(style.willChange || "")
  )
    return true;
  if (!isSvgElement(el) && NON_TRANSFORMABLE_DISPLAY.test(style.display))
    return false;
  if (
    (style.transform && style.transform !== "none") ||
    (style.translate && style.translate !== "none") ||
    (style.rotate && style.rotate !== "none") ||
    (style.scale && style.scale !== "none") ||
    (style.perspective && style.perspective !== "none") ||
    TRANSFORM_CB_WILL_CHANGE.test(style.willChange || "")
  )
    return true;
  if (!canApplyContainment(el, style)) return false;
  return (
    CB_CONTAIN.test(style.contain || "") ||
    style.contentVisibility === "auto" ||
    CONTAIN_WILL_CHANGE.test(style.willChange || "")
  );
}

function clipsOverflow(el, style, paintContain) {
  if (style.display === "contents") return false;
  if (el === docEl) return paintContain;
  if (isSvgElement(el)) {
    if (!SVG_OVERFLOW_TAGS.test(localNameOf(el))) return false;
  } else if (NON_CLIPPING_DISPLAY.test(style.display)) {
    return false;
  }
  if (
    !paintContain &&
    style.overflowX === "visible" &&
    style.overflowY === "visible"
  )
    return false;
  // When body overflow propagates to the viewport, its own box isn't a clip.
  if (el === docBody) {
    if (paintContain || CB_CONTAIN.test(style.contain || "")) return true;
    if (!docEl) return false;
    const rootStyle = window.getComputedStyle(docEl);
    return (
      rootStyle.overflowX !== "visible" ||
      rootStyle.overflowY !== "visible" ||
      CB_CONTAIN.test(rootStyle.contain || "") ||
      rootStyle.contentVisibility === "auto"
    );
  }
  return true;
}

function getShadowHostOf(node) {
  if (!node || nodeTypeOf(node) !== 11) return null;
  if (getShadowHost) {
    try {
      return getShadowHost.call(node) || null;
    } catch {
      return null;
    }
  }
  if (typeof ShadowRoot === "function" && node instanceof ShadowRoot) {
    return node.host || null;
  }
  return null;
}

function parentInFlatTree(el) {
  if (el === docEl) return null;
  const slot = getAssignedSlot ? getAssignedSlot.call(el) : el.assignedSlot;
  if (slot) return slot;
  const parent = getParentElement
    ? getParentElement.call(el)
    : el.parentElement;
  if (parent) return parent;
  const node = getParentNode ? getParentNode.call(el) : el.parentNode;
  return getShadowHostOf(node);
}

function isInertElement(el, style) {
  if (style && style.interactivity === "inert") return true;
  if (getInert) {
    try {
      return Boolean(getInert.call(el));
    } catch {
      return false;
    }
  }
  return (
    namespaceURIOf(el) === HTML_NS &&
    typeof hasAttribute === "function" &&
    hasAttribute.call(el, "inert")
  );
}

function matchesSafe(el, selector) {
  if (typeof matchesSelector !== "function") return false;
  try {
    return matchesSelector.call(el, selector);
  } catch {
    return false;
  }
}

function isTopLayer(el) {
  if (typeof hasAttribute !== "function") return false;
  if (
    localNameOf(el) === "dialog" &&
    hasAttribute.call(el, "open") &&
    matchesSafe(el, ":modal")
  )
    return true;
  if (hasAttribute.call(el, "popover") && matchesSafe(el, ":popover-open"))
    return true;
  return false;
}

let openModals;
function collectOpenModals(root, out, visited) {
  if (!root || visited.has(root)) return;
  visited.add(root);
  const qsa = root === document ? docQuerySelectorAll : shadowQuerySelectorAll;
  if (typeof qsa !== "function") return;
  try {
    const modals = qsa.call(root, ":modal");
    for (let i = 0; i < modals.length; i++) out.push(modals[i]);
  } catch {
    // Older browsers without :modal selector support.
    return;
  }
  if (!getShadowRoot) return;
  try {
    const all = qsa.call(root, "*");
    for (let i = 0; i < all.length; i++) {
      let sr = null;
      try {
        sr = getShadowRoot.call(all[i]);
      } catch {
        // Cross-realm or non-Element node.
      }
      if (sr) collectOpenModals(sr, out, visited);
    }
  } catch {
    // Ignore selector failures in restricted roots.
  }
}

function getOpenModals() {
  if (openModals === undefined) {
    openModals = [];
    collectOpenModals(document, openModals, new Set());
  }
  return openModals;
}

function hasZeroBorderRadius(style) {
  return (
    style.borderTopLeftRadius === "0px" &&
    style.borderTopRightRadius === "0px" &&
    style.borderBottomRightRadius === "0px" &&
    style.borderBottomLeftRadius === "0px"
  );
}

function isAxisAlignedMatrix(transform, allow3D) {
  const m2 = /^matrix\(([^)]+)\)$/.exec(transform);
  if (m2) {
    const v = m2[1].split(",").map(Number);
    return (
      v.length === 6 &&
      v.every(Number.isFinite) &&
      v[1] === 0 &&
      v[2] === 0 &&
      v[0] > 0 &&
      v[3] > 0
    );
  }
  if (!allow3D) return false;
  const m3 = /^matrix3d\(([^)]+)\)$/.exec(transform);
  if (!m3) return false;
  const v = m3[1].split(",").map(Number);
  return (
    v.length === 16 &&
    v.every(Number.isFinite) &&
    v[0] > 0 &&
    v[1] === 0 &&
    v[2] === 0 &&
    v[3] === 0 &&
    v[4] === 0 &&
    v[5] > 0 &&
    v[6] === 0 &&
    v[7] === 0 &&
    v[8] === 0 &&
    v[9] === 0 &&
    v[10] > 0 &&
    v[11] === 0 &&
    v[15] === 1
  );
}

function hasNonPositiveScale(style, hasPerspective) {
  if (!style.scale || style.scale === "none") return false;
  const parts = style.scale.trim().split(/\s+/);
  for (let i = 0; i < parts.length; i++) {
    const n = parseFloat(parts[i]);
    if (!Number.isFinite(n) || n <= 0) return true;
  }
  if (hasPerspective && parts.length > 2 && parseFloat(parts[2]) !== 1)
    return true;
  return false;
}

function hasComplexTransform(style, hasPerspective) {
  if (style.rotate && style.rotate !== "none") return true;
  if (hasNonPositiveScale(style, hasPerspective)) return true;
  if (
    hasPerspective &&
    style.translate &&
    style.translate !== "none" &&
    style.translate.trim().split(/\s+/).length > 2
  )
    return true;
  if (
    style.transform &&
    style.transform !== "none" &&
    !isAxisAlignedMatrix(style.transform, !hasPerspective)
  )
    return true;
  return false;
}

function isSvgCtmNonAxisAligned(el) {
  if (typeof svgGetScreenCTM !== "function") return false;
  try {
    const m = svgGetScreenCTM.call(el);
    return Boolean(
      m &&
        (Math.abs(m.b) > 1e-6 || Math.abs(m.c) > 1e-6 || m.a <= 0 || m.d <= 0)
    );
  } catch {
    return false;
  }
}

function isShadowAncestorHost(root, hostEl) {
  for (let r = root; r; ) {
    const h = getShadowHostOf(r);
    if (!h) return false;
    if (h === hostEl) return true;
    r = typeof getRootNode === "function" ? getRootNode.call(h) : null;
  }
  return false;
}

function parseCornerRadius(value, width, height, sx, sy) {
  if (!value) return [0, 0];
  const parts = value.trim().split(/\s+/);
  const hStr = parts[0];
  const vStr = parts[1] || hStr;
  if (!RADIUS_TOKEN.test(hStr) || !RADIUS_TOKEN.test(vStr)) return null;
  const hx = Math.max(0, insetOffset(hStr, width, sx));
  const vy = Math.max(0, insetOffset(vStr, height, sy));
  if (!Number.isFinite(hx) || !Number.isFinite(vy)) return null;
  return [hx, vy];
}

function getBorderRadii(style, width, height, sx, sy) {
  if (hasZeroBorderRadius(style)) return { rxL: 0, rxR: 0, ryT: 0, ryB: 0 };
  const tl = parseCornerRadius(
    style.borderTopLeftRadius,
    width,
    height,
    sx,
    sy
  );
  const tr = parseCornerRadius(
    style.borderTopRightRadius,
    width,
    height,
    sx,
    sy
  );
  const br = parseCornerRadius(
    style.borderBottomRightRadius,
    width,
    height,
    sx,
    sy
  );
  const bl = parseCornerRadius(
    style.borderBottomLeftRadius,
    width,
    height,
    sx,
    sy
  );
  if (!tl || !tr || !br || !bl) return null;
  let f = 1;
  if (tl[0] + tr[0] > 0) f = Math.min(f, width / (tl[0] + tr[0]));
  if (bl[0] + br[0] > 0) f = Math.min(f, width / (bl[0] + br[0]));
  if (tl[1] + bl[1] > 0) f = Math.min(f, height / (tl[1] + bl[1]));
  if (tr[1] + br[1] > 0) f = Math.min(f, height / (tr[1] + br[1]));
  return {
    rxL: Math.max(tl[0], bl[0]) * f,
    rxR: Math.max(tr[0], br[0]) * f,
    ryT: Math.max(tl[1], tr[1]) * f,
    ryB: Math.max(bl[1], br[1]) * f,
  };
}

function findProbePoint(r, pL, pT, pR, pB, style, sx, sy) {
  if (pR - pL < 1 || pB - pT < 1) return null;
  const cx = (r.left + r.right) / 2;
  const cy = (r.top + r.bottom) / 2;
  if (cx > pL && cx < pR && cy > pT && cy < pB) return [cx, cy];
  if (hasZeroBorderRadius(style)) return [(pL + pR) / 2, (pT + pB) / 2];
  const radii = getBorderRadii(style, r.width, r.height, sx, sy);
  if (!radii) return null;
  const vL = Math.max(pL, r.left + radii.rxL);
  const vR = Math.min(pR, r.right - radii.rxR);
  if (vR - vL >= 1) return [(vL + vR) / 2, (pT + pB) / 2];
  const hT = Math.max(pT, r.top + radii.ryT);
  const hB = Math.min(pB, r.bottom - radii.ryB);
  if (hB - hT >= 1) return [(pL + pR) / 2, (hT + hB) / 2];
  return null;
}

function getHtmlScale(el, r) {
  let sx = 1;
  let sy = 1;
  if (getOffsetWidth && getOffsetHeight) {
    try {
      const ow = getOffsetWidth.call(el);
      const oh = getOffsetHeight.call(el);
      if (ow) sx = r.width / ow;
      if (oh) sy = r.height / oh;
    } catch {
      // Non-HTMLElement.
    }
  }
  return [sx, sy];
}

function probeAncestorInertness(seen, target, activeModal) {
  const chain = Array.from(seen);
  const targetIdx = chain.indexOf(target);
  if (targetIdx < 0) return "unknown";
  const startIdx = activeModal ? chain.indexOf(activeModal) : chain.length - 1;
  if (startIdx <= targetIdx) return "unknown";

  const makeViewportClip = () => ({
    l: 0,
    t: 0,
    r: window.innerWidth,
    b: window.innerHeight,
    blocked: false,
  });
  let flowClip = makeViewportClip();
  let absClip = makeViewportClip();
  let fixedClip = makeViewportClip();
  let complexTransform = false;
  let hasPerspective = false;
  let clipBlocked = false;
  const candidates = [];

  for (let i = startIdx; i > targetIdx; i--) {
    const el = chain[i];
    const s = window.getComputedStyle(el);
    if (i !== startIdx && isTopLayer(el)) {
      flowClip = makeViewportClip();
      absClip = makeViewportClip();
      fixedClip = makeViewportClip();
      complexTransform = false;
      hasPerspective = false;
      clipBlocked = false;
      candidates.length = 0;
    }
    if (clipBlocked) continue;
    if (
      (s.clipPath && s.clipPath !== "none") ||
      ((s.position === "absolute" || s.position === "fixed") &&
        s.clip &&
        s.clip !== "auto" &&
        /^rect\(([^)]+)\)$/.test(s.clip))
    ) {
      clipBlocked = true;
      continue;
    }
    const transformable =
      s.display !== "contents" &&
      (isSvgElement(el) || !NON_TRANSFORMABLE_DISPLAY.test(s.display));
    if (
      !complexTransform &&
      ((transformable && hasComplexTransform(s, hasPerspective)) ||
        (isSvgElement(el) && isSvgCtmNonAxisAligned(el)))
    )
      complexTransform = true;

    const effClip =
      s.position === "fixed"
        ? fixedClip
        : s.position === "absolute"
        ? absClip
        : flowClip;
    let r = null;
    let scale = null;
    if (
      !complexTransform &&
      !effClip.blocked &&
      el !== docEl &&
      namespaceURIOf(el) === HTML_NS &&
      s.display !== "none" &&
      s.display !== "contents" &&
      !NON_CLIPPING_DISPLAY.test(s.display) &&
      s.visibility === "visible" &&
      s.pointerEvents !== "none" &&
      !isInertElement(el, s) &&
      (!getClientRects || getClientRects.call(el).length === 1)
    ) {
      r = getBoundingClientRect.call(el);
      scale = getHtmlScale(el, r);
      const pL = Math.max(effClip.l, r.left);
      const pT = Math.max(effClip.t, r.top);
      const pR = Math.min(effClip.r, r.right);
      const pB = Math.min(effClip.b, r.bottom);
      const pt = findProbePoint(r, pL, pT, pR, pB, s, scale[0], scale[1]);
      if (pt) {
        const probeRoot =
          typeof getRootNode === "function" ? getRootNode.call(el) : document;
        const probeHitFn =
          probeRoot === document
            ? docElementsFromPoint
            : getShadowHostOf(probeRoot)
            ? shadowElementsFromPoint
            : null;
        if (typeof probeHitFn === "function") {
          candidates.push({
            el,
            root: probeRoot,
            hitFn: probeHitFn,
            x: pt[0],
            y: pt[1],
            r,
          });
        }
      }
    }

    if (transformable && s.perspective && s.perspective !== "none")
      hasPerspective = true;

    let nextClip = {
      l: effClip.l,
      t: effClip.t,
      r: effClip.r,
      b: effClip.b,
      blocked: effClip.blocked,
    };
    const paintContain = hasPaintContainment(el, s);
    if (!nextClip.blocked && clipsOverflow(el, s, paintContain)) {
      if (!r) r = getBoundingClientRect.call(el);
      if (!scale) scale = getHtmlScale(el, r);
      const sx = scale[0];
      const sy = scale[1];
      let padL;
      let padR;
      let padT;
      let padB;
      if (namespaceURIOf(el) === HTML_NS && el !== docEl) {
        const cl = getClientLeft ? getClientLeft.call(el) : el.clientLeft;
        const ct = getClientTop ? getClientTop.call(el) : el.clientTop;
        const cw = getClientWidth ? getClientWidth.call(el) : el.clientWidth;
        const ch = getClientHeight ? getClientHeight.call(el) : el.clientHeight;
        padL = r.left + cl * sx;
        padR = padL + cw * sx;
        padT = r.top + ct * sy;
        padB = padT + ch * sy;
      } else if (isNestedSvg(el)) {
        padL = r.left;
        padR = r.right;
        padT = r.top;
        padB = r.bottom;
      } else {
        padL = r.left + (parseFloat(s.borderLeftWidth) || 0) * sx;
        padR = r.right - (parseFloat(s.borderRightWidth) || 0) * sx;
        padT = r.top + (parseFloat(s.borderTopWidth) || 0) * sy;
        padB = r.bottom - (parseFloat(s.borderBottomWidth) || 0) * sy;
      }
      const clipMargin = parseClipMargin(s.overflowClipMargin);
      if (
        clipMargin.box === "content-box" &&
        (s.overflowX === "clip" || s.overflowY === "clip" || paintContain)
      ) {
        padL += (parseFloat(s.paddingLeft) || 0) * sx;
        padR -= (parseFloat(s.paddingRight) || 0) * sx;
        padT += (parseFloat(s.paddingTop) || 0) * sy;
        padB -= (parseFloat(s.paddingBottom) || 0) * sy;
      }
      if (hasZeroBorderRadius(s)) {
        if (paintContain || s.overflowX !== "visible") {
          nextClip.l = Math.max(nextClip.l, padL);
          nextClip.r = Math.min(nextClip.r, padR);
        }
        if (paintContain || s.overflowY !== "visible") {
          nextClip.t = Math.max(nextClip.t, padT);
          nextClip.b = Math.min(nextClip.b, padB);
        }
      } else {
        const radii = getBorderRadii(s, r.width, r.height, sx, sy);
        if (!radii) {
          nextClip.blocked = true;
        } else {
          const vL = Math.max(nextClip.l, padL, r.left + radii.rxL);
          const vR = Math.min(nextClip.r, padR, r.right - radii.rxR);
          const vT = Math.max(nextClip.t, padT);
          const vB = Math.min(nextClip.b, padB);
          const vArea = vR > vL && vB > vT ? (vR - vL) * (vB - vT) : 0;

          const hL = Math.max(nextClip.l, padL);
          const hR = Math.min(nextClip.r, padR);
          const hT = Math.max(nextClip.t, padT, r.top + radii.ryT);
          const hB = Math.min(nextClip.b, padB, r.bottom - radii.ryB);
          const hArea = hR > hL && hB > hT ? (hR - hL) * (hB - hT) : 0;

          if (vArea >= hArea && vR - vL >= 1 && vB - vT >= 1) {
            nextClip.l = vL;
            nextClip.r = vR;
            nextClip.t = vT;
            nextClip.b = vB;
          } else if (hR - hL >= 1 && hB - hT >= 1) {
            nextClip.l = hL;
            nextClip.r = hR;
            nextClip.t = hT;
            nextClip.b = hB;
          } else {
            nextClip.blocked = true;
          }
        }
      }
      if (nextClip.r <= nextClip.l || nextClip.b <= nextClip.t)
        nextClip.blocked = true;
    }

    flowClip = nextClip;
    if (isFixedContainingBlock(el, s)) {
      fixedClip = nextClip;
      absClip = nextClip;
    } else if (s.position !== "static") {
      absClip = nextClip;
    }
  }
  if (!candidates.length) return "unknown";
  let curr = candidates[candidates.length - 1];
  let currHits = curr.hitFn.call(curr.root, curr.x, curr.y);
  if (!currHits.includes(curr.el)) return "inert";

  for (let j = candidates.length - 2; j >= 0; j--) {
    const prev = candidates[j];
    if (prev.root === curr.root) {
      if (currHits.includes(prev.el)) return "active";
      const prevHits = prev.hitFn.call(prev.root, prev.x, prev.y);
      return prevHits.includes(prev.el) ? "active" : "inert";
    }
    const prevHits = prev.hitFn.call(prev.root, prev.x, prev.y);
    if (!prevHits.includes(prev.el)) return "inert";
    if (!isShadowAncestorHost(curr.root, prev.el)) return "active";
    curr = prev;
    currHits = prevHits;
  }

  if (curr.el !== activeModal) {
    const cr = curr.r;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let ox = null;
    let oy = null;
    if (cr.bottom + 2 < vh) {
      ox = vw / 2;
      oy = (Math.max(0, cr.bottom) + vh) / 2;
    } else if (cr.right + 2 < vw) {
      ox = (Math.max(0, cr.right) + vw) / 2;
      oy = vh / 2;
    } else if (cr.top - 2 > 0) {
      ox = vw / 2;
      oy = Math.min(vh, cr.top) / 2;
    } else if (cr.left - 2 > 0) {
      ox = Math.min(vw, cr.left) / 2;
      oy = vh / 2;
    }
    if (ox !== null) {
      const oobHits = curr.hitFn.call(curr.root, ox, oy);
      if (oobHits.includes(curr.el))
        return activeModal ? "inert" : "maybe-host-oob";
    }
    if (!activeModal) return "maybe-host";
  }
  return "active";
}

let docInertState;
function getDocumentInertness(hasCheckVisibility, seen) {
  if (docInertState === undefined) {
    docInertState = probeDocumentInertness(hasCheckVisibility);
  }
  if (typeof docInertState === "string") return docInertState;
  return seen && seen.has(docInertState) ? "unknown" : "active";
}

function probeDocumentInertness(hasCheckVisibility) {
  if (!docEl || !docBody || typeof docElementsFromPoint !== "function")
    return "unknown";
  const rootStyle = window.getComputedStyle(docEl);
  if (
    isInertElement(docEl, rootStyle) ||
    (rootStyle.clipPath && rootStyle.clipPath !== "none") ||
    hasComplexTransform(rootStyle, false) ||
    clipsOverflow(docEl, rootStyle, hasPaintContainment(docEl, rootStyle))
  )
    return "unknown";
  const bodyStyle = window.getComputedStyle(docBody);
  const rootPersp = Boolean(
    rootStyle.perspective && rootStyle.perspective !== "none"
  );
  if (
    bodyStyle.display === "none" ||
    isInertElement(docBody, bodyStyle) ||
    (bodyStyle.clipPath && bodyStyle.clipPath !== "none") ||
    hasComplexTransform(bodyStyle, rootPersp)
  )
    return "unknown";
  const bodyClips =
    clipsOverflow(
      docBody,
      bodyStyle,
      hasPaintContainment(docBody, bodyStyle)
    ) ||
    ((bodyStyle.position === "absolute" || bodyStyle.position === "fixed") &&
      bodyStyle.clip &&
      bodyStyle.clip !== "auto" &&
      /^rect\(([^)]+)\)$/.test(bodyStyle.clip));
  const bodyFixedCb = isFixedContainingBlock(docBody, bodyStyle);
  const hasPersp =
    rootPersp ||
    Boolean(bodyStyle.perspective && bodyStyle.perspective !== "none");

  let visited = 0;
  let probed = 0;
  let activeChild = null;
  let child = getFirstElementChild
    ? getFirstElementChild.call(docBody)
    : docBody.firstElementChild;
  for (
    ;
    child && visited < 256 && probed < 4;
    child = getNextElementSibling
      ? getNextElementSibling.call(child)
      : child.nextElementSibling
  ) {
    visited++;
    if (
      namespaceURIOf(child) !== HTML_NS ||
      NON_RENDERED_TAGS.test(localNameOf(child)) ||
      isTopLayer(child)
    )
      continue;
    const cs = window.getComputedStyle(child);
    if (cs.display === "none" || cs.display === "contents") continue;
    if (bodyClips && (cs.position !== "fixed" || bodyFixedCb)) continue;
    if (
      NON_CLIPPING_DISPLAY.test(cs.display) ||
      cs.visibility !== "visible" ||
      cs.pointerEvents === "none" ||
      cs.contentVisibility === "hidden" ||
      isInertElement(child, cs) ||
      (cs.clipPath && cs.clipPath !== "none") ||
      ((cs.position === "absolute" || cs.position === "fixed") &&
        cs.clip &&
        cs.clip !== "auto" &&
        /^rect\(([^)]+)\)$/.test(cs.clip)) ||
      hasComplexTransform(cs, hasPersp) ||
      (getClientRects && getClientRects.call(child).length !== 1) ||
      (hasCheckVisibility &&
        !checkVisibility.call(child, { contentVisibilityAuto: true }))
    )
      continue;
    const r = getBoundingClientRect.call(child);
    if (r.width < 1 || r.height < 1) continue;
    const pL = Math.max(0, r.left);
    const pT = Math.max(0, r.top);
    const pR = Math.min(window.innerWidth, r.right);
    const pB = Math.min(window.innerHeight, r.bottom);
    if (pR - pL < 1 || pB - pT < 1) continue;
    const scale = getHtmlScale(child, r);
    const pt = findProbePoint(r, pL, pT, pR, pB, cs, scale[0], scale[1]);
    if (!pt) continue;
    probed++;
    const hits = docElementsFromPoint.call(document, pt[0], pt[1]);
    if (!hits.includes(child)) return "inert";
    activeChild = child;
  }
  if (probed === 0) return "unknown";
  return probed === 1 ? activeChild : "active";
}

function hasOutOfBoundsShadowHit(hits, x, y, seen, target, activeModal) {
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    if (h === docEl || (activeModal && isInTargetPath(seen, target, h)))
      continue;
    const hr = getBoundingClientRect.call(h);
    if (
      x < hr.left - 1 ||
      x > hr.right + 1 ||
      y < hr.top - 1 ||
      y > hr.bottom + 1
    )
      return true;
  }
  return false;
}

function isInTargetPath(seen, target, candidate) {
  let pastTarget = false;
  for (const node of seen) {
    if (node === target) pastTarget = true;
    if (pastTarget && node === candidate) return true;
  }
  return false;
}

function parseClipMargin(value) {
  let box = "padding-box";
  let margin = 0;
  if (!value) return { box, margin };
  for (const part of value.trim().split(/\s+/)) {
    if (
      part === "content-box" ||
      part === "padding-box" ||
      part === "border-box"
    ) {
      box = part;
    } else {
      const length = parseFloat(part);
      if (!Number.isNaN(length)) margin = length;
    }
  }
  return { box, margin };
}

function insetOffset(value, size, scale) {
  return parseFloat(value) * (value.endsWith("%") ? size / 100 : scale);
}

// Custom metrics must also work in agents that read the result synchronously.
function isInViewport(img) {
  const hasCheckVisibility = typeof checkVisibility === "function";
  if (
    hasCheckVisibility &&
    !checkVisibility.call(img, { contentVisibilityAuto: true })
  )
    return false;

  const rect = getBoundingClientRect.call(img);
  let left = Math.max(0, rect.left);
  let top = Math.max(0, rect.top);
  let right = Math.min(window.innerWidth, rect.right);
  let bottom = Math.min(window.innerHeight, rect.bottom);
  if (right <= left || bottom <= top) return false;

  let escapedTopLayer = false;
  const seen = new Set();
  const chain = [];
  for (
    let el = img;
    el && nodeTypeOf(el) === 1 && !seen.has(el);
    el = parentInFlatTree(el)
  ) {
    seen.add(el);
    const style = window.getComputedStyle(el);
    if (
      (el === img && style.visibility !== "visible") ||
      (style.display !== "contents" &&
        ((!escapedTopLayer && style.opacity === "0") ||
          (style.contentVisibility === "hidden" &&
            (el === img ||
              (!hasCheckVisibility &&
                canApplyContainment(el, style) &&
                style.display !== "table" &&
                style.display !== "inline-table")))))
    )
      return false;
    if (!escapedTopLayer) {
      const topLayer = isTopLayer(el);
      chain.push({ el, style, complexTransform: false });
      if (topLayer) escapedTopLayer = true;
    }
  }

  let hasPersp = false;
  let complex = false;
  for (let i = chain.length - 1; i >= 0; i--) {
    const entry = chain[i];
    const el = entry.el;
    const style = entry.style;
    const transformable =
      style.display !== "contents" &&
      (isSvgElement(el) || !NON_TRANSFORMABLE_DISPLAY.test(style.display));
    if (
      !complex &&
      ((transformable && hasComplexTransform(style, hasPersp)) ||
        (isSvgElement(el) && isSvgCtmNonAxisAligned(el)))
    ) {
      complex = true;
    }
    entry.complexTransform = complex;
    if (transformable && style.perspective && style.perspective !== "none") {
      hasPersp = true;
    }
  }

  let needContainingBlock = null;
  let shape;
  let svgInsetFallback = null;
  for (let i = 0; i < chain.length; i++) {
    const { el, style, complexTransform } = chain[i];
    if (style.display === "contents") continue;

    // Overflow between a positioned element and its containing block doesn't clip it.
    let skipOverflow = false;
    if (needContainingBlock === "absolute") {
      skipOverflow =
        el !== docEl &&
        style.position === "static" &&
        !isFixedContainingBlock(el, style);
    } else if (needContainingBlock === "fixed") {
      skipOverflow = el !== docEl && !isFixedContainingBlock(el, style);
    }
    if (!skipOverflow) {
      needContainingBlock =
        style.position === "absolute" || style.position === "fixed"
          ? style.position
          : null;
    }

    const paintContain = hasPaintContainment(el, style);
    const overflow =
      !skipOverflow && el !== img && clipsOverflow(el, style, paintContain);
    const legacyClip =
      (style.position === "absolute" || style.position === "fixed") &&
      style.clip &&
      style.clip !== "auto" &&
      /^rect\(([^)]+)\)$/.exec(style.clip);
    const path = style.clipPath && style.clipPath !== "none";
    if (!overflow && !legacyClip && !path) continue;

    const box = getBoundingClientRect.call(el);
    // Client dimensions are unscaled, while bounding rectangles include transforms.
    let sx;
    let sy;
    let padLeft;
    let padRight;
    let padTop;
    let padBottom;
    let svgCtmRotated = false;
    let isHtml = false;
    let ow = 0;
    let oh = 0;
    if (getOffsetWidth && getOffsetHeight) {
      try {
        ow = getOffsetWidth.call(el);
        oh = getOffsetHeight.call(el);
        isHtml = true;
      } catch {
        // Non-HTMLElement (e.g., SVGElement or MathMLElement).
      }
    } else if (namespaceURIOf(el) === HTML_NS) {
      isHtml = true;
      ow = el.offsetWidth || 0;
      oh = el.offsetHeight || 0;
    }
    if (isHtml && el !== docEl) {
      sx = ow ? box.width / ow : 1;
      sy = oh ? box.height / oh : 1;
      const cl = getClientLeft ? getClientLeft.call(el) : el.clientLeft;
      const ct = getClientTop ? getClientTop.call(el) : el.clientTop;
      const cw = getClientWidth ? getClientWidth.call(el) : el.clientWidth;
      const ch = getClientHeight ? getClientHeight.call(el) : el.clientHeight;
      padLeft = box.left + cl * sx;
      padRight = padLeft + cw * sx;
      padTop = box.top + ct * sy;
      padBottom = padTop + ch * sy;
    } else {
      const nestedSvg = isNestedSvg(el);
      const bL = nestedSvg ? 0 : parseFloat(style.borderLeftWidth) || 0;
      const bR = nestedSvg ? 0 : parseFloat(style.borderRightWidth) || 0;
      const bT = nestedSvg ? 0 : parseFloat(style.borderTopWidth) || 0;
      const bB = nestedSvg ? 0 : parseFloat(style.borderBottomWidth) || 0;
      const cw = getClientWidth ? getClientWidth.call(el) : el.clientWidth;
      const ch = getClientHeight ? getClientHeight.call(el) : el.clientHeight;
      const unscaledW = isHtml ? ow : cw ? cw + bL + bR : 0;
      const unscaledH = isHtml ? oh : ch ? ch + bT + bB : 0;
      sx = unscaledW ? box.width / unscaledW : 1;
      sy = unscaledH ? box.height / unscaledH : 1;
      if (!isHtml && typeof svgGetScreenCTM === "function") {
        try {
          const m = svgGetScreenCTM.call(el);
          if (m) {
            if (
              Math.abs(m.b) > 1e-6 ||
              Math.abs(m.c) > 1e-6 ||
              m.a <= 0 ||
              m.d <= 0
            )
              svgCtmRotated = true;
            if (!unscaledW && box.width > 0) {
              const csx = Math.hypot(m.a, m.b);
              if (csx > 0 && Number.isFinite(csx)) sx = csx;
            }
            if (!unscaledH && box.height > 0) {
              const csy = Math.hypot(m.c, m.d);
              if (csy > 0 && Number.isFinite(csy)) sy = csy;
            }
          }
        } catch {
          // Non-SVGGraphicsElement (e.g., MathMLElement) or unrendered SVG element.
        }
      }
      padLeft = box.left + bL * sx;
      padRight = box.right - bR * sx;
      padTop = box.top + bT * sy;
      padBottom = box.bottom - bB * sy;
    }

    const nonAxisAligned = complexTransform || svgCtmRotated;

    if (overflow) {
      const clipMargin = parseClipMargin(style.overflowClipMargin);
      const clipsX = paintContain || style.overflowX !== "visible";
      const clipsY = paintContain || style.overflowY !== "visible";
      const useMarginX =
        style.overflowX === "clip" ||
        (paintContain && (el === docEl || style.overflowX === "visible"));
      const useMarginY =
        style.overflowY === "clip" ||
        (paintContain && (el === docEl || style.overflowY === "visible"));
      if (nonAxisAligned) {
        if (
          clipsX &&
          clipsY &&
          !((useMarginX || useMarginY) && clipMargin.margin > 0)
        ) {
          left = Math.max(left, box.left);
          right = Math.min(right, box.right);
          top = Math.max(top, box.top);
          bottom = Math.min(bottom, box.bottom);
          if (svgInsetFallback) {
            svgInsetFallback.left = Math.max(svgInsetFallback.left, box.left);
            svgInsetFallback.right = Math.min(
              svgInsetFallback.right,
              box.right
            );
            svgInsetFallback.top = Math.max(svgInsetFallback.top, box.top);
            svgInsetFallback.bottom = Math.min(
              svgInsetFallback.bottom,
              box.bottom
            );
          }
        }
        if (!shape) shape = el;
      } else {
        if (clipsX) {
          let minX = padLeft;
          let maxX = padRight;
          if (useMarginX) {
            if (clipMargin.box === "border-box") {
              minX = box.left;
              maxX = box.right;
            } else if (clipMargin.box === "content-box") {
              minX = padLeft + (parseFloat(style.paddingLeft) || 0) * sx;
              maxX = padRight - (parseFloat(style.paddingRight) || 0) * sx;
            }
            minX -= clipMargin.margin * sx;
            maxX += clipMargin.margin * sx;
          }
          left = Math.max(left, minX);
          right = Math.min(right, maxX);
          if (svgInsetFallback) {
            svgInsetFallback.left = Math.max(svgInsetFallback.left, minX);
            svgInsetFallback.right = Math.min(svgInsetFallback.right, maxX);
          }
        }
        if (clipsY) {
          let minY = padTop;
          let maxY = padBottom;
          if (useMarginY) {
            if (clipMargin.box === "border-box") {
              minY = box.top;
              maxY = box.bottom;
            } else if (clipMargin.box === "content-box") {
              minY = padTop + (parseFloat(style.paddingTop) || 0) * sy;
              maxY = padBottom - (parseFloat(style.paddingBottom) || 0) * sy;
            }
            minY -= clipMargin.margin * sy;
            maxY += clipMargin.margin * sy;
          }
          top = Math.max(top, minY);
          bottom = Math.min(bottom, maxY);
          if (svgInsetFallback) {
            svgInsetFallback.top = Math.max(svgInsetFallback.top, minY);
            svgInsetFallback.bottom = Math.min(svgInsetFallback.bottom, maxY);
          }
        }
      }
    }

    if (legacyClip) {
      if (nonAxisAligned) {
        if (!shape) shape = el;
      } else {
        const parts = legacyClip[1].trim().split(/\s*,\s*|\s+/);
        if (parts.length === 4) {
          const [ct, cr, cb, cl] = parts;
          const t = parseFloat(ct);
          const r = parseFloat(cr);
          const b = parseFloat(cb);
          const l = parseFloat(cl);
          const minY =
            ct === "auto" || Number.isNaN(t) ? box.top : box.top + t * sy;
          const maxX =
            cr === "auto" || Number.isNaN(r) ? box.right : box.left + r * sx;
          const maxY =
            cb === "auto" || Number.isNaN(b) ? box.bottom : box.top + b * sy;
          const minX =
            cl === "auto" || Number.isNaN(l) ? box.left : box.left + l * sx;
          top = Math.max(top, minY);
          right = Math.min(right, maxX);
          bottom = Math.min(bottom, maxY);
          left = Math.max(left, minX);
          if (svgInsetFallback) {
            svgInsetFallback.top = Math.max(svgInsetFallback.top, minY);
            svgInsetFallback.right = Math.min(svgInsetFallback.right, maxX);
            svgInsetFallback.bottom = Math.min(svgInsetFallback.bottom, maxY);
            svgInsetFallback.left = Math.max(svgInsetFallback.left, minX);
          }
        }
      }
    }

    if (path) {
      // Intersect rectangular insets exactly, even for a one-pixel opening.
      const inset = /^inset\(([-.\d%px ]+)\)$/.exec(style.clipPath);
      if (inset && !nonAxisAligned) {
        const [t, r = t, b = t, l = r] = inset[1].trim().split(/\s+/);
        const inL = box.left + insetOffset(l, box.width, sx);
        const inR = box.right - insetOffset(r, box.width, sx);
        const inT = box.top + insetOffset(t, box.height, sy);
        const inB = box.bottom - insetOffset(b, box.height, sy);
        const nonViewportSvg =
          isSvgElement(el) && !SVG_OVERFLOW_TAGS.test(localNameOf(el));
        if (nonViewportSvg) {
          const nextL = Math.max(left, inL);
          const nextR = Math.min(right, inR);
          const nextT = Math.max(top, inT);
          const nextB = Math.min(bottom, inB);
          if (nextR <= nextL || nextB <= nextT) {
            // In Chromium/WebKit, getBoundingClientRect() on <g>/<a> omits
            // sibling stroke width while clip-path: inset() uses stroke-box.
            if (!shape) shape = el;
          } else {
            if (!svgInsetFallback)
              svgInsetFallback = { left, top, right, bottom, el };
            left = nextL;
            right = nextR;
            top = nextT;
            bottom = nextB;
          }
        } else {
          left = Math.max(left, inL);
          right = Math.min(right, inR);
          top = Math.max(top, inT);
          bottom = Math.min(bottom, inB);
          if (svgInsetFallback) {
            svgInsetFallback.left = Math.max(svgInsetFallback.left, inL);
            svgInsetFallback.right = Math.min(svgInsetFallback.right, inR);
            svgInsetFallback.top = Math.max(svgInsetFallback.top, inT);
            svgInsetFallback.bottom = Math.min(svgInsetFallback.bottom, inB);
          }
        }
      } else if (!shape) {
        shape = el;
      }
    }
    if (right <= left || bottom <= top) {
      if (
        svgInsetFallback &&
        svgInsetFallback.right > svgInsetFallback.left &&
        svgInsetFallback.bottom > svgInsetFallback.top
      ) {
        left = svgInsetFallback.left;
        top = svgInsetFallback.top;
        right = svgInsetFallback.right;
        bottom = svgInsetFallback.bottom;
        if (!shape) shape = svgInsetFallback.el;
        svgInsetFallback = null;
      } else {
        return false;
      }
    }
  }

  // Sample non-rectangular clips using all hits, including those below overlays.
  if (!shape) return true;
  const target =
    window.getComputedStyle(img).pointerEvents === "none" ? shape : img;
  const targetStyle = window.getComputedStyle(target);
  if (
    targetStyle.pointerEvents === "none" ||
    targetStyle.visibility !== "visible" ||
    (target !== img && isSvgElement(target) && localNameOf(target) !== "svg")
  )
    return true;

  const root =
    typeof getRootNode === "function" ? getRootNode.call(target) : document;
  let hitFn;
  let hitRoot;
  if (root === document) {
    hitFn = docElementsFromPoint;
    hitRoot = document;
  } else if (getShadowHostOf(root)) {
    hitFn = shadowElementsFromPoint;
    hitRoot = root;
  }
  if (typeof hitFn !== "function") return true;
  const samples = (start, end) => {
    if (end - start <= 1) return [(start + end) / 2];
    const step = (end - start) / 6;
    return [start + 3 * step, start + step, end - step, start + 0.5, end - 0.5];
  };
  const xs = samples(left, right);
  const ys = samples(top, bottom);
  const hasFallbackBox = Boolean(
    svgInsetFallback &&
      svgInsetFallback.right > svgInsetFallback.left &&
      svgInsetFallback.bottom > svgInsetFallback.top
  );
  const fbXs = hasFallbackBox
    ? samples(svgInsetFallback.left, svgInsetFallback.right)
    : null;
  const fbYs = hasFallbackBox
    ? samples(svgInsetFallback.top, svgInsetFallback.bottom)
    : null;
  try {
    const savedDocHits = hitRoot === document ? [] : null;
    for (const x of xs) {
      for (const y of ys) {
        const hits = hitFn.call(hitRoot, x, y);
        if (hits.includes(target)) return true;
        if (savedDocHits) savedDocHits.push([x, y, hits]);
      }
    }
    if (fbXs && fbYs) {
      for (const x of fbXs) {
        for (const y of fbYs) {
          const hits = hitFn.call(hitRoot, x, y);
          if (hits.includes(target)) return true;
          if (savedDocHits) savedDocHits.push([x, y, hits]);
        }
      }
    }
    if (target === img && typeof svgGetScreenCTM === "function") {
      let foEl = null;
      let outerSvgEl = null;
      for (let i = 1; i < chain.length; i++) {
        const node = chain[i].el;
        if (
          !foEl &&
          isSvgElement(node) &&
          localNameOf(node) === "foreignObject"
        )
          foEl = node;
        else if (foEl && isSvgElement(node) && localNameOf(node) === "svg") {
          outerSvgEl = node;
          if (!isNestedSvg(node)) break;
        }
      }
      if (foEl && outerSvgEl) {
        let fm = null;
        let sm = null;
        try {
          fm = svgGetScreenCTM.call(foEl);
          sm = svgGetScreenCTM.call(outerSvgEl);
        } catch {
          // Ignore unrendered SVG CTM failures.
        }
        if (
          fm &&
          sm &&
          (Math.abs(fm.a - sm.a) > 1e-6 ||
            Math.abs(fm.b - sm.b) > 1e-6 ||
            Math.abs(fm.c - sm.c) > 1e-6 ||
            Math.abs(fm.d - sm.d) > 1e-6 ||
            Math.abs(fm.e - sm.e) > 1e-6 ||
            Math.abs(fm.f - sm.f) > 1e-6)
        ) {
          const det = fm.a * fm.d - fm.b * fm.c;
          if (Math.abs(det) > 1e-12) {
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            for (const x of xs) {
              for (const y of ys) {
                const dx = x - fm.e;
                const dy = y - fm.f;
                const lx = (fm.d * dx - fm.c * dy) / det;
                const ly = (-fm.b * dx + fm.a * dy) / det;
                const ux = sm.a * lx + sm.c * ly + sm.e;
                const uy = sm.b * lx + sm.d * ly + sm.f;
                if (
                  ux >= 0 &&
                  uy >= 0 &&
                  ux < vw &&
                  uy < vh &&
                  hitFn.call(hitRoot, ux, uy).includes(target)
                )
                  return true;
              }
            }
          }
        }
      }
    }
    const modals = getOpenModals();
    if (modals.length > 1) return true;
    const activeModal = modals.length === 1 ? modals[0] : null;
    if (activeModal && !isInTargetPath(seen, target, activeModal)) return true;
    let pastTarget = false;
    for (const node of seen) {
      if (node === target) pastTarget = true;
      if (pastTarget && isInertElement(node, window.getComputedStyle(node)))
        return true;
    }
    const probeState = probeAncestorInertness(seen, target, activeModal);
    if (probeState === "inert") return true;
    if (probeState === "active") return false;
    if (probeState === "unknown") {
      if (savedDocHits) {
        for (let i = 0; i < savedDocHits.length; i++) {
          const entry = savedDocHits[i];
          if (
            hasOutOfBoundsShadowHit(
              entry[2],
              entry[0],
              entry[1],
              seen,
              target,
              activeModal
            )
          )
            return true;
        }
      } else if (typeof docElementsFromPoint === "function") {
        for (const x of xs) {
          for (const y of ys) {
            if (
              hasOutOfBoundsShadowHit(
                docElementsFromPoint.call(document, x, y),
                x,
                y,
                seen,
                target,
                activeModal
              )
            )
              return true;
          }
        }
        if (fbXs && fbYs) {
          for (const x of fbXs) {
            for (const y of fbYs) {
              if (
                hasOutOfBoundsShadowHit(
                  docElementsFromPoint.call(document, x, y),
                  x,
                  y,
                  seen,
                  target,
                  activeModal
                )
              )
                return true;
            }
          }
        }
      }
    }
    if (!activeModal) {
      const docState = getDocumentInertness(hasCheckVisibility, seen);
      if (docState === "inert") return true;
      if (docState === "active") return false;
      if (probeState === "maybe-host-oob") return true;
    }
    return false;
  } catch {
    return true;
  }
}

var imgsInViewport = [];
var allImgs =
  typeof docQuerySelectorAll === "function"
    ? docQuerySelectorAll.call(document, "img")
    : document.querySelectorAll("img");
for (var i = 0; i < allImgs.length; i++) {
  if (isInViewport(allImgs[i])) {
    imgsInViewport.push({
      src: allImgs[i].getAttribute("src"),
      html: allImgs[i].outerHTML,
      currentSrc: allImgs[i].currentSrc,
      srcSet: allImgs[i].getAttribute("srcset"),
      sizes: allImgs[i].getAttribute("sizes"),
      priority: allImgs[i].getAttribute("priority"),
      loading: allImgs[i].getAttribute("loading"),
      naturalWidth: allImgs[i].naturalWidth,
      naturalHeight: allImgs[i].naturalHeight,
    });
  }
}

return imgsInViewport;
