CREATE TABLE IF NOT EXISTS product_consultations (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    product_id BIGINT UNSIGNED NOT NULL,
    vendor_id BIGINT UNSIGNED NOT NULL,
    request_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    product_name VARCHAR(255) NOT NULL,
    vendor_name VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    contact_method VARCHAR(12) NOT NULL,
    contact VARCHAR(254) NOT NULL,
    status VARCHAR(12) NOT NULL DEFAULT 'pending',
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    UNIQUE KEY ux_product_consultation_request (product_id, request_id),
    KEY idx_product_consultation_vendor (vendor_id, id),
    KEY idx_product_consultation_status (status, id)
) DEFAULT CHARSET=utf8mb4;
