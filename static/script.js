let products = [];
let cart = [];
let wishlist = JSON.parse(localStorage.getItem("vibemart_wishlist") || "[]");
let recentIds = JSON.parse(localStorage.getItem("vibemart_recent") || "[]");
let activeCategory = "All";
let onlyUnder2k = false;
let onlyInStock = false;
let discountApplied = false;
let storeSettings = {
  jazzcash_number: "0300-0000000",
  jazzcash_title: "VibeMart Store",
  whatsapp_number: "923000000000"
};

function toggleChatWidget() {
  const box = document.getElementById("chatWidget");
  box.classList.toggle("open");
  if (box.classList.contains("open")) {
    loadSupportMessages();
  }
}

function fillQuickMsg(text) {
  document.getElementById("chatMsgInput").value = text;
  let reply = "Humari team jald jawab degi.";
  if (text.toLowerCase().includes("delivery")) {
    reply = "Delivery Rs. 150 hai, aur Rs. 3,000+ ke order par bilkul FREE delivery hai!";
  } else if (text.toLowerCase().includes("jazzcash")) {
    reply = `JazzCash Account: ${storeSettings.jazzcash_number} (${storeSettings.jazzcash_title}).`;
  } else if (text.toLowerCase().includes("track") || text.toLowerCase().includes("cancel")) {
    reply = "Top bar mein 'Track Order' par click kar ke Order ID ya phone se status check ya Pending order cancel kar sakte hain.";
  }
  document.getElementById("chatAutoReply").innerText = reply;
}

async function loadSupportMessages() {
  try {
    const res = await fetch("/api/messages");
    const list = await res.json();
    const target = document.getElementById("recentSupportMsgs");
    if (!list.length) {
      target.innerHTML = "";
      return;
    }
    target.innerHTML = list.slice(0, 4).map(m => `
      <div class="msg-item">
        <strong>${m.sender_name}:</strong> ${m.message}
        ${m.admin_reply ? `<div style="color:#0f766e;font-weight:600;margin-top:3px;">Reply: ${m.admin_reply}</div>` : ""}
      </div>
    `).join("");
  } catch (e) {}
}

async function sendSupportMessage() {
  const nameInput = document.getElementById("chatSenderName");
  const msgInput = document.getElementById("chatMsgInput");
  const name = (nameInput.value.trim() || "Customer");
  const message = msgInput.value.trim();
  if (!message) return;

  const res = await fetch("/api/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, message })
  });
  if (res.ok) {
    msgInput.value = "";
    document.getElementById("chatAutoReply").innerText = "Shukriya! Aapka message save ho gaya hai.";
    loadSupportMessages();
  }
}

function handleSearchInput() {
  const val = document.getElementById("searchInput").value;
  document.getElementById("clearSearchBtn").classList.toggle("show", val.trim().length > 0);
  renderProducts();
}

function clearSearchInput() {
  document.getElementById("searchInput").value = "";
  document.getElementById("clearSearchBtn").classList.remove("show");
  renderProducts();
}

function activateFlashDeals() {
  onlyUnder2k = true;
  onlyInStock = true;
  document.getElementById("under2kBtn").classList.add("active");
  document.getElementById("inStockBtn").classList.add("active");
  document.getElementById("sortSelect").value = "low-high";
  renderProducts();
  document.querySelector(".main-container").scrollIntoView({ behavior: "smooth" });
}

function clearCart() {
  cart = [];
  discountApplied = false;
  document.getElementById("promoInput").value = "";
  updateCart();
}

function toggleInStock() {
  onlyInStock = !onlyInStock;
  document.getElementById("inStockBtn").classList.toggle("active", onlyInStock);
  renderProducts();
}

function toggleUnder2k() {
  onlyUnder2k = !onlyUnder2k;
  document.getElementById("under2kBtn").classList.toggle("active", onlyUnder2k);
  renderProducts();
}

function filterBySellerName(sellerName, event) {
  if (event) event.stopPropagation();
  const sel = document.getElementById("sellerSelect");
  sel.value = sellerName;
  renderProducts();
}

function resetFilters() {
  activeCategory = "All";
  onlyUnder2k = false;
  onlyInStock = false;
  document.getElementById("under2kBtn").classList.remove("active");
  document.getElementById("inStockBtn").classList.remove("active");
  document.getElementById("searchInput").value = "";
  document.getElementById("clearSearchBtn").classList.remove("show");
  document.getElementById("sortSelect").value = "default";
  document.getElementById("sellerSelect").value = "All";
  document.querySelectorAll(".cat-btn").forEach((b, idx) => {
    b.classList.toggle("active", idx === 0);
  });
  renderProducts();
}

