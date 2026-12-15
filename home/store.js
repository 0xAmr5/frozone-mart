import { db } from "../shared/firebase-config.js";
import { CATEGORIES, INITIAL_PRODUCTS } from "../shared/data.js";
import { collection, doc, addDoc, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const DEFAULT_ZONES = [
  { id: "shorouk_1", name: "توصيل الشروق 1", fee: 45, isDelivery: true },
  { id: "shorouk_2", name: "توصيل الشروق 2", fee: 50, isDelivery: true },
  { id: "pickup", name: "استلام من الفرع (مول بانوراما)", fee: 0, isDelivery: false }
];

let paymentAccounts = {
  instapay: "01126537375",
  vodafoneCash: "01126537375"
};

let deliveryZones = [...DEFAULT_ZONES];
let products = [...INITIAL_PRODUCTS];
let selectedCategory = "all";
let searchQuery = "";
let cart = JSON.parse(localStorage.getItem("frozone_cart") || "[]");
let compressedScreenshotBase64 = "";

const categoriesBar = document.getElementById("categoriesBar");
const productsGrid = document.getElementById("productsGrid");
const searchInput = document.getElementById("searchInput");
const currentCategoryTitle = document.getElementById("currentCategoryTitle");
const productsCount = document.getElementById("productsCount");
const floatingCartBar = document.getElementById("floatingCartBar");
const cartModal = document.getElementById("cartModal");
const deliveryZoneSelect = document.getElementById("deliveryZoneSelect");
const paymentMethodSelect = document.getElementById("paymentMethod");
const custNameInput = document.getElementById("custName");
const custPhoneInput = document.getElementById("custPhone");
const toastEl = document.getElementById("toast");

/* Strict Input Sanitization: Letters Only for Name, English 11 Digits for Phone */
custNameInput.addEventListener("input", () => {
  custNameInput.value = custNameInput.value.replace(/[^a-zA-Z\u0621-\u064A\s]/g, "");
});

custPhoneInput.addEventListener("input", () => {
  custPhoneInput.value = custPhoneInput.value.replace(/[^0-9]/g, "").slice(0, 11);
});

let logoTapCount = 0;
let logoTapTimer = null;
document.getElementById("secretBrandTrigger").addEventListener("click", () => {
  logoTapCount += 1;
  clearTimeout(logoTapTimer);
  logoTapTimer = setTimeout(() => { logoTapCount = 0; }, 1500);
  if (logoTapCount >= 5) {
    logoTapCount = 0;
    window.location.href = "/admin/login.html";
  }
});

const savedTheme = localStorage.getItem("frozone_theme");
if (savedTheme === "dark" || (!savedTheme && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
  document.documentElement.classList.add("dark");
}
document.getElementById("themeToggle").addEventListener("click", () => {
  document.documentElement.classList.toggle("dark");
  localStorage.setItem("frozone_theme", document.documentElement.classList.contains("dark") ? "dark" : "light");
});

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove("hidden");
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2800);
}

/* Sync Delivery Zones & Payment Accounts */
function renderZoneOptions() {
  const prevVal = deliveryZoneSelect.value;
  deliveryZoneSelect.innerHTML = deliveryZones.map((z) => {
    const label = z.isDelivery ? `${z.name} (+${z.fee} ج.م)` : `${z.name} (مجاناً)`;
    return `<option value="${z.id}">${label}</option>`;
  }).join("");

  if (prevVal && deliveryZones.some((z) => z.id === prevVal)) {
    deliveryZoneSelect.value = prevVal;
  }

  const z1 = deliveryZones.find((z) => z.id === "shorouk_1");
  const z2 = deliveryZones.find((z) => z.id === "shorouk_2");
  if (z1) document.getElementById("heroFeeZ1").textContent = `${z1.fee} ج.م`;
  if (z2) document.getElementById("heroFeeZ2").textContent = `${z2.fee} ج.م`;

  updateCartUI();
  renderCartModalItems();
}

onSnapshot(doc(db, "settings", "delivery"), (docSnap) => {
  if (docSnap.exists() && Array.isArray(docSnap.data().zones) && docSnap.data().zones.length > 0) {
    deliveryZones = docSnap.data().zones;
    renderZoneOptions();
  }
});

