package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"mime"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

const (
	product3DPhoto = "product_3d_photo"
	product3DModel = "product_3d_model"
	product3DCover = "product_3d_cover"
)

func product3DKind(kind string) bool {
	return kind == product3DPhoto || kind == product3DModel || kind == product3DCover
}
func product3DPrivateMedia(m Media) bool { return strings.Contains(m.Path, "/product-3d/") }
func requestProduct3DUpload(c *gin.Context) bool {
	return strings.Contains(c.FullPath(), "/product-3d/")
}

func (a *App) product3DUploadOwner(c *gin.Context, req cloudUploadRequest) (uint64, uint64, error) {
	who := actor(c)
	if req.BusinessID == 0 || req.EnterpriseID != 0 || req.Purpose != "" {
		return 0, 0, err3DInput
	}
	if who.Role == "merchant" && req.BusinessKind == product3DProductScope && product3DKind(req.Kind) {
		if req.Kind == product3DPhoto && !a.canGenerateProduct3D(c, req.BusinessID) && !product3DLegacyEnabled() {
			return 0, 0, err3DForbidden
		}
		var p Content
		if e := a.DB.Where("kind='product' AND owner_id=? AND id=? AND EXISTS(SELECT 1 FROM contents v WHERE v.id=contents.vendor_id AND v.owner_id=contents.owner_id AND v.kind='vendor')", who.ID, req.BusinessID).Take(&p).Error; e != nil {
			return 0, 0, errors.New("not_found")
		}
		if !product3DLegacyEnabled() || req.Kind != product3DPhoto {
			if _, e := editableProduct3D(a.DB, who, p.ID, false); e != nil {
				return 0, 0, e
			}
		}
		return p.OwnerID, p.VendorID, nil
	}
	if who.Role != "merchant" && (req.Kind == product3DModel || req.Kind == product3DCover) && req.BusinessKind == "product_3d_order" {
		if !product3DLegacyEnabled() {
			return 0, 0, err3DForbidden
		}
		if !a.hasPermission(who, "product_3d.operate") {
			return 0, 0, err3DForbidden
		}
		var o Product3DOrder
		if e := a.DB.Where("id=? AND kind='initial' AND status='in_production'", req.BusinessID).Take(&o).Error; e != nil {
			return 0, 0, errors.New("not_found")
		}
		return o.OwnerID, o.VendorID, nil
	}
	return 0, 0, err3DForbidden
}

func (a *App) product3DUploadRoutes(group *gin.RouterGroup) { a.cloudUploadRoutes(group) }

func product3DReadyUpload(db *gorm.DB, o Product3DOrder, mid uint64, kind string) (FileUploadSession, error) {
	var s FileUploadSession
	scope, target := "product_3d_order", o.ID
	if kind == product3DPhoto {
		scope, target = "product_3d_product", o.ProductID
	}
	e := db.Where("media_id=? AND enterprise_id=? AND owner_id=? AND business_type=? AND business_scope=? AND business_id=? AND upload_state IN ('completed','restored')", mid, o.VendorID, o.OwnerID, kind, scope, target).Take(&s).Error
	return s, e
}

func product3DAssetID(c *gin.Context) uint64 {
	n, _ := strconv.ParseUint(c.Param("asset"), 10, 64)
	return n
}

func (a *App) product3DOrderAsset(c *gin.Context) (Product3DOrder, error) {
	var o Product3DOrder
	e := a.product3DOrderQuery(a.DB, c).Where("id=?", id(c)).Take(&o).Error
	return o, e
}

func (a *App) signedProduct3DFile(ctx context.Context, profile StorageProfile, key string, until time.Time, attachment bool) (string, error) {
	seconds := 60
	if !until.IsZero() {
		seconds = min(seconds, int(time.Until(until)/time.Second))
	}
	if !safeObjectKey(key) || seconds < 1 {
		return "", err3DStorage
	}
	client, e := a.cloudClient(profile, true)
	if e != nil {
		return "", err3DStorage
	}
	r := &oss.GetObjectRequest{Bucket: oss.Ptr(profile.Bucket), Key: oss.Ptr(key), ResponseCacheControl: oss.Ptr("no-store")}
	if attachment {
		r.ResponseContentDisposition = oss.Ptr("attachment")
	}
	signed, e := client.Presign(ctx, r, oss.PresignExpires(time.Duration(seconds)*time.Second))
	if e != nil || (!until.IsZero() && signed.Expiration.After(until)) {
		return "", err3DStorage
	}
	return signed.URL, nil
}

