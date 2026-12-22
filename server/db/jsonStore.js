import fs from 'fs';
import path from 'path';
import { createInitialSeedData } from './seedData.js';

const DATA_DIR = process.env.VERCEL
  ? path.join('/tmp', 'ammachi-data')
  : path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'ammachi-store.json');

export function createJsonStore() {
  let state = null;

  function ensureLoaded() {
    if (state) return state;
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_PATH)) {
      try {
        state = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
        if (Array.isArray(state.nav_links) && !state.nav_links.some((l) => l.href === '/track.html')) {
          const aboutLink = state.nav_links.find((l) => l.href === '/about.html');
          const trackOrderSort = aboutLink ? Number(aboutLink.sort_order) : state.nav_links.length + 1;
          if (aboutLink) aboutLink.sort_order = trackOrderSort + 1;
          state.nav_links.push({
            id: nextId('nav_links'),
            label: 'Track Order',
            href: '/track.html',
            sort_order: trackOrderSort,
            is_active: 1,
          });
          persist();
        }
        return state;
      } catch {
        // Re-seed if corrupted
      }
    }
    state = createInitialSeedData();
    persist();
    return state;
  }

  function persist() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmpPath, STORE_PATH);
  }

  function nextId(table) {
    const data = ensureLoaded();
    const current = data.meta.nextIds[table] || 1;
    data.meta.nextIds[table] = current + 1;
    return current;
  }

  function hydrateProduct(p, data) {
    const cat = data.categories.find((c) => Number(c.id) === Number(p.category_id));
    const inv = data.inventory.find((i) => Number(i.product_id) === Number(p.id));
    return {
      ...p,
      category_title: cat?.title || 'Uncategorized',
      category_slug: cat?.slug || 'other',
      daily_stock: inv ? Number(inv.daily_stock) : 0,
      low_stock_threshold: inv ? Number(inv.low_stock_threshold) : 10,
      restocked_date: inv?.restocked_date || new Date().toISOString().slice(0, 10),
    };
  }

  function hydrateCombo(c, data) {
    const items = data.combo_items
      .filter((ci) => Number(ci.combo_id) === Number(c.id))
      .map((ci) => {
        const prod = data.products.find((p) => Number(p.id) === Number(ci.product_id));
        return prod
          ? {
              product_id: prod.id,
              title: prod.title,
              price: Number(prod.price),
              unit_label: prod.unit_label,
              image_url: prod.image_url,
              quantity: Number(ci.quantity),
            }
          : null;
      })
      .filter(Boolean);
    const originalPrice = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    return {
      ...c,
      items,
      original_price: Math.round(originalPrice * 100) / 100,
      savings: Math.max(0, Math.round((originalPrice - Number(c.combo_price)) * 100) / 100),
    };
  }

  function hydrateOrder(o, data) {
    const items = data.order_items.filter((i) => Number(i.order_id) === Number(o.id));
    const history = data.order_status_history
      .filter((h) => Number(h.order_id) === Number(o.id))
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    return { ...o, items, history };
  }

  return {
    engine: 'json',

    async getSettings() {
      const data = ensureLoaded();
      return { ...data.settings };
    },

    async updateSettings(updates) {
      const data = ensureLoaded();
      for (const [key, val] of Object.entries(updates)) {
        data.settings[key] = String(val ?? '');
      }
      persist();
      return { ...data.settings };
    },

    async listNavLinks({ includeInactive = false } = {}) {
      const data = ensureLoaded();
      return data.nav_links
        .filter((l) => includeInactive || Number(l.is_active) === 1)
        .sort((a, b) => Number(a.sort_order) - Number(b.sort_order))
        .map((l) => ({ ...l }));
    },

    async replaceNavLinks(links) {
      const data = ensureLoaded();
      data.nav_links = links.map((l, idx) => ({
        id: l.id ? Number(l.id) : nextId('nav_links'),
        label: String(l.label),
        href: String(l.href),
        sort_order: Number(l.sort_order ?? idx + 1),
        is_active: l.is_active ? 1 : 0,
      }));
      persist();
      return this.listNavLinks({ includeInactive: true });
    },

    // Admins
    async countAdmins() {
      const data = ensureLoaded();
      return data.admins.length;
    },

    async findAdminByEmail(email) {
      const data = ensureLoaded();
      const target = String(email || '').trim().toLowerCase();
      return data.admins.find((a) => a.email.toLowerCase() === target) || null;
    },

    async findAdminById(id) {
      const data = ensureLoaded();
      return data.admins.find((a) => Number(a.id) === Number(id)) || null;
    },

    async createAdmin({ name, email, password_hash, role = 'super_admin' }) {
      const data = ensureLoaded();
      const admin = {
        id: nextId('admins'),
        name,
        email: email.toLowerCase(),
        password_hash,
        role,
        is_active: 1,
        last_login_at: null,
        created_at: new Date().toISOString(),
      };
      data.admins.push(admin);
      persist();
      return { ...admin };
    },

    async updateAdminLoginTime(id) {
      const data = ensureLoaded();
      const admin = data.admins.find((a) => Number(a.id) === Number(id));
      if (admin) {
        admin.last_login_at = new Date().toISOString();
        persist();
      }
    },

    // Users
    async findUserByPhoneOrEmail(identifier) {
      const data = ensureLoaded();
      const clean = String(identifier || '').trim().toLowerCase();
      const digits = clean.replace(/\D/g, '');
      return (
        data.users.find(
          (u) =>
            (u.email && u.email.toLowerCase() === clean) ||
            (digits && u.phone.replace(/\D/g, '') === digits) ||
            u.phone === identifier
        ) || null
      );
    },

    async findUserById(id) {
      const data = ensureLoaded();
      return data.users.find((u) => Number(u.id) === Number(id)) || null;
    },

    async createUser({ name, phone, email, password_hash }) {
      const data = ensureLoaded();
      const user = {
        id: nextId('users'),
        name,
        phone,
        email: email || null,
        password_hash,
        reset_token_hash: null,
        reset_token_expires_at: null,
        is_active: 1,
        created_at: new Date().toISOString(),
      };
      data.users.push(user);
      persist();
      return { ...user };
    },

    async updateUser(id, fields) {
      const data = ensureLoaded();
      const user = data.users.find((u) => Number(u.id) === Number(id));
      if (!user) return null;
      Object.assign(user, fields);
      persist();
      return { ...user };
    },

    async listUsersWithStats() {
      const data = ensureLoaded();
      return data.users
        .map((u) => {
          const userOrders = data.orders.filter((o) => Number(o.user_id) === Number(u.id));
          const totalSpent = userOrders
            .filter((o) => o.status !== 'Cancelled')
            .reduce((s, o) => s + Number(o.grand_total), 0);
          return {
            id: u.id,
            name: u.name,
            phone: u.phone,
            email: u.email,
            is_active: u.is_active,
            created_at: u.created_at,
            order_count: userOrders.length,
            total_spent: Math.round(totalSpent * 100) / 100,
            last_order_at: userOrders.length
              ? userOrders.sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0].created_at
              : null,
          };
        })
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    },

    async countUsers() {
      const data = ensureLoaded();
      return data.users.length;
    },

    // Addresses
    async listAddressesByUser(userId) {
      const data = ensureLoaded();
      return data.addresses
        .filter((a) => Number(a.user_id) === Number(userId))
        .sort((a, b) => Number(b.is_default) - Number(a.is_default));
    },

    async createAddress(addr) {
      const data = ensureLoaded();
      if (addr.is_default) {
        data.addresses.forEach((a) => {
          if (Number(a.user_id) === Number(addr.user_id)) a.is_default = 0;
        });
      }
      const created = { id: nextId('addresses'), ...addr };
      data.addresses.push(created);
      persist();
      return { ...created };
    },

    async updateAddress(id, userId, fields) {
      const data = ensureLoaded();
      const target = data.addresses.find(
        (a) => Number(a.id) === Number(id) && Number(a.user_id) === Number(userId)
      );
      if (!target) return null;
      if (fields.is_default) {
        data.addresses.forEach((a) => {
          if (Number(a.user_id) === Number(userId)) a.is_default = 0;
        });
      }
      Object.assign(target, fields);
      persist();
      return { ...target };
    },

    async deleteAddress(id, userId) {
      const data = ensureLoaded();
      const before = data.addresses.length;
      data.addresses = data.addresses.filter(
        (a) => !(Number(a.id) === Number(id) && Number(a.user_id) === Number(userId))
      );
      persist();
      return data.addresses.length < before;
    },

    // Categories
    async listCategories({ includeInactive = false } = {}) {
      const data = ensureLoaded();
      return data.categories
        .filter((c) => includeInactive || Number(c.is_active) === 1)
        .sort((a, b) => Number(a.sort_order) - Number(b.sort_order))
        .map((c) => ({
          ...c,
          product_count: data.products.filter(
            (p) => Number(p.category_id) === Number(c.id) && Number(p.is_active) === 1
          ).length,
        }));
    },

    async createCategory(cat) {
      const data = ensureLoaded();
      const created = { id: nextId('categories'), ...cat };
      data.categories.push(created);
      persist();
      return { ...created };
    },

    async updateCategory(id, fields) {
      const data = ensureLoaded();
      const target = data.categories.find((c) => Number(c.id) === Number(id));
      if (!target) return null;
      Object.assign(target, fields);
      persist();
      return { ...target };
    },

    async deleteCategory(id) {
      const data = ensureLoaded();
      const hasProducts = data.products.some((p) => Number(p.category_id) === Number(id));
      if (hasProducts) {
        const err = new Error('Cannot delete a category that still contains products. Reassign or remove them first.');
        err.status = 409;
        throw err;
      }
      const before = data.categories.length;
      data.categories = data.categories.filter((c) => Number(c.id) !== Number(id));
      persist();
      return data.categories.length < before;
    },

    // Products & Inventory
    async listProducts({ includeInactive = false, categorySlug = '', search = '', featuredOnly = false } = {}) {
      const data = ensureLoaded();
      const q = String(search || '').trim().toLowerCase();
      return data.products
        .map((p) => hydrateProduct(p, data))
        .filter((p) => includeInactive || Number(p.is_active) === 1)
        .filter((p) => !featuredOnly || Number(p.is_featured) === 1)
        .filter((p) => !categorySlug || categorySlug === 'all' || p.category_slug === categorySlug)
        .filter(
          (p) =>
            !q ||
            p.title.toLowerCase().includes(q) ||
            p.description.toLowerCase().includes(q) ||
            p.category_title.toLowerCase().includes(q)
        )
        .sort((a, b) => Number(a.sort_order) - Number(b.sort_order));
    },

    async getProductById(id) {
      const data = ensureLoaded();
      const p = data.products.find((item) => Number(item.id) === Number(id));
      return p ? hydrateProduct(p, data) : null;
    },

    async createProduct(prod) {
      const data = ensureLoaded();
      const id = nextId('products');
      const product = {
        id,
        category_id: Number(prod.category_id),
        slug: prod.slug,
        title: prod.title,
        description: prod.description,
        image_url: prod.image_url || '',
        price: Number(prod.price),
        unit_label: prod.unit_label || 'Pack of 5',
        is_veg: prod.is_veg ?? 1,
        is_featured: prod.is_featured ?? 0,
        is_available: prod.is_available ?? 1,
        is_active: prod.is_active ?? 1,
        sort_order: Number(prod.sort_order ?? 10),
      };
      data.products.push(product);
      data.inventory.push({
        product_id: id,
        daily_stock: Number(prod.daily_stock ?? 20),
        low_stock_threshold: Number(prod.low_stock_threshold ?? 10),
        restocked_date: new Date().toISOString().slice(0, 10),
      });
      persist();
      return hydrateProduct(product, data);
    },

    async updateProduct(id, fields) {
      const data = ensureLoaded();
      const target = data.products.find((p) => Number(p.id) === Number(id));
      if (!target) return null;
      const { daily_stock, low_stock_threshold, ...productFields } = fields;
      Object.assign(target, productFields);

      let inv = data.inventory.find((i) => Number(i.product_id) === Number(id));
      if (!inv) {
        inv = {
          product_id: Number(id),
          daily_stock: 0,
          low_stock_threshold: 10,
          restocked_date: new Date().toISOString().slice(0, 10),
        };
        data.inventory.push(inv);
      }
      if (daily_stock !== undefined) {
        inv.daily_stock = Number(daily_stock);
        inv.restocked_date = new Date().toISOString().slice(0, 10);
      }
      if (low_stock_threshold !== undefined) {
        inv.low_stock_threshold = Number(low_stock_threshold);
      }
      persist();
      return hydrateProduct(target, data);
    },

    async deleteProduct(id) {
      const data = ensureLoaded();
      const before = data.products.length;
      data.products = data.products.filter((p) => Number(p.id) !== Number(id));
      data.inventory = data.inventory.filter((i) => Number(i.product_id) !== Number(id));
      data.combo_items = data.combo_items.filter((ci) => Number(ci.product_id) !== Number(id));
      persist();
      return data.products.length < before;
    },

    async updateInventory(productId, { daily_stock, low_stock_threshold, is_available }) {
      const data = ensureLoaded();
      const product = data.products.find((p) => Number(p.id) === Number(productId));
      if (!product) return null;
      let inv = data.inventory.find((i) => Number(i.product_id) === Number(productId));
      if (!inv) {
        inv = {
          product_id: Number(productId),
          daily_stock: 0,
          low_stock_threshold: 10,
          restocked_date: new Date().toISOString().slice(0, 10),
        };
        data.inventory.push(inv);
      }
      if (daily_stock !== undefined) {
        inv.daily_stock = Math.max(0, Number(daily_stock));
        inv.restocked_date = new Date().toISOString().slice(0, 10);
      }
      if (low_stock_threshold !== undefined) {
        inv.low_stock_threshold = Math.max(0, Number(low_stock_threshold));
      }
      if (is_available !== undefined) {
        product.is_available = is_available ? 1 : 0;
      }
      persist();
      return hydrateProduct(product, data);
    },

    // Offers
    async listOffers({ includeInactive = false } = {}) {
      const data = ensureLoaded();
      return data.offers
        .filter((o) => includeInactive || Number(o.is_active) === 1)
        .map((o) => ({ ...o }));
    },

    async createOffer(offer) {
      const data = ensureLoaded();
      const created = { id: nextId('offers'), ...offer };
      data.offers.push(created);
      persist();
      return { ...created };
    },

    async updateOffer(id, fields) {
      const data = ensureLoaded();
      const target = data.offers.find((o) => Number(o.id) === Number(id));
      if (!target) return null;
      Object.assign(target, fields);
      persist();
      return { ...target };
    },

    async deleteOffer(id) {
      const data = ensureLoaded();
      const before = data.offers.length;
      data.offers = data.offers.filter((o) => Number(o.id) !== Number(id));
      persist();
      return data.offers.length < before;
    },

    // Combos
    async listCombos({ includeInactive = false } = {}) {
      const data = ensureLoaded();
      return data.combos
        .filter((c) => includeInactive || Number(c.is_active) === 1)
        .map((c) => hydrateCombo(c, data));
    },

    async createCombo({ items = [], ...combo }) {
      const data = ensureLoaded();
      const id = nextId('combos');
      const created = { id, ...combo };
      data.combos.push(created);
      for (const item of items) {
        data.combo_items.push({
          combo_id: id,
          product_id: Number(item.product_id),
          quantity: Math.max(1, Number(item.quantity || 1)),
        });
      }
      persist();
      return hydrateCombo(created, data);
    },

    async updateCombo(id, { items, ...fields }) {
      const data = ensureLoaded();
      const target = data.combos.find((c) => Number(c.id) === Number(id));
      if (!target) return null;
      Object.assign(target, fields);
      if (Array.isArray(items)) {
        data.combo_items = data.combo_items.filter((ci) => Number(ci.combo_id) !== Number(id));
        for (const item of items) {
          data.combo_items.push({
            combo_id: Number(id),
            product_id: Number(item.product_id),
            quantity: Math.max(1, Number(item.quantity || 1)),
          });
        }
      }
      persist();
      return hydrateCombo(target, data);
    },

    async deleteCombo(id) {
      const data = ensureLoaded();
      const before = data.combos.length;
      data.combos = data.combos.filter((c) => Number(c.id) !== Number(id));
      data.combo_items = data.combo_items.filter((ci) => Number(ci.combo_id) !== Number(id));
      persist();
      return data.combos.length < before;
    },

    // Carts
    async getUserCart(userId) {
      const data = ensureLoaded();
      return data.carts
        .filter((c) => Number(c.user_id) === Number(userId))
        .map((c) => {
          if (c.item_type === 'combo') {
            const combo = data.combos.find((x) => Number(x.id) === Number(c.combo_id));
            return combo
              ? {
                  item_type: 'combo',
                  id: combo.id,
                  combo_id: combo.id,
                  product_id: null,
                  title: combo.title,
                  price: Number(combo.combo_price),
                  image_url: combo.image_url,
                  quantity: Number(c.quantity),
                }
              : null;
          }
          const prod = data.products.find((x) => Number(x.id) === Number(c.product_id));
          return prod
            ? {
                item_type: 'product',
                id: prod.id,
                product_id: prod.id,
                combo_id: null,
                title: prod.title,
                price: Number(prod.price),
                image_url: prod.image_url,
                quantity: Number(c.quantity),
              }
            : null;
        })
        .filter(Boolean);
    },

    async saveUserCart(userId, items) {
      const data = ensureLoaded();
      data.carts = data.carts.filter((c) => Number(c.user_id) !== Number(userId));
      for (const item of items || []) {
        const qty = Math.max(1, Math.min(50, Number.parseInt(item.quantity, 10) || 1));
        if (item.item_type === 'combo') {
          data.carts.push({
            user_id: Number(userId),
            item_type: 'combo',
            product_id: null,
            combo_id: Number(item.combo_id || item.id),
            quantity: qty,
          });
        } else {
          data.carts.push({
            user_id: Number(userId),
            item_type: 'product',
            product_id: Number(item.product_id || item.id),
            combo_id: null,
            quantity: qty,
          });
        }
      }
      persist();
      return this.getUserCart(userId);
    },

    // Orders
    async createOrder({ order, items, initialNote = 'Order placed via website.' }) {
      const data = ensureLoaded();
      const id = nextId('orders');
      const now = new Date().toISOString();
      const record = {
        id,
        ...order,
        status: order.status || 'Placed',
        created_at: now,
        updated_at: now,
      };
      data.orders.push(record);

      for (const item of items) {
        data.order_items.push({
          id: nextId('order_items'),
          order_id: id,
          ...item,
        });
        if (item.item_type === 'product' && item.product_id) {
          const inv = data.inventory.find((i) => Number(i.product_id) === Number(item.product_id));
          if (inv) {
            inv.daily_stock = Math.max(0, Number(inv.daily_stock) - Number(item.quantity));
          }
        }
      }

      data.order_status_history.push({
        id: nextId('order_status_history'),
        order_id: id,
        status: record.status,
        note: initialNote,
        changed_by: order.user_id ? order.customer_name : 'Guest',
        created_at: now,
      });

      persist();
      return hydrateOrder(record, data);
    },

    async getOrderByCode(orderCode) {
      const data = ensureLoaded();
      const order = data.orders.find((o) => o.order_code === orderCode);
      return order ? hydrateOrder(order, data) : null;
    },

    async getOrderById(id) {
      const data = ensureLoaded();
      const order = data.orders.find((o) => Number(o.id) === Number(id));
      return order ? hydrateOrder(order, data) : null;
    },

    async listOrdersByUser(userId) {
      const data = ensureLoaded();
      return data.orders
        .filter((o) => Number(o.user_id) === Number(userId))
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .map((o) => hydrateOrder(o, data));
    },

    async listOrders({ status = '', from = '', to = '' } = {}) {
      const data = ensureLoaded();
      return data.orders
        .filter((o) => !status || status === 'all' || o.status === status)
        .filter((o) => !from || o.created_at.slice(0, 10) >= from)
        .filter((o) => !to || o.created_at.slice(0, 10) <= to)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .map((o) => hydrateOrder(o, data));
    },

    async getOrdersPollSnapshot() {
      const data = ensureLoaded();
      const sorted = [...data.orders].sort((a, b) => Number(b.id) - Number(a.id));
      let latestUpdatedAt = '';
      for (const o of sorted) {
        const ts = String(o.updated_at || o.created_at || '');
        if (ts > latestUpdatedAt) latestUpdatedAt = ts;
      }
      const placedOrders = sorted
        .filter((o) => o.status === 'Placed')
        .slice(0, 50)
        .map((o) => ({
          id: o.id,
          order_code: o.order_code,
          customer_name: o.customer_name,
          grand_total: o.grand_total,
          status: o.status,
          created_at: o.created_at,
          updated_at: o.updated_at,
        }));
      return {
        totalCount: sorted.length,
        latestOrderId: sorted[0] ? Number(sorted[0].id) : 0,
        latestUpdatedAt,
        placedOrders,
      };
    },

    async updateOrderStatus(id, { status, note, changedBy }) {
      const data = ensureLoaded();
      const order = data.orders.find((o) => Number(o.id) === Number(id));
      if (!order) return null;
      order.status = status;
      if (status === 'Delivered' && order.payment_method === 'COD') {
        order.payment_status = 'paid';
      }
      order.updated_at = new Date().toISOString();
      data.order_status_history.push({
        id: nextId('order_status_history'),
        order_id: Number(id),
        status,
        note: note || `Status updated to ${status}.`,
        changed_by: changedBy || 'Admin',
        created_at: new Date().toISOString(),
      });
      persist();
      return hydrateOrder(order, data);
    },

    async updateOrderTracking(id, { driver_name, driver_phone, rider_lat, rider_lng, estimated_minutes }) {
      const data = ensureLoaded();
      const order = data.orders.find((o) => Number(o.id) === Number(id));
      if (!order) return null;
      if (driver_name !== undefined) order.driver_name = driver_name || null;
      if (driver_phone !== undefined) order.driver_phone = driver_phone || null;
      if (rider_lat !== undefined && rider_lat !== null && rider_lat !== '') {
        order.rider_lat = Number(rider_lat);
      }
      if (rider_lng !== undefined && rider_lng !== null && rider_lng !== '') {
        order.rider_lng = Number(rider_lng);
      }
      if (estimated_minutes !== undefined && estimated_minutes !== null && estimated_minutes !== '') {
        order.estimated_minutes = Math.max(1, Number.parseInt(estimated_minutes, 10));
      }
      order.location_updated_at = new Date().toISOString();
      order.updated_at = new Date().toISOString();
      persist();
      return hydrateOrder(order, data);
    },
  };
}
