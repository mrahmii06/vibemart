from flask import Flask, render_template, request, jsonify, redirect, url_for, session, Response
from werkzeug.security import generate_password_hash, check_password_hash
from functools import wraps
import sqlite3
import re
import csv
import io

app = Flask(__name__)
app.secret_key = "vibemart-ahmad-prod-key-2026-x9"
ADMIN_PASS = "Ahmad@123"
COMMISSION_RATE = 0.10  # 10% platform commission
DB_NAME = "vibemart.db"


def init_db():
    conn = sqlite3.connect(DB_NAME)
    c = conn.cursor()
    c.execute('''
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT DEFAULT 'seller',
            payout_status TEXT DEFAULT 'Unpaid',
            payout_account TEXT DEFAULT '',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    c.execute('''
        CREATE TABLE IF NOT EXISTS products (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            seller_id INTEGER,
            seller_name TEXT DEFAULT 'VibeMart Official',
            name TEXT NOT NULL,
            category TEXT NOT NULL,
            price INTEGER NOT NULL,
            old_price INTEGER NOT NULL,
            discount TEXT NOT NULL,
            stock INTEGER DEFAULT 15,
            description TEXT DEFAULT '',
            img TEXT NOT NULL
        )
    ''')
    c.execute('''
        CREATE TABLE IF NOT EXISTS combo_bundles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            items_summary TEXT NOT NULL,
            combo_price INTEGER NOT NULL,
            original_price INTEGER NOT NULL,
            savings_badge TEXT NOT NULL,
            img TEXT NOT NULL,
            is_active INTEGER DEFAULT 1
        )
    ''')
    c.execute('''
        CREATE TABLE IF NOT EXISTS orders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            customer_name TEXT NOT NULL,
            phone TEXT NOT NULL,
            address TEXT NOT NULL,
            note TEXT DEFAULT '',
            payment_method TEXT DEFAULT 'COD',
            items TEXT NOT NULL,
            total_amount INTEGER NOT NULL,
            commission_amount INTEGER DEFAULT 0,
            seller_payout INTEGER DEFAULT 0,
            status TEXT DEFAULT 'Pending'
        )
    ''')
    c.execute('''
        CREATE TABLE IF NOT EXISTS store_settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            jazzcash_number TEXT NOT NULL,
            jazzcash_title TEXT NOT NULL,
            whatsapp_number TEXT NOT NULL
        )
    ''')
    c.execute('''
        CREATE TABLE IF NOT EXISTS reviews (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            product_id INTEGER NOT NULL,
            reviewer_name TEXT NOT NULL,
            rating INTEGER NOT NULL,
            comment TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    c.execute('''
        CREATE TABLE IF NOT EXISTS deal_alerts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            contact TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    c.execute('''
        CREATE TABLE IF NOT EXISTS support_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            sender_name TEXT NOT NULL,
            message TEXT NOT NULL,
            admin_reply TEXT DEFAULT '',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    m_cols = [row[1] for row in c.execute("PRAGMA table_info(support_messages)").fetchall()]
    if "admin_reply" not in m_cols:
        c.execute("ALTER TABLE support_messages ADD COLUMN admin_reply TEXT DEFAULT ''")

    u_cols = [row[1] for row in c.execute("PRAGMA table_info(users)").fetchall()]
    if "payout_status" not in u_cols:
        c.execute("ALTER TABLE users ADD COLUMN payout_status TEXT DEFAULT 'Unpaid'")
    if "payout_account" not in u_cols:
        c.execute("ALTER TABLE users ADD COLUMN payout_account TEXT DEFAULT ''")

    p_cols = [row[1] for row in c.execute("PRAGMA table_info(products)").fetchall()]
    if "stock" not in p_cols:
        c.execute("ALTER TABLE products ADD COLUMN stock INTEGER DEFAULT 15")
    if "description" not in p_cols:
        c.execute("ALTER TABLE products ADD COLUMN description TEXT DEFAULT 'Premium quality product with fast nationwide delivery.'")
    if "seller_id" not in p_cols:
        c.execute("ALTER TABLE products ADD COLUMN seller_id INTEGER")
    if "seller_name" not in p_cols:
        c.execute("ALTER TABLE products ADD COLUMN seller_name TEXT DEFAULT 'VibeMart Official'")

    o_cols = [row[1] for row in c.execute("PRAGMA table_info(orders)").fetchall()]
    if "payment_method" not in o_cols:
        c.execute("ALTER TABLE orders ADD COLUMN payment_method TEXT DEFAULT 'COD'")
    if "note" not in o_cols:
        c.execute("ALTER TABLE orders ADD COLUMN note TEXT DEFAULT ''")
    if "commission_amount" not in o_cols:
        c.execute("ALTER TABLE orders ADD COLUMN commission_amount INTEGER DEFAULT 0")
    if "seller_payout" not in o_cols:
        c.execute("ALTER TABLE orders ADD COLUMN seller_payout INTEGER DEFAULT 0")

    c.execute("SELECT COUNT(*) FROM store_settings WHERE id = 1")
    if c.fetchone()[0] == 0:
        c.execute(
            "INSERT INTO store_settings (id, jazzcash_number, jazzcash_title, whatsapp_number) VALUES (1, ?, ?, ?)",
            ("0300-0000000", "VibeMart Store", "923000000000")
        )

    starter_bundles = [
        (
            "Glam Makeup + Jewellery Combo",
            "Velvet Matte Lipstick Set + Pearl Layered Necklace",
            2590,
            3200,
            "Save Rs. 610",
            "https://images.unsplash.com/photo-1596462502278-27bfdc403348?w=500",
            1
        ),
        (
            "Everyday Heels + Clutch Combo",
            "Chunky Platform Loafers + Mini Sling Crossbody Bag",
            4290,
            5150,
            "Save Rs. 860",
            "https://images.unsplash.com/photo-1543163521-1bf539c55dd2?w=500",
            1
        ),
        (
            "Smart Tech Desk Bundle",
            "VibeWatch Ultra + NoiseCancel Buds",
            6990,
            8200,
            "Save Rs. 1,210",
            "https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=500",
            1
        )
    ]
    existing_bundles = {row[0] for row in c.execute("SELECT title FROM combo_bundles").fetchall()}
    missing_bundles = [b for b in starter_bundles if b[0] not in existing_bundles]
    if missing_bundles:
        c.executemany(
            "INSERT INTO combo_bundles (title, items_summary, combo_price, original_price, savings_badge, img, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)",
            missing_bundles
        )

    starter_products = [
        ("VibeWatch Ultra", "Tech", 4800, 6500, "26% OFF", 12, "AMOLED display, 7-day battery backup, fitness tracking, aur water-resistant design.", "https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=500"),
        ("NoiseCancel Buds", "Tech", 3400, 4500, "24% OFF", 20, "Active noise cancellation, deep bass drivers, aur fast Type-C charging case.", "https://images.unsplash.com/photo-1590658268037-6bf12165a8df?w=500"),
        ("AirFlex Sneakers", "Fashion", 5500, 7200, "23% OFF", 8, "Lightweight breathable mesh aur cushioned sole jo rozana ke use aur running ke liye ideal hai.", "https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=500"),
        ("Urban Leather Wallet", "Lifestyle", 1450, 2000, "27% OFF", 25, "Genuine textured leather slim wallet with 8 card slots aur RFID protection.", "https://images.unsplash.com/photo-1627123424574-724758594e93?w=500"),
        ("Retro Aviator Shades", "Fashion", 1900, 2600, "26% OFF", 10, "UV400 polarized lenses aur lightweight metal frame.", "https://images.unsplash.com/photo-1572635196237-14b3f281503f?w=500"),
        ("Minimalist Desk Lamp", "Lifestyle", 2700, 3500, "22% OFF", 6, "Adjustable metal arm aur eye-care warm/cool LED lighting study aur work desk ke liye.", "https://images.unsplash.com/photo-1507473885765-e6ed057f782c?w=500"),
        ("Smart LED Strip", "Tech", 1650, 2200, "25% OFF", 18, "16 million colors RGB strip light with remote aur music sync mode room setup ke liye.", "https://images.unsplash.com/photo-1558002038-1055907df827?w=500"),
        ("Classic Chrono Watch", "Fashion", 4200, 5600, "25% OFF", 9, "Sleek stainless steel strap aur daily wear casual/formal look ke liye classic timepiece.", "https://images.unsplash.com/photo-1524592094714-0f0654e20314?w=500"),
        ("Canvas Tote Bag", "Lifestyle", 1250, 1700, "26% OFF", 14, "Durable heavy canvas bag university, books, aur daily shopping ke liye spacious design.", "https://images.unsplash.com/photo-1544816155-12df9643f363?w=500"),
        ("Wireless PowerBank 10K", "Tech", 2950, 3800, "22% OFF", 16, "10,000mAh fast charging powerbank travel aur emergency backup ke liye.", "https://images.unsplash.com/photo-1609091839311-d5365f9ff1c5?w=500"),
        ("Pearl Layered Necklace", "Jewellery", 1350, 1850, "27% OFF", 18, "Elegant double-layer pearl chain jo western aur eastern dono outfits ke sath jachti hai.", "https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?w=500"),
        ("Rose Gold Hoop Earrings", "Jewellery", 1100, 1500, "27% OFF", 22, "Lightweight rose-gold finish hoops dawat, college, aur daily wear ke liye.", "https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?w=500"),
        ("Crystal Butterfly Pendant", "Jewellery", 1550, 2100, "26% OFF", 14, "Delicate crystal-studded butterfly charm necklace with adjustable chain.", "https://images.unsplash.com/photo-1611591437281-460bfbe1220a?w=500"),
        ("Gold Plated Choker Set", "Jewellery", 1750, 2400, "27% OFF", 12, "Stylish choker necklace with matching earrings dawat aur party wear ke liye.", "https://images.unsplash.com/photo-1611085583191-a3b181a88401?w=500"),
        ("Kundan Jhumka Earrings", "Jewellery", 1250, 1750, "28% OFF", 16, "Traditional festive jhumkas jo suits aur kurtis ke sath bohot classy lagte hain.", "https://images.unsplash.com/photo-1617038220319-276d3f34e2e3?w=500"),
        ("Velvet Matte Lipstick Set", "Makeup", 1850, 2500, "26% OFF", 16, "4 trending shades with long-wear smudge-proof matte formula.", "https://images.unsplash.com/photo-1586495777744-4413f21062fa?w=500"),
        ("Dewy Glow Blush & Tint", "Makeup", 1400, 1900, "26% OFF", 20, "Blendable liquid cheek & lip tint jo fresh natural glow deta hai.", "https://images.unsplash.com/photo-1596462502278-27bfdc403348?w=500"),
        ("Silk Finish Eyeshadow Palette", "Makeup", 2200, 2950, "25% OFF", 12, "Rich shimmer aur matte tones everyday glam se party look tak.", "https://images.unsplash.com/photo-1512496015851-a90fb38ba796?w=500"),
        ("Waterproof Liner & Mascara Duo", "Makeup", 1550, 2050, "24% OFF", 18, "Jet-black waterproof eyeliner aur volumizing mascara daily use ke liye.", "https://images.unsplash.com/photo-1631214500115-598fc2cb8d2d?w=500"),
        ("Glossy Lip Plumper Set", "Makeup", 1300, 1750, "26% OFF", 15, "Non-sticky hydrating lip glosses shine aur smooth finish ke sath.", "https://images.unsplash.com/photo-1625093742435-6fa192b6fb10?w=500"),
        ("Chunky Platform Loafers", "Fashion", 3200, 4200, "24% OFF", 11, "Trendy platform loafers jo college, casual outings, aur smart wear ke liye best hain.", "https://images.unsplash.com/photo-1543163521-1bf539c55dd2?w=500"),
        ("Strappy Block Heel Sandals", "Fashion", 2850, 3800, "25% OFF", 10, "Comfortable block heel sandals events aur formal outfits ke sath.", "https://images.unsplash.com/photo-1518049362265-d5b2a6467637?w=500"),
        ("Velvet Mary Jane Flats", "Fashion", 2300, 3100, "26% OFF", 13, "Soft chic flats with strap detail pure din ke comfort ke liye.", "https://images.unsplash.com/photo-1560343090-f0409e92791a?w=500"),
        ("Mini Sling Crossbody Bag", "Fashion", 1950, 2600, "25% OFF", 15, "Compact stylish crossbody bag phone, keys, aur essentials ke liye.", "https://images.unsplash.com/photo-1584917865442-de89df76afd3?w=500"),
        ("Satin Scrunchies & Claw Clip Pack", "Lifestyle", 850, 1200, "29% OFF", 25, "Assorted satin scrunchies aur hair claw clips daily hair styling ke liye.", "https://images.unsplash.com/photo-1596704017254-9b121068fb31?w=500")
    ]

    existing_names = {row[0] for row in c.execute("SELECT name FROM products").fetchall()}
    missing_products = [p for p in starter_products if p[0] not in existing_names]
    if missing_products:
        c.executemany(
            "INSERT INTO products (seller_name, name, category, price, old_price, discount, stock, description, img) VALUES ('VibeMart Official', ?, ?, ?, ?, ?, ?, ?, ?)",
            missing_products
        )

    conn.commit()
    conn.close()


init_db()


def get_settings_row():
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    row = conn.execute("SELECT * FROM store_settings WHERE id = 1").fetchone()
    conn.close()
    return dict(row) if row else {
        "jazzcash_number": "0300-0000000",
        "jazzcash_title": "VibeMart Store",
        "whatsapp_number": "923000000000"
    }


def get_seller_orders_and_earnings(conn, seller_id):
    seller_prods = conn.execute(
        "SELECT name, price FROM products WHERE seller_id = ?", (seller_id,)
    ).fetchall()
    prod_map = {r["name"].strip(): r["price"] for r in seller_prods}
    if not prod_map:
        return (
            {"units_sold": 0, "gross_sales": 0, "commission": 0, "net_payout": 0},
            []
        )

    orders = conn.execute("SELECT id, items, status FROM orders ORDER BY id DESC").fetchall()
    units_sold = 0
    gross_sales = 0
    matched_orders = []

    for o in orders:
        matched_items = []
        order_gross = 0
        for part in (o["items"] or "").split(","):
            m = re.match(r"^\s*(.+?)\s*\(x(\d+)\)\s*$", part.strip())
            if m:
                pname = m.group(1).strip()
                qty = int(m.group(2))
                if pname in prod_map:
                    line_amt = prod_map[pname] * qty
                    units_sold += qty
                    gross_sales += line_amt
                    order_gross += line_amt
                    matched_items.append(f"{pname} (x{qty})")
        if matched_items:
            comm = round(order_gross * COMMISSION_RATE)
            matched_orders.append({
                "id": o["id"],
                "items": ", ".join(matched_items),
                "status": o["status"],
                "gross": order_gross,
                "payout": order_gross - comm
            })

    commission = round(gross_sales * COMMISSION_RATE)
    net_payout = gross_sales - commission
    earnings = {
        "units_sold": units_sold,
        "gross_sales": gross_sales,
        "commission": commission,
        "net_payout": net_payout
    }
    return earnings, matched_orders


def admin_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if not session.get("is_admin"):
            return redirect(url_for("admin_login"))
        return f(*args, **kwargs)
    return decorated


def user_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if not session.get("user_id"):
            return redirect(url_for("auth_page"))
        return f(*args, **kwargs)
    return decorated


@app.route("/")
def home():
    return render_template("index.html", current_user_name=session.get("user_name"))


@app.route("/auth", methods=["GET", "POST"])
def auth_page():
    error = None
    success = None
    mode = request.args.get("mode", "login")

    if request.method == "POST":
        action = request.form.get("action", "login")
        email = (request.form.get("email") or "").strip().lower()
        password = request.form.get("password") or ""

        conn = sqlite3.connect(DB_NAME)
        conn.row_factory = sqlite3.Row

        if action == "signup":
            mode = "signup"
            name = (request.form.get("name") or "").strip()
            if not name or not email or not password:
                error = "Naam, Email aur Password teeno likhein!"
            elif len(password) < 4:
                error = "Password kam az kam 4 characters ka rakhein."
            else:
                existing = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
                if existing:
                    error = "Yeh email pehle se registered hai. Login karein!"
                else:
                    pw_hash = generate_password_hash(password)
                    cur = conn.cursor()
                    cur.execute(
                        "INSERT INTO users (name, email, password_hash, role, payout_status) VALUES (?, ?, ?, 'seller', 'Unpaid')",
                        (name, email, pw_hash)
                    )
                    conn.commit()
                    session["user_id"] = cur.lastrowid
                    session["user_name"] = name
                    session["user_email"] = email
                    conn.close()
                    return redirect(url_for("seller_dashboard"))
        else:
            mode = "login"
            user = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
            if user and check_password_hash(user["password_hash"], password):
                session["user_id"] = user["id"]
                session["user_name"] = user["name"]
                session["user_email"] = user["email"]
                conn.close()
                return redirect(url_for("seller_dashboard"))
            error = "Email ya password galat hai!"

        conn.close()

    return render_template("auth.html", error=error, success=success, mode=mode)


@app.route("/logout")
def user_logout():
    session.pop("user_id", None)
    session.pop("user_name", None)
    session.pop("user_email", None)
    return redirect(url_for("home"))


@app.route("/seller")
@user_required
def seller_dashboard():
    uid = session["user_id"]
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    user_row = conn.execute("SELECT payout_status, payout_account FROM users WHERE id = ?", (uid,)).fetchone()
    payout_status = (user_row["payout_status"] if user_row and user_row["payout_status"] else "Unpaid")
    payout_account = (user_row["payout_account"] if user_row and user_row["payout_account"] else "")
    my_products = conn.execute("SELECT * FROM products WHERE seller_id = ? ORDER BY id DESC", (uid,)).fetchall()
    earnings, seller_orders = get_seller_orders_and_earnings(conn, uid)
    conn.close()
    return render_template(
        "seller.html",
        user_name=session["user_name"],
        user_email=session["user_email"],
        payout_status=payout_status,
        payout_account=payout_account,
        products=my_products,
        seller_orders=seller_orders,
        commission_pct=int(COMMISSION_RATE * 100),
        earnings=earnings
    )


@app.route("/seller/save-payout", methods=["POST"])
@user_required
def seller_save_payout():
    uid = session["user_id"]
    acct = (request.form.get("payout_account") or "").strip()
    conn = sqlite3.connect(DB_NAME)
    conn.execute("UPDATE users SET payout_account = ? WHERE id = ?", (acct, uid))
    conn.commit()
    conn.close()
    return redirect(url_for("seller_dashboard"))


@app.route("/seller/add-product", methods=["POST"])
@user_required
def seller_add_product():
    uid = session["user_id"]
    sname = session["user_name"]
    name = request.form["name"].strip()
    category = request.form["category"]
    price = int(request.form["price"])
    old_price = int(request.form["old_price"])
    stock = int(request.form.get("stock", 10))
    description = request.form.get("description", "Seller listed product.").strip()
    img = request.form["img"].strip()
    off = round(((old_price - price) / old_price) * 100) if old_price > price else 0
    discount = f"{off}% OFF" if off > 0 else "NEW"

    conn = sqlite3.connect(DB_NAME)
    conn.execute(
        "INSERT INTO products (seller_id, seller_name, name, category, price, old_price, discount, stock, description, img) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (uid, sname, name, category, price, old_price, discount, stock, description, img)
    )
    conn.commit()
    conn.close()
    return redirect(url_for("seller_dashboard"))


@app.route("/seller/edit-product/<int:pid>", methods=["POST"])
@user_required
def seller_edit_product(pid):
    uid = session["user_id"]
    name = request.form["name"].strip()
    category = request.form["category"].strip()
    price = int(request.form["price"])
    stock = int(request.form["stock"])
    description = request.form.get("description", "").strip()
    conn = sqlite3.connect(DB_NAME)
    conn.execute(
        """UPDATE products
           SET name = ?, category = ?, price = ?, stock = ?, description = ?
           WHERE id = ? AND seller_id = ?""",
        (name, category, price, stock, description, pid, uid)
    )
    conn.commit()
    conn.close()
    return redirect(url_for("seller_dashboard"))


@app.route("/seller/delete-product/<int:pid>")
@user_required
def seller_delete_product(pid):
    uid = session["user_id"]
    conn = sqlite3.connect(DB_NAME)
    conn.execute("DELETE FROM products WHERE id = ? AND seller_id = ?", (pid, uid))
    conn.commit()
    conn.close()
    return redirect(url_for("seller_dashboard"))


@app.route("/api/settings", methods=["GET"])
def api_settings():
    return jsonify(get_settings_row())


@app.route("/api/bundles", methods=["GET"])
def get_bundles():
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    rows = conn.execute("SELECT * FROM combo_bundles WHERE is_active = 1 ORDER BY id DESC").fetchall()
    conn.close()
    return jsonify([
        {
            "id": r["id"],
            "title": r["title"],
            "itemsSummary": r["items_summary"],
            "price": r["combo_price"],
            "oldPrice": r["original_price"],
            "savingsBadge": r["savings_badge"],
            "img": r["img"]
        }
        for r in rows
    ])


@app.route("/api/deal-alert", methods=["POST"])
def save_deal_alert():
    data = request.json or {}
    contact = (data.get("contact") or "").strip()
    if not contact:
        return jsonify({"error": "Contact required"}), 400
    conn = sqlite3.connect(DB_NAME)
    conn.execute("INSERT INTO deal_alerts (contact) VALUES (?)", (contact,))
    conn.commit()
    conn.close()
    return jsonify({"message": "Deal alert activated!"})


@app.route("/api/messages", methods=["GET", "POST"])
def support_messages_api():
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    if request.method == "POST":
        data = request.json or {}
        sender = (data.get("name") or "Guest").strip()
        msg = (data.get("message") or "").strip()
        if not msg:
            conn.close()
            return jsonify({"error": "Message required"}), 400
        conn.execute(
            "INSERT INTO support_messages (sender_name, message) VALUES (?, ?)",
            (sender, msg)
        )
        conn.commit()
    rows = conn.execute("SELECT id, sender_name, message, admin_reply, created_at FROM support_messages ORDER BY id DESC LIMIT 15").fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])