func (a *App) product3DPrivateURL(c *gin.Context, s FileUploadSession, download bool) (string, error) {
	object, e := product3DOriginalObject(a.DB, s)
	if e != nil {
		return "", e
	}
	p, e := a.storageProfile(object.StoreID)
	if e != nil || p.Purpose != "enterprise_private" {
		return "", err3DStorage
	}
	return a.signedProduct3DFile(c.Request.Context(), p, product3DPhysicalKey(object), time.Time{}, download)
}

func product3DOriginalObject(db *gorm.DB, s FileUploadSession) (StoredObject, error) {
	var m Media
	var o StoredObject
	if e := db.Where("id=? AND owner_id=?", s.MediaID, s.OwnerID).Take(&m).Error; e != nil {
		return o, e
	}
	if !product3DPrivateMedia(m) {
		return o, gorm.ErrRecordNotFound
	}
	e := db.Where("object_key=?", m.Path).Take(&o).Error
	return o, e
}

func product3DPhysicalKey(o StoredObject) string {
	if o.RemoteKey != "" {
		return o.RemoteKey
	}
	return o.Key
}

func product3DDeliveryKey(key string) (string, bool) {
	parts := strings.SplitN(key, "/", 4)
	if len(parts) != 4 || parts[0] != "companies" || parts[2] != "3d-delivery" || !safeObjectKey(key) {
		return "", false
	}
	n, e := strconv.ParseUint(parts[1], 10, 64)
	return parts[1], e == nil && n > 0
}

func (a *App) accessProduct3DPhoto(c *gin.Context) {
	if actor(c).Role != "merchant" && !a.hasPermission(actor(c), "product_3d.operate") {
		product3DFail(c, err3DForbidden)
		return
	}
	o, e := a.product3DOrderAsset(c)
	if e != nil {
		product3DFail(c, e)
		return
	}
	var photo Product3DOrderPhoto
	if e = a.DB.Where("order_id=? AND media_id=?", o.ID, product3DAssetID(c)).Take(&photo).Error; e != nil {
		product3DFail(c, e)
		return
	}
	s, e := product3DReadyUpload(a.DB, o, photo.MediaID, product3DPhoto)
	if e != nil {
		product3DFail(c, e)
		return
	}
	url, e := a.product3DPrivateURL(c, s, c.Query("download") == "1")
	if e != nil {
		product3DFail(c, e)
		return
	}
	c.JSON(200, gin.H{"url": url, "size": s.ExpectedBytes})
}

func (a *App) accessProduct3DVersion(c *gin.Context) {
	merchant := actor(c).Role == "merchant"
	if !merchant && !a.hasPermission(actor(c), "product_3d.operate") && !a.hasPermission(actor(c), "product_3d.publish") {
		product3DFail(c, err3DForbidden)
		return
	}
	o, e := a.product3DOrderAsset(c)
	if e != nil {
		product3DFail(c, e)
		return
	}
	var v Product3DVersion
	vid := product3DAssetID(c)
	q := a.DB.Where("order_id=? AND id=?", o.ID, vid)
	if merchant && (o.CurrentVersionID != vid || (o.Kind == "initial" && o.Status != "awaiting_merchant" && o.Status != "awaiting_publish" && o.Status != "completed")) {
		product3DFail(c, gorm.ErrRecordNotFound)
		return
	}
	if o.Kind == "renewal" && o.CurrentVersionID == vid {
		q = a.DB.Where("id=?", vid)
	}
	if e = q.Take(&v).Error; e != nil {
		product3DFail(c, e)
		return
	}
	source := o
	if o.Kind == "renewal" {
		source.ID = v.OrderID
	}
	model, e := product3DReadyUpload(a.DB, source, v.ModelMediaID, product3DModel)
	if e != nil {
		product3DFail(c, e)
		return
	}
	cover, e := product3DReadyUpload(a.DB, source, v.CoverMediaID, product3DCover)
	if e != nil {
		product3DFail(c, e)
		return
	}
	url, e := a.product3DPrivateURL(c, model, false)
	if e != nil {
		product3DFail(c, e)
		return
	}
	coverURL, e := a.product3DPrivateURL(c, cover, false)
	if e != nil {
		product3DFail(c, e)
		return
	}
	c.JSON(200, gin.H{"url": url, "cover_url": coverURL, "size": model.ExpectedBytes})
}

