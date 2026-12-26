const EPIC = "https://payment-website-pci.ol.epicgames.com/v2/purchase/";
export const CAPTCHA = "https://newassets.hcaptcha.com/";
const NAMESPACE = "d".repeat(32);
const FREE = { price: 0 };

export const CHECKOUT_PATH = "/payment/web/purchase";
export const offerFor = (uid) => uid.slice(0, 1).repeat(32);
export const fabPage = `<!doctype html><title>Fab</title><script id="js-json-data-sketchfab-runtime" type="application/json">${
  JSON.stringify({ epicFabLiveNamespace: NAMESPACE, epicFabMerchantGroup: "UE_MKT" })}</script>`;

export const listing = (uid) => ({ title: `Item ${uid.slice(0, 1)}`, licenses: [{ slug: "professional", name: "Professional", offerId: offerFor(uid) }] });
export const prices = (uid) => ({ offers: [{ offerId: offerFor(uid), ...FREE }] });

export const oldPreview = (offerId) => ({
  orderResponse: {
    orderStatus: "PREVIEW", canQuickPurchase: true,
    lineOffers: [{ offerId, namespace: NAMESPACE, quantity: 1, totalPrice: 0 }],
    totalPrice: 0, paymentCurrencyAmount: 0, redeemRewardAmount: 0, paymentItems: [],
    purchaseOrderPriceSummary: {
      purchasePrice: { totalPrice: { amount: 0 } }, orderPrice: { amount: 0 }, paymentAmount: { amount: 0 },
    },
  },
});

export const freeQuote = (offerId) => ({
  purchasePricing: { baseTotalPrice: 11999, discountTotalPrice: 0, isFreeToFree: false, isDiscountToFree: true, isTotalPriceZero: true },
  lineOffers: [{ offerId, namespace: NAMESPACE, quantity: 1, ownedSubOffers: [], title: "Item", imageUrl: "", discountedPrice: 0 }],
  offers: [], isSubscription: false,
});

function runCheckout({ api, captcha, usesPreview, step }) {
  const root = document.getElementById("purchase-app-root");
  const offerId = new URL(location.href).searchParams.get("offers").split("-")[2];
  const ask = (method, path, data, done) => {
    const request = new XMLHttpRequest();
    request.open(method, api + path);
    request.onload = done;
    request.send(data && JSON.stringify(data));
  };
  const confirm = () => ask("POST", "confirm-order", {
    ...(usesPreview ? { totalAmount: 0 } : {}), redeemRewardAmount: 0, canQuickPurchase: usesPreview, storePaymentMethod: false,
    captchaToken: "stand in", originatingRequest: `${offerId} ${document.visibilityState}`,
  }, () => {});
  const addFrame = (style) => {
    const frame = document.createElement("iframe");
    frame.src = captcha;
    frame.style = style;
    document.body.append(frame);
    return frame;
  };
  const press = () => {
    if (step === "captcha") {
      const frame = addFrame("width: 400px; height: 500px");
      window.solveCaptcha = () => {
        frame.remove();
        confirm();
      };
    } else if (step === "dialog") {
      const dialog = document.createElement("div");
      dialog.setAttribute("role", "dialog");
      dialog.textContent = "End user license agreement";
      document.body.append(dialog);
    } else confirm();
  };
  const showButton = () => {
    const button = document.createElement("button");
    button.textContent = "Add to library";
    button.onclick = press;
    root.append(button);
  };
  const showForm = () => {
    location.hash = "#/free-checkout";
    if (step !== "agreement") {
      showButton();
      return;
    }
    const agreement = document.createElement("input");
    agreement.type = "checkbox";
    agreement.onchange = () => {
      agreement.remove();
      showButton();
    };
    root.append(agreement);
  };
  addFrame("display: none");
  addFrame("visibility: hidden; width: 300px; height: 150px");
  ask("GET", `initialize?offer=${offerId}`, null, () => (usesPreview ? ask("POST", "order-preview", { offerId }, showForm) : showForm()));
}

export const checkoutPage = (usesPreview, step) =>
  `<!doctype html><title>Checkout</title><body><div id="purchase-app-root"></div><script>(${runCheckout})(${JSON.stringify({ api: EPIC, captcha: CAPTCHA, usesPreview, step })})</script>`;
