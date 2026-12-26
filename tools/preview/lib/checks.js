(async ({ maxHeight, minContrast }) => {
  const problems = [];
  const describe = (element) => {
    const id = element.id ? `#${element.id}` : "";
    const classes = [...element.classList].map((name) => `.${name}`).join("");
    return `${element.tagName.toLowerCase()}${id}${classes}`;
  };

  const root = document.documentElement;
  const contentWidth = Math.max(root.scrollWidth, document.body.scrollWidth);
  if (contentWidth > root.clientWidth) {
    const widest = [...document.body.querySelectorAll("*")]
      .filter((element) => element.checkVisibility() && element.getBoundingClientRect().right > root.clientWidth + 1)
      .slice(0, 3).map(describe).join(", ");
    problems.push(`sideways overflow: ${contentWidth} wide in ${root.clientWidth}, see ${widest || "the page"}`);
  }

  const contentHeight = Math.max(root.scrollHeight, document.body.scrollHeight);
  if (maxHeight && contentHeight > maxHeight) problems.push(`too tall: ${contentHeight} of ${maxHeight}`);

  const files = new Map();
  const missing = new Set();
  for (const use of document.querySelectorAll("use")) {
    const href = use.getAttribute("href") || use.getAttributeNS("http://www.w3.org/1999/xlink", "href") || "";
    const [file, id] = href.split("#");
    let source = document;
    if (file) {
      if (!files.has(file)) {
        const response = await fetch(file);
        files.set(file, response.ok ? new DOMParser().parseFromString(await response.text(), "image/svg+xml") : null);
      }
      source = files.get(file);
    }
    if (!id || !source?.getElementById(id)) missing.add(href || "empty reference");
  }
  if (missing.size) problems.push(`missing icons: ${[...missing].join(", ")}`);

  const context = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  const parsed = new Map();
  function parseColor(text) {
    if (!parsed.has(text)) {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = "transparent";
      context.fillStyle = text;
      context.fillRect(0, 0, 1, 1);
      const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
      parsed.set(text, [red, green, blue, alpha / 255]);
    }
    return parsed.get(text);
  }
  const over = (top, below) => [0, 1, 2].map((part) => top[part] * top[3] + below[part] * (1 - top[3])).concat(1);
  const luminance = (color) => {
    const [red, green, blue] = color.map((part) => part / 255)
      .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const contrast = (first, second) => {
    const [high, low] = [luminance(first), luminance(second)].sort((a, b) => b - a);
    return (high + 0.05) / (low + 0.05);
  };
  const styles = new Map();
  const styleOf = (element) => {
    if (!styles.has(element)) styles.set(element, getComputedStyle(element));
    return styles.get(element);
  };
  const isDark = matchMedia("(prefers-color-scheme: dark)").matches;
  const pictures = "img, video, canvas, picture";

  function layersUnder(element, box) {
    const ancestors = [];
    for (let node = element; node; node = node.parentElement) ancestors.push(node);
    const stack = document.elementsFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    const position = stack.indexOf(element);
    return position === -1 ? ancestors : stack.slice(position);
  }

  function backgroundOf(element, box) {
    const layers = [];
    for (const layer of layersUnder(element, box)) {
      if (layer !== element && layer.matches(pictures)) return null;
      const style = styleOf(layer);
      if (style.backgroundImage !== "none") return null;
      if (layer.matches(".btn")) {
        const body = parseColor(getComputedStyle(layer, "::before").backgroundColor);
        if (body[3] > 0) layers.push(body);
        if (body[3] === 1) break;
      }
      const color = parseColor(style.backgroundColor);
      if (color[3] > 0) layers.push(color);
      if (color[3] === 1) break;
    }
    return layers.reduceRight((below, color) => over(color, below), isDark ? [18, 18, 18, 1] : [255, 255, 255, 1]);
  }

  const opacityOf = (element) => {
    let value = 1;
    for (let node = element; node; node = node.parentElement) value *= Number(styleOf(node).opacity);
    return value;
  };
  const isDisabled = (element) =>
    element.closest(":disabled, [aria-disabled='true']") || element.closest("label")?.querySelector(":disabled");
  const isShown = (element, box) =>
    box.width > 1 && box.height > 1 && styleOf(element).clipPath === "none" &&
    element.checkVisibility({ opacityProperty: true, visibilityProperty: true });

  const reported = new Set();
  function checkText(element, box, colorText, text) {
    if (!/[\p{L}\p{N}]/u.test(text) || isDisabled(element) || !isShown(element, box)) return;
    const background = backgroundOf(element, box);
    if (!background) return;
    const color = [...parseColor(colorText)];
    color[3] *= opacityOf(element);
    const ratio = contrast(over(color, background), background);
    const key = `${describe(element)} ${colorText} ${background}`;
    if (ratio >= minContrast || reported.has(key)) return;
    reported.add(key);
    problems.push(`low contrast ${ratio.toFixed(2)}: ${describe(element)} "${text.trim().slice(0, 30)}"`);
  }

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const element = node.parentElement;
    if (!node.data.trim() || element.closest("script, style, svg, option")) continue;
    range.selectNodeContents(node);
    checkText(element, range.getBoundingClientRect(), styleOf(element).color, node.data);
  }
  for (const input of document.querySelectorAll("input, textarea, select")) {
    if (["checkbox", "radio", "range", "hidden", "color", "file"].includes(input.type)) continue;
    const text = input.selectedOptions ? input.selectedOptions[0]?.text || "" : input.value || input.placeholder;
    const color = input.value || !input.placeholder ? styleOf(input).color : getComputedStyle(input, "::placeholder").color;
    checkText(input, input.getBoundingClientRect(), color, text);
  }
  return problems;
})
