-- Ammachi Kolukattai — Supabase (PostgreSQL) Seed Data
-- Run after database/supabase-schema.sql

INSERT INTO settings (setting_key, setting_value) VALUES
  ('business_name', 'Ammachi Kolukattai'),
  ('tagline', 'Heirloom steamed kolukattai, palm-jaggery sweets, and savoury tiffin handcrafted fresh each morning in Madurai.'),
  ('logo_url', ''),
  ('min_order_amount', '200'),
  ('delivery_rate_per_km', '12'),
  ('shop_lat', '9.94717'),
  ('shop_lng', '78.12956'),
  ('shop_coordinates_label', '9°56''49.8"N 78°07''46.4"E'),
  ('shop_address', '42 West Masi Street, Near Meenakshi Amman Temple, Madurai, Tamil Nadu 625001'),
  ('contact_phone', '+91 98421 44510'),
  ('contact_email', 'hello@ammachikolukattai.in'),
  ('opening_hours', 'Daily, 7:00 AM – 8:30 PM'),
  ('announcement_text', 'Fresh morning batches steamed from 7:00 AM · Minimum order ₹200 · Delivery ₹12/km')
ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value;

INSERT INTO nav_links (id, label, href, sort_order, is_active) VALUES
  (1, 'Home', '/index.html', 1, 1),
  (2, 'Menu', '/menu.html', 2, 1),
  (3, 'Offers & Combos', '/offers.html', 3, 1),
  (4, 'Track Order', '/track.html', 4, 1),
  (5, 'About Us', '/about.html', 5, 1)
ON CONFLICT (id) DO UPDATE SET label = EXCLUDED.label, href = EXCLUDED.href, sort_order = EXCLUDED.sort_order;

INSERT INTO categories (id, slug, title, description, image_url, sort_order, is_active) VALUES
  (1, 'kolukattai', 'Kolukattai', 'Hand-pleated steamed rice-flour dumplings filled with palm jaggery, grated coconut, sesame, and spiced lentils.', '/src/assets/images/cat_kolukattai_steamed_1797866073546.jpg', 1, 1),
  (2, 'sweets', 'Sweets', 'Slow-cooked traditional Tamil Nadu confections made with cold-pressed gingelly oil, pure ghee, and Udangudi karupatti.', '/src/assets/images/cat_traditional_sweets_1797866074063.jpg', 2, 1),
  (3, 'snacks', 'Snacks', 'Crisp evening murukku and tempered savoury dumplings paired naturally with filter coffee.', '/src/assets/images/cat_savory_snacks_1797866075598.jpg', 3, 1),
  (4, 'combos', 'Combos', 'Curated family tiffin hampers and festive gift boxes prepared for gatherings and weekend sharing.', '/src/assets/images/cat_festival_combos_1797866075592.jpg', 4, 1)
ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, image_url = EXCLUDED.image_url;

