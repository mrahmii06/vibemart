let allProducts = [];
let activeCategory = "All";
let inStockOnly = false;
let under2kOnly = false;
let flashDealsActive = false;
let currentSeller = "All";
let activeQuickViewId = null;
let lastReceiptPlainText = "";

const CART_KEY = "vibemart_cart_v1";
const WISHLIST_KEY = "vibemart_wishlist_v1";
const RECENT_KEY = "vibemart_recent_v1";
const PROMO_KEY = "vibemart_promo_v1";

function getCart() {
  try { return JSON.parse(localStorage.getItem(CART_KEY) || "[]"); }
  catch { return []; }
}

function saveCart(cart) {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  updateCartBadge();
  renderCartDrawer();
}

function getWishlist() {
  try { return JSON.parse(localStorage.getItem(WISHLIST_KEY) || "[]"); }
  catch { return []; }
}

function saveWishlist(list) {
  localStorage.setItem(WISHLIST_KEY, JSON.stringify(list));
  updateWishlistBadge();
  renderWishlistModal();
}

function getRecentIds() {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); }
  catch { return []; }
}

function addRecentId(id) {
  const numId = Number(id);
  const current = getRecentIds().filter(x => Number(x) !== numId);
  current.unshift(numId);
  localStorage.setItem(RECENT_KEY, JSON.stringify(current.slice(0, 6)));
  renderRecentlyViewed();
}

function getAppliedPromo() {
  return localStorage.getItem(PROMO_KEY) || "";
}

function setAppliedPromo(code) {
  if (code) localStorage.setItem(PROMO_KEY, code);
  else localStorage.removeItem(PROMO_KEY);
}

function showToast(msg) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add("show");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function formatPrice(n) {
  return "Rs. " + Number(n || 0).toLocaleString("en-US");
}

function getSellerLabel(product) {
  return (product && product.sellerName && String(product.sellerName).trim()) || "VibeMart Official";
}

function getRatingInfo(product) {
  const seed = Number(product.id || 1);
  const rating = (4.3 + ((seed * 7) % 6) * 0.1).toFixed(1);
  const reviews = 18 + ((seed * 13) % 85);
  return { rating, reviews };
}

function isFlashProduct(product) {
  const price = Number(product.price || 0);
  const discountNum = parseInt(String(product.discount || "0").replace(/\D/g, ""), 10) || 0;
  return price <= 2000 || discountNum >= 20;
}

function updateCartBadge() {
  const totalQty = getCart().reduce((sum, item) => sum + Number(item.qty || 1), 0);
  const badge = document.getElementById("cartBadge");
  if (badge) badge.textContent = `Cart (${totalQty})`;
}

function updateWishlistBadge() {
  const count = getWishlist().length;
  const badge = document.getElementById("wishlistBadge");
  if (badge) badge.textContent = `Saved (${count})`;
}

function toggleWishlist(productId, event) {
  if (event) event.stopPropagation();
  const id = Number(productId);
  const list = getWishlist();
  const idx = list.indexOf(id);
  if (idx >= 0) {
    list.splice(idx, 1);
    showToast("Removed from Saved items");
  } else {
    list.push(id);
    showToast("Saved to Wishlist");
  }
  saveWishlist(list);
  renderProducts();
}

function renderWishlistModal() {
  const container = document.getElementById("wishlistItemsContainer");
  if (!container) return;

  const ids = getWishlist();
  const items = ids
    .map(id => allProducts.find(p => Number(p.id) === Number(id)))
    .filter(Boolean);

  if (!items.length) {
    container.innerHTML = `<div class="empty-state" style="padding:24px 10px;">No saved items yet. Click the heart icon on any product card.</div>`;
    return;
  }

  container.innerHTML = items.map(p => {
    const stockNum = Number(p.stock || 0);
    return `
      <div class="wish-item-row">
        <div class="wish-item-left" onclick="closeWishlistModal(); openQuickView(${p.id});" style="cursor:pointer;">
          <img src="${p.img}" alt="${p.name}" />
          <div>
            <strong style="font-size:14px;">${p.name}</strong><br />
            <small style="color:#4f46e5;font-weight:700;">${formatPrice(p.price)}</small>
            <small style="color:#64748b;"> • ${stockNum > 0 ? `${stockNum} in stock` : "Out of stock"}</small>
          </div>
        </div>
        <div style="display:flex;gap:6px;">
          <button type="button" class="promo-btn" onclick="addToCart(${p.id}, event); closeWishlistModal(); openCart();" ${stockNum <= 0 ? "disabled" : ""}>Move to Cart</button>
          <button type="button" class="nav-btn" onclick="toggleWishlist(${p.id}, event)">Remove</button>
        </div>
      </div>
    `;
  }).join("");
}

function openWishlistModal() {
  renderWishlistModal();
  const m = document.getElementById("wishlistModal");
  if (m) m.classList.add("open");
}

