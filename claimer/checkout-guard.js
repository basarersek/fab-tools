(() => {
  const api = "https://payment-website-pci.ol.epicgames.com/v2/purchase/";
  const limited = FabLimited;
  const requests = new WeakMap();
  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  const previews = ["order-preview", "initial-preview", "redo-initial-preview"].map((name) => api + name);
  let expected = null;
  let order = null;
  let quote = null;
  let previewSeen = false;
  let submitted = false;
  let cancelled = false;

  function report(status, message = "") {
    window.postMessage({ type: "fabCheckoutGuard", status, message }, location.origin);
  }

  const isSafe = () => (previewSeen
    ? limited.safeOrder(order, expected) && (!quote?.purchasePricing || limited.safeFreeQuote(quote, expected))
    : limited.safeFreeQuote(quote, expected));

  function publishQuote() {
    if (!expected || !(previewSeen ? order : quote?.purchasePricing)) return;
    const safe = isSafe();
    report(safe ? "ready" : "unsafe", safe ? "Zero total verified for the selected license." :
      "Checkout must contain only the selected license with zero total and zero payment.");
  }

  function readAnswer(request) {
    return request.responseType === "json" ? request.response : JSON.parse(request.responseText);
  }

  function watchAnswer(request, read) {
    request.addEventListener("load", () => {
      try {
        if (request.status !== 200) throw new Error("Unexpected status");
        read(readAnswer(request));
        publishQuote();
      } catch {
        if (expected) report("unsafe", "Checkout prices could not be read.");
      }
    }, { once: true });
  }

  function findProblem(payload) {
    if (cancelled) return "the claim was cancelled";
    if (submitted) return "the order was already sent";
    if (!isSafe()) return "no verified zero total";
    if (!previewSeen) return limited.findFreePayloadProblem(payload);
    const safe = payload?.totalAmount === 0 && payload.redeemRewardAmount === 0 && payload.canQuickPurchase === true &&
      payload.storePaymentMethod === false && typeof payload.captchaToken === "string" &&
      payload.captchaToken.length > 0 && typeof payload.originatingRequest === "string";
    return safe ? "" : "the request did not match a free order";
  }

  function stop(problem) {
    report("unsafe", `Submission stopped: ${problem}.`);
    throw new Error("Fab Free Claimer stopped an unverified checkout.");
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    if (event.data?.type === "fabCheckoutExpect" && !expected) {
      expected = event.data.expected;
      report("guarded");
      publishQuote();
    }
    if (event.data?.type === "fabCheckoutCancel") cancelled = true;
  });

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    const { origin, pathname } = new URL(url, location.href);
    requests.set(this, (origin + pathname).replace(/\/+$/, ""));
    return open.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function (body) {
    const url = requests.get(this);
    if (url === api + "initialize") {
      quote = null;
      if (expected) report("loading");
      watchAnswer(this, (data) => { quote = data; });
    }
    if (previews.includes(url)) {
      previewSeen = true;
      order = null;
      if (expected) report("loading");
      watchAnswer(this, (data) => { order = data.orderResponse || {}; });
    }
    if (expected && url === api + "quick-purchase") stop("quick purchase is not allowed");
    if (expected && url === api + "confirm-order") {
      let payload = null;
      try { payload = JSON.parse(body); } catch { /* Invalid requests must not be submitted. */ }
      const problem = findProblem(payload);
      if (problem) stop(problem);
      submitted = true;
      report("confirming");
      this.addEventListener("load", () => {
        try {
          const data = readAnswer(this);
          report(data.orderResponse?.orderStatus === "COMPLETED" ? "completed" : "action",
            "Check Fab checkout. Ownership is not yet verified.");
        } catch { report("action", "Check Fab checkout. Ownership is not yet verified."); }
      }, { once: true });
    }
    return send.call(this, body);
  };
})();