INSERT INTO products (id, category_id, slug, title, description, image_url, price, unit_label, is_veg, is_featured, is_available, is_active, sort_order) VALUES
  (1, 1, 'poornam-modhakam', 'Thengai Poornam Kolukattai', 'Classic pleated rice-flour modhakam stuffed with freshly scraped Pollachi coconut, melted cane jaggery, and green cardamom.', '/src/assets/images/cat_kolukattai_steamed_1797866073546.jpg', 140.00, 'Pack of 5', 1, 1, 1, 1, 1),
  (2, 1, 'karupatti-ellu-kolukattai', 'Karupatti Ellu Kolukattai', 'Roasted black sesame seeds bound with mineral-rich Udangudi palm jaggery inside tender steamed rice shells.', '/src/assets/images/hero_kolukattai_platter_1797866073960.jpg', 165.00, 'Pack of 5', 1, 1, 1, 1, 2),
  (3, 1, 'ulundhu-pidi-kolukattai', 'Ulundhu Pidi Kolukattai', 'Savory hand-pressed dumplings with crushed black gram, ginger, curry leaves, and mild pepper tempering.', '/src/assets/images/cat_savory_snacks_1797866075598.jpg', 130.00, 'Pack of 6', 1, 0, 1, 1, 3),
  (4, 1, 'ragi-jaggery-kolukattai', 'Ragi Sweet Kolukattai', 'Wholesome finger-millet flour steamed around a warm coconut and jaggery heart with roasted dry ginger.', '/src/assets/images/cat_kolukattai_steamed_1797866073546.jpg', 155.00, 'Pack of 5', 1, 1, 1, 1, 4),
  (5, 1, 'channa-dal-kolukattai', 'Paruppu Poornam Kolukattai', 'Soft steamed dumpling cradling lightly sweetened Bengal gram dal, cardamom, and a whisper of ghee.', '/src/assets/images/hero_kolukattai_platter_1797866073960.jpg', 145.00, 'Pack of 5', 1, 0, 1, 1, 5),
  (6, 2, 'karupatti-adhirasam', 'Karupatti Adhirasam', 'Aged rice batter rings fried lightly until crisp at the rim and pillowy inside, sweetened purely with palm jaggery.', '/src/assets/images/cat_traditional_sweets_1797866074063.jpg', 180.00, 'Pack of 6', 1, 1, 1, 1, 1),
  (7, 2, 'ghee-mysore-pak', 'Traditional Porous Mysore Pak', 'Fragrant gram flour fudge finished with warm cow ghee for a delicate honeycomb crumb.', '/src/assets/images/cat_traditional_sweets_1797866074063.jpg', 220.00, '250g Box', 1, 1, 1, 1, 2),
  (8, 2, 'ellu-urundai', 'Black Sesame Urundai', 'Hand-rolled toasted sesame and cane jaggery energy laddoos crafted without refined sugar.', '/src/assets/images/cat_traditional_sweets_1797866074063.jpg', 150.00, 'Pack of 8', 1, 0, 1, 1, 3),
  (9, 3, 'kai-murukku', 'Hand-Twisted Kai Murukku', 'Artisanal concentric rice and urad dal spirals twisted by hand and fried crisp in groundnut oil.', '/src/assets/images/cat_savory_snacks_1797866075598.jpg', 160.00, '200g Pack', 1, 1, 1, 1, 1),
  (10, 3, 'kara-pidi-kolukattai', 'Kara Kozhukattai & Chutney', 'Spiced rice dumplings tossed with mustard seeds, red chilli, and fresh grated coconut chutney.', '/src/assets/images/cat_savory_snacks_1797866075598.jpg', 135.00, 'Pack of 6', 1, 0, 1, 1, 2),
  (11, 3, 'ribbon-pakoda', 'Milagu Ribbon Pakoda', 'Savory gram-flour ribbons lightly seasoned with crushed black pepper, garlic, and roasted cumin.', '/src/assets/images/cat_savory_snacks_1797866075598.jpg', 145.00, '200g Pack', 1, 0, 1, 1, 3),
  (12, 4, 'madurai-tiffin-duo', 'Morning Tiffin Duo Pack', 'Balanced pairing of sweet poornam kolukattai and savory kara kozhukattai with coconut chutney.', '/src/assets/images/cat_festival_combos_1797866075592.jpg', 260.00, '10 Pieces', 1, 1, 1, 1, 1)
ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, price = EXCLUDED.price, image_url = EXCLUDED.image_url;

INSERT INTO inventory (product_id, daily_stock, low_stock_threshold, restocked_date) VALUES
  (1, 60, 15, CURRENT_DATE),
  (2, 45, 12, CURRENT_DATE),
  (3, 35, 10, CURRENT_DATE),
  (4, 28, 10, CURRENT_DATE),
  (5, 8, 12, CURRENT_DATE),
  (6, 40, 10, CURRENT_DATE),
  (7, 25, 8, CURRENT_DATE),
  (8, 7, 10, CURRENT_DATE),
  (9, 50, 12, CURRENT_DATE),
  (10, 42, 10, CURRENT_DATE),
  (11, 30, 8, CURRENT_DATE),
  (12, 22, 6, CURRENT_DATE)