function closeWishlistModal() {
  const m = document.getElementById("wishlistModal");
  if (m) m.classList.remove("open");
}

function openReceiptModal(orderData, fallbackSummary) {
  const modal = document.getElementById("receiptModal");
  const content = document.getElementById("receiptContent");
  const trackBtn = document.getElementById("receiptTrackBtn");
  if (!modal || !content) return;

  const code = (orderData && orderData.order_code) || (fallbackSummary && fallbackSummary.order_code) || "VM-NEW";
  const name = (orderData && orderData.customer_name) || (fallbackSummary && fallbackSummary.customer_name) || "Customer";
  const phone = (orderData && orderData.phone) || (fallbackSummary && fallbackSummary.phone) || "-";
  const address = (orderData && orderData.address) || (fallbackSummary && fallbackSummary.address) || "-";
  const payment = (orderData && orderData.payment_method) || (fallbackSummary && fallbackSummary.payment_method) || "COD";
  const total = Number((orderData && orderData.total) || (fallbackSummary && fallbackSummary.total) || 0);
  const items = (orderData && Array.isArray(orderData.items) && orderData.items.length)
    ? orderData.items
    : ((fallbackSummary && fallbackSummary.items) || []);

  const linesHtml = items.map(it =>
    `<div style="display:flex;justify-content:space-between;font-size:13px;padding:4px 0;border-bottom:1px solid #e2e8f0;">
      <span>${it.name} &times; ${it.qty}</span>
      <strong>${formatPrice(Number(it.price || 0) * Number(it.qty || 1))}</strong>
    </div>`
  ).join("");

  content.innerHTML = `
    <div class="receipt-box">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <strong style="font-size:15px;color:#0f172a;">VibeMart Invoice #${code}</strong>
        <span style="background:#dcfce7;color:#166534;padding:3px 9px;border-radius:99px;font-size:11px;font-weight:700;">CONFIRMED</span>
      </div>
      <p style="margin:3px 0;font-size:13px;"><strong>Customer:</strong> ${name} (${phone})</p>
      <p style="margin:3px 0;font-size:13px;"><strong>Address:</strong> ${address}</p>
      <p style="margin:3px 0 8px;font-size:13px;"><strong>Payment:</strong> ${payment}</p>
      <div>${linesHtml}</div>
      <div style="display:flex;justify-content:space-between;font-size:15px;font-weight:800;margin-top:10px;color:#4f46e5;">
        <span>Total Payable</span>
        <span>${formatPrice(total)}</span>
      </div>
    </div>
  `;

  lastReceiptPlainText = [
    `VibeMart Order Receipt: ${code}`,
    `Customer: ${name} (${phone})`,
    `Address: ${address}`,
    `Payment: ${payment}`,
    ...items.map(it => `- ${it.name} x ${it.qty}: ${formatPrice(Number(it.price || 0) * Number(it.qty || 1))}`),
    `Total: ${formatPrice(total)}`
  ].join("\n");

  if (trackBtn) {
    trackBtn.onclick = () => {
      closeReceiptModal();
      openTrackModal(code);
    };
  }

  modal.classList.add("open");
}

function closeReceiptModal() {
  const m = document.getElementById("receiptModal");
  if (m) m.classList.remove("open");
}

function copyReceiptText() {
  if (!lastReceiptPlainText) return;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(lastReceiptPlainText).then(() => showToast("Receipt summary copied!"));
  } else {
    showToast("Copy ready");
  }
}

function renderSearchSuggestions() {
  const dropdown = document.getElementById("searchDropdown");
  const input = document.getElementById("searchInput");
  if (!dropdown || !input) return;

  const q = input.value.trim().toLowerCase();
  if (!q) {
    dropdown.classList.remove("open");
    dropdown.innerHTML = "";
    return;
  }

  const matches = allProducts
    .filter(p =>
      String(p.name || "").toLowerCase().includes(q) ||
      String(p.category || "").toLowerCase().includes(q) ||
      getSellerLabel(p).toLowerCase().includes(q)
    )
    .slice(0, 6);

  if (!matches.length) {
    dropdown.innerHTML = `<div style="padding:10px 12px;font-size:12px;color:#64748b;">No quick matches for "${q}"</div>`;
    dropdown.classList.add("open");
    return;
  }

  dropdown.innerHTML = matches.map(p => `
    <div class="search-sug-item" onclick="selectSearchSuggestion(${p.id})">
      <div class="search-sug-left">
        <img src="${p.img}" alt="${p.name}" />
        <div>
          <div style="font-size:13px;font-weight:700;color:#0f172a;">${p.name}</div>
          <div style="font-size:11px;color:#64748b;">${p.category} • ${getSellerLabel(p)}</div>
        </div>
      </div>
      <strong style="font-size:12px;color:#4f46e5;">${formatPrice(p.price)}</strong>
    </div>
  `).join("");
  dropdown.classList.add("open");
}