onSnapshot(doc(db, "settings", "payment"), (docSnap) => {
  if (docSnap.exists()) {
    const d = docSnap.data();
    if (d.instapay) paymentAccounts.instapay = d.instapay;
    if (d.vodafoneCash) paymentAccounts.vodafoneCash = d.vodafoneCash;
    updatePaymentUI();
  }
});

onSnapshot(collection(db, "products"), (snapshot) => {
  if (!snapshot.empty) {
    const remoteMap = new Map();
    snapshot.forEach((docSnap) => {
      remoteMap.set(docSnap.id, { id: docSnap.id, ...docSnap.data() });
    });
    const merged = INITIAL_PRODUCTS.map((item) => remoteMap.has(item.id) ? { ...item, ...remoteMap.get(item.id) } : item);
    remoteMap.forEach((val, key) => {
      if (!INITIAL_PRODUCTS.some((p) => p.id === key)) merged.unshift(val);
    });
    products = merged;
    renderProducts();
  }
});

function renderCategories() {
  categoriesBar.innerHTML = CATEGORIES.map((cat) => {
    const active = selectedCategory === cat.id;
    return `<button type="button" data-cat="${cat.id}" class="cat-chip ${active ? "active" : ""}">${cat.name}</button>`;
  }).join("");

  categoriesBar.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedCategory = btn.dataset.cat;
      renderCategories();
      renderProducts();
    });
  });
}

function getCartQty(id) {
  const found = cart.find((c) => c.id === id);
  return found ? found.qty : 0;
}

function saveCart() {
  localStorage.setItem("frozone_cart", JSON.stringify(cart));
  updateCartUI();
}

function addToCart(product) {
  const existing = cart.find((c) => c.id === product.id);
  if (existing) existing.qty += 1;
  else cart.push({ id: product.id, name: product.name, price: Number(product.price) || 0, unit: product.unit || "", qty: 1 });
  saveCart();
  renderProducts();
  showToast(`تمت إضافة "${product.name}" إلى السلة`);
}

function changeQty(id, delta) {
  const idx = cart.findIndex((c) => c.id === id);
  if (idx === -1) return;
  cart[idx].qty += delta;
  if (cart[idx].qty <= 0) cart.splice(idx, 1);
  saveCart();
  renderProducts();
  renderCartModalItems();
}

function renderProducts() {
  const catObj = CATEGORIES.find((c) => c.id === selectedCategory);
  currentCategoryTitle.textContent = catObj ? catObj.name : "جميع المنتجات";

  const filtered = products.filter((p) => {
    if (p.available === false) return false;
    const matchCat = selectedCategory === "all" || p.category === selectedCategory || (selectedCategory === "offers" && p.isOffer);
    const matchSearch = !searchQuery || p.name.toLowerCase().includes(searchQuery.toLowerCase());
    return matchCat && matchSearch;
  });

  productsCount.textContent = `${filtered.length} صنف`;

  if (filtered.length === 0) {
    productsGrid.innerHTML = `<div class="price-card empty-state-card">لا توجد أصناف مطابقة لبحثك حالياً</div>`;
    return;
  }

  productsGrid.innerHTML = filtered.map((p) => {
    const qty = getCartQty(p.id);
    const catName = CATEGORIES.find((c) => c.id === p.category)?.name || "";

    return `
      <article class="price-card ${p.isOffer ? "is-offer" : ""}">
        <div>
          <div class="card-header-meta">
            <span class="cat-label">${catName}</span>
            ${p.isOffer ? '<span class="offer-badge">عرض خاص</span>' : ""}
          </div>
          <h4 class="product-name">${p.name}</h4>
          ${p.unit ? `<span class="product-pack">${p.unit}</span>` : ""}
        </div>

        <div class="card-bottom-bar">
          ${
            p.price > 0
              ? `<div class="price-block"><span class="price-num">${p.price}</span><span class="price-curr">ج.م</span></div>`
              : `<span class="price-daily">السعر اليومي</span>`
          }
          ${
            qty === 0
              ? `<button type="button" data-add="${p.id}" class="btn-add-item">+ أضف</button>`
              : `<div class="qty-stepper">
                  <button type="button" data-inc="${p.id}" class="step-btn inc">+</button>
                  <span class="step-count">${qty}</span>
                  <button type="button" data-dec="${p.id}" class="step-btn dec">-</button>
                </div>`
          }
        </div>
      </article>
    `;
  }).join("");

  productsGrid.querySelectorAll("[data-add]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = products.find((p) => p.id === btn.dataset.add);
      if (item) addToCart(item);
    });
  });
  productsGrid.querySelectorAll("[data-inc]").forEach((btn) => {
    btn.addEventListener("click", () => changeQty(btn.dataset.inc, 1));
  });
  productsGrid.querySelectorAll("[data-dec]").forEach((btn) => {
    btn.addEventListener("click", () => changeQty(btn.dataset.dec, -1));
  });
}

