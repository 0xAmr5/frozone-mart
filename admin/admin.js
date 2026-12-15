import { db, auth } from "../shared/firebase-config.js";
import { CATEGORIES, INITIAL_PRODUCTS } from "../shared/data.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, onSnapshot, doc, updateDoc, deleteDoc, setDoc, addDoc, query, orderBy, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

onAuthStateChanged(auth, (user) => {
  if (!user) window.location.href = "./login.html";
});

/* Theme Toggle (Dark & Light Mode) */
const savedAdminTheme = localStorage.getItem("frozone_admin_theme") || "dark";
if (savedAdminTheme === "dark") {
  document.documentElement.classList.add("dark");
}
function syncThemeLabel() {
  const isDark = document.documentElement.classList.contains("dark");
  document.getElementById("themeLabelText").textContent = isDark ? "وضع نهاري" : "وضع ليلي";
}
syncThemeLabel();

document.getElementById("adminThemeToggle").addEventListener("click", () => {
  document.documentElement.classList.toggle("dark");
  const mode = document.documentElement.classList.contains("dark") ? "dark" : "light";
  localStorage.setItem("frozone_admin_theme", mode);
  syncThemeLabel();
});

async function handleLogout() {
  await signOut(auth);
  window.location.href = "./login.html";
}
document.getElementById("logoutBtn").addEventListener("click", handleLogout);
document.getElementById("mobileLogoutBtn").addEventListener("click", handleLogout);

const VIEWS = {
  navOrders: { panel: "viewOrders", title: "إدارة الطلبات المباشرة", sub: "متابعة الطلبات ومراجعة إيصالات الدفع وطباعة البونات" },
  navNewOrder: { panel: "viewNewOrder", title: "تسجيل طلب هاتفي / كاشير", sub: "إدخال طلبات التليفون مباشرة في النظام" },
  navProducts: { panel: "viewProducts", title: "إدارة الأسعار والعروض", sub: "تعديل الأسعار الفورية وتفعيل العروض وتوفر الأصناف" },
  navDelivery: { panel: "viewDelivery", title: "التوصيل وحسابات الدفع", sub: "تحديد أسعار الشروق 1 و 2 وأرقام إنستا باي وفودافون كاش" }
};

function switchView(navId) {
  Object.entries(VIEWS).forEach(([id, cfg]) => {
    const btn = document.getElementById(id);
    const panel = document.getElementById(cfg.panel);
    if (id === navId) {
      btn.classList.add("active");
      panel.classList.remove("hidden");
      document.getElementById("pageTitle").textContent = cfg.title;
      document.getElementById("pageSubtitle").textContent = cfg.sub;
    } else {
      btn.classList.remove("active");
      panel.classList.add("hidden");
    }
  });
  document.querySelectorAll("[data-mnav]").forEach((m) => {
    m.classList.toggle("active", m.dataset.mnav === navId);
  });
}

Object.keys(VIEWS).forEach((id) => {
  document.getElementById(id).addEventListener("click", () => switchView(id));
});
document.querySelectorAll("[data-mnav]").forEach((m) => {
  m.addEventListener("click", () => switchView(m.dataset.mnav));
});

let currentFilter = "all";
document.getElementById("orderFilters").querySelectorAll("[data-filter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    currentFilter = btn.dataset.filter;
    document.getElementById("orderFilters").querySelectorAll("[data-filter]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    renderOrders();
  });
});

document.getElementById("orderSearchInput").addEventListener("input", renderOrders);

let firstLoad = true;
function triggerNewOrderAlert() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch (e) {}
  const banner = document.getElementById("liveAlertBanner");
  banner.classList.remove("hidden");
  setTimeout(() => banner.classList.add("hidden"), 4000);
}

const STATUS_MAP = {
  new: { label: "جديد", cls: "status-new" },
  preparing: { label: "قيد التجهيز", cls: "status-preparing" },
  delivering: { label: "مع الطيار", cls: "status-delivering" },
  completed: { label: "مكتمل", cls: "status-completed" }
};

let allOrders = [];
onSnapshot(query(collection(db, "orders"), orderBy("createdAt", "desc")), (snap) => {
  if (!firstLoad && snap.docChanges().some((c) => c.type === "added")) {
    triggerNewOrderAlert();
  }
  firstLoad = false;

  allOrders = [];
  snap.forEach((d) => allOrders.push({ id: d.id, ...d.data() }));
  renderOrders();
});