function selectSearchSuggestion(productId) {
  const dropdown = document.getElementById("searchDropdown");
  if (dropdown) dropdown.classList.remove("open");
  openQuickView(productId);
}

function handleSearchInput() {
  const input = document.getElementById("searchInput");
  const clearBtn = document.getElementById("clearSearchBtn");
  if (clearBtn) {
    clearBtn.classList.toggle("show", Boolean(input && input.value.trim().length > 0));
  }
  renderSearchSuggestions();
  renderProducts();
}

function clearSearchInput() {
  const input = document.getElementById("searchInput");
  if (input) input.value = "";
  const clearBtn = document.getElementById("clearSearchBtn");
  if (clearBtn) clearBtn.classList.remove("show");
  const dropdown = document.getElementById("searchDropdown");
  if (dropdown) {
    dropdown.classList.remove("open");
    dropdown.innerHTML = "";
  }
  renderProducts();
  if (input) input.focus();
}

function activateFlashDeals() {
  flashDealsActive = true;
  under2kOnly = true;
  const u2kBtn = document.getElementById("under2kBtn");
  if (u2kBtn) u2kBtn.classList.add("active");
  renderProducts();
  showToast("Flash Deals active: Under Rs. 2,000 & hot discounts");
  const toolbar = document.querySelector(".toolbar");
  if (toolbar) toolbar.scrollIntoView({ behavior: "smooth", block: "start" });
}

function toggleInStock() {
  inStockOnly = !inStockOnly;
  const btn = document.getElementById("inStockBtn");
  if (btn) btn.classList.toggle("active", inStockOnly);
  renderProducts();
}

function toggleUnder2k() {
  under2kOnly = !under2kOnly;
  if (!under2kOnly) flashDealsActive = false;
  const btn = document.getElementById("under2kBtn");
  if (btn) btn.classList.toggle("active", under2kOnly);
  renderProducts();
}

function populateSellerFilter() {
  const select = document.getElementById("sellerSelect");
  if (!select) return;
  const sellers = Array.from(new Set(allProducts.map(p => getSellerLabel(p)))).sort((a, b) => a.localeCompare(b));
  const previous = currentSeller;
  select.innerHTML = `<option value="All">Seller: All</option>` + sellers.map(s =>
    `<option value="${s.replace(/"/g, "&quot;")}">${s}</option>`
  ).join("");
  if (sellers.includes(previous)) {
    select.value = previous;
  } else {
    currentSeller = "All";
    select.value = "All";
  }
}

function filterBySellerName(sellerName, event) {
  if (event) event.stopPropagation();
  currentSeller = sellerName;
  const select = document.getElementById("sellerSelect");
  if (select) select.value = sellerName;
  renderProducts();
  showToast(`Showing products by ${sellerName}`);
}

function resetFilters() {
  activeCategory = "All";
  inStockOnly = false;
  under2kOnly = false;
  flashDealsActive = false;
  currentSeller = "All";

  const minEl = document.getElementById("minPriceInput");
  const maxEl = document.getElementById("maxPriceInput");
  if (minEl) minEl.value = "";
  if (maxEl) maxEl.value = "";

  const searchInput = document.getElementById("searchInput");
  if (searchInput) searchInput.value = "";
  const clearBtn = document.getElementById("clearSearchBtn");
  if (clearBtn) clearBtn.classList.remove("show");
  const dropdown = document.getElementById("searchDropdown");
  if (dropdown) {
    dropdown.classList.remove("open");
    dropdown.innerHTML = "";
  }

  const sortSelect = document.getElementById("sortSelect");
  if (sortSelect) sortSelect.value = "default";

  const sellerSelect = document.getElementById("sellerSelect");
  if (sellerSelect) sellerSelect.value = "All";

  const inStockBtn = document.getElementById("inStockBtn");
  if (inStockBtn) inStockBtn.classList.remove("active");

  const under2kBtn = document.getElementById("under2kBtn");
  if (under2kBtn) under2kBtn.classList.remove("active");

  document.querySelectorAll(".cat-btn").forEach((btn, idx) => {
    btn.classList.toggle("active", idx === 0);
  });

  renderProducts();
  showToast("All filters reset");
}

function renderRecentlyViewed() {
  const section = document.getElementById("recentSection");
  const grid = document.getElementById("recentGrid");
  if (!section || !grid) return;

  const ids = getRecentIds();
  const items = ids
    .map(id => allProducts.find(p => Number(p.id) === Number(id)))
    .filter(Boolean);

  if (!items.length) {
    section.style.display = "none";
    return;
  }

  section.style.display = "block";
  grid.innerHTML = items.map(p => `
    <div class="recent-card" onclick="openQuickView(${p.id})">
      <img src="${p.img}" alt="${p.name}" />
      <div>
        <div style="font-weight:700;font-size:13px;color:#111827;">${p.name}</div>
        <div style="font-size:12px;color:#4f46e5;font-weight:800;margin-top:2px;">${formatPrice(p.price)}</div>
      </div>
    </div>
  `).join("");
}

