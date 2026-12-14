import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import dotenv from "dotenv";
import path from "path";
import crypto from "crypto";
import { Pool } from "pg";
import {
  attachSession,
  clearSessionCookie,
  extractSession,
  hashPassword,
  loginSchema,
  otpRequestSchema,
  otpVerifySchema,
  registerSchema,
  requireAuth,
  requireRole,
  sellerProductSchema,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from "./auth.js";
import { ConsoleOtpProvider, generateSixDigitOtp, hashOtpCode } from "./otpProvider.js";

dotenv.config();

const COMMISSION_RATE = 0.1;
const ADMIN_PASSWORD = String(process.env.ADMIN_PASSWORD || "Ahmad@123");
const ADMIN_SECRET = String(
  process.env.ADMIN_SECRET ||
    crypto.createHash("sha256").update(ADMIN_PASSWORD + ":vibemart-admin").digest("hex")
);
const OTP_SECRET = String(process.env.OTP_SECRET || ADMIN_SECRET + ":otp");

const otpProvider = new ConsoleOtpProvider();

const app = express();
app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(attachSession);

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 400,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: "Too many requests, try again shortly." },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: "Too many login attempts, try again later." },
});

app.use("/api/", apiLimiter);
app.use("/api/auth/", authLimiter);
app.use("/api/admin/login", authLimiter);

app.use(express.static(path.join(__dirname, "..", "public")));

const pool = new Pool({
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT) || 5432,
  database: process.env.DB_NAME || "vibemart",
  user: process.env.DB_USER || "postgres",
  password: process.env.DB_PASSWORD,
});

function createAdminToken(): string {
  return crypto
    .createHmac("sha256", ADMIN_SECRET)
    .update("vibemart-admin-session")
    .digest("hex");
}

function isAdminAuthorized(req: express.Request): boolean {
  const session = req.authUser || extractSession(req);
  if (session && session.role === "admin") return true;

  const expected = createAdminToken();
  const authHeader = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
  const headerToken = String(req.headers["x-admin-token"] || "").trim();
  const bodyToken = String(req.body?.adminToken || req.body?.token || "").trim();
  const providedPass = String(req.body?.password || req.headers["x-admin-password"] || "");

  if (providedPass && providedPass === ADMIN_PASSWORD) return true;

  for (const candidate of [authHeader, headerToken, bodyToken]) {
    if (!candidate) continue;
    const a = Buffer.from(candidate);
    const b = Buffer.from(expected);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
  }
  return false;
}

function normalizePhone(raw: string): string {
  return raw.replace(/[^\d+]/g, "");
}

function computeDiscountBadge(price: number, oldPrice: number): string {
  if (oldPrice > price && oldPrice > 0) {
    const pct = Math.round(((oldPrice - price) / oldPrice) * 100);
    if (pct > 0) return `${pct}% OFF`;
  }
  return "";
}

// --- Auth & OTP ---

app.post("/api/auth/register", async (req, res) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "Invalid signup details" });
      return;
    }

    const { full_name, email, password, phone, role } = parsed.data;
    const normalizedEmail = email.toLowerCase();
    const cleanPhone = phone ? normalizePhone(phone) : null;

    const existing = await pool.query(
      "SELECT id FROM users WHERE email = $1 OR ($2::text IS NOT NULL AND phone = $2)",
      [normalizedEmail, cleanPhone]
    );
    if (existing.rows.length > 0) {
      res.status(409).json({ ok: false, error: "Account with this email or phone already exists" });
      return;
    }

    const passwordHash = await hashPassword(password);
    const inserted = await pool.query(
      `INSERT INTO users (full_name, email, phone, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, full_name, email, phone, role`,
      [full_name, normalizedEmail, cleanPhone, passwordHash, role]
    );

    const user = inserted.rows[0]!;
    const token = signSessionToken({
      userId: Number(user.id),
      role: user.role,
      name: user.full_name || "Member",
    });
    setSessionCookie(res, token);

    res.status(201).json({ ok: true, token, user });
  } catch (err) {
    console.error("Register error:", err);
    res.status(500).json({ ok: false, error: "Registration failed" });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "Email and password required" });
      return;
    }

    const normalizedEmail = parsed.data.email.toLowerCase();
    const found = await pool.query(
      "SELECT id, full_name, email, phone, password_hash, role, is_active FROM users WHERE email = $1",
      [normalizedEmail]
    );

    const user = found.rows[0];
    if (!user || !user.is_active || !(await verifyPassword(parsed.data.password, user.password_hash))) {
      res.status(401).json({ ok: false, error: "Invalid email or password" });
      return;
    }

    const token = signSessionToken({
      userId: Number(user.id),
      role: user.role,
      name: user.full_name || "Member",
    });
    setSessionCookie(res, token);

    res.json({
      ok: true,
      token,
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone,
        role: user.role,
      },
    });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ ok: false, error: "Login failed" });
  }
});