function formatOrderDate(ts) {
  if (!ts || !ts.toDate) return new Date().toLocaleString("ar-EG", { dateStyle: "short", timeStyle: "short" });
  return ts.toDate().toLocaleString("ar-EG", { dateStyle: "short", timeStyle: "short" });
}

function renderOrders() {
  let countNew = 0, countActive = 0, countDone = 0, revenue = 0;
  allOrders.forEach((o) => {
    if (o.status === "new") countNew++;
    else if (o.status === "preparing" || o.status === "delivering") countActive++;
    else if (o.status === "completed") {
      countDone++;
      revenue += Number(o.grandTotal) || 0;
    }
  });

  document.getElementById("statNew").textContent = countNew;
  document.getElementById("statActive").textContent = countActive;
  document.getElementById("statDone").textContent = countDone;
  document.getElementById("statRevenue").textContent = `${revenue} ج.م`;
  document.getElementById("navNewBadge").textContent = countNew;

  const searchQ = document.getElementById("orderSearchInput").value.trim().toLowerCase();
  const visibleOrders = allOrders.filter((o) => {
    const matchStatus = currentFilter === "all" || o.status === currentFilter;
    const matchText = !searchQ ||
      (o.customerName || "").toLowerCase().includes(searchQ) ||
      (o.customerPhone || "").includes(searchQ) ||
      (o.orderCode || "").toLowerCase().includes(searchQ);
    return matchStatus && matchText;
  });

  const listEl = document.getElementById("ordersList");
  if (visibleOrders.length === 0) {
    listEl.innerHTML = `<div class="order-card empty-orders">لا توجد طلبات مطابقة للعرض حالياً</div>`;
    return;
  }

  listEl.innerHTML = visibleOrders.map((o) => {
    const st = STATUS_MAP[o.status] || STATUS_MAP.new;
    const itemsHtml = (o.items || []).map((i) => `<li><span>${i.name} × ${i.qty}</span><strong>${i.price * i.qty} ج.م</strong></li>`).join("");
    const codeBadge = o.orderCode ? `<span class="order-code-tag" dir="ltr">#${o.orderCode}</span>` : "";

    return `
      <div class="order-card ${o.status === "new" ? "is-new" : ""}">
        <div class="order-top">
          <div>
            <h4 class="order-customer">${codeBadge}${o.customerName}</h4>
            <div class="order-meta-sub">
              <a href="tel:${o.customerPhone}" class="order-phone" dir="ltr">${o.customerPhone}</a>
              <span class="source-tag">${o.source === "manual_admin" ? "طلب هاتفي" : "المتجر الإلكتروني"}</span>
            </div>
          </div>
          <span class="status-pill ${st.cls}">${st.label}</span>
        </div>

        <div class="order-details">
          <div class="detail-row-flex">
            <span class="zone-badge">${o.deliveryZone || (o.orderType === "pickup" ? "استلام من الفرع" : "توصيل")}</span>
            <div class="detail-btns">
              ${o.locationUrl ? `<a href="${o.locationUrl}" target="_blank" rel="noopener" class="btn-map">اللوكيشن</a>` : ""}
              ${o.paymentScreenshot ? `<button type="button" data-proof="${o.id}" class="btn-proof">إيصال التحويل</button>` : ""}
            </div>
          </div>
          <p><strong>العنوان:</strong> ${o.address}</p>
          <p><strong>وسيلة الدفع:</strong> ${o.paymentMethod}</p>
          ${o.notes ? `<p class="order-note"><strong>ملاحظات:</strong> ${o.notes}</p>` : ""}
        </div>

        <ul class="order-items">${itemsHtml}</ul>

        <div class="order-total-row">
          <span class="order-total-label">
            الإجمالي (التوصيل ${o.delivery || 0} ج.م${o.cashWithdrawalFee ? ` + رسوم كاش ${o.cashWithdrawalFee} ج.م` : ""})
          </span>
          <span class="order-total-val">${o.grandTotal} ج.م</span>
        </div>

        <div class="order-actions">
          <select data-status="${o.id}" class="admin-input status-select">
            <option value="new" ${o.status === "new" ? "selected" : ""}>جديد</option>
            <option value="preparing" ${o.status === "preparing" ? "selected" : ""}>قيد التجهيز</option>
            <option value="delivering" ${o.status === "delivering" ? "selected" : ""}>مع الطيار</option>
            <option value="completed" ${o.status === "completed" ? "selected" : ""}>مكتمل</option>
          </select>
          <button type="button" data-print="${o.id}" class="btn-outline">طباعة الريسيت</button>
          <button type="button" data-del="${o.id}" class="btn-danger">حذف</button>
        </div>
      </div>
    `;
  }).join("");

  listEl.querySelectorAll("[data-proof]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const order = allOrders.find((x) => x.id === btn.dataset.proof);
      if (order && order.paymentScreenshot) {
        document.getElementById("lightboxImage").src = order.paymentScreenshot;
        document.getElementById("screenshotModal").classList.remove("hidden");
      }
    });
  });

  listEl.querySelectorAll("[data-status]").forEach((sel) => {
    sel.addEventListener("change", async () => {
      await updateDoc(doc(db, "orders", sel.dataset.status), { status: sel.value });
    });
  });

  listEl.querySelectorAll("[data-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (confirm("حذف هذا الطلب نهائياً؟")) {
        await deleteDoc(doc(db, "orders", btn.dataset.del));
      }
    });
  });

  /* Luxury 80mm Thermal Cashier Receipt */
  listEl.querySelectorAll("[data-print]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const order = allOrders.find((x) => x.id === btn.dataset.print);
      if (!order) return;

      const dateStr = formatOrderDate(order.createdAt);
      const refNum = order.orderCode ? `#${order.orderCode}` : `#${order.id.slice(0, 6).toUpperCase()}`;

      const rowsHtml = (order.items || []).map((i) => `
        <tr>
          <td style="padding:5px 0;font-weight:700;border-bottom:1px dotted #ccc;">${i.name}</td>
          <td style="padding:5px 4px;text-align:center;border-bottom:1px dotted #ccc;">${i.qty}</td>
          <td style="padding:5px 0;text-align:left;font-weight:800;border-bottom:1px dotted #ccc;">${i.price * i.qty}</td>
        </tr>
      `).join("");

      const printArea = document.getElementById("printArea");
      printArea.innerHTML = `
        <div style="width:76mm;padding:6mm 4mm;font-family:'Cairo',sans-serif;direction:rtl;color:#000;background:#fff;">
          <div style="text-align:center;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:8px;">
            <img src="../shared/logo.png" alt="FroZone" style="width:46px;height:46px;object-fit:contain;margin-bottom:4px;" />
            <h2 style="margin:0;font-size:17px;font-weight:900;letter-spacing:0.5px;">FROZONE MART</h2>
            <p style="margin:2px 0 0;font-size:11px;font-weight:700;">فروزون للمجمدات والمنتجات الغذائية</p>
            <p style="margin:2px 0 0;font-size:10px;">مول بانوراما • مدينة الشروق • 01126537375</p>
          </div>

          <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;background:#f3f4f6;padding:5px 7px;border-radius:4px;margin-bottom:8px;">
            <span>رقم الفاتورة: ${refNum}</span>
            <span dir="ltr">${dateStr}</span>
          </div>

          <div style="font-size:11.5px;line-height:1.55;border-bottom:1px dashed #000;padding-bottom:8px;margin-bottom:8px;">
            <div><strong>العميل:</strong> ${order.customerName}</div>
            <div><strong>الموبايل:</strong> <span dir="ltr">${order.customerPhone}</span></div>
            <div><strong>المنطقة:</strong> ${order.deliveryZone || ""}</div>
            <div><strong>العنوان:</strong> ${order.address}</div>
            <div><strong>الدفع:</strong> ${order.paymentMethod}</div>
            ${order.notes ? `<div><strong>ملاحظات:</strong> ${order.notes}</div>` : ""}
          </div>

          <table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:8px;">
            <thead>
              <tr style="border-bottom:1.5px solid #000;">
                <th style="text-align:right;padding-bottom:4px;">الصنف</th>
                <th style="text-align:center;padding-bottom:4px;">الكمية</th>
                <th style="text-align:left;padding-bottom:4px;">الإجمالي</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>

          <div style="font-size:11.5px;display:flex;flex-direction:column;gap:4px;border-top:1px dashed #000;padding-top:6px;">
            <div style="display:flex;justify-content:space-between;">
              <span>إجمالي الأصناف:</span>
              <strong>${order.subtotal} ج.م</strong>
            </div>
            <div style="display:flex;justify-content:space-between;">
              <span>رسوم التوصيل:</span>
              <strong>${order.delivery || 0} ج.م</strong>
            </div>
            ${
              order.cashWithdrawalFee > 0
                ? `<div style="display:flex;justify-content:space-between;">
                    <span>رسوم سحب فودافون كاش:</span>
                    <strong>${order.cashWithdrawalFee} ج.م</strong>
                  </div>`
                : ""
            }
            <div style="display:flex;justify-content:space-between;font-size:15px;font-weight:900;border-top:2px solid #000;padding-top:6px;margin-top:4px;">
              <span>الإجمالي المستحق:</span>
              <span>${order.grandTotal} ج.م</span>
            </div>
          </div>

          <div style="text-align:center;margin-top:12px;padding-top:8px;border-top:1px dotted #999;font-size:10.5px;font-weight:700;">
            شكراً لتسوقكم من فروزون مارت
          </div>
        </div>
      `;
      printArea.classList.remove("hidden");
      window.print();
      printArea.classList.add("hidden");
    });
  });
}