function addToCart(productId, event) {
  if (event) event.stopPropagation();
  const product = allProducts.find(p => Number(p.id) === Number(productId));
  if (!product) return;
  if (Number(product.stock || 0) <= 0) {
    showToast("This item is currently out of stock");
    return;
  }

  const cart = getCart();
  const existing = cart.find(item => Number(item.id) === Number(product.id));
  if (existing) {
    if (existing.qty >= Number(product.stock || 99)) {
      showToast("Maximum available stock reached in cart");
      return;
    }
    existing.qty += 1;
  } else {
    cart.push({
      id: product.id,
      name: product.name,
      price: Number(product.price),
      img: product.img,
      sellerName: getSellerLabel(product),
      qty: 1
    });
  }
  saveCart(cart);
  showToast(`${product.name} added to cart`);
}

function changeCartQty(productId, delta) {
  const cart = getCart();
  const idx = cart.findIndex(item => Number(item.id) === Number(productId));
  if (idx < 0) return;

  const product = allProducts.find(p => Number(p.id) === Number(productId));
  const maxStock = product ? Number(product.stock || 99) : 99;
  const nextQty = Number(cart[idx].qty || 1) + delta;

  if (nextQty <= 0) {
    cart.splice(idx, 1);
  } else if (nextQty > maxStock) {
    showToast("Cannot exceed available stock");
    return;
  } else {
    cart[idx].qty = nextQty;
  }
  saveCart(cart);
}

function removeFromCart(productId) {
  const next = getCart().filter(item => Number(item.id) !== Number(productId));
  saveCart(next);
}

function applyPromoCode() {
  const input = document.getElementById("promoInput");
  const msg = document.getElementById("promoMsg");
  const code = (input ? input.value : "").trim().toUpperCase();

  if (!code) {
    setAppliedPromo("");
    if (msg) {
      msg.style.color = "#64748b";
      msg.textContent = "Promo code cleared.";
    }
    renderCartDrawer();
    return;
  }

  if (code === "VIBE10") {
    setAppliedPromo("VIBE10");
    if (msg) {
      msg.style.color = "#059669";
      msg.textContent = "VIBE10 applied: 10% instant discount active!";
    }
    showToast("Promo VIBE10 applied (10% off)");
    renderCartDrawer();
  } else {
    if (msg) {
      msg.style.color = "#dc2626";
      msg.textContent = "Invalid code. Try VIBE10 for 10% off.";
    }
  }
}

function renderCartDrawer() {
  const container = document.getElementById("cartItemsContainer");
  const subtotalEl = document.getElementById("cartSubtotal");
  const discountRow = document.getElementById("cartDiscountRow");
  const discountEl = document.getElementById("cartDiscount");
  const deliveryEl = document.getElementById("cartDelivery");
  const totalEl = document.getElementById("cartTotal");
  const promoInput = document.getElementById("promoInput");
  const promoMsg = document.getElementById("promoMsg");

  if (!container) return;

  const cart = getCart();
  const promo = getAppliedPromo();
  if (promoInput && !promoInput.value && promo) {
    promoInput.value = promo;
  }

  if (!cart.length) {
    container.innerHTML = `<div class="empty-state" style="padding:28px 12px;">Your cart is empty. Add items to get started.</div>`;
    if (subtotalEl) subtotalEl.textContent = "Rs. 0";
    if (discountRow) discountRow.style.display = "none";
    if (deliveryEl) deliveryEl.textContent = "Rs. 0";
    if (totalEl) totalEl.textContent = "Rs. 0";
    return;
  }

  container.innerHTML = cart.map(item => `
    <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #e2e8f0;padding:10px 0;gap:10px;">
      <div style="display:flex;align-items:center;gap:10px;">
        <img src="${item.img}" alt="${item.name}" style="width:48px;height:48px;object-fit:cover;border-radius:8px;" />
        <div>
          <strong>${item.name}</strong><br />
          <small style="color:#64748b;">${formatPrice(item.price)} each • ${item.sellerName || "VibeMart Official"}</small>
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:6px;">
        <button type="button" onclick="changeCartQty(${item.id}, -1)" style="padding:2px 8px;border:1px solid #cbd5e1;background:#fff;border-radius:6px;cursor:pointer;">-</button>
        <span style="min-width:18px;text-align:center;font-weight:700;">${item.qty}</span>
        <button type="button" onclick="changeCartQty(${item.id}, 1)" style="padding:2px 8px;border:1px solid #cbd5e1;background:#fff;border-radius:6px;cursor:pointer;">+</button>
        <button type="button" onclick="removeFromCart(${item.id})" style="padding:2px 7px;border:none;background:#fee2e2;color:#b91c1c;border-radius:6px;cursor:pointer;">x</button>
      </div>
    </div>
  `).join("");

  const subtotal = cart.reduce((sum, item) => sum + Number(item.price) * Number(item.qty || 1), 0);
  const discount = promo === "VIBE10" ? Math.round(subtotal * 0.10) : 0;
  const afterDiscount = Math.max(0, subtotal - discount);
  const delivery = afterDiscount >= 3000 ? 0 : 200;
  const grandTotal = afterDiscount + delivery;

  if (promoMsg && promo === "VIBE10") {
    promoMsg.style.color = "#059669";
    promoMsg.textContent = "VIBE10 applied: 10% instant discount active!";
  }

  if (subtotalEl) subtotalEl.textContent = formatPrice(subtotal);
  if (discountRow && discountEl) {
    if (discount > 0) {
      discountRow.style.display = "flex";
      discountEl.textContent = "- " + formatPrice(discount);
    } else {
      discountRow.style.display = "none";
    }
  }
  if (deliveryEl) deliveryEl.textContent = delivery === 0 ? "FREE" : formatPrice(delivery);
  if (totalEl) totalEl.textContent = formatPrice(grandTotal);
}

