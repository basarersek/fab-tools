(() => {
  let expected = null;
  let ready = false;
  let clicked = false;
  let submitted = false;
  let stuckSince = 0;
  let ended = false;
  let asked = "";
  let earlierSteps = [];

  const CHECK_INTERVAL = 500;
  const STUCK_LIMIT = 8000;
  const CAPTCHA_FRAMES = 'iframe[src*="captcha" i], iframe[title*="captcha" i], iframe[src*="talon" i], iframe[src*="arkose" i]';
  const CAPTCHA_MIN_WIDTH = 200;
  const CAPTCHA_MIN_HEIGHT = 70;
  const FORM_FIELDS = 'input[type="checkbox"], [role="checkbox"], input:required, select:required, textarea:required';
  const LATER_STEPS = 'dialog[open], [role="dialog"], [role="alertdialog"], input, select';
  const REVIEW = "Fab asks for your agreement or a check. Finish it in the checkout tab, or close the tab to skip this item.";
  const STUCK = "This checkout needs you. Finish it in the checkout tab, or close the tab to skip this item.";
  const CLAIMING = "Confirming the free claim.";
  const GUARD_STATUS = {
    completed: ["completed", "Checkout finished. Checking ownership."],
    action: ["confirming", "Fab has not confirmed the order yet. Checking ownership."],
  };

  function status(state, message = "") {
    chrome.runtime.sendMessage({ type: "checkoutStatus", state, message }).catch(() => {});
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== location.origin || event.data?.type !== "fabCheckoutGuard") return;
    if (!expected || ended) return;
    ready = event.data.status === "ready";
    asked = "";
    if (event.data.status === "unsafe") ended = true;
    if (event.data.status !== "loading") submitted = ["confirming", "completed"].includes(event.data.status);
    status(...(GUARD_STATUS[event.data.status] || [event.data.status, event.data.message]));
    if (ready) Promise.resolve().then(check);
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === "checkCheckout") check();
    if (message.type !== "cancelCheckout") return;
    ended = true;
    window.postMessage({ type: "fabCheckoutCancel" }, location.origin);
  });

  const visible = (element) => element.getClientRects().length > 0;
  const isShown = (element) => visible(element) && element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const findLaterSteps = () => [...document.querySelectorAll(LATER_STEPS)].filter(isShown);

  function isCaptchaShown(frame) {
    const box = frame.getBoundingClientRect();
    return box.width >= CAPTCHA_MIN_WIDTH && box.height >= CAPTCHA_MIN_HEIGHT && box.right > 0 && box.bottom > 0 && isShown(frame);
  }

  function findUserStep(root) {
    if ([...document.querySelectorAll(CAPTCHA_FRAMES)].some(isCaptchaShown)) return "Fab shows a CAPTCHA. Solve it in the checkout tab.";
    if (root && [...root.querySelectorAll(FORM_FIELDS)].some(visible)) return REVIEW;
    if (clicked && findLaterSteps().some((step) => !earlierSteps.includes(step))) return REVIEW;
    return "";
  }

  function findButton(root) {
    if (!root || !location.hash.startsWith("#/free-checkout")) return null;
    const buttons = [...root.querySelectorAll("button")].filter((button) =>
      visible(button) && button.textContent.trim().toLowerCase() === "add to library" && !button.disabled);
    return buttons.length === 1 ? buttons[0] : null;
  }

  function check() {
    if (!expected || ended || submitted) return;
    const root = document.getElementById("purchase-app-root");
    const button = findButton(root);
    if (clicked || !ready || button) stuckSince = 0;
    else stuckSince ||= Date.now();
    const isStuck = stuckSince && Date.now() - stuckSince > STUCK_LIMIT;
    const step = findUserStep(root) || (isStuck ? STUCK : "");
    if (step) {
      if (step !== asked) status("action", step);
      asked = step;
      return;
    }
    if (asked) {
      asked = "";
      status(clicked ? "submitting" : "loading", clicked ? CLAIMING : "");
    }
    if (clicked || !ready || !button) return;
    earlierSteps = findLaterSteps();
    clicked = true;
    status("submitting", CLAIMING);
    button.click();
  }

  async function start() {
    const answer = await chrome.runtime.sendMessage({ type: "getCheckout" });
    if (!answer?.expected) return;
    const url = new URL(location.href);
    if (url.searchParams.get("offers") !== `1-${answer.expected.namespace}-${answer.expected.offerId}--`) {
      status("unsafe", "Checkout contains a different offer.");
      return;
    }
    expected = answer.expected;
    window.postMessage({ type: "fabCheckoutExpect", expected }, location.origin);
    const timer = setInterval(() => {
      if (ended) clearInterval(timer);
      else check();
    }, CHECK_INTERVAL);
  }

  start().catch(() => status("action", "Reload the extension and start the claim again."));
})();
