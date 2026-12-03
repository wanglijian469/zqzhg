package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"strconv"
	"time"

	"github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

const product3DProductScope = "product_3d_product"

type Product3DDisplay struct {
	ModelID uint64 `json:"model_id"`
	CoverID uint64 `json:"cover_id,omitempty"`
}

type Product3DRevisionDelivery struct {
	RevisionID uint64 `gorm:"primaryKey"`
	ProductID  uint64
	ModelKey   string
	CoverKey   string
}

func (Product3DRevisionDelivery) TableName() string { return "product_3d_revision_deliveries" }

func productRevision3D(p Payload) (Product3DDisplay, bool, error) {
	var display Product3DDisplay
	if len(p.Display3D) == 0 {
		return display, false, nil
	}
	if bytes.Equal(bytes.TrimSpace(p.Display3D), []byte("null")) {
		return display, true, nil
	}
	if json.Unmarshal(p.Display3D, &display) != nil || display.ModelID == 0 || display.CoverID == display.ModelID {
		return display, true, err3DInput
	}
	return display, true, nil
}

func product3DProductUpload(db *gorm.DB, p Content, mid uint64, kind string) (FileUploadSession, error) {
	var s FileUploadSession
	e := db.Where("owner_id=? AND enterprise_id=? AND business_id=? AND business_scope=? AND business_type=? AND media_id=? AND upload_state IN ('completed','restored')", p.OwnerID, p.VendorID, p.ID, product3DProductScope, kind, mid).Take(&s).Error
	return s, e
}

func validateProductRevision3D(db *gorm.DB, p Content, payload Payload) error {
	display, present, e := productRevision3D(payload)
	if !present {
		return nil
	}
	bad := fieldFailure("invalid_request", "display_3d", "product_3d_invalid_request")
	if e != nil || p.Kind != "product" {
		return bad
	}
	if display.ModelID == 0 {
		return nil
	}
	for _, file := range []struct {
		id   uint64
		kind string
	}{{display.ModelID, product3DModel}, {display.CoverID, product3DCover}} {
		if file.id == 0 {
			continue
		}
		s, e := product3DProductUpload(db, p, file.id, file.kind)
		if errors.Is(e, gorm.ErrRecordNotFound) {
			return bad
		}
		if e != nil {
			return e
		}
		if _, e = product3DOriginalObject(db, s); errors.Is(e, gorm.ErrRecordNotFound) {
			return bad
		}
		if e != nil {
			return e
		}
	}
	return nil
}

func editableProduct3D(db *gorm.DB, actor Account, id uint64, lock bool) (Content, error) {
	p, e := loadOwned(db, id, actor, lock)
	if e != nil {
		return p, e
	}
	if actor.Role != "merchant" || p.Kind != "product" || p.VendorID == 0 || p.DraftRevisionID == 0 {
		return p, gorm.ErrRecordNotFound
	}
	var r Revision
	if e = db.Select("id,status").First(&r, p.DraftRevisionID).Error; e != nil {
		return p, e
	}
	if r.Status == "pending" {
		return p, err3DConflict
	}
	return p, nil
}

func (a *App) previewProduct3DModel(c *gin.Context) {
	var p Content
	if e := a.DB.Where("id=? AND owner_id=? AND kind='product'", id(c), actor(c).ID).Take(&p).Error; e != nil {
		product3DFail(c, e)
		return
	}
	s, e := product3DProductUpload(a.DB, p, product3DAssetID(c), product3DModel)
	if e != nil {
		product3DFail(c, e)
		return
	}
	u, e := a.product3DPrivateURL(c, s, false)
	if e != nil {
		product3DFail(c, e)
		return
	}
	cover, _ := strconv.ParseUint(c.Query("cover_id"), 10, 64)
	a.respondProduct3DPreview(c, p, u, s.ExpectedBytes, cover)
}

func (a *App) previewProduct3DRevision(c *gin.Context) {
	var revision Revision
	var p Content
	if e := a.DB.Where("id=? AND status IN ('pending','approved','rejected')", id(c)).Take(&revision).Error; e != nil {
		product3DFail(c, e)
		return
	}
	if e := a.DB.Where("id=? AND kind='product'", revision.ContentID).Take(&p).Error; e != nil {
		product3DFail(c, e)
		return
	}
	var payload Payload
	if e := json.Unmarshal([]byte(revision.Payload), &payload); e != nil {
		product3DFail(c, e)
		return
	}
	d, _, e := productRevision3D(payload)
	if e != nil || d.ModelID == 0 {
		product3DFail(c, gorm.ErrRecordNotFound)
		return
	}
	s, e := product3DProductUpload(a.DB, p, d.ModelID, product3DModel)
	if e != nil {
		product3DFail(c, e)
		return
	}
	u, e := a.product3DPrivateURL(c, s, false)
	if e != nil {
		product3DFail(c, e)
		return
	}
	a.respondProduct3DPreview(c, p, u, s.ExpectedBytes, d.CoverID)
}