function openCart() {
  renderCartDrawer();
  const drawer = document.getElementById("cartDrawer");
  if (drawer) drawer.classList.add("open");
}

function closeCart() {
  const drawer = document.getElementById("cartDrawer");
  if (drawer) drawer.classList.remove("open");
}

function togglePaymentFields() {
  const methodEl = document.getElementById("custPayment");
  const jazzBox = document.getElementById("jazzcashBox");
  if (!methodEl || !jazzBox) return;
  jazzBox.style.display = methodEl.value === "JazzCash" ? "block" : "none";
}

async function checkoutOrder(event) {
  event.preventDefault();
  const cart = getCart();
  if (!cart.length) {
    showToast("Your cart is empty");
    return;
  }

  const customer_name = (document.getElementById("custName").value || "").trim();
  const phone = (document.getElementById("custPhone").value || "").trim();
  const address = (document.getElementById("custAddress").value || "").trim();
  const payment_method = (document.getElementById("custPayment").value || "COD").trim();
  const jazzcash_number = (document.getElementById("jazzcashNumber").value || "").trim();
  const promo_code = getAppliedPromo();

  const subtotal = cart.reduce((sum, item) => sum + Number(item.price) * Number(item.qty || 1), 0);
  const discount = promo_code === "VIBE10" ? Math.round(subtotal * 0.10) : 0;
  const afterDiscount = Math.max(0, subtotal - discount);
  const delivery = afterDiscount >= 3000 ? 0 : 200;
  const estimatedTotal = afterDiscount + delivery;

  if (payment_method === "JazzCash" && !/^03\d{9}$/.test(jazzcash_number)) {
    showToast("Enter a valid 11-digit JazzCash number (03XXXXXXXXX)");
    return;
  }

  try {
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customer_name,
        phone,
        address,
        payment_method,
        jazzcash_number,
        promo_code,
        items: cart.map(i => ({ id: i.id, qty: i.qty }))
      })
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Could not place order");
      return;
    }

    const fallbackSummary = {
      order_code: data.order_code,
      customer_name,
      phone,
      address,
      payment_method,
      total: data.total || estimatedTotal,
      items: cart.map(i => ({ name: i.name, qty: i.qty, price: i.price }))
    };

    saveCart([]);
    setAppliedPromo("");
    const promoInput = document.getElementById("promoInput");
    if (promoInput) promoInput.value = "";
    const promoMsg = document.getElementById("promoMsg");
    if (promoMsg) promoMsg.textContent = "";
    event.target.reset();
    togglePaymentFields();
    closeCart();

    await loadProducts();
    openReceiptModal(data, fallbackSummary);
    showToast(`Order ${data.order_code} placed successfully!`);
  } catch (err) {
    showToast("Network error while placing order");
  }
}

function openTrackModal(prefillCode = "") {
  const modal = document.getElementById("trackModal");
  const input = document.getElementById("trackCodeInput");
  if (input && prefillCode) input.value = prefillCode;
  if (modal) modal.classList.add("open");
  if (prefillCode) searchOrder();
}

function closeTrackModal() {
  const modal = document.getElementById("trackModal");
  if (modal) modal.classList.remove("open");
}