function recordRecentlyViewed(id) {
  recentIds = [id, ...recentIds.filter(x => x !== id)].slice(0, 4);
  localStorage.setItem("vibemart_recent", JSON.stringify(recentIds));
  renderRecentlyViewed();
}

function clearRecentlyViewed() {
  recentIds = [];
  localStorage.removeItem("vibemart_recent");
  renderRecentlyViewed();
}

function renderRecentlyViewed() {
  const sec = document.getElementById("recentSection");
  const grid = document.getElementById("recentGrid");
  const items = recentIds.map(id => products.find(p => p.id === id)).filter(Boolean);
  if (!items.length) {
    sec.classList.remove("show");
    return;
  }
  sec.classList.add("show");
  grid.innerHTML = items.map(p => `
    <div class="recent-card" onclick="openQuickView(${p.id})">
      <img src="${p.img}" alt="${p.name}" />
      <div>
        <div style="font-weight:700;font-size:13px;color:#111827;">${p.name}</div>
        <div style="font-size:12px;color:#4f46e5;font-weight:700;margin-top:2px;">Rs. ${p.price.toLocaleString()}</div>
      </div>
    </div>
  `).join("");
}

async function subscribeDealAlert() {
  const input = document.getElementById("dealContactInput");
  const contact = input.value.trim();
  if (!contact) return alert("Apna mobile number ya email likhein!");

  const res = await fetch("/api/deal-alert", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contact })
  });
  if (res.ok) {
    input.value = "";
    alert("⚡ Deal alert activate ho gaya! Naye offers aane par khabar mil jayegi.");
  } else {
    alert("Kuch masla aya, dobara try karein.");
  }
}

function updateWishBadge() {
  document.getElementById("wishCount").innerText = wishlist.length;
  localStorage.setItem("vibemart_wishlist", JSON.stringify(wishlist));
}

function toggleWishlist(id, event) {
  if (event) event.stopPropagation();
  const idx = wishlist.indexOf(id);
  if (idx > -1) {
    wishlist.splice(idx, 1);
  } else {
    wishlist.push(id);
  }
  updateWishBadge();
  renderProducts();
}

function openWishlistModal() {
  const box = document.getElementById("wishListContent");
  const savedItems = products.filter(p => wishlist.includes(p.id));
  if (!savedItems.length) {
    box.innerHTML = "<p style='color:#64748b;font-size:13px;'>Abhi koi product save nahi kiya. Card ke ❤️ button par click karein.</p>";
  } else {
    box.innerHTML = savedItems.map(p => `
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #e2e8f0;padding:10px 0;gap:10px;">
        <div style="display:flex;align-items:center;gap:10px;">
          <img src="${p.img}" alt="${p.name}" style="width:48px;height:48px;object-fit:cover;border-radius:8px;" />
          <div>
            <strong>${p.name}</strong><br />
            <small style="color:#475569;">Rs. ${p.price.toLocaleString()}</small>
          </div>
        </div>
        <div style="display:flex;gap:6px;">
          <button onclick="addToCart(${p.id}); closeWishModal(); toggleCart();" style="background:#4f46e5;color:white;border:none;padding:6px 10px;border-radius:6px;font-size:12px;font-weight:bold;cursor:pointer;">+ Cart</button>
          <button onclick="toggleWishlist(${p.id}); openWishlistModal();" style="background:#fee2e2;color:#dc2626;border:none;padding:6px 8px;border-radius:6px;font-size:12px;font-weight:bold;cursor:pointer;">✕</button>
        </div>
      </div>
    `).join("");
  }
  document.getElementById("wishModal").classList.add("show");
}

function closeWishModal() {
  document.getElementById("wishModal").classList.remove("show");
}

async function loadSettings() {
  try {
    const res = await fetch("/api/settings");
    storeSettings = await res.json();
    document.getElementById("jcNumText").innerText = storeSettings.jazzcash_number;
    document.getElementById("jcTitleText").innerText = storeSettings.jazzcash_title;
    document.getElementById("footerJc").innerText = storeSettings.jazzcash_number;
    document.getElementById("footerWa").innerText = storeSettings.whatsapp_number;
    const cleanWa = (storeSettings.whatsapp_number || "").replace(/\D/g, "");
    if (cleanWa) {
      document.getElementById("waFloatLink").href = `https://wa.me/${cleanWa}`;
    }
  } catch (e) {}
}