ON CONFLICT (product_id) DO UPDATE SET daily_stock = EXCLUDED.daily_stock;

INSERT INTO offers (id, code, title, description, image_url, discount_type, discount_value, min_order_amount, max_discount_amount, valid_from, valid_until, is_active) VALUES
  (1, 'AMMACHI15', '15% Off Morning Orders', 'Enjoy 15% savings on orders above ₹450 across all freshly steamed kolukattai and sweets.', '/src/assets/images/hero_kolukattai_platter_1797866073960.jpg', 'percentage', 15.00, 450.00, 150.00, '2025-01-01', '2027-12-31', 1),
  (2, 'MADURAI50', 'Flat ₹50 Off Family Feast', 'Save ₹50 instantly when your cart reaches ₹350 or more on any dishes or festive combos.', '/src/assets/images/cat_festival_combos_1797866075592.jpg', 'flat', 50.00, 350.00, 50.00, '2025-01-01', '2027-12-31', 1),
  (3, 'SWEET100', '₹100 Off Festive Boxes', 'Celebrate with ₹100 off on bulk family orders of ₹900 and above.', '/src/assets/images/cat_traditional_sweets_1797866074063.jpg', 'flat', 100.00, 900.00, 100.00, '2025-01-01', '2027-12-31', 1)
ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, discount_value = EXCLUDED.discount_value;

INSERT INTO combos (id, slug, title, description, image_url, combo_price, is_featured, is_active) VALUES
  (1, 'ammachi-heritage-hamper', 'Ammachi Heritage Box', 'Our signature tasting box with sweet Poornam Kolukattai, Kara Kozhukattai, Mysore Pak, and Kai Murukku.', '/src/assets/images/cat_festival_combos_1797866075592.jpg', 580.00, 1, 1),
  (2, 'evening-coffee-bundle', 'Evening Filter Coffee Pairing', 'Warm spiced Kara Kozhukattai, hand-twisted Kai Murukku, and Karupatti Adhirasam for four.', '/src/assets/images/cat_savory_snacks_1797866075598.jpg', 420.00, 1, 1),
  (3, 'millet-and-jaggery-pack', 'Healthy Jaggery Wellness Trio', 'Ragi Sweet Kolukattai, Karupatti Ellu Kolukattai, and Black Sesame Urundai with zero refined sugar.', '/src/assets/images/cat_kolukattai_steamed_1797866073546.jpg', 410.00, 1, 1)
ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, combo_price = EXCLUDED.combo_price;

INSERT INTO combo_items (combo_id, product_id, quantity) VALUES
  (1, 1, 1), (1, 10, 1), (1, 7, 1), (1, 9, 1),
  (2, 10, 1), (2, 9, 1), (2, 6, 1),
  (3, 4, 1), (3, 2, 1), (3, 8, 1)
ON CONFLICT (combo_id, product_id) DO UPDATE SET quantity = EXCLUDED.quantity;

-- Sync Postgres identity sequences after explicit ID inserts
SELECT setval(pg_get_serial_sequence('nav_links', 'id'), COALESCE((SELECT MAX(id) FROM nav_links), 1));
SELECT setval(pg_get_serial_sequence('categories', 'id'), COALESCE((SELECT MAX(id) FROM categories), 1));
SELECT setval(pg_get_serial_sequence('products', 'id'), COALESCE((SELECT MAX(id) FROM products), 1));
SELECT setval(pg_get_serial_sequence('offers', 'id'), COALESCE((SELECT MAX(id) FROM offers), 1));
SELECT setval(pg_get_serial_sequence('combos', 'id'), COALESCE((SELECT MAX(id) FROM combos), 1));