@app.route("/api/products", methods=["GET"])
def get_products():
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    rows = conn.execute("SELECT * FROM products ORDER BY id DESC").fetchall()
    rating_rows = conn.execute("""
        SELECT product_id, ROUND(AVG(rating), 1) AS avg_rating, COUNT(*) AS review_count
        FROM reviews GROUP BY product_id
    """).fetchall()
    conn.close()

    ratings_map = {
        r["product_id"]: {"avg": r["avg_rating"], "count": r["review_count"]}
        for r in rating_rows
    }

    products = []
    for r in rows:
        rm = ratings_map.get(r["id"], {"avg": 0, "count": 0})
        products.append({
            "id": r["id"],
            "sellerName": r["seller_name"] or "VibeMart Official",
            "name": r["name"],
            "category": r["category"],
            "price": r["price"],
            "oldPrice": r["old_price"],
            "discount": r["discount"],
            "stock": r["stock"],
            "description": r["description"] or "Premium quality product with fast delivery.",
            "img": r["img"],
            "avgRating": rm["avg"],
            "reviewCount": rm["count"]
        })
    return jsonify(products)


@app.route("/api/reviews/<int:pid>", methods=["GET", "POST"])
def product_reviews(pid):
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    if request.method == "POST":
        data = request.json or {}
        name = (data.get("name") or "").strip()
        comment = (data.get("comment") or "").strip()
        rating = int(data.get("rating", 5))
        rating = max(1, min(5, rating))
        if name and comment:
            conn.execute(
                "INSERT INTO reviews (product_id, reviewer_name, rating, comment) VALUES (?, ?, ?, ?)",
                (pid, name, rating, comment)
            )
            conn.commit()
    rows = conn.execute(
        "SELECT id, reviewer_name, rating, comment, created_at FROM reviews WHERE product_id = ? ORDER BY id DESC",
        (pid,)
    ).fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])