function toggleJazzCashInfo() {
  const method = document.getElementById("paymentMethod").value;
  document.getElementById("jazzcashInfoBox").style.display = method === "JazzCash" ? "block" : "none";
}

function populateSellerDropdown() {
  const sel = document.getElementById("sellerSelect");
  const currentVal = sel.value || "All";
  const sellers = [...new Set(products.map(p => p.sellerName || "VibeMart Official"))];
  sel.innerHTML = `<option value="All">Seller: All</option>` +
    sellers.map(s => `<option value="${s}">${s}</option>`).join("");
  if (sellers.includes(currentVal)) sel.value = currentVal;
}

async function loadProducts() {
  const res = await fetch("/api/products");
  products = await res.json();
  populateSellerDropdown();
  updateWishBadge();
  renderProducts();
  renderRecentlyViewed();
  updateCart();
}

function toggleCart() {
  document.getElementById("cartDrawer").classList.toggle("open");
}

function filterCategory(cat, btn) {
  activeCategory = cat;
  document.querySelectorAll(".cat-btn").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  renderProducts();
}

function renderProducts() {
  const query = document.getElementById("searchInput").value.toLowerCase();
  const sortType = document.getElementById("sortSelect").value;
  const chosenSeller = document.getElementById("sellerSelect").value;
  const grid = document.getElementById("productsGrid");

  let filtered = products.filter(p => {
    const pSeller = p.sellerName || "VibeMart Official";
    const matchCat = activeCategory === "All" || p.category === activeCategory;
    const matchSeller = chosenSeller === "All" || pSeller === chosenSeller;
    const matchSearch =
      p.name.toLowerCase().includes(query) ||
      p.category.toLowerCase().includes(query) ||
      pSeller.toLowerCase().includes(query);
    const matchPrice = !onlyUnder2k || p.price <= 2000;
    const matchStock = !onlyInStock || (p.stock ?? 10) > 0;
    return matchCat && matchSeller && matchSearch && matchPrice && matchStock;
  });

  if (sortType === "low-high") {
    filtered.sort((a, b) => a.price - b.price);
  } else if (sortType === "high-low") {
    filtered.sort((a, b) => b.price - a.price);
  }

  document.getElementById("resultsCounter").innerText =
    `Showing ${filtered.length} of ${products.length} products`;

  grid.innerHTML = filtered.map(p => {
    const stockCount = p.stock ?? 10;
    const outOfStock = stockCount <= 0;
    const isLow = stockCount > 0 && stockCount <= 5;
    const stockLabel = outOfStock ? "Out of Stock" : (isLow ? `Only ${stockCount} left!` : `${stockCount} in stock`);
    const ratingText = (p.reviewCount > 0) ? `⭐ ${p.avgRating} (${p.reviewCount})` : "⭐ New";
    const isSaved = wishlist.includes(p.id);
    const sellerLabel = p.sellerName || "VibeMart Official";
    return `
      <div class="product-card">
        <div class="card-top-row">
          <span class="discount-badge" style="position:static;">${p.discount}</span>
          <button class="heart-icon ${isSaved ? "active" : ""}" onclick="toggleWishlist(${p.id}, event)" title="Save to Wishlist">
            ${isSaved ? "♥" : "♡"}
          </button>
        </div>
        <div onclick="openQuickView(${p.id})" style="cursor:pointer;">
          <img src="${p.img}" alt="${p.name}" />
          <div class="cat-label">
            ${p.category} • By <span class="seller-tag-link" onclick="filterBySellerName('${sellerLabel.replace(/'/g, "\\'")}', event)">${sellerLabel}</span> • ${ratingText}
          </div>
          <h3>${p.name}</h3>
        </div>
        <div>
          <div class="stock-pill ${isLow || outOfStock ? "low" : ""}">${stockLabel}</div>
          <div class="price-box">
            <span class="current-price">Rs. ${p.price.toLocaleString()}</span>
            <span class="old-price">Rs. ${p.oldPrice.toLocaleString()}</span>
          </div>
          <button class="add-btn" onclick="addToCart(${p.id})" ${outOfStock ? "disabled style='opacity:0.5;cursor:not-allowed;'" : ""}>
            ${outOfStock ? "Out of Stock" : "+ Add to Cart"}
          </button>
        </div>
      </div>
    `;
  }).join("");
}

function toggleQvWishlist(id) {
  toggleWishlist(id);
  openQuickView(id);
}

