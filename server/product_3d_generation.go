package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"fmt"
	"time"

	"github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss"
)

// Future connectors receive approved reference inputs from the application.
// Provider task IDs and results never grant access to company files.
type product3DGenerationProvider interface {
	createGenerationTask(context.Context, product3DGenerationInput) (string, error)
	getGenerationStatus(context.Context, string) (product3DGenerationStatus, error)
	getGenerationResult(context.Context, string) (product3DGenerationResult, error)
}

type product3DGenerationInput struct {
	OrderID         uint64
	ReferenceImages [][]byte
}

type product3DGenerationStatus string

type product3DGenerationResult struct {
	GLB       []byte
	Simulated bool
}

// saveModelToOSS hands a real provider result to the same private upload
// worker as a manually uploaded model. Submission and review are separate.
func (a *App) saveModelToOSS(ctx context.Context, orderID uint64, operator Account, requestID string, result product3DGenerationResult) (FileUploadSession, error) {
	var empty FileUploadSession
	if !a.hasPermission(operator, "product_3d.operate") {
		return empty, err3DForbidden
	}
	if result.Simulated || !product3DRequestID(requestID) {
		return empty, err3DInput
	}
	if !product3DEnabled() || !a.cloudReady(false) || env("OSS_UPLOADS_ENABLED", "true") != "true" {
		return empty, err3DStorage
	}
	if e := validateProductGLB(result.GLB); e != nil {
		return empty, e
	}
	var order Product3DOrder
	if e := a.DB.WithContext(ctx).First(&order, "id=? AND kind='initial' AND status='in_production'", orderID).Error; e != nil {
		return empty, e
	}
	sha := fmt.Sprintf("%x", sha256.Sum256(result.GLB))
	req := cloudUploadRequest{IdempotencyKey: "3d-provider-" + digestText(requestID), Kind: product3DModel, BusinessKind: "product_3d_order", BusinessID: orderID, Filename: sha + ".glb", Size: int64(len(result.GLB)), MimeType: "model/gltf-binary"}
	s, e := a.reserveCloudUpload(req, order.OwnerID, order.VendorID, operator.ID, ".glb")
	if e != nil || s.UploadState == "completed" || s.UploadState == "validating" {
		return s, e
	}
	if s.UploadState != "uploading" || s.ActorID != operator.ID || !s.ExpiresAt.After(time.Now()) {
		return empty, err3DConflict
	}
	p, e := a.storageProfile(s.StoreID)
	if e != nil {
		return empty, err3DStorage
	}
	client, e := a.cloudClient(p, false)
	if e != nil {
		return empty, err3DStorage
	}
	_, e = client.PutObject(ctx, &oss.PutObjectRequest{Bucket: oss.Ptr(p.Bucket), Key: oss.Ptr(s.ObjectKey), Body: bytes.NewReader(result.GLB), ContentLength: oss.Ptr(req.Size), ContentType: oss.Ptr(req.MimeType), ForbidOverwrite: oss.Ptr("true")})
	if e != nil {
		if cloudError(e).Error() != "oss_object_conflict" || verifyObject(ctx, &ossObjectStore{Client: client, Bucket: p.Bucket}, s.ObjectKey, sha, req.Size) != nil {
			return empty, err3DStorage
		}
	}
	e = a.DB.WithContext(ctx).Model(&FileUploadSession{}).Where("id=? AND upload_state='uploading'", s.ID).Updates(map[string]any{"upload_state": "validating", "updated_at": time.Now().UTC()}).Error
	if e != nil {
		return empty, e
	}
	e = a.DB.WithContext(ctx).First(&s, "id=?", s.ID).Error
	return s, e
}
