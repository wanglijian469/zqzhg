CREATE TABLE IF NOT EXISTS product_3d_packages (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL, name_en VARCHAR(100) NOT NULL DEFAULT '',
    initial_cents BIGINT NOT NULL, renewal_cents BIGINT NOT NULL,
    days INT NOT NULL, enabled BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at DATETIME(3) NOT NULL
) DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS product_3d_orders (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    product_id BIGINT UNSIGNED NOT NULL, vendor_id BIGINT UNSIGNED NOT NULL, owner_id BIGINT UNSIGNED NOT NULL,
    open_product_id BIGINT UNSIGNED NULL,
    request_id VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, fingerprint CHAR(64) NOT NULL,
    package_id BIGINT UNSIGNED NOT NULL, package_name VARCHAR(100) NOT NULL, package_name_en VARCHAR(100) NOT NULL,
    product_name VARCHAR(255) NOT NULL, vendor_name VARCHAR(255) NOT NULL,
    amount_cents BIGINT NOT NULL, cost_cents BIGINT NOT NULL DEFAULT 0, days INT NOT NULL,
    kind VARCHAR(12) NOT NULL, status VARCHAR(24) NOT NULL, payment_status VARCHAR(12) NOT NULL,
    paid_cents BIGINT NOT NULL DEFAULT 0, paid_by BIGINT UNSIGNED NOT NULL DEFAULT 0, paid_at DATETIME(3) NULL,
    payment_reference VARCHAR(200) NOT NULL DEFAULT '', refunded_cents BIGINT NOT NULL DEFAULT 0,
    refunded_by BIGINT UNSIGNED NOT NULL DEFAULT 0, refunded_at DATETIME(3) NULL, refund_reference VARCHAR(200) NOT NULL DEFAULT '',
    current_version_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
    service_starts_at DATETIME(3) NULL, service_ends_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL, updated_at DATETIME(3) NOT NULL,
    UNIQUE KEY ux_3d_order_request(owner_id,request_id), UNIQUE KEY ux_3d_open_order(open_product_id),
    KEY idx_3d_orders_vendor(vendor_id,id), KEY idx_3d_orders_product(product_id,id), KEY idx_3d_orders_state(status,payment_status,id)
) DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS product_3d_order_photos (
    order_id BIGINT UNSIGNED NOT NULL, media_id BIGINT UNSIGNED NOT NULL,
    position INT NOT NULL, PRIMARY KEY(order_id,media_id), UNIQUE KEY ux_3d_photo(media_id)
) DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS product_3d_versions (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, order_id BIGINT UNSIGNED NOT NULL,
    model_media_id BIGINT UNSIGNED NOT NULL, cover_media_id BIGINT UNSIGNED NOT NULL,
    created_by BIGINT UNSIGNED NOT NULL, created_at DATETIME(3) NOT NULL,
    UNIQUE KEY ux_3d_version_model(model_media_id), KEY idx_3d_versions_order(order_id,id)
) DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS product_3d_entitlements (
    product_id BIGINT UNSIGNED PRIMARY KEY, vendor_id BIGINT UNSIGNED NOT NULL, version_id BIGINT UNSIGNED NOT NULL,
    starts_at DATETIME(3) NOT NULL, ends_at DATETIME(3) NOT NULL,
    merchant_paused BOOLEAN NOT NULL DEFAULT FALSE, platform_offline BOOLEAN NOT NULL DEFAULT FALSE,
    delivery_store_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
    model_key VARCHAR(500) NOT NULL DEFAULT '', cover_key VARCHAR(500) NOT NULL DEFAULT '',
    KEY idx_3d_entitlement_expiry(ends_at)
) DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS product_3d_actions (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, order_id BIGINT UNSIGNED NOT NULL,
    actor_id BIGINT UNSIGNED NOT NULL, request_id VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    fingerprint CHAR(64) NOT NULL, action VARCHAR(24) NOT NULL,
    from_status VARCHAR(24) NOT NULL, to_status VARCHAR(24) NOT NULL, version_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
    note VARCHAR(1000) NOT NULL DEFAULT '', created_at DATETIME(3) NOT NULL,
    UNIQUE KEY ux_3d_action(order_id,actor_id,request_id), KEY idx_3d_action_timeline(order_id,id)
) DEFAULT CHARSET=utf8mb4;