async function openQuickView(id) {
  const p = products.find(item => item.id === id);
  if (!p) return;
  recordRecentlyViewed(id);
  const outOfStock = (p.stock ?? 10) <= 0;
  const isSaved = wishlist.includes(p.id);
  document.getElementById("qvContent").innerHTML = `
    <div class="qv-body">
      <img src="${p.img}" alt="${p.name}" />
      <div>
        <span style="font-size:11px;font-weight:700;color:#4f46e5;text-transform:uppercase;">${p.category} • Seller: ${p.sellerName || "VibeMart Official"}</span>
        <h2 style="margin:6px 0;">${p.name}</h2>
        <p style="font-size:13px;color:#475569;line-height:1.5;">${p.description}</p>
        <div style="margin:12px 0;">
          <strong style="font-size:20px;">Rs. ${p.price.toLocaleString()}</strong>
          <span style="text-decoration:line-through;color:#94a3b8;margin-left:6px;">Rs. ${p.oldPrice.toLocaleString()}</span>
        </div>
        <p style="font-size:12px;color:${outOfStock ? '#dc2626' : '#059669'};font-weight:600;">
          ${outOfStock ? "Currently Out of Stock" : `In Stock (${p.stock} available)`}
        </p>
        <div style="display:flex;gap:8px;align-items:center;">
          <button class="add-btn" style="flex:1;" onclick="addToCart(${p.id}); closeQvModal();" ${outOfStock ? "disabled style='opacity:0.5;flex:1;'" : ""}>
            ${outOfStock ? "Out of Stock" : "+ Add to Cart"}
          </button>
          <button class="qv-wish-btn ${isSaved ? "active" : ""}" onclick="toggleQvWishlist(${p.id})">
            ${isSaved ? "♥ Saved" : "♡ Save"}
          </button>
        </div>
      </div>
    </div>
    <hr style="margin:16px 0;border:none;border-top:1px solid #e2e8f0;" />
    <div>
      <h4 style="margin:0 0 8px;">Customer Reviews</h4>
      <div id="reviewsList" style="max-height:120px;overflow-y:auto;font-size:12px;">Loading reviews...</div>
      <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;">
        <input type="text" id="revName" placeholder="Aapka Naam" style="flex:1;min-width:110px;padding:7px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;" />
        <select id="revRating" style="padding:7px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;background:white;">
          <option value="5">⭐⭐⭐⭐⭐ (5)</option>
          <option value="4">⭐⭐⭐⭐ (4)</option>
          <option value="3">⭐⭐⭐ (3)</option>
          <option value="2">⭐⭐ (2)</option>
          <option value="1">⭐ (1)</option>
        </select>
        <input type="text" id="revComment" placeholder="Review likhein..." style="flex:2;min-width:140px;padding:7px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;" />
        <button onclick="submitReview(${p.id})" style="background:#111827;color:white;border:none;padding:7px 12px;border-radius:6px;font-size:12px;font-weight:bold;cursor:pointer;">Post</button>
      </div>
    </div>
  `;
  document.getElementById("qvModal").classList.add("show");
  loadReviews(p.id);
}

async function loadReviews(pid) {
  const box = document.getElementById("reviewsList");
  const res = await fetch(`/api/reviews/${pid}`);
  const list = await res.json();
  if (!list.length) {
    box.innerHTML = "<p style='color:#64748b;margin:4px 0;'>Abhi koi review nahi hai. Pehla review aap likhein!</p>";
    return;
  }
  box.innerHTML = list.map(r => `
    <div style="padding:6px 8px;border-bottom:1px solid #f1f5f9;">
      <strong>${r.reviewer_name}</strong> — <span style="color:#f59e0b;">${"★".repeat(r.rating)}</span>
      <div style="color:#334155;margin-top:2px;">${r.comment}</div>
    </div>
  `).join("");
}