async function searchOrder() {
  const input = document.getElementById("trackCodeInput");
  const resultBox = document.getElementById("trackResult");
  const code = (input ? input.value : "").trim().toUpperCase();
  if (!code) {
    if (resultBox) resultBox.innerHTML = `<p style="color:#dc2626;">Please enter an Order ID.</p>`;
    return;
  }

  if (resultBox) resultBox.innerHTML = `<p style="color:#64748b;">Searching order...</p>`;
  try {
    const res = await fetch(`/api/orders/${encodeURIComponent(code)}`);
    const data = await res.json();
    if (!res.ok) {
      resultBox.innerHTML = `<p style="color:#dc2626;">${data.error || "Order not found."}</p>`;
      return;
    }

    const itemsHtml = (data.items || []).map(it =>
      `<li>${it.name} × ${it.qty} — ${formatPrice(Number(it.price) * Number(it.qty))}</li>`
    ).join("");

    resultBox.innerHTML = `
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong>Order #${data.order_code}</strong>
          <span style="background:#eef2ff;color:#4338ca;padding:4px 10px;border-radius:99px;font-size:12px;font-weight:700;">${data.status}</span>
        </div>
        <p style="margin:4px 0;font-size:13px;"><strong>Customer:</strong> ${data.customer_name} (${data.phone})</p>
        <p style="margin:4px 0;font-size:13px;"><strong>Address:</strong> ${data.address}</p>
        <p style="margin:4px 0;font-size:13px;"><strong>Payment:</strong> ${data.payment_method}${data.promo_code ? ` • Promo: ${data.promo_code}` : ""}</p>
        <ul style="margin:8px 0;padding-left:18px;font-size:13px;">${itemsHtml}</ul>
        <p style="margin:6px 0 0;font-size:14px;"><strong>Total Paid:</strong> ${formatPrice(data.total)}</p>
      </div>
    `;
  } catch {
    resultBox.innerHTML = `<p style="color:#dc2626;">Unable to fetch order right now.</p>`;
  }
}

async function openQuickView(productId) {
  const product = allProducts.find(p => Number(p.id) === Number(productId));
  if (!product) return;

  activeQuickViewId = Number(product.id);
  addRecentId(product.id);

  const modal = document.getElementById("quickViewModal");
  const content = document.getElementById("qvContent");
  if (modal) modal.classList.add("open");

  const sellerLabel = getSellerLabel(product);
  const { rating, reviews } = getRatingInfo(product);
  const stockNum = Number(product.stock || 0);

  if (content) {
    content.innerHTML = `
      <div class="qv-body">
        <img src="${product.img}" alt="${product.name}" />
        <div>
          <span style="font-size:11px;font-weight:700;color:#4f46e5;text-transform:uppercase;">${product.category} • Seller: ${sellerLabel}</span>
          <h2 style="margin:6px 0;font-size:22px;">${product.name}</h2>
          <div style="font-size:13px;color:#d97706;font-weight:700;margin-bottom:8px;">★ ${rating} (${reviews} verified reviews)</div>
          <div class="price-box" style="margin-bottom:10px;">
            <span class="current-price">${formatPrice(product.price)}</span>
            ${product.old_price ? `<span class="old-price">${formatPrice(product.old_price)}</span>` : ""}
          </div>
          <p class="stock-pill ${stockNum <= 5 ? "low" : ""}">${stockNum > 0 ? `${stockNum} units in stock` : "Out of stock"}</p>
          <p style="font-size:14px;color:#475569;line-height:1.5;">${product.description || "Premium quality product with fast nationwide delivery."}</p>
          <div style="display:flex;gap:10px;margin-top:14px;flex-wrap:wrap;">
            <button class="add-btn" style="flex:1;" onclick="addToCart(${product.id}, event); closeQuickView();" ${stockNum <= 0 ? "disabled" : ""}>Add to Cart</button>
            <button class="budget-btn" onclick="filterBySellerName('${sellerLabel.replace(/'/g, "\\'")}', event); closeQuickView();">More from Seller</button>
          </div>
        </div>
      </div>
      <div class="qv-reviews">
        <h3 style="margin:0 0 10px;font-size:16px;">Customer Reviews</h3>
        <div id="qvReviewsList"><p style="color:#64748b;font-size:13px;">Loading reviews...</p></div>
        <form class="review-form" onsubmit="submitReview(event, ${product.id})">
          <div class="review-row">
            <input type="text" id="revName" placeholder="Your name" required />
            <select id="revRating">
              <option value="5">5 Stars - Excellent</option>
              <option value="4">4 Stars - Good</option>
              <option value="3">3 Stars - Average</option>
              <option value="2">2 Stars - Poor</option>
              <option value="1">1 Star - Bad</option>
            </select>
          </div>
          <textarea id="revComment" rows="2" placeholder="Share your experience with this product..." required></textarea>
          <button type="submit" class="checkout-btn" style="margin-top:0;padding:10px;">Submit Review</button>
        </form>
      </div>
    `;
  }

  await loadProductReviews(product.id);
}

function closeQuickView() {
  const modal = document.getElementById("quickViewModal");
  if (modal) modal.classList.remove("open");
  activeQuickViewId = null;
}