document.getElementById("closeLightboxBtn").addEventListener("click", () => {
  document.getElementById("screenshotModal").classList.add("hidden");
});

/* Payment Accounts Management */
onSnapshot(doc(db, "settings", "payment"), (docSnap) => {
  if (docSnap.exists()) {
    const d = docSnap.data();
    document.getElementById("cfgInstapay").value = d.instapay || "01126537375";
    document.getElementById("cfgVodafone").value = d.vodafoneCash || "01126537375";
  } else {
    document.getElementById("cfgInstapay").value = "01126537375";
    document.getElementById("cfgVodafone").value = "01126537375";
  }
});

document.getElementById("paymentAccountsForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const instapay = document.getElementById("cfgInstapay").value.trim();
  const vodafoneCash = document.getElementById("cfgVodafone").value.trim();
  await setDoc(doc(db, "settings", "payment"), { instapay, vodafoneCash }, { merge: true });
  alert("تم حفظ أرقام التحويل بنجاح");
});

/* Delivery Zones Management */
const DEFAULT_ZONES = [
  { id: "shorouk_1", name: "توصيل الشروق 1", fee: 45, isDelivery: true },
  { id: "shorouk_2", name: "توصيل الشروق 2", fee: 50, isDelivery: true },
  { id: "pickup", name: "استلام من الفرع (مول بانوراما)", fee: 0, isDelivery: false }
];