async function submitReview(pid) {
  const name = document.getElementById("revName").value.trim();
  const rating = parseInt(document.getElementById("revRating").value, 10);
  const comment = document.getElementById("revComment").value.trim();
  if (!name || !comment) return alert("Naam aur review comment dono likhein!");

  await fetch(`/api/reviews/${pid}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, rating, comment })
  });
  document.getElementById("revName").value = "";
  document.getElementById("revComment").value = "";
  loadReviews(pid);
  loadProducts();
}

function closeQvModal() {
  document.getElementById("qvModal").classList.remove("show");
}

function openTrackModal() {
  document.getElementById("trackModal").classList.add("show");
}

function closeTrackModal() {
  document.getElementById("trackModal").classList.remove("show");
}

function openReceiptModal(html) {
  document.getElementById("receiptContent").innerHTML = html;
  document.getElementById("receiptModal").classList.add("show");
}

function closeReceiptModal() {
  document.getElementById("receiptModal").classList.remove("show");
}

function renderStatusSteps(status) {
  const s1 = true;
  const s2 = status === "Packed" || status === "Delivered";
  const s3 = status === "Delivered";
  return `
    <div class="step-bar">
      <div class="step-pill ${s1 ? "done" : ""}">1. Pending</div>
      <div class="step-pill ${s2 ? "done" : ""}">2. Packed</div>
      <div class="step-pill ${s3 ? "done" : ""}">3. Delivered</div>
    </div>
  `;
}

async function searchOrder() {
  const q = document.getElementById("trackInput").value.trim();
  const box = document.getElementById("trackResults");
  if (!q) return;
  box.innerHTML = "<p>Checking...</p>";
  const res = await fetch(`/api/track?q=${encodeURIComponent(q)}`);
  const orders = await res.json();
  if (orders.length === 0) {
    box.innerHTML = "<p style='color:#dc2626;font-size:13px;'>Is ID ya phone number par koi order nahi mila.</p>";
    return;
  }
  box.innerHTML = orders.map(o => `
    <div class="track-row">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
        <strong>Order #${o.id} — ${o.customer_name}</strong>
        <div>
          <span style="font-weight:bold;color:${o.status === 'Delivered' ? '#15803d' : '#b45309'};">${o.status}</span>
          ${o.status === 'Pending' ? `<button class="cancel-ord-btn" onclick="cancelCustomerOrder(${o.id})">Cancel</button>` : ""}
        </div>
      </div>
      ${renderStatusSteps(o.status)}
      <div style="margin-top:6px;color:#475569;">Items: ${o.items}</div>
      <div style="margin-top:2px;color:#64748b;">Total: Rs. ${o.total_amount} (${o.payment_method})</div>
    </div>
  `).join("");
}

async function cancelCustomerOrder(oid) {
  const res = await fetch(`/api/order/cancel/${oid}`, { method: "POST" });
  if (res.ok) {
    alert(`Order #${oid} cancel ho gaya aur stock wapas update ho gaya.`);
    searchOrder();
    loadProducts();
  } else {
    const err = await res.json();
    alert(err.error || "Order cancel nahi ho saka.");
  }
}

function addToCart(id) {
  const product = products.find(p => p.id === id);
  if (!product || (product.stock ?? 10) <= 0) return;

  const existing = cart.find(item => item.id === id);
  if (existing) {
    if (existing.qty >= product.stock) {
      return alert(`Sirf ${product.stock} pieces stock mein hain!`);
    }
    existing.qty += 1;
  } else {
    cart.push({ ...product, qty: 1 });
  }
  updateCart();
}

function changeQty(id, delta) {
  const item = cart.find(i => i.id === id);
  const product = products.find(p => p.id === id);
  if (!item) return;
  if (delta > 0 && product && item.qty >= product.stock) {
    return alert(`Sirf ${product.stock} pieces stock mein hain!`);
  }
  item.qty += delta;
  if (item.qty <= 0) {
    cart = cart.filter(i => i.id !== id);
  }
  updateCart();
}

function quickApplyPromo() {
  document.getElementById("promoInput").value = "VIBE10";
  applyPromo();
}

function applyPromo() {
  const code = document.getElementById("promoInput").value.trim().toUpperCase();
  if (code === "VIBE10") {
    discountApplied = true;
    alert("Promo code VIBE10 apply ho gaya! 10% extra discount mila.");
  } else {
    discountApplied = false;
    alert("Invalid promo code. Try VIBE10");
  }
  updateCart();
}