async function loadProductReviews(productId) {
  const listEl = document.getElementById("qvReviewsList");
  if (!listEl) return;
  try {
    const res = await fetch(`/api/products/${productId}/reviews`);
    const reviews = await res.json();
    if (!Array.isArray(reviews) || !reviews.length) {
      listEl.innerHTML = `<p style="color:#64748b;font-size:13px;">No reviews yet. Be the first to review!</p>`;
      return;
    }
    listEl.innerHTML = reviews.map(r => `
      <div class="review-item">
        <div style="display:flex;justify-content:space-between;font-size:13px;">
          <strong>${r.reviewer_name}</strong>
          <span style="color:#d97706;font-weight:700;">${"★".repeat(Number(r.rating || 5))}</span>
        </div>
        <p style="margin:4px 0 0;font-size:13px;color:#334155;">${r.comment}</p>
      </div>
    `).join("");
  } catch {
    listEl.innerHTML = `<p style="color:#dc2626;font-size:13px;">Could not load reviews.</p>`;
  }
}

async function submitReview(event, productId) {
  event.preventDefault();
  const reviewer_name = (document.getElementById("revName").value || "").trim();
  const rating = Number(document.getElementById("revRating").value || 5);
  const comment = (document.getElementById("revComment").value || "").trim();

  try {
    const res = await fetch(`/api/products/${productId}/reviews`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reviewer_name, rating, comment })
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Could not submit review");
      return;
    }
    event.target.reset();
    showToast("Review posted!");
    await loadProductReviews(productId);
  } catch {
    showToast("Network error submitting review");
  }
}

function openDealModal() {
  const m = document.getElementById("dealModal");
  if (m) m.classList.add("open");
}

function closeDealModal() {
  const m = document.getElementById("dealModal");
  if (m) m.classList.remove("open");
}

async function subscribeDealAlert(event) {
  event.preventDefault();
  const contact = (document.getElementById("dealContact").value || "").trim();
  const category = document.getElementById("dealCategory").value || "All";
  try {
    const res = await fetch("/api/deal-alerts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contact, category })
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Subscription failed");
      return;
    }
    showToast(data.message || "Subscribed to deal alerts!");
    event.target.reset();
    closeDealModal();
  } catch {
    showToast("Could not subscribe right now");
  }
}

function toggleSupportPopup() {
  const box = document.getElementById("supportPopup");
  if (!box) return;
  box.style.display = box.style.display === "block" ? "none" : "block";
}

async function sendSupportMessage(event) {
  event.preventDefault();
  const sender_name = (document.getElementById("supName").value || "").trim();
  const message = (document.getElementById("supMsg").value || "").trim();
  const statusEl = document.getElementById("supStatus");

  try {
    const res = await fetch("/api/support", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sender_name, message })
    });
    const data = await res.json();
    if (!res.ok) {
      if (statusEl) statusEl.textContent = data.error || "Failed to send.";
      return;
    }
    if (statusEl) statusEl.textContent = "Sent! Support will reply shortly.";
    event.target.reset();
    showToast("Message sent to VibeMart Support");
  } catch {
    if (statusEl) statusEl.textContent = "Network error.";
  }
}

function filterCategory(category, btnEl) {
  activeCategory = category;
  document.querySelectorAll(".cat-btn").forEach(b => b.classList.remove("active"));
  if (btnEl) btnEl.classList.add("active");
  renderProducts();
}