function getSelectedZone() {
  return deliveryZones.find((z) => z.id === deliveryZoneSelect.value) || deliveryZones[0];
}

function calculateVodafoneCashFee(baseAmount) {
  if (baseAmount <= 0) return 0;
  return Math.ceil(baseAmount / 1000) * 5;
}

function calculateTotals() {
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  const zone = getSelectedZone();
  const delivery = zone && zone.isDelivery && subtotal > 0 ? Number(zone.fee) || 0 : 0;
  const baseTotal = subtotal + delivery;
  const isVodafoneCash = paymentMethodSelect.value === "فودافون كاش";
  const cashWithdrawalFee = isVodafoneCash ? calculateVodafoneCashFee(baseTotal) : 0;
  const grandTotal = baseTotal + cashWithdrawalFee;
  return { subtotal, delivery, cashWithdrawalFee, grandTotal, zone };
}

function updateCartUI() {
  const totalItems = cart.reduce((sum, item) => sum + item.qty, 0);
  const { grandTotal } = calculateTotals();
  if (totalItems > 0) {
    floatingCartBar.classList.remove("hidden");
    document.getElementById("cartBadgeCount").textContent = totalItems;
    document.getElementById("cartBarTotal").textContent = `${grandTotal} ج.م`;
  } else {
    floatingCartBar.classList.add("hidden");
  }
}

function updatePaymentUI() {
  const method = paymentMethodSelect.value;
  const eBox = document.getElementById("ePaymentBox");
  const isInsta = method === "إنستا باي (InstaPay)";
  const isVf = method === "فودافون كاش";

  if (isInsta || isVf) {
    eBox.classList.remove("hidden");
    const badge = document.getElementById("transferFeeBadge");
    if (isInsta) {
      document.getElementById("transferTitle").textContent = "بيانات التحويل عبر إنستا باي (InstaPay)";
      document.getElementById("transferAccountLabel").textContent = "حساب / رقم إنستا باي:";
      document.getElementById("transferAccountValue").textContent = paymentAccounts.instapay;
      badge.textContent = "المبلغ ثابت (بدون رسوم)";
      badge.classList.remove("warn");
    } else {
      document.getElementById("transferTitle").textContent = "بيانات التحويل عبر فودافون كاش";
      document.getElementById("transferAccountLabel").textContent = "رقم محفظة فودافون كاش:";
      document.getElementById("transferAccountValue").textContent = paymentAccounts.vodafoneCash;
      badge.textContent = "+5 ج.م رسوم سحب لكل 1000 ج.م";
      badge.classList.add("warn");
    }
  } else {
    eBox.classList.add("hidden");
  }
  renderCartModalItems();
  updateCartUI();
}