function updateCart() {
  const cartItemsDiv = document.getElementById("cartItems");
  const shipMeter = document.getElementById("shipMeter");
  const totalItems = cart.reduce((sum, item) => sum + item.qty, 0);
  document.getElementById("cartCount").innerText = totalItems;

  if (cart.length === 0) {
    cartItemsDiv.innerHTML = '<p class="empty-msg">Abhi aapka cart khali hai.</p>';
    document.getElementById("subTotal").innerText = "0";
    document.getElementById("deliveryFeeText").innerText = "Rs. 150";
    document.getElementById("finalTotal").innerText = "0";
    document.getElementById("discountRow").style.display = "none";
    shipMeter.innerText = "Add items worth Rs. 3,000+ for FREE delivery.";
    return;
  }

  let subTotal = 0;
  cartItemsDiv.innerHTML = cart.map(item => {
    subTotal += item.price * item.qty;
    return `
      <div class="cart-item">
        <div>
          <strong>${item.name}</strong><br />
          <small>Rs. ${item.price.toLocaleString()} x ${item.qty}</small>
        </div>
        <div class="qty-controls">
          <button onclick="changeQty(${item.id}, -1)">-</button>
          <span>${item.qty}</span>
          <button onclick="changeQty(${item.id}, 1)">+</button>
        </div>
      </div>
    `;
  }).join("");

  let discount = discountApplied ? Math.round(subTotal * 0.1) : 0;
  let afterDiscount = subTotal - discount;
  let deliveryFee = afterDiscount >= 3000 ? 0 : 150;
  let finalTotal = afterDiscount + deliveryFee;

  if (afterDiscount >= 3000) {
    shipMeter.innerText = "🎉 You unlocked FREE delivery!";
  } else {
    const needed = 3000 - afterDiscount;
    shipMeter.innerText = `Add Rs. ${needed.toLocaleString()} more for FREE delivery.`;
  }

  document.getElementById("subTotal").innerText = subTotal.toLocaleString();
  if (discountApplied) {
    document.getElementById("discountRow").style.display = "flex";
    document.getElementById("discountAmount").innerText = discount.toLocaleString();
  } else {
    document.getElementById("discountRow").style.display = "none";
  }
  document.getElementById("deliveryFeeText").innerText = deliveryFee === 0 ? "FREE" : `Rs. ${deliveryFee}`;
  document.getElementById("finalTotal").innerText = finalTotal.toLocaleString();
}

async function placeOrder() {
  if (cart.length === 0) return alert("Pehle cart mein koi cheez add karein!");
  const name = document.getElementById("custName").value.trim();
  const phone = document.getElementById("custPhone").value.trim();
  const address = document.getElementById("custAddress").value.trim();
  const note = document.getElementById("custNote").value.trim();
  const payment = document.getElementById("paymentMethod").value;

  if (!name || !phone || !address) return alert("Naam, Phone aur Address lazmi likhein!");

  const itemsSummary = cart.map(i => `${i.name} (x${i.qty})`).join(", ");
  const total = parseInt(document.getElementById("finalTotal").innerText.replace(/,/g, ""));

  const res = await fetch("/api/order", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, phone, address, note, payment, items: itemsSummary, total, cartItems: cart })
  });
  const result = await res.json();

  const waPhone = (storeSettings.whatsapp_number || "").replace(/\D/g, "");
  const waText = encodeURIComponent(
    `New VibeMart Order #${result.orderId}!\nName: ${name}\nPhone: ${phone}\nAddress: ${address}${note ? `\nNote: ${note}` : ""}\nPayment: ${payment}\nItems: ${itemsSummary}\nTotal: Rs. ${total}`
  );
  const waUrl = waPhone ? `https://wa.me/${waPhone}?text=${waText}` : `https://wa.me/?text=${waText}`;

  openReceiptModal(`
    <div class="receipt-box">
      <div><strong>Order ID:</strong> #${result.orderId}</div>
      <div><strong>Customer:</strong> ${name} (${phone})</div>
      <div><strong>Address:</strong> ${address}</div>
      ${note ? `<div><strong>Note:</strong> ${note}</div>` : ""}
      <div><strong>Payment:</strong> ${payment}</div>
      <div><strong>Items:</strong> ${itemsSummary}</div>
      <div style="margin-top:6px;font-size:15px;"><strong>Total: Rs. ${total.toLocaleString()}</strong></div>
    </div>
    <div style="display:flex;gap:8px;margin-top:12px;">
      <a href="${waUrl}" target="_blank" style="flex:1;text-align:center;background:#16a34a;color:white;text-decoration:none;padding:10px;border-radius:8px;font-weight:bold;font-size:13px;">Send on WhatsApp</a>
      <button onclick="window.print()" style="background:#111827;color:white;border:none;padding:10px 14px;border-radius:8px;font-weight:bold;font-size:13px;cursor:pointer;">Print</button>
    </div>
  `);

  cart = [];
  discountApplied = false;
  document.getElementById("promoInput").value = "";
  document.getElementById("custNote").value = "";
  updateCart();
  toggleCart();
  loadProducts();
}

loadSettings();
loadProducts();