let deliveryZones = [...DEFAULT_ZONES];
onSnapshot(doc(db, "settings", "delivery"), (docSnap) => {
  if (docSnap.exists() && Array.isArray(docSnap.data().zones) && docSnap.data().zones.length > 0) {
    deliveryZones = docSnap.data().zones;
  }
  renderZonesManager();
  populateManualZones();
});

async function saveZonesToDb() {
  await setDoc(doc(db, "settings", "delivery"), { zones: deliveryZones }, { merge: true });
}

function renderZonesManager() {
  const list = document.getElementById("zonesManageList");
  list.innerHTML = deliveryZones.map((z, idx) => `
    <div class="zone-row">
      <div>
        <strong>${z.name}</strong>
        <p style="font-size:11.5px;color:var(--text-muted);">${z.isDelivery ? "توصيل دليفري" : "استلام من الفرع"}</p>
      </div>
      <div class="manage-controls">
        <input type="number" min="0" data-zone-fee="${idx}" value="${z.fee}" class="admin-input price-edit" ${!z.isDelivery ? "disabled" : ""} />
        <button type="button" data-save-zone="${idx}" class="btn-primary btn-sm">حفظ السعر</button>
        ${z.id !== "pickup" && z.id !== "shorouk_1" && z.id !== "shorouk_2" ? `<button type="button" data-del-zone="${idx}" class="btn-danger btn-sm">حذف</button>` : ""}
      </div>
    </div>
  `).join("");

  list.querySelectorAll("[data-save-zone]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const idx = Number(btn.dataset.saveZone);
      const val = Number(list.querySelector(`[data-zone-fee="${idx}"]`).value) || 0;
      deliveryZones[idx].fee = val;
      await saveZonesToDb();
      btn.textContent = "تم الحفظ";
      setTimeout(() => (btn.textContent = "حفظ السعر"), 1200);
    });
  });

  list.querySelectorAll("[data-del-zone]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const idx = Number(btn.dataset.delZone);
      deliveryZones.splice(idx, 1);
      await saveZonesToDb();
    });
  });
}