func (a *App) previewProduct3DUpload(c *gin.Context) {
	o, e := a.product3DOrderAsset(c)
	if e != nil {
		product3DFail(c, e)
		return
	}
	s, e := product3DReadyUpload(a.DB, o, product3DAssetID(c), product3DModel)
	if e != nil {
		product3DFail(c, e)
		return
	}
	url, e := a.product3DPrivateURL(c, s, false)
	if e != nil {
		product3DFail(c, e)
		return
	}
	c.JSON(200, gin.H{"url": url, "size": s.ExpectedBytes})
}

func (a *App) publishProduct3DAssets(ctx context.Context, tx *gorm.DB, o Product3DOrder) (Product3DEntitlement, error) {
	h := Product3DEntitlement{ProductID: o.ProductID, VendorID: o.VendorID, VersionID: o.CurrentVersionID}
	p, e := a.cloudProfile("public")
	if e != nil || !a.cloudReady(true) || env("OSS_UPLOADS_ENABLED", "true") != "true" {
		return h, err3DStorage
	}
	client, e := a.cloudClient(p, false)
	if e != nil {
		return h, err3DStorage
	}
	h.DeliveryStoreID = p.ID
	var v Product3DVersion
	if e = tx.Where("id=? AND order_id=?", o.CurrentVersionID, o.ID).Take(&v).Error; e != nil {
		return h, e
	}
	model, e := product3DReadyUpload(tx, o, v.ModelMediaID, product3DModel)
	if e != nil {
		return h, e
	}
	cover, e := product3DReadyUpload(tx, o, v.CoverMediaID, product3DCover)
	if e != nil {
		return h, e
	}
	used, reserved, quota, e := a.ownerUsage(tx, o.OwnerID)
	if e != nil {
		return h, e
	}
	if model.ExpectedBytes+cover.ExpectedBytes > quota-used-reserved {
		return h, err3DQuota
	}
	ctx, cancel := context.WithTimeout(ctx, 24*time.Second)
	defer cancel()
	copyAsset := func(s FileUploadSession, name string) (string, error) {
		original, e := product3DOriginalObject(tx, s)
		if e != nil {
			return "", e
		}
		var source StorageProfile
		if e = tx.First(&source, "id=? AND purpose='enterprise_private'", original.StoreID).Error; e != nil {
			return "", e
		}
		key := fmt.Sprintf("companies/%d/3d-delivery/%d/%d/%s%s", o.VendorID, o.ProductID, v.ID, name, filepath.Ext(s.ObjectKey))
		physical := product3DPhysicalKey(original)
		_, e = client.CopyObject(ctx, &oss.CopyObjectRequest{Bucket: oss.Ptr(p.Bucket), Key: oss.Ptr(key), SourceBucket: oss.Ptr(source.Bucket), SourceKey: oss.Ptr(physical), ForbidOverwrite: oss.Ptr("true"), MetadataDirective: oss.Ptr("REPLACE"), ContentType: oss.Ptr(s.MimeType), CacheControl: oss.Ptr("no-store")})
		// A lost copy response can be recovered only if the immutable bytes match.
		if e != nil && cloudError(e).Error() != "oss_object_conflict" {
			return "", err3DStorage
		}
		store := &ossObjectStore{Client: client, Bucket: p.Bucket}
		if e = verifyObject(ctx, store, key, original.SHA256, original.Size); e != nil {
			return "", err3DStorage
		}
		object := StoredObject{Key: key, StoreID: p.ID, Size: original.Size, SHA256: original.SHA256, UpdatedAt: time.Now().UTC()}
		if e = tx.Create(&object).Error; e != nil {
			return "", e
		}
		if e = tx.Create(&MediaObjectOwner{ObjectKey: key, OwnerID: o.OwnerID, Size: original.Size}).Error; e != nil {
			return "", e
		}
		return key, nil
	}
	h.ModelKey, e = copyAsset(model, "model")
	if e == nil {
		h.CoverKey, e = copyAsset(cover, "cover")
	}
	return h, e
}