function renderCartModalItems() {
  const listEl = document.getElementById("cartItemsList");
  if (cart.length === 0) {
    listEl.innerHTML = `<p class="empty-cart-msg">السلة فارغة حالياً — أضف أصنافاً من القائمة للبدء</p>`;
  } else {
    listEl.innerHTML = cart.map((item) => `
      <div class="cart-item-row">
        <div class="cart-item-info">
          <p class="cart-item-name">${item.name}</p>
          <p class="cart-item-sub">${item.price > 0 ? `${item.price} ج.م × ${item.qty} = ${item.price * item.qty} ج.م` : `الكمية: ${item.qty} (السعر اليومي)`}</p>
        </div>
        <div class="qty-stepper">
          <button type="button" data-m-inc="${item.id}" class="step-btn inc">+</button>
          <span class="step-count">${item.qty}</span>
          <button type="button" data-m-dec="${item.id}" class="step-btn dec">-</button>
        </div>
      </div>
    `).join("");

    listEl.querySelectorAll("[data-m-inc]").forEach((b) => b.addEventListener("click", () => changeQty(b.dataset.mInc, 1)));
    listEl.querySelectorAll("[data-m-dec]").forEach((b) => b.addEventListener("click", () => changeQty(b.dataset.mDec, -1)));
  }

  const { subtotal, delivery, cashWithdrawalFee, grandTotal, zone } = calculateTotals();
  document.getElementById("subtotalText").textContent = `${subtotal} ج.م`;
  document.getElementById("selectedZoneLabel").textContent = zone ? zone.name : "";
  document.getElementById("deliveryText").textContent = `${delivery} ج.م`;

  const cashRow = document.getElementById("cashFeeRow");
  if (cashWithdrawalFee > 0) {
    cashRow.classList.remove("hidden");
    document.getElementById("cashFeeText").textContent = `+${cashWithdrawalFee} ج.م`;
  } else {
    cashRow.classList.add("hidden");
  }

  document.getElementById("grandTotalText").textContent = `${grandTotal} ج.م`;
  document.getElementById("transferExactAmount").textContent = `${grandTotal} ج.م`;
}

searchInput.addEventListener("input", (e) => {
  searchQuery = e.target.value.trim();
  renderProducts();
});

function openCartDrawer() {
  updatePaymentUI();
  cartModal.classList.remove("hidden");
}

document.getElementById("openCartBtn").addEventListener("click", openCartDrawer);
document.getElementById("heroOpenCartBtn").addEventListener("click", openCartDrawer);
document.getElementById("closeCartBtn").addEventListener("click", () => cartModal.classList.add("hidden"));

document.getElementById("clearCartBtn").addEventListener("click", () => {
  cart = [];
  saveCart();
  renderProducts();
  renderCartModalItems();
});

deliveryZoneSelect.addEventListener("change", () => {
  const zone = getSelectedZone();
  const box = document.getElementById("deliveryFieldsBox");
  const addrInput = document.getElementById("custAddress");
  if (zone && zone.isDelivery) {
    box.classList.remove("hidden");
    addrInput.required = true;
  } else {
    box.classList.add("hidden");
    addrInput.required = false;
  }
  renderCartModalItems();
  updateCartUI();
});

paymentMethodSelect.addEventListener("change", updatePaymentUI);

document.getElementById("copyAccountBtn").addEventListener("click", async () => {
  const num = document.getElementById("transferAccountValue").textContent.trim();
  try {
    await navigator.clipboard.writeText(num);
    showToast(`تم نسخ الرقم: ${num}`);
  } catch (e) {
    showToast("تم تحديد الرقم للنسخ");
  }
});

function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 820;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.68));
      };
      img.onerror = reject;
      img.src = ev.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const screenshotInput = document.getElementById("paymentScreenshotInput");
screenshotInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    document.getElementById("uploadLabelText").textContent = "جاري تجهيز الصورة...";
    compressedScreenshotBase64 = await compressImageFile(file);
    document.getElementById("screenshotPreviewImg").src = compressedScreenshotBase64;
    document.getElementById("screenshotPreviewWrap").classList.remove("hidden");
    document.getElementById("uploadDropzone").classList.add("hidden");
  } catch (err) {
    showToast("حدث خطأ أثناء قراءة الصورة، اختر صورة أخرى");
  }
});

document.getElementById("removeScreenshotBtn").addEventListener("click", () => {
  compressedScreenshotBase64 = "";
  screenshotInput.value = "";
  document.getElementById("screenshotPreviewWrap").classList.add("hidden");
  document.getElementById("uploadDropzone").classList.remove("hidden");
  document.getElementById("uploadLabelText").textContent = "اضغط لاختيار صورة إيصال التحويل";
});