document.getElementById("addZoneForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = document.getElementById("newZoneName").value.trim();
  const fee = Number(document.getElementById("newZoneFee").value) || 0;
  deliveryZones.splice(deliveryZones.length - 1, 0, {
    id: "zone_" + Date.now(),
    name,
    fee,
    isDelivery: true
  });
  await saveZonesToDb();
  e.target.reset();
});

/* Products & Manual Order */
const newProdCat = document.getElementById("newProdCat");
newProdCat.innerHTML = CATEGORIES.filter((c) => c.id !== "all").map((c) => `<option value="${c.id}">${c.name}</option>`).join("");

let mergedProducts = [...INITIAL_PRODUCTS];
onSnapshot(collection(db, "products"), (snap) => {
  const map = new Map();
  snap.forEach((d) => map.set(d.id, { id: d.id, ...d.data() }));
  mergedProducts = INITIAL_PRODUCTS.map((p) => map.has(p.id) ? { ...p, ...map.get(p.id) } : p);
  map.forEach((val, key) => {
    if (!INITIAL_PRODUCTS.some((p) => p.id === key)) mergedProducts.unshift(val);
  });
  renderAdminProducts();
  populateManualProducts();
});

document.getElementById("addProductForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = document.getElementById("newProdName").value.trim();
  const category = document.getElementById("newProdCat").value;
  const price = Number(document.getElementById("newProdPrice").value) || 0;
  const id = "custom_" + Date.now();
  await setDoc(doc(db, "products", id), { id, name, category, price, available: true, isOffer: category === "offers" });
  e.target.reset();
});

function renderAdminProducts() {
  const q = document.getElementById("adminSearchProd").value.trim().toLowerCase();
  const filtered = mergedProducts.filter((p) => !q || p.name.toLowerCase().includes(q));
  const container = document.getElementById("adminProductsList");

  container.innerHTML = filtered.slice(0, 60).map((p) => `
    <div class="manage-row">
      <div class="manage-info">
        <p class="manage-name">${p.name}</p>
        <p class="manage-cat">${CATEGORIES.find((c) => c.id === p.category)?.name || ""}</p>
      </div>
      <div class="manage-controls">
        <input type="number" data-price-input="${p.id}" value="${p.price}" class="admin-input price-edit" />
        <button type="button" data-save-prod="${p.id}" class="btn-primary btn-sm">حفظ</button>
        <button type="button" data-toggle-offer="${p.id}" class="${p.isOffer ? "btn-offer" : "btn-outline"} btn-sm">عرض</button>
        <button type="button" data-toggle-avail="${p.id}" class="${p.available !== false ? "btn-success" : "btn-danger"} btn-sm">
          ${p.available !== false ? "متاح" : "نفذ"}
        </button>
      </div>
    </div>
  `).join("");

  container.querySelectorAll("[data-save-prod]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.saveProd;
      const prod = mergedProducts.find((x) => x.id === id);
      const newPrice = Number(container.querySelector(`[data-price-input="${id}"]`).value) || 0;
      await setDoc(doc(db, "products", id), { ...prod, price: newPrice }, { merge: true });
      btn.textContent = "تم";
      setTimeout(() => (btn.textContent = "حفظ"), 1200);
    });
  });

  container.querySelectorAll("[data-toggle-offer]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.toggleOffer;
      const prod = mergedProducts.find((x) => x.id === id);
      await setDoc(doc(db, "products", id), { ...prod, isOffer: !prod.isOffer }, { merge: true });
    });
  });

  container.querySelectorAll("[data-toggle-avail]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.toggleAvail;
      const prod = mergedProducts.find((x) => x.id === id);
      await setDoc(doc(db, "products", id), { ...prod, available: prod.available === false ? true : false }, { merge: true });
    });
  });
}

document.getElementById("adminSearchProd").addEventListener("input", renderAdminProducts);

/* Manual Phone Order Logic */
let manualCart = [];
const mZoneSelect = document.getElementById("mZoneSelect");
const mPaymentSelect = document.getElementById("mPayment");
const mProductPicker = document.getElementById("mProductPicker");