func (a *App) publicProduct3D(access bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var display struct {
			VersionID uint64
			EndsAt    *time.Time
			ModelKey  string
			CoverKey  string
			Payload   string
		}
		products := a.publicQuery("product").Where("contents.id=?", id(c))
		fields := `COALESCE(pd.revision_id, d.version_id) AS version_id, d.ends_at,
			COALESCE(pd.model_key, d.model_key) AS model_key,
			COALESCE(pd.cover_key, d.cover_key) AS cover_key, r.payload`
		if e := a.publicProduct3DQuery(products).Select(fields).Take(&display).Error; e != nil {
			product3DFail(c, e)
			return
		}
		response := gin.H{"version_id": display.VersionID}
		var ends time.Time
		if display.EndsAt != nil {
			ends = *display.EndsAt
			response["ends_at"] = ends
		}
		if !access {
			c.JSON(200, response)
			return
		}
		if expected := c.Query("version_id"); expected != "" && expected != strconv.FormatUint(display.VersionID, 10) {
			product3DFail(c, gorm.ErrRecordNotFound)
			return
		}
		if !ends.IsZero() && time.Until(ends) < time.Second {
			product3DFail(c, gorm.ErrRecordNotFound)
			return
		}
		url, size, e := a.product3DDeliveryURL(c, display.ModelKey, ends)
		if e != nil {
			product3DFail(c, e)
			return
		}
		response["url"], response["size"] = url, size
		if display.CoverKey != "" || !ends.IsZero() {
			cover, _, e := a.product3DDeliveryURL(c, display.CoverKey, ends)
			if e != nil {
				product3DFail(c, e)
				return
			}
			response["cover_url"] = cover
		} else {
			var payload Payload
			if e := json.Unmarshal([]byte(display.Payload), &payload); e != nil {
				product3DFail(c, e)
				return
			}
			if len(payload.MediaIDs) > 0 {
				response["cover_url"] = a.mediaAddress(c, payload.MediaIDs[0], "")
			}
		}
		c.JSON(200, response)
	}
}

func (a *App) publicProduct3DQuery(products *gorm.DB) *gorm.DB {
	if !product3DEnabled() {
		return products.Where("1=0")
	}
	// Delivery rows are committed with the published revision. An explicit null
	// removes the model and also prevents an older entitlement from resurfacing.
	return products.Joins(`LEFT JOIN product_3d_revision_deliveries pd ON pd.revision_id=r.id AND pd.product_id=contents.id
		AND JSON_TYPE(JSON_EXTRACT(r.payload, '$.display_3d'))='OBJECT'`).
		Joins(`LEFT JOIN (?) d ON d.product_id=contents.id AND d.vendor_id=contents.vendor_id
		AND JSON_EXTRACT(r.payload, '$.display_3d') IS NULL`, a.legacyProduct3DDeliveries()).
		Where("(pd.revision_id IS NOT NULL OR d.product_id IS NOT NULL)")
}

func (a *App) legacyProduct3DDeliveries() *gorm.DB {
	now := time.Now().UTC()
	return a.DB.Table("product_3d_entitlements d").Select("d.*").
		Joins("JOIN product_3d_versions m ON m.id=d.version_id JOIN product_3d_orders o ON o.id=m.order_id AND o.status='completed' AND o.product_id=d.product_id AND o.current_version_id=m.id").
		Where("d.starts_at<=? AND d.ends_at>=? AND NOT d.merchant_paused AND NOT d.platform_offline AND d.delivery_store_id>0", now, now.Add(time.Second))
}

func (a *App) legacyProduct3D(id uint64) *gorm.DB {
	return a.publicQuery("product").
		Joins("JOIN (?) d ON d.product_id=contents.id AND d.vendor_id=contents.vendor_id", a.legacyProduct3DDeliveries()).
		Where("contents.id=?", id)
}

func (a *App) product3DDeliveryURL(c *gin.Context, key string, ends time.Time) (string, int64, error) {
	var object StoredObject
	if _, ok := product3DDeliveryKey(key); !ok {
		return "", 0, err3DStorage
	}
	if e := a.DB.Where("object_key=?", key).Take(&object).Error; e != nil {
		return "", 0, err3DStorage
	}
	p, e := a.storageProfile(object.StoreID)
	if e != nil || p.Purpose != "enterprise_public" {
		return "", 0, err3DStorage
	}
	physical := product3DPhysicalKey(object)
	if _, ok := product3DDeliveryKey(physical); !ok {
		return "", 0, err3DStorage
	}
	url, e := a.signedProduct3DFile(c.Request.Context(), p, physical, ends, false)
	return url, object.Size, e
}

func product3DImageMime(ext string) string {
	switch ext {
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".png", ".webp":
		return mime.TypeByExtension(ext)
	}
	return ""
}
