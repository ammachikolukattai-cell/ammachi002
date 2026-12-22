import { createClient } from '@supabase/supabase-js';

/**
 * Supabase (PostgreSQL) Repository using @supabase/supabase-js.
 * Always runs server-side with SUPABASE_SERVICE_ROLE_KEY (never exposed to browser).
 */
export async function createSupabaseStore({ url, serviceRoleKey }) {
  const client = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // No blocking startup ping — keep cold starts instant on serverless platforms.

  function unwrap({ data, error }) {
    if (error) {
      const err = new Error(error.message || 'Supabase database error');
      err.status = error.code === '23505' ? 409 : 500;
      throw err;
    }
    return data;
  }

  async function hydrateCombos(comboRows) {
    if (!comboRows?.length) return [];
    const comboIds = comboRows.map((c) => c.id);
    const itemsRows = unwrap(
      await client
        .from('combo_items')
        .select('combo_id, product_id, quantity, products(title, price, unit_label, image_url)')
        .in('combo_id', comboIds)
    );
    return comboRows.map((c) => {
      const items = (itemsRows || [])
        .filter((i) => Number(i.combo_id) === Number(c.id) && i.products)
        .map((i) => ({
          product_id: Number(i.product_id),
          title: i.products.title,
          price: Number(i.products.price),
          unit_label: i.products.unit_label,
          image_url: i.products.image_url,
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

  function mapEmbeddedOrder(row) {
    if (!row) return null;
    const { order_items = [], order_status_history = [], ...order } = row;
    const sortedHistory = [...(order_status_history || [])].sort(
      (a, b) => new Date(a.created_at) - new Date(b.created_at)
    );
    return {
      ...order,
      items: order_items || [],
      history: sortedHistory,
    };
  }

  function mapEmbeddedProduct(row) {
    if (!row) return null;
    const { categories: catRaw, inventory: invRaw, ...p } = row;
    const cat = Array.isArray(catRaw) ? catRaw[0] : catRaw;
    const inv = Array.isArray(invRaw) ? invRaw[0] : invRaw;
    return {
      ...p,
      category_title: cat?.title || 'Uncategorized',
      category_slug: cat?.slug || 'other',
      daily_stock: inv ? Number(inv.daily_stock) : 0,
      low_stock_threshold: inv ? Number(inv.low_stock_threshold) : 10,
      restocked_date: inv?.restocked_date || new Date().toISOString().slice(0, 10),
    };
  }

  const ORDER_EMBED_SELECT = '*, order_items(*), order_status_history(*)';
  const PRODUCT_EMBED_SELECT = '*, categories(title, slug), inventory(daily_stock, low_stock_threshold, restocked_date)';

  return {
    engine: 'supabase',

    async getSettings() {
      const rows = unwrap(await client.from('settings').select('setting_key, setting_value'));
      const map = {};
      for (const r of rows || []) map[r.setting_key] = r.setting_value;
      return map;
    },

    async updateSettings(updates) {
      const rows = Object.entries(updates).map(([setting_key, val]) => ({
        setting_key,
        setting_value: String(val ?? ''),
        updated_at: new Date().toISOString(),
      }));
      unwrap(await client.from('settings').upsert(rows, { onConflict: 'setting_key' }));
      return this.getSettings();
    },

    async listNavLinks({ includeInactive = false } = {}) {
      let query = client.from('nav_links').select('*').order('sort_order', { ascending: true });
      if (!includeInactive) query = query.eq('is_active', 1);
      return unwrap(await query) || [];
    },

    async replaceNavLinks(links) {
      unwrap(await client.from('nav_links').delete().neq('id', 0));
      const rows = links.map((l, idx) => ({
        label: String(l.label),
        href: String(l.href),
        sort_order: Number(l.sort_order ?? idx + 1),
        is_active: l.is_active ? 1 : 0,
      }));
      unwrap(await client.from('nav_links').insert(rows));
      return this.listNavLinks({ includeInactive: true });
    },

    // Admins
    async countAdmins() {
      const { count, error } = await client.from('admins').select('id', { count: 'exact', head: true });
      if (error) throw new Error(error.message);
      return Number(count || 0);
    },

    async findAdminByEmail(email) {
      const data = unwrap(
        await client.from('admins').select('*').ilike('email', String(email || '').trim()).maybeSingle()
      );
      return data || null;
    },

    async findAdminById(id) {
      const data = unwrap(await client.from('admins').select('*').eq('id', id).maybeSingle());
      return data || null;
    },

    async createAdmin({ name, email, password_hash, role = 'super_admin' }) {
      return unwrap(
        await client
          .from('admins')
          .insert({ name, email: email.toLowerCase(), password_hash, role, is_active: 1 })
          .select('*')
          .single()
      );
    },

    async updateAdminLoginTime(id) {
      await client.from('admins').update({ last_login_at: new Date().toISOString() }).eq('id', id);
    },

    // Users
    async findUserByPhoneOrEmail(identifier) {
      const clean = String(identifier || '').trim();
      const byPhone = unwrap(await client.from('users').select('*').eq('phone', clean).maybeSingle());
      if (byPhone) return byPhone;
      return unwrap(await client.from('users').select('*').ilike('email', clean).maybeSingle()) || null;
    },

    async findUserById(id) {
      return unwrap(await client.from('users').select('*').eq('id', id).maybeSingle()) || null;
    },

    async createUser({ name, phone, email, password_hash }) {
      return unwrap(
        await client
          .from('users')
          .insert({ name, phone, email: email || null, password_hash, is_active: 1 })
          .select('*')
          .single()
      );
    },

    async updateUser(id, fields) {
      const allowed = ['name', 'phone', 'email', 'password_hash', 'reset_token_hash', 'reset_token_expires_at', 'is_active'];
      const payload = { updated_at: new Date().toISOString() };
      for (const k of allowed) {
        if (fields[k] !== undefined) payload[k] = fields[k];
      }
      return unwrap(await client.from('users').update(payload).eq('id', id).select('*').maybeSingle());
    },

    async listUsersWithStats() {
      const [usersRes, ordersRes] = await Promise.all([
        client.from('users').select('id, name, phone, email, is_active, created_at').order('created_at', { ascending: false }),
        client.from('orders').select('user_id, grand_total, status, created_at'),
      ]);
      const users = unwrap(usersRes) || [];
      const orders = unwrap(ordersRes) || [];
      return users.map((u) => {
        const uOrders = orders.filter((o) => Number(o.user_id) === Number(u.id));
        const totalSpent = uOrders
          .filter((o) => o.status !== 'Cancelled')
          .reduce((s, o) => s + Number(o.grand_total), 0);
        return {
          ...u,
          order_count: uOrders.length,
          total_spent: Math.round(totalSpent * 100) / 100,
          last_order_at: uOrders.length
            ? uOrders.sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0].created_at
            : null,
        };
      });
    },

    async countUsers() {
      const { count, error } = await client.from('users').select('id', { count: 'exact', head: true });
      if (error) throw new Error(error.message);
      return Number(count || 0);
    },

    // Addresses
    async listAddressesByUser(userId) {
      return (
        unwrap(
          await client
            .from('addresses')
            .select('*')
            .eq('user_id', userId)
            .order('is_default', { ascending: false })
            .order('id', { ascending: false })
        ) || []
      );
    },

    async createAddress(addr) {
      if (addr.is_default) {
        await client.from('addresses').update({ is_default: 0 }).eq('user_id', addr.user_id);
      }
      return unwrap(await client.from('addresses').insert(addr).select('*').single());
    },

    async updateAddress(id, userId, fields) {
      if (fields.is_default) {
        await client.from('addresses').update({ is_default: 0 }).eq('user_id', userId);
      }
      return unwrap(
        await client
          .from('addresses')
          .update({ ...fields, updated_at: new Date().toISOString() })
          .eq('id', id)
          .eq('user_id', userId)
          .select('*')
          .maybeSingle()
      );
    },

    async deleteAddress(id, userId) {
      const { error } = await client.from('addresses').delete().eq('id', id).eq('user_id', userId);
      if (error) throw new Error(error.message);
      return true;
    },

    // Categories (single relational query)
    async listCategories({ includeInactive = false } = {}) {
      let query = client.from('categories').select('*, products(is_active)').order('sort_order', { ascending: true });
      if (!includeInactive) query = query.eq('is_active', 1);
      const cats = unwrap(await query) || [];
      return cats.map(({ products = [], ...c }) => ({
        ...c,
        product_count: (products || []).filter((p) => Number(p.is_active) === 1).length,
      }));
    },

    async createCategory(cat) {
      return unwrap(await client.from('categories').insert(cat).select('*').single());
    },

    async updateCategory(id, fields) {
      return unwrap(
        await client.from('categories').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', id).select('*').maybeSingle()
      );
    },

    async deleteCategory(id) {
      const { count } = await client.from('products').select('id', { count: 'exact', head: true }).eq('category_id', id);
      if (Number(count || 0) > 0) {
        const err = new Error('Cannot delete a category that still contains products.');
        err.status = 409;
        throw err;
      }
      unwrap(await client.from('categories').delete().eq('id', id));
      return true;
    },

    // Products & Inventory
    async listProducts({ includeInactive = false, categorySlug = '', search = '', featuredOnly = false } = {}) {
      let query = client.from('products').select(PRODUCT_EMBED_SELECT).order('sort_order', { ascending: true });
      if (!includeInactive) query = query.eq('is_active', 1);
      if (featuredOnly) query = query.eq('is_featured', 1);
      const rows = (unwrap(await query) || []).map(mapEmbeddedProduct);
      const q = String(search || '').trim().toLowerCase();
      return rows.filter(
        (p) =>
          (!categorySlug || categorySlug === 'all' || p.category_slug === categorySlug) &&
          (!q ||
            p.title.toLowerCase().includes(q) ||
            p.description.toLowerCase().includes(q) ||
            p.category_title.toLowerCase().includes(q))
      );
    },

    async getProductById(id) {
      const row = unwrap(await client.from('products').select(PRODUCT_EMBED_SELECT).eq('id', id).maybeSingle());
      return mapEmbeddedProduct(row);
    },

    async createProduct(prod) {
      const { daily_stock = 20, low_stock_threshold = 10, ...productFields } = prod;
      const created = unwrap(await client.from('products').insert(productFields).select('*').single());
      unwrap(
        await client.from('inventory').insert({
          product_id: created.id,
          daily_stock: Number(daily_stock),
          low_stock_threshold: Number(low_stock_threshold),
          restocked_date: new Date().toISOString().slice(0, 10),
        })
      );
      return this.getProductById(created.id);
    },

    async updateProduct(id, fields) {
      const { daily_stock, low_stock_threshold, ...rest } = fields;
      if (Object.keys(rest).length) {
        unwrap(await client.from('products').update({ ...rest, updated_at: new Date().toISOString() }).eq('id', id));
      }
      if (daily_stock !== undefined || low_stock_threshold !== undefined) {
        const invUpdate = { product_id: Number(id), restocked_date: new Date().toISOString().slice(0, 10) };
        if (daily_stock !== undefined) invUpdate.daily_stock = Number(daily_stock);
        if (low_stock_threshold !== undefined) invUpdate.low_stock_threshold = Number(low_stock_threshold);
        unwrap(await client.from('inventory').upsert(invUpdate, { onConflict: 'product_id' }));
      }
      return this.getProductById(id);
    },

    async deleteProduct(id) {
      unwrap(await client.from('products').delete().eq('id', id));
      return true;
    },

    async updateInventory(productId, { daily_stock, low_stock_threshold, is_available }) {
      const invUpdate = { product_id: Number(productId), restocked_date: new Date().toISOString().slice(0, 10) };
      if (daily_stock !== undefined) invUpdate.daily_stock = Math.max(0, Number(daily_stock));
      if (low_stock_threshold !== undefined) invUpdate.low_stock_threshold = Math.max(0, Number(low_stock_threshold));
      unwrap(await client.from('inventory').upsert(invUpdate, { onConflict: 'product_id' }));
      if (is_available !== undefined) {
        unwrap(await client.from('products').update({ is_available: is_available ? 1 : 0 }).eq('id', productId));
      }
      return this.getProductById(productId);
    },

    // Offers
    async listOffers({ includeInactive = false } = {}) {
      let query = client.from('offers').select('*').order('id', { ascending: false });
      if (!includeInactive) query = query.eq('is_active', 1);
      return unwrap(await query) || [];
    },

    async createOffer(o) {
      return unwrap(await client.from('offers').insert(o).select('*').single());
    },

    async updateOffer(id, fields) {
      return unwrap(await client.from('offers').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', id).select('*').maybeSingle());
    },

    async deleteOffer(id) {
      unwrap(await client.from('offers').delete().eq('id', id));
      return true;
    },

    // Combos
    async listCombos({ includeInactive = false } = {}) {
      let query = client.from('combos').select('*').order('id', { ascending: false });
      if (!includeInactive) query = query.eq('is_active', 1);
      return hydrateCombos(unwrap(await query) || []);
    },

    async createCombo({ items = [], ...c }) {
      const created = unwrap(await client.from('combos').insert(c).select('*').single());
      if (items.length) {
        unwrap(
          await client.from('combo_items').insert(
            items.map((i) => ({ combo_id: created.id, product_id: Number(i.product_id), quantity: Math.max(1, Number(i.quantity || 1)) }))
          )
        );
      }
      const hydrated = await hydrateCombos([created]);
      return hydrated[0];
    },

    async updateCombo(id, { items, ...fields }) {
      const updated = unwrap(
        await client.from('combos').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', id).select('*').maybeSingle()
      );
      if (!updated) return null;
      if (Array.isArray(items)) {
        unwrap(await client.from('combo_items').delete().eq('combo_id', id));
        if (items.length) {
          unwrap(
            await client.from('combo_items').insert(
              items.map((i) => ({ combo_id: id, product_id: Number(i.product_id), quantity: Math.max(1, Number(i.quantity || 1)) }))
            )
          );
        }
      }
      const hydrated = await hydrateCombos([updated]);
      return hydrated[0];
    },

    async deleteCombo(id) {
      unwrap(await client.from('combos').delete().eq('id', id));
      return true;
    },

    // Carts
    async getUserCart(userId) {
      const rows = unwrap(
        await client
          .from('carts')
          .select('item_type, product_id, combo_id, quantity, products(title, price, image_url), combos(title, combo_price, image_url)')
          .eq('user_id', userId)
      );
      return (rows || []).map((r) => ({
        item_type: r.item_type,
        id: r.item_type === 'combo' ? r.combo_id : r.product_id,
        product_id: r.product_id,
        combo_id: r.combo_id,
        title: r.item_type === 'combo' ? r.combos?.title : r.products?.title,
        price: Number(r.item_type === 'combo' ? r.combos?.combo_price : r.products?.price),
        image_url: r.item_type === 'combo' ? r.combos?.image_url : r.products?.image_url,
        quantity: Number(r.quantity),
      }));
    },

    async saveUserCart(userId, items) {
      unwrap(await client.from('carts').delete().eq('user_id', userId));
      if (items?.length) {
        unwrap(
          await client.from('carts').insert(
            items.map((item) => ({
              user_id: Number(userId),
              item_type: item.item_type === 'combo' ? 'combo' : 'product',
              product_id: item.item_type === 'combo' ? null : Number(item.product_id || item.id),
              combo_id: item.item_type === 'combo' ? Number(item.combo_id || item.id) : null,
              quantity: Math.max(1, Math.min(50, Number.parseInt(item.quantity, 10) || 1)),
            }))
          )
        );
      }
      return this.getUserCart(userId);
    },

    // Orders & Live Tracking
    async createOrder({ order, items, initialNote = 'Order placed via website.' }) {
      const created = unwrap(await client.from('orders').insert(order).select('*').single());
      unwrap(
        await client.from('order_items').insert(
          items.map((item) => ({ order_id: created.id, ...item }))
        )
      );
      for (const item of items) {
        if (item.item_type === 'product' && item.product_id) {
          const inv = unwrap(
            await client.from('inventory').select('daily_stock').eq('product_id', item.product_id).maybeSingle()
          );
          if (inv) {
            await client
              .from('inventory')
              .update({ daily_stock: Math.max(0, Number(inv.daily_stock) - Number(item.quantity)) })
              .eq('product_id', item.product_id);
          }
        }
      }
      unwrap(
        await client.from('order_status_history').insert({
          order_id: created.id,
          status: created.status || 'Placed',
          note: initialNote,
          changed_by: order.user_id ? order.customer_name : 'Guest',
        })
      );
      return this.getOrderById(created.id);
    },

    async getOrderByCode(orderCode) {
      const row = unwrap(
        await client.from('orders').select(ORDER_EMBED_SELECT).eq('order_code', orderCode).maybeSingle()
      );
      return mapEmbeddedOrder(row);
    },

    async getOrderById(id) {
      const row = unwrap(
        await client.from('orders').select(ORDER_EMBED_SELECT).eq('id', id).maybeSingle()
      );
      return mapEmbeddedOrder(row);
    },

    async listOrdersByUser(userId) {
      const rows = unwrap(
        await client
          .from('orders')
          .select(ORDER_EMBED_SELECT)
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
      );
      return (rows || []).map(mapEmbeddedOrder);
    },

    async listOrders({ status = '', from = '', to = '', includeHistory = true } = {}) {
      const selectClause = includeHistory ? ORDER_EMBED_SELECT : '*, order_items(*)';
      let query = client.from('orders').select(selectClause).order('created_at', { ascending: false });
      if (status && status !== 'all') query = query.eq('status', status);
      if (from) query = query.gte('created_at', `${from}T00:00:00.000Z`);
      if (to) query = query.lte('created_at', `${to}T23:59:59.999Z`);
      const rows = unwrap(await query) || [];
      return rows.map(mapEmbeddedOrder);
    },

    async getOrdersPollSnapshot() {
      const res = await client
        .from('orders')
        .select('id, order_code, customer_name, grand_total, status, created_at, updated_at', { count: 'exact' })
        .order('id', { ascending: false })
        .limit(50);
      if (res.error) throw new Error(res.error.message);
      const recent = res.data || [];
      let latestUpdatedAt = '';
      for (const o of recent) {
        const ts = String(o.updated_at || o.created_at || '');
        if (ts > latestUpdatedAt) latestUpdatedAt = ts;
      }
      return {
        totalCount: Number(res.count || recent.length),
        latestOrderId: recent[0] ? Number(recent[0].id || 0) : 0,
        latestUpdatedAt,
        placedOrders: recent.filter((o) => o.status === 'Placed'),
      };
    },

    async updateOrderStatus(id, { status, note, changedBy }) {
      const current = unwrap(await client.from('orders').select('payment_method, payment_status').eq('id', id).maybeSingle());
      if (!current) return null;
      const paymentStatus = status === 'Delivered' && current.payment_method === 'COD' ? 'paid' : current.payment_status;
      unwrap(
        await client
          .from('orders')
          .update({ status, payment_status: paymentStatus, updated_at: new Date().toISOString() })
          .eq('id', id)
      );
      unwrap(
        await client.from('order_status_history').insert({
          order_id: id,
          status,
          note: note || `Status updated to ${status}.`,
          changed_by: changedBy || 'Admin',
        })
      );
      return this.getOrderById(id);
    },

    async updateOrderTracking(id, { driver_name, driver_phone, rider_lat, rider_lng, estimated_minutes }) {
      const payload = {
        location_updated_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      if (driver_name !== undefined) payload.driver_name = driver_name || null;
      if (driver_phone !== undefined) payload.driver_phone = driver_phone || null;
      if (rider_lat !== undefined && rider_lat !== null && rider_lat !== '') payload.rider_lat = Number(rider_lat);
      if (rider_lng !== undefined && rider_lng !== null && rider_lng !== '') payload.rider_lng = Number(rider_lng);
      if (estimated_minutes !== undefined && estimated_minutes !== null && estimated_minutes !== '') {
        payload.estimated_minutes = Math.max(1, Number.parseInt(estimated_minutes, 10));
      }
      const updated = unwrap(
        await client.from('orders').update(payload).eq('id', id).select(ORDER_EMBED_SELECT).maybeSingle()
      );
      return mapEmbeddedOrder(updated);
    },
  };
}