document.getElementById("detectLocationBtn").addEventListener("click", () => {
  const statusEl = document.getElementById("locationStatusText");
  const locInput = document.getElementById("custLocationUrl");
  if (!navigator.geolocation) {
    statusEl.textContent = "المتصفح لا يدعم تحديد الموقع التلقائي";
    return;
  }
  statusEl.textContent = "جاري التقاط إحداثيات موقعك...";
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude, longitude } = pos.coords;
      locInput.value = `https://www.google.com/maps?q=${latitude},${longitude}`;
      statusEl.textContent = "تم إرفاق رابط موقعك الجغرافي بنجاح";
    },
    () => {
      statusEl.textContent = "تعذر تحديد الموقع تلقائياً — يمكنك لصق رابط خرائط جوجل يدوياً";
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
});

/* Submit Direct to Dashboard with Strict Validation */
document.getElementById("checkoutForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (cart.length === 0) return showToast("أضف منتجات للسلة أولاً");

  const customerName = custNameInput.value.trim().replace(/\s+/g, " ");
  const customerPhone = custPhoneInput.value.trim();

  if (!/^[a-zA-Z\u0621-\u064A\s]{3,}$/.test(customerName)) {
    custNameInput.focus();
    return showToast("يرجى إدخال اسم صحيح مكون من حروف فقط (3 حروف على الأقل)");
  }

  if (!/^01[0125][0-9]{8}$/.test(customerPhone)) {
    custPhoneInput.focus();
    return showToast("رقم الموبايل يجب أن يكون 11 رقم إنجليزي ويبدأ بـ 010 أو 011 أو 012 أو 015");
  }

  const paymentMethod = paymentMethodSelect.value;
  const requiresScreenshot = paymentMethod === "إنستا باي (InstaPay)" || paymentMethod === "فودافون كاش";

  if (requiresScreenshot && !compressedScreenshotBase64) {
    showToast("يرجى إرفاق سكرين شوت التحويل لإتمام الطلب");
    return;
  }

  const btn = document.getElementById("submitOrderBtn");
  btn.disabled = true;
  btn.textContent = "جاري تسجيل الطلب في النظام...";

  const { subtotal, delivery, cashWithdrawalFee, grandTotal, zone } = calculateTotals();
  const orderType = zone && zone.isDelivery ? "delivery" : "pickup";
  const deliveryZoneName = zone ? zone.name : "";
  const address = orderType === "delivery" ? document.getElementById("custAddress").value.trim() : "استلام من فرع مول بانوراما";
  const locationUrl = orderType === "delivery" ? document.getElementById("custLocationUrl").value.trim() : "";
  const notes = document.getElementById("custNotes").value.trim();
  const orderCode = `FZ-${Math.floor(1000 + Math.random() * 9000)}`;

  const orderPayload = {
    orderCode,
    customerName,
    customerPhone,
    orderType,
    deliveryZone: deliveryZoneName,
    address,
    locationUrl,
    paymentMethod,
    paymentScreenshot: requiresScreenshot ? compressedScreenshotBase64 : "",
    notes,
    items: cart,
    subtotal,
    delivery,
    cashWithdrawalFee,
    grandTotal,
    source: "online_store",
    status: "new",
    createdAt: serverTimestamp()
  };

  try {
    await addDoc(collection(db, "orders"), orderPayload);

    cart = [];
    compressedScreenshotBase64 = "";
    screenshotInput.value = "";
    document.getElementById("screenshotPreviewWrap").classList.add("hidden");
    document.getElementById("uploadDropzone").classList.remove("hidden");
    document.getElementById("uploadLabelText").textContent = "اضغط لاختيار صورة إيصال التحويل";
    saveCart();
    renderProducts();
    cartModal.classList.add("hidden");

    document.getElementById("successOrderCode").textContent = `#${orderCode}`;
    document.getElementById("successOrderTotal").textContent = `${grandTotal} ج.م`;
    document.getElementById("successOrderPay").textContent = paymentMethod;
    document.getElementById("successModal").classList.remove("hidden");
  } catch (err) {
    console.error(err);
    showToast("حدث خطأ أثناء إرسال الطلب، حاول مرة أخرى");
  } finally {
    btn.disabled = false;
    btn.textContent = "تأكيد الطلب وإرساله للمتجر";
  }
});

document.getElementById("closeSuccessModalBtn").addEventListener("click", () => {
  document.getElementById("successModal").classList.add("hidden");
});

renderZoneOptions();
renderCategories();
renderProducts();
updateCartUI();