app.post("/api/auth/otp/request", async (req, res) => {
  try {
    const parsed = otpRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "Valid phone number required" });
      return;
    }

    const phone = normalizePhone(parsed.data.phone);
    const code = generateSixDigitOtp();
    const codeHash = hashOtpCode(code, OTP_SECRET);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await pool.query(
      "INSERT INTO otp_codes (phone, code_hash, purpose, expires_at) VALUES ($1, $2, $3, $4)",
      [phone, codeHash, parsed.data.purpose, expiresAt]
    );

    await otpProvider.sendOtp(phone, code, parsed.data.purpose);
    res.json({ ok: true, message: "OTP sent! Check server PowerShell console." });
  } catch (err) {
    console.error("OTP request error:", err);
    res.status(500).json({ ok: false, error: "Failed to send OTP" });
  }
});

app.post("/api/auth/otp/verify", async (req, res) => {
  const client = await pool.connect();
  try {
    const parsed = otpVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "Phone and 6-digit OTP required" });
      return;
    }

    const phone = normalizePhone(parsed.data.phone);
    const expectedHash = hashOtpCode(parsed.data.code, OTP_SECRET);

    await client.query("BEGIN");
    const otpRes = await client.query(
      `SELECT id, code_hash FROM otp_codes
       WHERE phone = $1 AND used_at IS NULL AND expires_at > NOW()
       ORDER BY id DESC LIMIT 1`,
      [phone]
    );

    const otpRow = otpRes.rows[0];
    if (!otpRow) {
      await client.query("ROLLBACK");
      res.status(400).json({ ok: false, error: "OTP expired or not found" });
      return;
    }

    const a = Buffer.from(String(otpRow.code_hash));
    const b = Buffer.from(expectedHash);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      await client.query("ROLLBACK");
      res.status(401).json({ ok: false, error: "Invalid OTP code" });
      return;
    }

    await client.query("UPDATE otp_codes SET used_at = NOW() WHERE id = $1", [otpRow.id]);

    let userRes = await client.query(
      "SELECT id, full_name, email, phone, role FROM users WHERE phone = $1",
      [phone]
    );

    if (userRes.rows.length === 0) {
      const displayName = parsed.data.full_name || `User ${phone.slice(-4)}`;
      userRes = await client.query(
        `INSERT INTO users (full_name, phone, role)
         VALUES ($1, $2, 'customer')
         RETURNING id, full_name, email, phone, role`,
        [displayName, phone]
      );
    }

    await client.query("COMMIT");

    const user = userRes.rows[0]!;
    const token = signSessionToken({
      userId: Number(user.id),
      role: user.role,
      name: user.full_name || "Customer",
    });
    setSessionCookie(res, token);

    res.json({ ok: true, token, user });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("OTP verify error:", err);
    res.status(500).json({ ok: false, error: "OTP verification failed" });
  } finally {
    client.release();
  }
});