func (a *App) respondProduct3DPreview(c *gin.Context, p Content, model string, size int64, coverID uint64) {
	response := gin.H{"url": model, "size": size}
	if coverID != 0 {
		s, e := product3DProductUpload(a.DB, p, coverID, product3DCover)
		if e != nil {
			product3DFail(c, e)
			return
		}
		u, e := a.product3DPrivateURL(c, s, false)
		if e != nil {
			product3DFail(c, e)
			return
		}
		response["cover_url"] = u
	}
	c.JSON(200, response)
}

// The publication worker writes this delivery in the same transaction as the
// product pointer. Private source IDs never enter the generic media publisher.
func (a *App) publishProduct3DRevision(ctx context.Context, tx *gorm.DB, p Content, revision Revision) error {
	var payload Payload
	if e := json.Unmarshal([]byte(revision.Payload), &payload); e != nil {
		return e
	}
	d, _, e := productRevision3D(payload)
	if e != nil || d.ModelID == 0 {
		return e
	}
	profile, e := a.cloudProfile("public")
	if e != nil || !a.cloudReadyDB(tx, true) {
		return err3DStorage
	}
	client, e := a.cloudClient(profile, false)
	if e != nil {
		return err3DStorage
	}
	delivery := Product3DRevisionDelivery{RevisionID: revision.ID, ProductID: p.ID}
	files := []struct {
		id   uint64
		kind string
		dest *string
	}{{d.ModelID, product3DModel, &delivery.ModelKey}, {d.CoverID, product3DCover, &delivery.CoverKey}}
	for _, file := range files {
		if file.id == 0 {
			continue
		}
		s, e := product3DProductUpload(tx, p, file.id, file.kind)
		if e != nil {
			return e
		}
		source, e := product3DOriginalObject(tx, s)
		if e != nil {
			return e
		}
		key := fmt.Sprintf("companies/%d/3d-delivery/%d/media-%d%s", p.VendorID, p.ID, file.id, filepath.Ext(source.Key))
		*file.dest = key
		var existing StoredObject
		e = tx.Where("object_key=?", key).Take(&existing).Error
		if e == nil {
			if existing.SHA256 != source.SHA256 || existing.Size != source.Size {
				return err3DStorage
			}
			store, storageErr := a.objectStore(existing)
			if storageErr != nil || verifyObject(ctx, store, existing.Key, existing.SHA256, existing.Size) != nil {
				return err3DStorage
			}
			continue
		}
		if !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
		used, reserved, limit, e := a.ownerUsage(tx, p.OwnerID)
		if e != nil {
			return e
		}
		if source.Size > limit-used-reserved {
			return err3DQuota
		}
		var private StorageProfile
		if e = tx.First(&private, "id=? AND purpose='enterprise_private'", source.StoreID).Error; e != nil {
			return e
		}
		_, e = client.CopyObject(ctx, &oss.CopyObjectRequest{Bucket: oss.Ptr(profile.Bucket), Key: oss.Ptr(key), SourceBucket: oss.Ptr(private.Bucket), SourceKey: oss.Ptr(product3DPhysicalKey(source)), ForbidOverwrite: oss.Ptr("true"), MetadataDirective: oss.Ptr("REPLACE"), ContentType: oss.Ptr(s.MimeType), CacheControl: oss.Ptr("no-store")})
		if e != nil && cloudError(e).Error() != "oss_object_conflict" {
			return err3DStorage
		}
		if e = verifyObject(ctx, &ossObjectStore{Client: client, Bucket: profile.Bucket}, key, source.SHA256, source.Size); e != nil {
			return err3DStorage
		}
		if e = tx.Create(&StoredObject{Key: key, StoreID: profile.ID, Size: source.Size, SHA256: source.SHA256, UpdatedAt: time.Now().UTC()}).Error; e != nil {
			return e
		}
		if e = tx.Create(&MediaObjectOwner{ObjectKey: key, OwnerID: p.OwnerID, Size: source.Size}).Error; e != nil {
			return e
		}
	}
	return tx.Create(&delivery).Error
}