function populateManualZones() {
  mZoneSelect.innerHTML = deliveryZones.map((z) => `<option value="${z.id}">${z.name} (${z.fee} ج.م)</option>`).join("");
  updateManualTotals();
}

function populateManualProducts() {
  mProductPicker.innerHTML = mergedProducts.map((p) => `<option value="${p.id}">${p.name} — ${p.price} ج.م</option>`).join("");
}

function updateManualTotals() {
  const sub = manualCart.reduce((s, i) => s + i.price * i.qty, 0);
  const z = deliveryZones.find((x) => x.id === mZoneSelect.value) || deliveryZones[0];
  const fee = z && z.isDelivery && sub > 0 ? Number(z.fee) || 0 : 0;
  const base = sub + fee;
  const cashFee = mPaymentSelect.value === "فودافون كاش" && base > 0 ? Math.ceil(base / 1000) * 5 : 0;
  document.getElementById("mSubtotal").textContent = `${sub} ج.م`;
  document.getElementById("mDelivery").textContent = `${fee} ج.م`;
  document.getElementById("mCashFee").textContent = `${cashFee} ج.م`;
  document.getElementById("mGrandTotal").textContent = `${base + cashFee} ج.م`;
}

function renderManualCart() {
  const box = document.getElementById("mCartList");
  if (manualCart.length === 0) {
    box.innerHTML = `<p class="empty-muted">لم يتم إضافة أصناف بعد</p>`;
  } else {
    box.innerHTML = manualCart.map((item, idx) => `
      <div class="m-cart-row">
        <span>${item.name} × ${item.qty}</span>
        <div style="display:flex;align-items:center;gap:8px;">
          <strong>${item.price * item.qty} ج.م</strong>
          <button type="button" data-m-remove="${idx}" class="btn-danger" style="height:24px;padding:0 8px;">×</button>
        </div>
      </div>
    `).join("");

    box.querySelectorAll("[data-m-remove]").forEach((b) => {
      b.addEventListener("click", () => {
        manualCart.splice(Number(b.dataset.mRemove), 1);
        renderManualCart();
      });
    });
  }
  updateManualTotals();
}

mZoneSelect.addEventListener("change", updateManualTotals);
mPaymentSelect.addEventListener("change", updateManualTotals);

document.getElementById("mAddProdBtn").addEventListener("click", () => {
  const prod = mergedProducts.find((p) => p.id === mProductPicker.value);
  const qty = Math.max(1, Number(document.getElementById("mProductQty").value) || 1);
  if (!prod) return;
  const ex = manualCart.find((x) => x.id === prod.id);
  if (ex) ex.qty += qty;
  else manualCart.push({ id: prod.id, name: prod.name, price: Number(prod.price) || 0, qty });
  document.getElementById("mProductQty").value = 1;
  renderManualCart();
});

document.getElementById("manualOrderForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (manualCart.length === 0) return alert("أضف صنفاً واحداً على الأقل");

  const z = deliveryZones.find((x) => x.id === mZoneSelect.value) || deliveryZones[0];
  const sub = manualCart.reduce((s, i) => s + i.price * i.qty, 0);
  const fee = z && z.isDelivery ? Number(z.fee) || 0 : 0;
  const base = sub + fee;
  const cashFee = mPaymentSelect.value === "فودافون كاش" && base > 0 ? Math.ceil(base / 1000) * 5 : 0;

  await addDoc(collection(db, "orders"), {
    orderCode: `FZ-${Math.floor(1000 + Math.random() * 9000)}`,
    customerName: document.getElementById("mCustName").value.trim(),
    customerPhone: document.getElementById("mCustPhone").value.trim(),
    orderType: z && z.isDelivery ? "delivery" : "pickup",
    deliveryZone: z ? z.name : "",
    address: document.getElementById("mAddress").value.trim() || "استلام من الفرع",
    locationUrl: document.getElementById("mLocationUrl").value.trim(),
    paymentMethod: mPaymentSelect.value,
    paymentScreenshot: "",
    notes: document.getElementById("mNotes").value.trim(),
    items: manualCart,
    subtotal: sub,
    delivery: fee,
    cashWithdrawalFee: cashFee,
    grandTotal: base + cashFee,
    source: "manual_admin",
    status: "new",
    createdAt: serverTimestamp()
  });

  manualCart = [];
  renderManualCart();
  e.target.reset();
  switchView("navOrders");
});

renderZonesManager();
populateManualZones();
populateManualProducts();