@app.route("/api/order", methods=["POST"])
def create_order():
    data = request.json or {}
    payment = data.get("payment", "COD")
    note = (data.get("note") or "").strip()
    total_amt = int(data["total"])
    comm_amt = round(total_amt * COMMISSION_RATE)
    seller_pay = total_amt - comm_amt

    conn = sqlite3.connect(DB_NAME)
    cur = conn.cursor()
    cur.execute(
        """INSERT INTO orders
           (customer_name, phone, address, note, payment_method, items, total_amount, commission_amount, seller_payout)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (data["name"], data["phone"], data["address"], note, payment, data["items"], total_amt, comm_amt, seller_pay)
    )
    order_id = cur.lastrowid
    for item in data.get("cartItems", []):
        pid = item.get("id")
        qty = int(item.get("qty", 1))
        if isinstance(pid, int):
            cur.execute(
                "UPDATE products SET stock = CASE WHEN stock - ? < 0 THEN 0 ELSE stock - ? END WHERE id = ?",
                (qty, qty, pid)
            )
    conn.commit()
    conn.close()
    return jsonify({
        "message": "Order saved successfully!",
        "orderId": order_id,
        "commission": comm_amt,
        "sellerPayout": seller_pay
    })


@app.route("/api/track", methods=["GET"])
def track_order():
    q = request.args.get("q", "").strip().lstrip("#")
    if not q:
        return jsonify([])
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    if q.isdigit():
        rows = conn.execute("SELECT * FROM orders WHERE id = ? OR phone LIKE ? ORDER BY id DESC", (int(q), f"%{q}%")).fetchall()
    else:
        rows = conn.execute("SELECT * FROM orders WHERE phone LIKE ? ORDER BY id DESC", (f"%{q}%",)).fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])


@app.route("/api/order/cancel/<int:oid>", methods=["POST"])
def cancel_order_customer(oid):
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    row = conn.execute("SELECT items, status FROM orders WHERE id = ?", (oid,)).fetchone()
    if not row:
        conn.close()
        return jsonify({"error": "Order not found"}), 404
    if row["status"] != "Pending":
        conn.close()
        return jsonify({"error": "Only Pending orders can be cancelled"}), 400
    for part in (row["items"] or "").split(","):
        m = re.match(r"^\s*(.+?)\s*\(x(\d+)\)\s*$", part.strip())
        if m:
            pname = m.group(1).strip()
            qty = int(m.group(2))
            conn.execute("UPDATE products SET stock = stock + ? WHERE name = ?", (qty, pname))
    conn.execute("DELETE FROM orders WHERE id = ?", (oid,))
    conn.commit()
    conn.close()
    return jsonify({"message": "Order cancelled and stock restored!"})


@app.route("/admin/login", methods=["GET", "POST"])
def admin_login():
    error = None
    if request.method == "POST":
        if request.form.get("password") == ADMIN_PASS:
            session["is_admin"] = True
            return redirect(url_for("admin"))
        error = "Galat password! Dobara try karein."
    return render_template("login.html", error=error)


@app.route("/admin/logout")
def admin_logout():
    session.pop("is_admin", None)
    return redirect(url_for("admin_login"))


@app.route("/admin")
@admin_required
def admin():
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    products = conn.execute("SELECT * FROM products ORDER BY id DESC").fetchall()
    bundles = conn.execute("SELECT * FROM combo_bundles ORDER BY id DESC").fetchall()
    orders = conn.execute("SELECT * FROM orders ORDER BY id DESC").fetchall()
    alerts = conn.execute("SELECT * FROM deal_alerts ORDER BY id DESC").fetchall()
    messages = conn.execute("SELECT * FROM support_messages ORDER BY id DESC").fetchall()
    seller_rows = conn.execute("SELECT id, name, email, payout_status, payout_account, created_at FROM users ORDER BY id DESC").fetchall()

    sellers_summary = []
    for s in seller_rows:
        e, _ = get_seller_orders_and_earnings(conn, s["id"])
        p_count = conn.execute("SELECT COUNT(*) FROM products WHERE seller_id = ?", (s["id"],)).fetchone()[0]
        sellers_summary.append({
            "id": s["id"],
            "name": s["name"],
            "email": s["email"],
            "payout_status": s["payout_status"] or "Unpaid",
            "payout_account": s["payout_account"] or "Not set",
            "product_count": p_count,
            "gross_sales": e["gross_sales"],
            "commission": e["commission"],
            "net_payout": e["net_payout"]
        })

    settings = get_settings_row()
    total_revenue = sum(o["total_amount"] for o in orders)
    total_commission = sum(
        (o["commission_amount"] if o["commission_amount"] else round(o["total_amount"] * COMMISSION_RATE))
        for o in orders
    )
    pending_count = sum(1 for o in orders if o["status"] != "Delivered")
    conn.close()
    return render_template(
        "admin.html",
        products=products,
        bundles=bundles,
        orders=orders,
        alerts=alerts,
        messages=messages,
        sellers=sellers_summary,
        settings=settings,
        total_revenue=total_revenue,
        total_commission=total_commission,
        total_orders=len(orders),
        pending_count=pending_count
    )


@app.route("/admin/add-bundle", methods=["POST"])
@admin_required
def add_bundle():
    title = request.form["title"].strip()
    items_summary = request.form["items_summary"].strip()
    combo_price = int(request.form["combo_price"])
    original_price = int(request.form["original_price"])
    savings_badge = (request.form.get("savings_badge") or "").strip()
    if not savings_badge:
        diff = max(0, original_price - combo_price)
        savings_badge = f"Save Rs. {diff}" if diff > 0 else "Combo Deal"
    img = (request.form.get("img") or "https://images.unsplash.com/photo-1596462502278-27bfdc403348?w=500").strip()

    conn = sqlite3.connect(DB_NAME)
    conn.execute(
        "INSERT INTO combo_bundles (title, items_summary, combo_price, original_price, savings_badge, img, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)",
        (title, items_summary, combo_price, original_price, savings_badge, img)
    )
    conn.commit()
    conn.close()
    return redirect(url_for("admin"))


@app.route("/admin/delete-bundle/<int:bid>")
@admin_required
def delete_bundle(bid):
    conn = sqlite3.connect(DB_NAME)
    conn.execute("DELETE FROM combo_bundles WHERE id = ?", (bid,))
    conn.commit()
    conn.close()
    return redirect(url_for("admin"))


@app.route("/admin/message/reply/<int:mid>", methods=["POST"])
@admin_required
def reply_support_message(mid):
    reply_text = (request.form.get("admin_reply") or "").strip()
    conn = sqlite3.connect(DB_NAME)
    conn.execute("UPDATE support_messages SET admin_reply = ? WHERE id = ?", (reply_text, mid))
    conn.commit()
    conn.close()
    return redirect(url_for("admin"))


@app.route("/admin/message/delete/<int:mid>")
@admin_required
def delete_support_message(mid):
    conn = sqlite3.connect(DB_NAME)
    conn.execute("DELETE FROM support_messages WHERE id = ?", (mid,))
    conn.commit()
    conn.close()
    return redirect(url_for("admin"))


@app.route("/admin/clone-product/<int:pid>")
@admin_required
def clone_product(pid):
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    p = conn.execute("SELECT * FROM products WHERE id = ?", (pid,)).fetchone()
    if p:
        conn.execute(
            "INSERT INTO products (seller_id, seller_name, name, category, price, old_price, discount, stock, description, img) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (p["seller_id"], p["seller_name"], f"{p['name']} (Copy)", p["category"], p["price"], p["old_price"], p["discount"], p["stock"], p["description"], p["img"])
        )
        conn.commit()
    conn.close()
    return redirect(url_for("admin"))


@app.route("/admin/seller/toggle-payout/<int:uid>")
@admin_required
def toggle_seller_payout(uid):
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    row = conn.execute("SELECT payout_status FROM users WHERE id = ?", (uid,)).fetchone()
    if row:
        new_st = "Paid" if (row["payout_status"] or "Unpaid") != "Paid" else "Unpaid"
        conn.execute("UPDATE users SET payout_status = ? WHERE id = ?", (new_st, uid))
        conn.commit()
    conn.close()
    return redirect(url_for("admin"))


@app.route("/admin/export-orders")
@admin_required
def export_orders_csv():
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    orders = conn.execute("SELECT * FROM orders ORDER BY id DESC").fetchall()
    conn.close()

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Order ID", "Customer Name", "Phone", "Address", "Note", "Payment", "Items", "Total Amount", "10% Commission", "Status"])
    for o in orders:
        comm = o["commission_amount"] if o["commission_amount"] else round(o["total_amount"] * COMMISSION_RATE)
        writer.writerow([o["id"], o["customer_name"], o["phone"], o["address"], o["note"], o["payment_method"], o["items"], o["total_amount"], comm, o["status"]])

    return Response(
        output.getvalue(),
        mimetype="text/csv",
        headers={"Content-Disposition": "attachment;filename=vibemart_orders.csv"}
    )


@app.route("/admin/save-settings", methods=["POST"])
@admin_required
def save_settings():
    jc_num = request.form["jazzcash_number"].strip()
    jc_title = request.form["jazzcash_title"].strip()
    wa_num = "".join(ch for ch in request.form["whatsapp_number"] if ch.isdigit())
    conn = sqlite3.connect(DB_NAME)
    conn.execute(
        "UPDATE store_settings SET jazzcash_number = ?, jazzcash_title = ?, whatsapp_number = ? WHERE id = 1",
        (jc_num, jc_title, wa_num)
    )
    conn.commit()
    conn.close()
    return redirect(url_for("admin"))


@app.route("/admin/add-product", methods=["POST"])
@admin_required
def add_product():
    name = request.form["name"].strip()
    category = request.form["category"].strip()
    price = int(request.form["price"])
    old_price = int(request.form["old_price"])
    stock = int(request.form.get("stock", 15))
    description = request.form.get("description", "Premium quality product with fast nationwide delivery.").strip()
    img = request.form["img"].strip()
    off = round(((old_price - price) / old_price) * 100) if old_price > price else 0
    discount = f"{off}% OFF" if off > 0 else "NEW"

    conn = sqlite3.connect(DB_NAME)
    conn.execute(
        "INSERT INTO products (seller_name, name, category, price, old_price, discount, stock, description, img) VALUES ('VibeMart Official', ?, ?, ?, ?, ?, ?, ?, ?)",
        (name, category, price, old_price, discount, stock, description, img)
    )
    conn.commit()
    conn.close()
    return redirect(url_for("admin"))


@app.route("/admin/delete-product/<int:pid>")
@admin_required
def delete_product(pid):
    conn = sqlite3.connect(DB_NAME)
    conn.execute("DELETE FROM products WHERE id = ?", (pid,))
    conn.commit()
    conn.close()
    return redirect(url_for("admin"))


@app.route("/admin/order/status/<int:oid>", methods=["POST"])
@admin_required
def update_order_status(oid):
    status = (request.form.get("status") or "Pending").strip()
    conn = sqlite3.connect(DB_NAME)
    conn.execute("UPDATE orders SET status = ? WHERE id = ?", (status, oid))
    conn.commit()
    conn.close()
    return redirect(url_for("admin"))


if __name__ == "__main__":
    app.run(debug=True)