app.post("/api/auth/logout", (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true, message: "Logged out" });
});

app.get("/api/auth/me", async (req, res) => {
  const session = req.authUser || extractSession(req);
  if (!session) {
    res.json({ ok: true, authenticated: false, user: null });
    return;
  }

  try {
    const found = await pool.query(
      "SELECT id, full_name, email, phone, role FROM users WHERE id = $1",
      [session.userId]
    );
    const user = found.rows[0];
    if (!user) {
      res.json({ ok: true, authenticated: false, user: null });
      return;
    }
    res.json({ ok: true, authenticated: true, user });
  } catch {
    res.json({ ok: true, authenticated: false, user: null });
  }
});

app.post("/api/account/sync", requireAuth, async (req, res) => {
  const client = await pool.connect();
  try {
    const userId = req.authUser!.userId;
    const wishlistIds = Array.isArray(req.body?.wishlistIds)
      ? req.body.wishlistIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
      : [];
    const recentIds = Array.isArray(req.body?.recentIds)
      ? req.body.recentIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
      : [];

    await client.query("BEGIN");

    for (const pid of wishlistIds) {
      await client.query(
        `INSERT INTO user_wishlists (user_id, product_id)
         SELECT $1, $2 WHERE EXISTS (SELECT 1 FROM products WHERE id = $2)
         ON CONFLICT (user_id, product_id) DO NOTHING`,
        [userId, pid]
      );
    }

    for (const pid of recentIds.slice(0, 15)) {
      await client.query(
        `INSERT INTO user_recent_views (user_id, product_id, viewed_at)
         SELECT $1, $2, NOW() WHERE EXISTS (SELECT 1 FROM products WHERE id = $2)
         ON CONFLICT (user_id, product_id) DO UPDATE SET viewed_at = NOW()`,
        [userId, pid]
      );
    }

    const wishRows = await client.query(
      "SELECT product_id FROM user_wishlists WHERE user_id = $1 ORDER BY created_at DESC",
      [userId]
    );
    const recentRows = await client.query(
      "SELECT product_id FROM user_recent_views WHERE user_id = $1 ORDER BY viewed_at DESC LIMIT 12",
      [userId]
    );

    await client.query("COMMIT");

    res.json({
      ok: true,
      wishlistIds: wishRows.rows.map((r) => Number(r.product_id)),
      recentIds: recentRows.rows.map((r) => Number(r.product_id)),
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Account sync error:", err);
    res.status(500).json({ ok: false, error: "Sync failed" });
  } finally {
    client.release();
  }
});

// --- Seller Dashboard APIs ---

app.get("/api/seller/overview", requireRole(["seller", "admin"]), async (req, res) => {
  try {
    const sellerId = req.authUser!.userId;
    const sellerName = req.authUser!.name;

    const prodRes = await pool.query(
      `SELECT * FROM products
       WHERE seller_id = $1 OR ($2 <> '' AND seller_name = $2)
       ORDER BY id DESC`,
      [sellerId, sellerName]
    );

    const products = prodRes.rows;
    const productNames = products.map((p) => String(p.name || "").trim()).filter(Boolean);

    const ordersRes = await pool.query("SELECT * FROM orders ORDER BY id DESC LIMIT 100");
    const matchingOrders = ordersRes.rows.filter((o) => {
      const itemsText = String(o.items || "").toLowerCase();
      return productNames.some((pn) => itemsText.includes(pn.toLowerCase()));
    });

    const totalRevenue = matchingOrders.reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
    const netPayout = matchingOrders.reduce(
      (sum, o) => sum + Number(o.seller_payout ?? Math.round(Number(o.total_amount || 0) * 0.9)),
      0
    );

    res.json({
      ok: true,
      seller: { id: sellerId, name: sellerName, role: req.authUser!.role },
      stats: {
        productCount: products.length,
        orderCount: matchingOrders.length,
        totalRevenue,
        netPayout,
      },
      products,
      orders: matchingOrders,
    });
  } catch (err) {
    console.error("Seller overview error:", err);
    res.status(500).json({ ok: false, error: "Failed to load seller dashboard" });
  }
});

app.post("/api/seller/products", requireRole(["seller", "admin"]), async (req, res) => {
  try {
    const parsed = sellerProductSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "Please fill all product fields with a valid image URL" });
      return;
    }

    const sellerId = req.authUser!.userId;
    const sellerName = req.authUser!.name || "Partner Seller";
    const { name, category, price, stock, description, img } = parsed.data;
    const oldPrice = parsed.data.old_price && parsed.data.old_price > price ? parsed.data.old_price : price;
    const discount = computeDiscountBadge(price, oldPrice);

    const inserted = await pool.query(
      `INSERT INTO products (seller_id, seller_name, name, category, price, old_price, discount, stock, description, img)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [sellerId, sellerName, name, category, price, oldPrice, discount, stock, description, img]
    );

    res.status(201).json({ ok: true, product: inserted.rows[0] });
  } catch (err) {
    console.error("Seller add product error:", err);
    res.status(500).json({ ok: false, error: "Failed to add product" });
  }
});

app.patch("/api/seller/products/:id", requireRole(["seller", "admin"]), async (req, res) => {
  try {
    const pid = Number(req.params.id);
    if (!Number.isInteger(pid)) {
      res.status(400).json({ ok: false, error: "Invalid product ID" });
      return;
    }

    const sellerId = req.authUser!.userId;
    const sellerName = req.authUser!.name;
    const price = req.body?.price !== undefined ? Math.max(1, Math.round(Number(req.body.price))) : null;
    const stock = req.body?.stock !== undefined ? Math.max(0, Math.round(Number(req.body.stock))) : null;

    const updated = await pool.query(
      `UPDATE products
       SET price = COALESCE($1, price),
           stock = COALESCE($2, stock)
       WHERE id = $3 AND (seller_id = $4 OR seller_name = $5 OR $6 = 'admin')
       RETURNING *`,
      [price, stock, pid, sellerId, sellerName, req.authUser!.role]
    );

    if (updated.rows.length === 0) {
      res.status(404).json({ ok: false, error: "Product not found or not owned by you" });
      return;
    }

    res.json({ ok: true, product: updated.rows[0] });
  } catch (err) {
    console.error("Seller update product error:", err);
    res.status(500).json({ ok: false, error: "Failed to update product" });
  }
});

app.delete("/api/seller/products/:id", requireRole(["seller", "admin"]), async (req, res) => {
  try {
    const pid = Number(req.params.id);
    if (!Number.isInteger(pid)) {
      res.status(400).json({ ok: false, error: "Invalid product ID" });
      return;
    }

    const sellerId = req.authUser!.userId;
    const sellerName = req.authUser!.name;

    const deleted = await pool.query(
      `DELETE FROM products
       WHERE id = $1 AND (seller_id = $2 OR seller_name = $3 OR $4 = 'admin')
       RETURNING id`,
      [pid, sellerId, sellerName, req.authUser!.role]
    );

    if (deleted.rows.length === 0) {
      res.status(404).json({ ok: false, error: "Product not found or not owned by you" });
      return;
    }

    res.json({ ok: true, deletedId: pid });
  } catch (err) {
    console.error("Seller delete product error:", err);
    res.status(500).json({ ok: false, error: "Failed to delete product" });
  }
});

app.patch("/api/seller/orders/:id/status", requireRole(["seller", "admin"]), async (req, res) => {
  try {
    const oid = Number(req.params.id);
    const status = String(req.body?.status || "").trim();
    const allowed = ["Pending", "Confirmed", "Packed", "Shipped", "Delivered"];
    if (!Number.isInteger(oid) || !allowed.includes(status)) {
      res.status(400).json({ ok: false, error: "Invalid order ID or status" });
      return;
    }

    const updated = await pool.query(
      "UPDATE orders SET status = $1 WHERE id = $2 RETURNING *",
      [status, oid]
    );
    if (updated.rows.length === 0) {
      res.status(404).json({ ok: false, error: "Order not found" });
      return;
    }

    res.json({ ok: true, order: updated.rows[0] });
  } catch (err) {
    console.error("Seller order status error:", err);
    res.status(500).json({ ok: false, error: "Failed to update order status" });
  }
});

// --- Admin Auth & Settings ---

app.post("/api/admin/login", async (req, res) => {
  const password = String(req.body?.password || "");
  if (!password || password !== ADMIN_PASSWORD) {
    res.status(401).json({ ok: false, error: "Invalid admin password" });
    return;
  }

  const token = createAdminToken();
  res.cookie("vm_admin_token", token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 1000 * 60 * 60 * 12,
  });
  res.json({ ok: true, token, message: "Admin unlocked" });
});

app.post("/api/admin/logout", (_req, res) => {
  res.clearCookie("vm_admin_token", { path: "/" });
  clearSessionCookie(res);
  res.json({ ok: true, message: "Admin locked" });
});

app.get("/api/admin/session", (req, res) => {
  res.json({ ok: true, unlocked: isAdminAuthorized(req) });
});

app.get("/api/health", async (_req, res) => {
  try {
    const result = await pool.query("SELECT NOW() AS current_time");
    res.json({
      status: "ok",
      message: "VibeMart Node/TypeScript + PostgreSQL connected",
      dbTime: result.rows[0].current_time,
    });
  } catch (err) {
    console.error("DB connection error:", err);
    res.status(500).json({ status: "error", message: "Database connection failed" });
  }
});

app.get("/api/settings", async (_req, res) => {
  try {
    const result = await pool.query(
      "SELECT jazzcash_number, jazzcash_title, whatsapp_number FROM store_settings WHERE id = 1"
    );
    res.json(
      result.rows[0] || {
        jazzcash_number: "0300-0000000",
        jazzcash_title: "VibeMart Store",
        whatsapp_number: "923000000000",
      }
    );
  } catch (err) {
    console.error("Error loading settings:", err);
    res.status(500).json({ error: "Failed to load settings" });
  }
});

app.post("/admin/save-settings", async (req, res) => {
  try {
    if (!isAdminAuthorized(req)) {
      res.status(401).json({ ok: false, error: "Admin locked. Please enter admin password." });
      return;
    }

    const body = req.body || {};
    const jazzcashNumber = String(body.jazzcash_number ?? body.jazzcashNumber ?? "").trim() || "0300-0000000";
    const jazzcashTitle = String(body.jazzcash_title ?? body.jazzcashTitle ?? "").trim() || "VibeMart Store";
    const whatsappNumber = String(body.whatsapp_number ?? body.whatsappNumber ?? "").trim() || "923000000000";

    await pool.query(
      `INSERT INTO store_settings (id, jazzcash_number, jazzcash_title, whatsapp_number)
       VALUES (1, $1, $2, $3)
       ON CONFLICT (id) DO UPDATE
       SET jazzcash_number = EXCLUDED.jazzcash_number,
           jazzcash_title = EXCLUDED.jazzcash_title,
           whatsapp_number = EXCLUDED.whatsapp_number`,
      [jazzcashNumber, jazzcashTitle, whatsappNumber]
    );

    res.json({
      ok: true,
      message: "Settings saved successfully!",
      settings: {
        jazzcash_number: jazzcashNumber,
        jazzcash_title: jazzcashTitle,
        whatsapp_number: whatsappNumber,
      },
    });
  } catch (err) {
    console.error("Error saving settings:", err);
    res.status(500).json({ ok: false, error: "Failed to save settings" });
  }
});

// --- Storefront APIs ---

app.post("/api/deal-alert", async (req, res) => {
  try {
    const contact = String(req.body?.contact || "").trim();
    if (!contact) {
      res.status(400).json({ error: "Contact required" });
      return;
    }
    await pool.query("INSERT INTO deal_alerts (contact) VALUES ($1)", [contact]);
    res.json({ message: "Deal alert activated!" });
  } catch (err) {
    console.error("Error saving deal alert:", err);
    res.status(500).json({ error: "Failed to save deal alert" });
  }
});

app.get("/api/messages", async (_req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, sender_name, message, admin_reply, created_at FROM support_messages ORDER BY id DESC LIMIT 15"
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Error fetching messages:", err);
    res.status(500).json({ error: "Failed to load messages" });
  }
});

app.post("/api/messages", async (req, res) => {
  try {
    const sender = String(req.body?.name || "Guest").trim() || "Guest";
    const msg = String(req.body?.message || "").trim();
    if (!msg) {
      res.status(400).json({ error: "Message required" });
      return;
    }
    await pool.query(
      "INSERT INTO support_messages (sender_name, message) VALUES ($1, $2)",
      [sender, msg]
    );
    const result = await pool.query(
      "SELECT id, sender_name, message, admin_reply, created_at FROM support_messages ORDER BY id DESC LIMIT 15"
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Error saving message:", err);
    res.status(500).json({ error: "Failed to save message" });
  }
});

app.get("/api/products", async (_req, res) => {
  try {
    const prodResult = await pool.query("SELECT * FROM products ORDER BY id DESC");
    const ratingResult = await pool.query(`
      SELECT product_id, ROUND(AVG(rating)::numeric, 1) AS avg_rating, COUNT(*)::int AS review_count
      FROM reviews
      GROUP BY product_id
    `);

    const ratingsMap = new Map<number, { avg: number; count: number }>();
    for (const r of ratingResult.rows) {
      ratingsMap.set(Number(r.product_id), {
        avg: Number(r.avg_rating) || 0,
        count: Number(r.review_count) || 0,
      });
    }

    const products = prodResult.rows.map((r) => {
      const rm = ratingsMap.get(Number(r.id)) || { avg: 0, count: 0 };
      const priceNum = Number(r.price) || 0;
      const oldPriceNum = Number(r.old_price) > 0 ? Number(r.old_price) : priceNum;
      return {
        id: r.id,
        sellerName: r.seller_name || "VibeMart Official",
        name: r.name || r.title || "Product",
        category: r.category || "General",
        price: priceNum,
        oldPrice: oldPriceNum,
        discount: r.discount || "",
        stock: Number(r.stock) ?? 15,
        description: r.description || "Premium quality product with fast delivery.",
        img: r.img || "",
        avgRating: rm.avg,
        reviewCount: rm.count,
      };
    });

    res.json(products);
  } catch (err) {
    console.error("Error fetching products:", err);
    res.status(500).json({ error: "Failed to load products" });
  }
});

app.get("/api/reviews/:pid", async (req, res) => {
  try {
    const pid = Number(req.params.pid);
    if (!Number.isInteger(pid)) {
      res.status(400).json({ error: "Invalid product id" });
      return;
    }
    const result = await pool.query(
      "SELECT id, reviewer_name, rating, comment, created_at FROM reviews WHERE product_id = $1 ORDER BY id DESC",
      [pid]
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Error fetching reviews:", err);
    res.status(500).json({ error: "Failed to load reviews" });
  }
});

app.post("/api/reviews/:pid", async (req, res) => {
  try {
    const pid = Number(req.params.pid);
    const name = String(req.body?.name || "").trim();
    const comment = String(req.body?.comment || "").trim();
    const rawRating = Number(req.body?.rating ?? 5);
    const rating = Math.max(1, Math.min(5, Number.isFinite(rawRating) ? Math.round(rawRating) : 5));

    if (!Number.isInteger(pid) || !name || !comment) {
      res.status(400).json({ error: "Name and comment required" });
      return;
    }

    await pool.query(
      "INSERT INTO reviews (product_id, reviewer_name, rating, comment) VALUES ($1, $2, $3, $4)",
      [pid, name, rating, comment]
    );

    const result = await pool.query(
      "SELECT id, reviewer_name, rating, comment, created_at FROM reviews WHERE product_id = $1 ORDER BY id DESC",
      [pid]
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Error saving review:", err);
    res.status(500).json({ error: "Failed to save review" });
  }
});

app.post("/api/order", async (req, res) => {
  const client = await pool.connect();
  try {
    const body = req.body || {};
    const customerName = String(body.name || "").trim();
    const phone = normalizePhone(String(body.phone || "").trim());
    const address = String(body.address || "").trim();
    const note = String(body.note || "").trim();
    const payment = String(body.payment || "COD").trim();
    const items = String(body.items || "").trim();
    const totalAmt = Math.round(Number(body.total) || 0);
    const commAmt = Math.round(totalAmt * COMMISSION_RATE);
    const sellerPay = totalAmt - commAmt;
    const session = req.authUser || extractSession(req);
    const userId = session ? session.userId : null;

    if (!customerName || !phone || !address || !items) {
      res.status(400).json({ error: "Missing order details" });
      return;
    }

    await client.query("BEGIN");

    const orderRes = await client.query(
      `INSERT INTO orders
       (user_id, customer_name, phone, address, note, payment_method, items, total_amount, commission_amount, seller_payout)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id`,
      [userId, customerName, phone, address, note, payment, items, totalAmt, commAmt, sellerPay]
    );

    const cartItems = Array.isArray(body.cartItems) ? body.cartItems : [];
    for (const item of cartItems) {
      const pid = Number(item?.id);
      const qty = Math.max(1, Math.round(Number(item?.qty) || 1));
      if (Number.isInteger(pid)) {
        await client.query(
          "UPDATE products SET stock = GREATEST(0, stock - $1) WHERE id = $2",
          [qty, pid]
        );
      }
    }

    await client.query("COMMIT");

    res.json({
      message: "Order saved successfully!",
      orderId: orderRes.rows[0]!.id,
      commission: commAmt,
      sellerPayout: sellerPay,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Error creating order:", err);
    res.status(500).json({ error: "Failed to place order" });
  } finally {
    client.release();
  }
});

app.get("/api/track", async (req, res) => {
  try {
    const q = String(req.query?.q || "").trim().replace(/^#/, "");
    if (!q) {
      res.json([]);
      return;
    }
    if (/^\d+$/.test(q)) {
      const result = await pool.query(
        "SELECT * FROM orders WHERE id = $1 OR phone LIKE $2 ORDER BY id DESC",
        [Number(q), `%${q}%`]
      );
      res.json(result.rows);
      return;
    }
    const result = await pool.query(
      "SELECT * FROM orders WHERE phone LIKE $1 ORDER BY id DESC",
      [`%${q}%`]
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Error tracking order:", err);
    res.status(500).json({ error: "Failed to track order" });
  }
});

app.post("/api/order/cancel/:oid", async (req, res) => {
  const client = await pool.connect();
  try {
    const oid = Number(req.params.oid);
    if (!Number.isInteger(oid)) {
      res.status(400).json({ error: "Invalid order id" });
      return;
    }

    await client.query("BEGIN");
    const rowRes = await client.query("SELECT items, status FROM orders WHERE id = $1", [oid]);
    if (rowRes.rows.length === 0) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Order not found" });
      return;
    }

    const row = rowRes.rows[0]!;
    if (row.status !== "Pending") {
      await client.query("ROLLBACK");
      res.status(400).json({ error: "Only Pending orders can be cancelled" });
      return;
    }

    const parts = String(row.items || "").split(",");
    for (const part of parts) {
      const match = part.trim().match(/^(.+?)\s*\(x(\d+)\)\s*$/);
      if (match) {
        const pname = match[1]!.trim();
        const qty = Number(match[2]);
        await client.query("UPDATE products SET stock = stock + $1 WHERE name = $2", [qty, pname]);
      }
    }

    await client.query("DELETE FROM orders WHERE id = $1", [oid]);
    await client.query("COMMIT");
    res.json({ message: "Order cancelled and stock restored!" });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Error cancelling order:", err);
    res.status(500).json({ error: "Failed to cancel order" });
  } finally {
    client.release();
  }
});

// --- Admin Management & Customer Order History ---

app.get("/api/admin/overview", async (req, res) => {
  if (!isAdminAuthorized(req)) {
    res.status(401).json({ ok: false, error: "Admin locked" });
    return;
  }

  try {
    const prodRes = await pool.query("SELECT * FROM products ORDER BY id DESC");
    const ordRes = await pool.query("SELECT * FROM orders ORDER BY id DESC LIMIT 100");
    const usersRes = await pool.query("SELECT COUNT(*)::int AS total_users FROM users");

    const orders = ordRes.rows;
    const totalSales = orders.reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
    const totalCommission = orders.reduce(
      (sum, o) => sum + Number(o.commission_amount ?? Math.round(Number(o.total_amount || 0) * COMMISSION_RATE)),
      0
    );

    res.json({
      ok: true,
      stats: {
        products: prodRes.rows.length,
        orders: orders.length,
        users: Number(usersRes.rows[0]?.total_users || 0),
        totalSales,
        totalCommission,
      },
      products: prodRes.rows,
      orders,
    });
  } catch (err) {
    console.error("Admin overview error:", err);
    res.status(500).json({ ok: false, error: "Failed to load admin overview" });
  }
});

app.patch("/api/admin/orders/:id/status", async (req, res) => {
  if (!isAdminAuthorized(req)) {
    res.status(401).json({ ok: false, error: "Admin locked" });
    return;
  }

  try {
    const oid = Number(req.params.id);
    const status = String(req.body?.status || "").trim();
    const allowed = ["Pending", "Confirmed", "Packed", "Shipped", "Delivered", "Cancelled"];
    if (!Number.isInteger(oid) || !allowed.includes(status)) {
      res.status(400).json({ ok: false, error: "Invalid order ID or status" });
      return;
    }

    const updated = await pool.query(
      "UPDATE orders SET status = $1 WHERE id = $2 RETURNING *",
      [status, oid]
    );
    if (updated.rows.length === 0) {
      res.status(404).json({ ok: false, error: "Order not found" });
      return;
    }

    res.json({ ok: true, order: updated.rows[0] });
  } catch (err) {
    console.error("Admin order status error:", err);
    res.status(500).json({ ok: false, error: "Failed to update order status" });
  }
});

app.delete("/api/admin/products/:id", async (req, res) => {
  if (!isAdminAuthorized(req)) {
    res.status(401).json({ ok: false, error: "Admin locked" });
    return;
  }

  try {
    const pid = Number(req.params.id);
    if (!Number.isInteger(pid)) {
      res.status(400).json({ ok: false, error: "Invalid product ID" });
      return;
    }

    await pool.query("DELETE FROM products WHERE id = $1", [pid]);
    res.json({ ok: true, deletedId: pid });
  } catch (err) {
    console.error("Admin delete product error:", err);
    res.status(500).json({ ok: false, error: "Failed to delete product" });
  }
});

app.get("/api/my-orders", requireAuth, async (req, res) => {
  try {
    const userId = req.authUser!.userId;
    const rows = await pool.query(
      "SELECT * FROM orders WHERE user_id = $1 ORDER BY id DESC LIMIT 30",
      [userId]
    );
    res.json({ ok: true, orders: rows.rows });
  } catch (err) {
    console.error("My orders error:", err);
    res.status(500).json({ ok: false, error: "Failed to load order history" });
  }
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
  console.log("Server running at http://localhost:" + port);
});