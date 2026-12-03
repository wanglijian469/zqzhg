CREATE TABLE IF NOT EXISTS product_3d_revision_deliveries (
    revision_id BIGINT UNSIGNED PRIMARY KEY,
    product_id BIGINT UNSIGNED NOT NULL,
    model_key VARCHAR(500) NOT NULL,
    cover_key VARCHAR(500) NOT NULL DEFAULT ''
) DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS product_3d_generation_tasks (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    product_id BIGINT UNSIGNED NOT NULL, vendor_id BIGINT UNSIGNED NOT NULL, owner_id BIGINT UNSIGNED NOT NULL,
    request_id VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, fingerprint CHAR(64) NOT NULL,
    views TEXT NOT NULL, state VARCHAR(24) NOT NULL, provider_id VARCHAR(180) NOT NULL DEFAULT '',
    upload_id CHAR(64) NOT NULL DEFAULT '',
    model_id BIGINT UNSIGNED NOT NULL DEFAULT 0, error VARCHAR(80) NOT NULL DEFAULT '',
    next_at DATETIME(3) NOT NULL, created_at DATETIME(3) NOT NULL, updated_at DATETIME(3) NOT NULL,
    UNIQUE KEY ux_3d_generation_request(product_id,request_id), KEY idx_3d_generation_worker(state,next_at,id)
) DEFAULT CHARSET=utf8mb4;
