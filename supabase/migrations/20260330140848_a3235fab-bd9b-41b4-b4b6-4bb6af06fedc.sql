DELETE FROM product_variants WHERE product_id IN (SELECT id FROM products WHERE product_type IN ('DIGITAL KEYS', 'ABONNEMENTS'));
DELETE FROM product_categories WHERE product_id IN (SELECT id FROM products WHERE product_type IN ('DIGITAL KEYS', 'ABONNEMENTS'));
DELETE FROM product_subcategories WHERE product_id IN (SELECT id FROM products WHERE product_type IN ('DIGITAL KEYS', 'ABONNEMENTS'));
DELETE FROM products WHERE product_type IN ('DIGITAL KEYS', 'ABONNEMENTS');