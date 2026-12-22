import mysql from 'mysql2/promise';

/**
 * Pure MySQL repository using mysql2/promise with parameterized queries ONLY.
 * Zero string-concatenated SQL anywhere in this module.
 */
export async function createMysqlStore({ host, port, user, password, database }) {
  const pool = mysql.createPool({
    host,
    port: port || 3306,
    user,
    password,
    database,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    decimalNumbers: true,
  });

  // Verify live connection
  const conn = await pool.getConnection();
  conn.release();

  async function hydrateCombos(comboRows) {
    if (!comboRows.length) return [];
    const [itemsRows] = await pool.execute(
      `SELECT ci.combo_id, ci.product_id, ci.quantity, p.title, p.price, p.unit_label, p.image_url
       FROM combo_items ci
       JOIN products p ON p.id = ci.product_id`
    );
    return comboRows.map((c) => {
      const items = itemsRows
        .filter((i) => Number(i.combo_id) === Number(c.id))
        .map((i) => ({
          product_id: Number(i.product_id),
          title: i.title,
          price: Number(i.price),
          unit_label: i.unit_label,
          image_url: i.image_url,
          quantity: Number(i.quantity),
        }));
      const originalPrice = items.reduce((s, i) => s + i.price * i.quantity, 0);
      return {
        ...c,
        items,
        original_price: Math.round(originalPrice * 100) / 100,
        savings: Math.max(0, Math.round((originalPrice - Number(c.combo_price)) * 100) / 100),
      };
    });
  }

  async function hydrateOrder(order) {
    if (!order) return null;
    const [items] = await pool.execute(
      `SELECT id, order_id, item_type, product_id, combo_id, title, unit_price, quantity, line_total
       FROM order_items WHERE order_id = ?`,
      [order.id]
    );
    const [history] = await pool.execute(
      `SELECT id, order_id, status, note, changed_by, created_at
       FROM order_status_history WHERE order_id = ? ORDER BY created_at ASC`,
      [order.id]
    );
    return { ...order, items, history };
  }

  return {
    engine: 'mysql',

    async getSettings() {
      const [rows] = await pool.execute('SELECT setting_key, setting_value FROM settings');
      const map = {};
      for (const r of rows) map[r.setting_key] = r.setting_value;
      return map;
    },

    async updateSettings(updates) {
      for (const [key, val] of Object.entries(updates)) {
        await pool.execute(
          `INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)
           ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
          [key, String(val ?? '')]
        );
      }
      return this.getSettings();
    },

    async listNavLinks({ includeInactive = false } = {}) {
      const [rows] = includeInactive
        ? await pool.execute('SELECT id, label, href, sort_order, is_active FROM nav_links ORDER BY sort_order ASC')
        : await pool.execute('SELECT id, label, href, sort_order, is_active FROM nav_links WHERE is_active = 1 ORDER BY sort_order ASC');
      return rows;
    },

    async replaceNavLinks(links) {
      const cx = await pool.getConnection();
      try {
        await cx.beginTransaction();
        await cx.execute('DELETE FROM nav_links');
        for (let i = 0; i < links.length; i += 1) {
          const l = links[i];
          await cx.execute(
            'INSERT INTO nav_links (label, href, sort_order, is_active) VALUES (?, ?, ?, ?)',
            [String(l.label), String(l.href), Number(l.sort_order ?? i + 1), l.is_active ? 1 : 0]
          );
        }
        await cx.commit();
      } catch (err) {
        await cx.rollback();
        throw err;
      } finally {
        cx.release();
      }
      return this.listNavLinks({ includeInactive: true });
    },

    async countAdmins() {
      const [rows] = await pool.execute('SELECT COUNT(*) AS total FROM admins');
      return Number(rows[0]?.total || 0);
    },

    async findAdminByEmail(email) {
      const [rows] = await pool.execute('SELECT * FROM admins WHERE LOWER(email) = LOWER(?) LIMIT 1', [email]);
      return rows[0] || null;
    },

    async findAdminById(id) {
      const [rows] = await pool.execute('SELECT * FROM admins WHERE id = ? LIMIT 1', [id]);
      return rows[0] || null;
    },

    async createAdmin({ name, email, password_hash, role = 'super_admin' }) {
      const [res] = await pool.execute(
        'INSERT INTO admins (name, email, password_hash, role, is_active) VALUES (?, ?, ?, ?, 1)',
        [name, email.toLowerCase(), password_hash, role]
      );
      return this.findAdminById(res.insertId);
    },

    async updateAdminLoginTime(id) {
      await pool.execute('UPDATE admins SET last_login_at = NOW() WHERE id = ?', [id]);
    },

    async findUserByPhoneOrEmail(identifier) {
      const clean = String(identifier || '').trim();
      const [rows] = await pool.execute(
        'SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR phone = ? LIMIT 1',
        [clean, clean]
      );
      return rows[0] || null;
    },

    async findUserById(id) {
      const [rows] = await pool.execute('SELECT * FROM users WHERE id = ? LIMIT 1', [id]);
      return rows[0] || null;
    },

    async createUser({ name, phone, email, password_hash }) {
      const [res] = await pool.execute(
        'INSERT INTO users (name, phone, email, password_hash, is_active) VALUES (?, ?, ?, ?, 1)',
        [name, phone, email || null, password_hash]
      );
      return this.findUserById(res.insertId);
    },

    async updateUser(id, fields) {
      const allowed = ['name', 'phone', 'email', 'password_hash', 'reset_token_hash', 'reset_token_expires_at', 'is_active'];
      const entries = Object.entries(fields).filter(([k]) => allowed.includes(k));
      if (!entries.length) return this.findUserById(id);
      const setClause = entries.map(([k]) => `${k} = ?`).join(', ');
      const values = entries.map(([, v]) => v);
      await pool.execute(`UPDATE users SET ${setClause} WHERE id = ?`, [...values, id]);
      return this.findUserById(id);
    },

    async listUsersWithStats() {
      const [rows] = await pool.execute(
        `SELECT u.id, u.name, u.phone, u.email, u.is_active, u.created_at,
                COUNT(o.id) AS order_count,
                COALESCE(SUM(CASE WHEN o.status <> 'Cancelled' THEN o.grand_total ELSE 0 END), 0) AS total_spent,
                MAX(o.created_at) AS last_order_at
         FROM users u
         LEFT JOIN orders o ON o.user_id = u.id
         GROUP BY u.id
         ORDER BY u.created_at DESC`
      );
      return rows;
    },

    async countUsers() {
      const [rows] = await pool.execute('SELECT COUNT(*) AS cnt FROM users');
      return Number(rows[0]?.cnt || 0);
    },

    async listAddressesByUser(userId) {
      const [rows] = await pool.execute(
        'SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC',
        [userId]
      );
      return rows;
    },

    async createAddress(addr) {
      if (addr.is_default) {
        await pool.execute('UPDATE addresses SET is_default = 0 WHERE user_id = ?', [addr.user_id]);
      }
      const [res] = await pool.execute(
        `INSERT INTO addresses (user_id, label, recipient_name, recipient_phone, address_line, landmark, city, pincode, latitude, longitude, is_default)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          addr.user_id,
          addr.label,
          addr.recipient_name || null,
          addr.recipient_phone || null,
          addr.address_line,
          addr.landmark || null,
          addr.city || 'Madurai',
          addr.pincode,
          addr.latitude,
          addr.longitude,
          addr.is_default ? 1 : 0,
        ]
      );
      const [rows] = await pool.execute('SELECT * FROM addresses WHERE id = ?', [res.insertId]);
      return rows[0];
    },

    async updateAddress(id, userId, fields) {
      if (fields.is_default) {
        await pool.execute('UPDATE addresses SET is_default = 0 WHERE user_id = ?', [userId]);
      }
      const allowed = ['label', 'recipient_name', 'recipient_phone', 'address_line', 'landmark', 'city', 'pincode', 'latitude', 'longitude', 'is_default'];
      const entries = Object.entries(fields).filter(([k]) => allowed.includes(k));
      if (!entries.length) return null;
      const setClause = entries.map(([k]) => `${k} = ?`).join(', ');
      await pool.execute(`UPDATE addresses SET ${setClause} WHERE id = ? AND user_id = ?`, [
        ...entries.map(([, v]) => v),
        id,
        userId,
      ]);
      const [rows] = await pool.execute('SELECT * FROM addresses WHERE id = ? AND user_id = ?', [id, userId]);
      return rows[0] || null;
    },

    async deleteAddress(id, userId) {
      const [res] = await pool.execute('DELETE FROM addresses WHERE id = ? AND user_id = ?', [id, userId]);
      return res.affectedRows > 0;
    },

    async listCategories({ includeInactive = false } = {}) {
      const [rows] = await pool.execute(
        `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_active = 1) AS product_count
         FROM categories c
         ${includeInactive ? '' : 'WHERE c.is_active = 1'}
         ORDER BY c.sort_order ASC, c.id ASC`
      );
      return rows;
    },

    async createCategory(cat) {
      const [res] = await pool.execute(
        'INSERT INTO categories (slug, title, description, image_url, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?)',
        [cat.slug, cat.title, cat.description || '', cat.image_url || '', Number(cat.sort_order || 0), cat.is_active ? 1 : 0]
      );
      const [rows] = await pool.execute('SELECT * FROM categories WHERE id = ?', [res.insertId]);
      return rows[0];
    },

    async updateCategory(id, fields) {
      const allowed = ['slug', 'title', 'description', 'image_url', 'sort_order', 'is_active'];
      const entries = Object.entries(fields).filter(([k]) => allowed.includes(k));
      if (!entries.length) return null;
      const setClause = entries.map(([k]) => `${k} = ?`).join(', ');
      await pool.execute(`UPDATE categories SET ${setClause} WHERE id = ?`, [...entries.map(([, v]) => v), id]);
      const [rows] = await pool.execute('SELECT * FROM categories WHERE id = ?', [id]);
      return rows[0] || null;
    },

    async deleteCategory(id) {
      const [cnt] = await pool.execute('SELECT COUNT(*) AS c FROM products WHERE category_id = ?', [id]);
      if (Number(cnt[0]?.c || 0) > 0) {
        const err = new Error('Cannot delete a category that still contains products.');
        err.status = 409;
        throw err;
      }
      const [res] = await pool.execute('DELETE FROM categories WHERE id = ?', [id]);
      return res.affectedRows > 0;
    },

    async listProducts({ includeInactive = false, categorySlug = '', search = '', featuredOnly = false } = {}) {
      const conditions = [];
      const params = [];
      if (!includeInactive) conditions.push('p.is_active = 1');
      if (featuredOnly) conditions.push('p.is_featured = 1');
      if (categorySlug && categorySlug !== 'all') {
        conditions.push('c.slug = ?');
        params.push(categorySlug);
      }
      if (search && String(search).trim()) {
        const like = `%${String(search).trim()}%`;
        conditions.push('(p.title LIKE ? OR p.description LIKE ? OR c.title LIKE ?)');
        params.push(like, like, like);
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const [rows] = await pool.execute(
        `SELECT p.*, c.title AS category_title, c.slug AS category_slug,
                COALESCE(i.daily_stock, 0) AS daily_stock,
                COALESCE(i.low_stock_threshold, 10) AS low_stock_threshold,
                i.restocked_date
         FROM products p
         JOIN categories c ON c.id = p.category_id
         LEFT JOIN inventory i ON i.product_id = p.id
         ${where}
         ORDER BY p.sort_order ASC, p.id ASC`,
        params
      );
      return rows;
    },

    async getProductById(id) {
      const [rows] = await pool.execute(
        `SELECT p.*, c.title AS category_title, c.slug AS category_slug,
                COALESCE(i.daily_stock, 0) AS daily_stock,
                COALESCE(i.low_stock_threshold, 10) AS low_stock_threshold,
                i.restocked_date
         FROM products p
         JOIN categories c ON c.id = p.category_id
         LEFT JOIN inventory i ON i.product_id = p.id
         WHERE p.id = ? LIMIT 1`,
        [id]
      );
      return rows[0] || null;
    },

    async createProduct(prod) {
      const [res] = await pool.execute(
        `INSERT INTO products (category_id, slug, title, description, image_url, price, unit_label, is_veg, is_featured, is_available, is_active, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          prod.category_id,
          prod.slug,
          prod.title,
          prod.description,
          prod.image_url || '',
          prod.price,
          prod.unit_label || 'Pack of 5',
          prod.is_veg ?? 1,
          prod.is_featured ?? 0,
          prod.is_available ?? 1,
          prod.is_active ?? 1,
          prod.sort_order ?? 10,
        ]
      );
      await pool.execute(
        'INSERT INTO inventory (product_id, daily_stock, low_stock_threshold, restocked_date) VALUES (?, ?, ?, CURRENT_DATE)',
        [res.insertId, Number(prod.daily_stock ?? 20), Number(prod.low_stock_threshold ?? 10)]
      );
      return this.getProductById(res.insertId);
    },

    async updateProduct(id, fields) {
      const { daily_stock, low_stock_threshold, ...rest } = fields;
      const allowed = ['category_id', 'slug', 'title', 'description', 'image_url', 'price', 'unit_label', 'is_veg', 'is_featured', 'is_available', 'is_active', 'sort_order'];
      const entries = Object.entries(rest).filter(([k]) => allowed.includes(k));
      if (entries.length) {
        const setClause = entries.map(([k]) => `${k} = ?`).join(', ');
        await pool.execute(`UPDATE products SET ${setClause} WHERE id = ?`, [...entries.map(([, v]) => v), id]);
      }
      if (daily_stock !== undefined || low_stock_threshold !== undefined) {
        await pool.execute(
          `INSERT INTO inventory (product_id, daily_stock, low_stock_threshold, restocked_date)
           VALUES (?, ?, ?, CURRENT_DATE)
           ON DUPLICATE KEY UPDATE
             daily_stock = COALESCE(?, daily_stock),
             low_stock_threshold = COALESCE(?, low_stock_threshold),
             restocked_date = CURRENT_DATE`,
          [
            id,
            daily_stock ?? 0,
            low_stock_threshold ?? 10,
            daily_stock ?? null,
            low_stock_threshold ?? null,
          ]
        );
      }
      return this.getProductById(id);
    },

    async deleteProduct(id) {
      const [res] = await pool.execute('DELETE FROM products WHERE id = ?', [id]);
      return res.affectedRows > 0;
    },

    async updateInventory(productId, { daily_stock, low_stock_threshold, is_available }) {
      if (daily_stock !== undefined || low_stock_threshold !== undefined) {
        await pool.execute(
          `INSERT INTO inventory (product_id, daily_stock, low_stock_threshold, restocked_date)
           VALUES (?, ?, ?, CURRENT_DATE)
           ON DUPLICATE KEY UPDATE
             daily_stock = COALESCE(?, daily_stock),
             low_stock_threshold = COALESCE(?, low_stock_threshold),
             restocked_date = CURRENT_DATE`,
          [
            productId,
            daily_stock ?? 0,
            low_stock_threshold ?? 10,
            daily_stock ?? null,
            low_stock_threshold ?? null,
          ]
        );
      }
      if (is_available !== undefined) {
        await pool.execute('UPDATE products SET is_available = ? WHERE id = ?', [is_available ? 1 : 0, productId]);
      }
      return this.getProductById(productId);
    },

    async listOffers({ includeInactive = false } = {}) {
      const [rows] = includeInactive
        ? await pool.execute('SELECT * FROM offers ORDER BY id DESC')
        : await pool.execute('SELECT * FROM offers WHERE is_active = 1 ORDER BY id DESC');
      return rows;
    },

    async createOffer(o) {
      const [res] = await pool.execute(
        `INSERT INTO offers (code, title, description, image_url, discount_type, discount_value, min_order_amount, max_discount_amount, valid_from, valid_until, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [o.code, o.title, o.description || '', o.image_url || '', o.discount_type, o.discount_value, o.min_order_amount, o.max_discount_amount ?? null, o.valid_from, o.valid_until, o.is_active ? 1 : 0]
      );
      const [rows] = await pool.execute('SELECT * FROM offers WHERE id = ?', [res.insertId]);
      return rows[0];
    },

    async updateOffer(id, fields) {
      const allowed = ['code', 'title', 'description', 'image_url', 'discount_type', 'discount_value', 'min_order_amount', 'max_discount_amount', 'valid_from', 'valid_until', 'is_active'];
      const entries = Object.entries(fields).filter(([k]) => allowed.includes(k));
      if (!entries.length) return null;
      const setClause = entries.map(([k]) => `${k} = ?`).join(', ');
      await pool.execute(`UPDATE offers SET ${setClause} WHERE id = ?`, [...entries.map(([, v]) => v), id]);
      const [rows] = await pool.execute('SELECT * FROM offers WHERE id = ?', [id]);
      return rows[0] || null;
    },

    async deleteOffer(id) {
      const [res] = await pool.execute('DELETE FROM offers WHERE id = ?', [id]);
      return res.affectedRows > 0;
    },

    async listCombos({ includeInactive = false } = {}) {
      const [rows] = includeInactive
        ? await pool.execute('SELECT * FROM combos ORDER BY id DESC')
        : await pool.execute('SELECT * FROM combos WHERE is_active = 1 ORDER BY id DESC');
      return hydrateCombos(rows);
    },

    async createCombo({ items = [], ...c }) {
      const cx = await pool.getConnection();
      let comboId;
      try {
        await cx.beginTransaction();
        const [res] = await cx.execute(
          'INSERT INTO combos (slug, title, description, image_url, combo_price, is_featured, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [c.slug, c.title, c.description || '', c.image_url || '', c.combo_price, c.is_featured ? 1 : 0, c.is_active ? 1 : 0]
        );
        comboId = res.insertId;
        for (const item of items) {
          await cx.execute('INSERT INTO combo_items (combo_id, product_id, quantity) VALUES (?, ?, ?)', [
            comboId,
            Number(item.product_id),
            Math.max(1, Number(item.quantity || 1)),
          ]);
        }
        await cx.commit();
      } catch (err) {
        await cx.rollback();
        throw err;
      } finally {
        cx.release();
      }
      const [rows] = await pool.execute('SELECT * FROM combos WHERE id = ?', [comboId]);
      const hydrated = await hydrateCombos(rows);
      return hydrated[0];
    },

    async updateCombo(id, { items, ...fields }) {
      const cx = await pool.getConnection();
      try {
        await cx.beginTransaction();
        const allowed = ['slug', 'title', 'description', 'image_url', 'combo_price', 'is_featured', 'is_active'];
        const entries = Object.entries(fields).filter(([k]) => allowed.includes(k));
        if (entries.length) {
          const setClause = entries.map(([k]) => `${k} = ?`).join(', ');
          await cx.execute(`UPDATE combos SET ${setClause} WHERE id = ?`, [...entries.map(([, v]) => v), id]);
        }
        if (Array.isArray(items)) {
          await cx.execute('DELETE FROM combo_items WHERE combo_id = ?', [id]);
          for (const item of items) {
            await cx.execute('INSERT INTO combo_items (combo_id, product_id, quantity) VALUES (?, ?, ?)', [
              id,
              Number(item.product_id),
              Math.max(1, Number(item.quantity || 1)),
            ]);
          }
        }
        await cx.commit();
      } catch (err) {
        await cx.rollback();
        throw err;
      } finally {
        cx.release();
      }
      const [rows] = await pool.execute('SELECT * FROM combos WHERE id = ?', [id]);
      const hydrated = await hydrateCombos(rows);
      return hydrated[0] || null;
    },

    async deleteCombo(id) {
      const [res] = await pool.execute('DELETE FROM combos WHERE id = ?', [id]);
      return res.affectedRows > 0;
    },

    async getUserCart(userId) {
      const [rows] = await pool.execute(
        `SELECT c.item_type, c.product_id, c.combo_id, c.quantity,
                COALESCE(p.title, co.title) AS title,
                COALESCE(p.price, co.combo_price) AS price,
                COALESCE(p.image_url, co.image_url) AS image_url
         FROM carts c
         LEFT JOIN products p ON p.id = c.product_id
         LEFT JOIN combos co ON co.id = c.combo_id
         WHERE c.user_id = ?`,
        [userId]
      );
      return rows.map((r) => ({
        item_type: r.item_type,
        id: r.item_type === 'combo' ? r.combo_id : r.product_id,
        product_id: r.product_id,
        combo_id: r.combo_id,
        title: r.title,
        price: Number(r.price),
        image_url: r.image_url,
        quantity: Number(r.quantity),
      }));
    },

    async saveUserCart(userId, items) {
      const cx = await pool.getConnection();
      try {
        await cx.beginTransaction();
        await cx.execute('DELETE FROM carts WHERE user_id = ?', [userId]);
        for (const item of items || []) {
          const qty = Math.max(1, Math.min(50, Number.parseInt(item.quantity, 10) || 1));
          if (item.item_type === 'combo') {
            await cx.execute(
              'INSERT INTO carts (user_id, item_type, product_id, combo_id, quantity) VALUES (?, "combo", NULL, ?, ?)',
              [userId, Number(item.combo_id || item.id), qty]
            );
          } else {
            await cx.execute(
              'INSERT INTO carts (user_id, item_type, product_id, combo_id, quantity) VALUES (?, "product", ?, NULL, ?)',
              [userId, Number(item.product_id || item.id), qty]
            );
          }
        }
        await cx.commit();
      } catch (err) {
        await cx.rollback();
        throw err;
      } finally {
        cx.release();
      }
      return this.getUserCart(userId);
    },

    async createOrder({ order, items, initialNote = 'Order placed via website.' }) {
      const cx = await pool.getConnection();
      let orderId;
      try {
        await cx.beginTransaction();
        const [res] = await cx.execute(
          `INSERT INTO orders (
            order_code, user_id, customer_name, customer_phone, customer_email,
            delivery_address, delivery_landmark, delivery_pincode, delivery_lat, delivery_lng,
            distance_km, billed_distance_km, subtotal, offer_id, offer_code,
            discount_amount, delivery_fee, grand_total, payment_method, payment_status, status, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            order.order_code,
            order.user_id || null,
            order.customer_name,
            order.customer_phone,
            order.customer_email || null,
            order.delivery_address,
            order.delivery_landmark || null,
            order.delivery_pincode || null,
            order.delivery_lat,
            order.delivery_lng,
            order.distance_km,
            order.billed_distance_km,
            order.subtotal,
            order.offer_id || null,
            order.offer_code || null,
            order.discount_amount,
            order.delivery_fee,
            order.grand_total,
            order.payment_method || 'COD',
            order.payment_status || 'pending',
            order.status || 'Placed',
            order.notes || null,
          ]
        );
        orderId = res.insertId;

        for (const item of items) {
          await cx.execute(
            `INSERT INTO order_items (order_id, item_type, product_id, combo_id, title, unit_price, quantity, line_total)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [orderId, item.item_type, item.product_id || null, item.combo_id || null, item.title, item.unit_price, item.quantity, item.line_total]
          );
          if (item.item_type === 'product' && item.product_id) {
            await cx.execute(
              'UPDATE inventory SET daily_stock = GREATEST(0, daily_stock - ?) WHERE product_id = ?',
              [item.quantity, item.product_id]
            );
          }
        }

        await cx.execute(
          'INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, ?, ?, ?)',
          [orderId, order.status || 'Placed', initialNote, order.user_id ? order.customer_name : 'Guest']
        );
        await cx.commit();
      } catch (err) {
        await cx.rollback();
        throw err;
      } finally {
        cx.release();
      }
      return this.getOrderById(orderId);
    },

    async getOrderByCode(orderCode) {
      const [rows] = await pool.execute('SELECT * FROM orders WHERE order_code = ? LIMIT 1', [orderCode]);
      return hydrateOrder(rows[0] || null);
    },

    async getOrderById(id) {
      const [rows] = await pool.execute('SELECT * FROM orders WHERE id = ? LIMIT 1', [id]);
      return hydrateOrder(rows[0] || null);
    },

    async listOrdersByUser(userId) {
      const [rows] = await pool.execute('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC', [userId]);
      return Promise.all(rows.map(hydrateOrder));
    },

    async listOrders({ status = '', from = '', to = '' } = {}) {
      const conds = [];
      const params = [];
      if (status && status !== 'all') {
        conds.push('status = ?');
        params.push(status);
      }
      if (from) {
        conds.push('DATE(created_at) >= ?');
        params.push(from);
      }
      if (to) {
        conds.push('DATE(created_at) <= ?');
        params.push(to);
      }
      const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
      const [rows] = await pool.execute(`SELECT * FROM orders ${where} ORDER BY created_at DESC`, params);
      return Promise.all(rows.map(hydrateOrder));
    },

    async getOrdersPollSnapshot() {
      const [[summaryRows], [placedRows]] = await Promise.all([
        pool.execute('SELECT COUNT(*) AS totalCount, COALESCE(MAX(id), 0) AS latestOrderId, MAX(updated_at) AS latestUpdatedAt FROM orders'),
        pool.execute(
          `SELECT id, order_code, customer_name, grand_total, status, created_at, updated_at
           FROM orders
           WHERE status = 'Placed'
           ORDER BY id DESC
           LIMIT 50`
        ),
      ]);
      const summary = summaryRows[0] || {};
      return {
        totalCount: Number(summary.totalCount || 0),
        latestOrderId: Number(summary.latestOrderId || 0),
        latestUpdatedAt: summary.latestUpdatedAt ? new Date(summary.latestUpdatedAt).toISOString() : '',
        placedOrders: placedRows || [],
      };
    },

    async updateOrderStatus(id, { status, note, changedBy }) {
      await pool.execute(
        `UPDATE orders
         SET status = ?, payment_status = CASE WHEN ? = 'Delivered' AND payment_method = 'COD' THEN 'paid' ELSE payment_status END
         WHERE id = ?`,
        [status, status, id]
      );
      await pool.execute(
        'INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, ?, ?, ?)',
        [id, status, note || `Status updated to ${status}.`, changedBy || 'Admin']
      );
      return this.getOrderById(id);
    },

    async updateOrderTracking(id, { driver_name, driver_phone, rider_lat, rider_lng, estimated_minutes }) {
      const sets = ['location_updated_at = NOW()'];
      const params = [];
      if (driver_name !== undefined) {
        sets.push('driver_name = ?');
        params.push(driver_name || null);
      }
      if (driver_phone !== undefined) {
        sets.push('driver_phone = ?');
        params.push(driver_phone || null);
      }
      if (rider_lat !== undefined && rider_lat !== null && rider_lat !== '') {
        sets.push('rider_lat = ?');
        params.push(Number(rider_lat));
      }
      if (rider_lng !== undefined && rider_lng !== null && rider_lng !== '') {
        sets.push('rider_lng = ?');
        params.push(Number(rider_lng));
      }
      if (estimated_minutes !== undefined && estimated_minutes !== null && estimated_minutes !== '') {
        sets.push('estimated_minutes = ?');
        params.push(Math.max(1, Number.parseInt(estimated_minutes, 10)));
      }
      params.push(id);
      await pool.execute(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`, params);
      return this.getOrderById(id);
    },
  };
}