function renderProducts() {
  const grid = document.getElementById("productsGrid");
  const counter = document.getElementById("resultsCounter");
  if (!grid) return;

  const q = ((document.getElementById("searchInput") || {}).value || "").trim().toLowerCase();
  const sortVal = ((document.getElementById("sortSelect") || {}).value || "default");
  const sellerVal = ((document.getElementById("sellerSelect") || {}).value || currentSeller || "All");
  currentSeller = sellerVal;

  const rawMin = ((document.getElementById("minPriceInput") || {}).value || "").trim();
  const rawMax = ((document.getElementById("maxPriceInput") || {}).value || "").trim();
  const minPrice = rawMin !== "" ? Number(rawMin) : null;
  const maxPrice = rawMax !== "" ? Number(rawMax) : null;

  const wishlist = getWishlist();

  let list = allProducts.filter(p => {
    const priceNum = Number(p.price || 0);
    const catMatch = activeCategory === "All" || String(p.category || "").toLowerCase() === activeCategory.toLowerCase();
    const sellerMatch = sellerVal === "All" || getSellerLabel(p) === sellerVal;
    const stockMatch = !inStockOnly || Number(p.stock || 0) > 0;
    const priceMatch = !under2kOnly || priceNum <= 2000;
    const minMatch = minPrice === null || Number.isNaN(minPrice) || priceNum >= minPrice;
    const maxMatch = maxPrice === null || Number.isNaN(maxPrice) || priceNum <= maxPrice;
    const flashMatch = !flashDealsActive || isFlashProduct(p);
    const searchMatch = !q ||
      String(p.name || "").toLowerCase().includes(q) ||
      String(p.category || "").toLowerCase().includes(q) ||
      getSellerLabel(p).toLowerCase().includes(q) ||
      String(p.description || "").toLowerCase().includes(q);
    return catMatch && sellerMatch && stockMatch && priceMatch && minMatch && maxMatch && flashMatch && searchMatch;
  });

  if (sortVal === "low-high") {
    list = [...list].sort((a, b) => Number(a.price) - Number(b.price));
  } else if (sortVal === "high-low") {
    list = [...list].sort((a, b) => Number(b.price) - Number(a.price));
  }

  if (counter) {
    counter.textContent = `Showing ${list.length} of ${allProducts.length} products`;
  }

  if (!list.length) {
    grid.innerHTML = `<div class="empty-state">No matching products found. Try clearing search or resetting filters.</div>`;
    return;
  }

  grid.innerHTML = list.map(p => {
    const stockNum = Number(p.stock || 0);
    const isSaved = wishlist.includes(Number(p.id));
    const sellerLabel = getSellerLabel(p);
    const { rating, reviews } = getRatingInfo(p);
    const ratingText = `★ ${rating} (${reviews})`;

    return `
      <div class="product-card">
        <div class="img-wrap" onclick="openQuickView(${p.id})" style="cursor:pointer;">
          ${p.discount ? `<span class="discount-badge">${p.discount}</span>` : ""}
          <button type="button" class="wish-btn ${isSaved ? "saved" : ""}" onclick="toggleWishlist(${p.id}, event)" title="Save item">${isSaved ? "♥" : "♡"}</button>
          <img src="${p.img}" alt="${p.name}" />
        </div>
        <div onclick="openQuickView(${p.id})" style="cursor:pointer;">
          <div class="cat-label">
            ${p.category} • By <span class="seller-tag-link" onclick="filterBySellerName('${sellerLabel.replace(/'/g, "\\'")}', event)">${sellerLabel}</span> • ${ratingText}
          </div>
          <div class="prod-title">${p.name}</div>
          <div class="stock-pill ${stockNum <= 5 ? "low" : ""}">${stockNum > 0 ? `${stockNum} in stock` : "Out of stock"}</div>
          <div class="price-box">
            <span class="current-price">${formatPrice(p.price)}</span>
            ${p.old_price ? `<span class="old-price">${formatPrice(p.old_price)}</span>` : ""}
          </div>
        </div>
        <button class="add-btn" onclick="addToCart(${p.id}, event)" ${stockNum <= 0 ? "disabled" : ""}>
          ${stockNum > 0 ? "+ Add to Cart" : "Out of Stock"}
        </button>
      </div>
    `;
  }).join("");
}

async function loadProducts() {
  const grid = document.getElementById("productsGrid");
  try {
    const res = await fetch("/api/products");
    const data = await res.json();
    allProducts = Array.isArray(data) ? data : [];
    populateSellerFilter();
    renderProducts();
    renderRecentlyViewed();
    renderWishlistModal();
  } catch (err) {
    if (grid) {
      grid.innerHTML = `<div class="empty-state">Failed to load products from server.</div>`;
    }
  }
}

document.addEventListener("click", (e) => {
  const container = document.getElementById("searchContainer");
  const dropdown = document.getElementById("searchDropdown");
  if (dropdown && container && !container.contains(e.target)) {
    dropdown.classList.remove("open");
  }
});

(function initFlashSaleCountdown() {
  const el = document.getElementById("flashCountdown");
  if (!el) return;

  const key = "vibemart_flash_end_ts";
  let endTime = Number(sessionStorage.getItem(key) || 0);
  if (!endTime || endTime <= Date.now()) {
    endTime = Date.now() + (2 * 60 * 60 + 45 * 60) * 1000;
    sessionStorage.setItem(key, String(endTime));
  }

  function tick() {
    let diff = Math.max(0, Math.floor((endTime - Date.now()) / 1000));
    if (diff === 0) {
      endTime = Date.now() + (2 * 60 * 60 + 45 * 60) * 1000;
      sessionStorage.setItem(key, String(endTime));
      diff = Math.floor((endTime - Date.now()) / 1000);
    }
    const hrs = String(Math.floor(diff / 3600)).padStart(2, "0");
    const mins = String(Math.floor((diff % 3600) / 60)).padStart(2, "0");
    const secs = String(diff % 60).padStart(2, "0");
    el.textContent = `Ends in ${hrs}:${mins}:${secs}`;
  }

  tick();
  setInterval(tick, 1000);
})();

document.addEventListener("DOMContentLoaded", () => {
  updateCartBadge();
  updateWishlistBadge();
  renderCartDrawer();
  loadProducts();
});