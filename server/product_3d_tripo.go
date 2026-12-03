package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type Product3DGenerationTask struct {
	ID          uint64    `json:"id"`
	ProductID   uint64    `json:"-"`
	VendorID    uint64    `json:"-"`
	OwnerID     uint64    `json:"-"`
	RequestID   string    `json:"-"`
	Fingerprint string    `json:"-"`
	Views       string    `json:"-"`
	State       string    `json:"state"`
	ProviderID  string    `json:"-"`
	UploadID    string    `json:"-"`
	ModelID     uint64    `json:"model_id,omitempty"`
	Error       string    `json:"error,omitempty"`
	NextAt      time.Time `json:"-"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

func (Product3DGenerationTask) TableName() string { return "product_3d_generation_tasks" }

var tripoIdentifier = regexp.MustCompile(`^[A-Za-z0-9_-]{1,170}$`)

func product3DTripoSettings() (string, string, bool) {
	workspace := strings.TrimSpace(env("PRODUCT_3D_TRIPO_WORKSPACE", ""))
	key := strings.TrimSpace(env("PRODUCT_3D_TRIPO_API_KEY", ""))
	if !product3DEnabled() || env("PRODUCT_3D_GENERATION_ENABLED", "false") != "true" || !tripoIdentifier.MatchString(workspace) || key == "" {
		return "", "", false
	}
	return "https://" + strings.ToLower(workspace) + ".cn-beijing.maas.aliyuncs.com", key, true
}

func product3DGenerationVendor(vendor uint64) bool {
	if vendor == 0 {
		return false
	}
	for _, item := range strings.Split(env("PRODUCT_3D_GENERATION_VENDOR_IDS", ""), ",") {
		if strings.TrimSpace(item) == strconv.FormatUint(vendor, 10) {
			return true
		}
	}
	return false
}

func (a *App) canGenerateProduct3D(c *gin.Context, pid uint64) bool {
	if _, _, on := product3DTripoSettings(); !on || !a.cloudDirectEnabled() {
		return false
	}
	var p Content
	if e := a.DB.Select("id,vendor_id").Where("id=? AND kind='product' AND owner_id=?", pid, actor(c).ID).Take(&p).Error; e != nil {
		return false
	}
	return product3DGenerationVendor(p.VendorID)
}

func (a *App) getProduct3DGeneration(c *gin.Context) {
	var product Content
	if e := a.DB.Where("id=? AND owner_id=? AND kind='product'", id(c), actor(c).ID).Take(&product).Error; e != nil {
		product3DFail(c, e)
		return
	}
	var task Product3DGenerationTask
	e := a.DB.Where("product_id=? AND owner_id=? AND vendor_id=?", product.ID, product.OwnerID, product.VendorID).Order("id DESC").Take(&task).Error
	if e != nil && !errors.Is(e, gorm.ErrRecordNotFound) {
		product3DFail(c, e)
		return
	}
	response := gin.H{"enabled": a.canGenerateProduct3D(c, product.ID)}
	if product.PublishedRevisionID > 0 {
		var count int64
		e = a.legacyProduct3D(product.ID).Where("JSON_EXTRACT(r.payload, '$.display_3d') IS NULL").Count(&count).Error
		if e != nil {
			product3DFail(c, e)
			return
		}
		response["legacy_display"] = count > 0
	}
	if task.ID != 0 {
		var views []uint64
		_ = json.Unmarshal([]byte(task.Views), &views)
		response["task"], response["views"] = task, views
	}
	c.JSON(200, response)
}

type product3DGenerationRequest struct {
	RequestID string   `json:"request_id"`
	Views     []uint64 `json:"views"`
	Consent   bool     `json:"consent"`
}

func validProduct3DViews(views []uint64) bool {
	if len(views) != 4 || views[0] == 0 {
		return false
	}
	seen := map[uint64]bool{}
	for _, id := range views {
		if id != 0 {
			if seen[id] {
				return false
			}
			seen[id] = true
		}
	}
	return len(seen) >= 2
}

func (a *App) createProduct3DGeneration(c *gin.Context) {
	var req product3DGenerationRequest
	if c.ShouldBindJSON(&req) != nil || !req.Consent || !product3DRequestID(req.RequestID) || !validProduct3DViews(req.Views) {
		product3DFail(c, err3DInput)
		return
	}
	if !a.canGenerateProduct3D(c, id(c)) {
		product3DFail(c, err3DForbidden)
		return
	}
	var task Product3DGenerationTask
	fp := product3DFingerprint(req.Views)
	err := a.DB.Transaction(func(tx *gorm.DB) error {
		p, e := loadOwned(tx, id(c), actor(c), true)
		if e != nil {
			return e
		}
		e = tx.Where("product_id=? AND request_id=? AND owner_id=?", p.ID, req.RequestID, p.OwnerID).Take(&task).Error
		if e == nil {
			if task.Fingerprint != fp {
				return err3DConflict
			}
			return nil
		}
		if !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
		if _, e = editableProduct3D(tx, actor(c), p.ID, false); e != nil {
			return e
		}
		var active int64
		if e = tx.Model(&task).Where("product_id=? AND state IN ('queued','submitting','running','saving')", p.ID).Count(&active).Error; e != nil {
			return e
		}
		if active > 0 {
			return err3DConflict
		}
		for _, mid := range req.Views {
			if mid == 0 {
				continue
			}
			s, e := product3DProductUpload(tx, p, mid, product3DPhoto)
			if e != nil {
				return e
			}
			if s.MimeType != "image/jpeg" && s.MimeType != "image/png" {
				return err3DInput
			}
		}
		views, _ := json.Marshal(req.Views)
		task = Product3DGenerationTask{ProductID: p.ID, VendorID: p.VendorID, OwnerID: p.OwnerID, RequestID: req.RequestID, Fingerprint: fp, Views: string(views), State: "queued", NextAt: time.Now().UTC()}
		if e = tx.Create(&task).Error; e != nil {
			return e
		}
		return recordOperation(tx, p.OwnerID, "product", p.ID, "product_3d_generation_requested", "reference_photo_consent=true")
	})
	if err != nil {
		product3DFail(c, err)
		return
	}
	c.JSON(202, task)
}

type tripoResponse struct {
	Output struct {
		ID      string `json:"task_id"`
		Status  string `json:"task_status"`
		Results []struct {
			Model string `json:"model_url"`
			PBR   string `json:"pbr_model_url"`
		} `json:"results"`
	} `json:"output"`
}

func product3DHTTPClient() *http.Client {
	return &http.Client{Timeout: 30 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

func tripoJSON(ctx context.Context, client *http.Client, method, path, key string, data any) (tripoResponse, error) {
	var result tripoResponse
	var source io.Reader
	if data != nil {
		raw, e := json.Marshal(data)
		if e != nil {
			return result, e
		}
		source = bytes.NewReader(raw)
	}
	r, e := http.NewRequestWithContext(ctx, method, path, source)
	if e != nil {
		return result, e
	}
	r.Header.Set("Authorization", "Bearer "+key)
	if data != nil {
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("X-DashScope-Async", "enable")
	}
	response, e := client.Do(r)
	if e != nil {
		return result, e
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return result, fmt.Errorf("provider_http_%d", response.StatusCode)
	}
	e = json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&result)
	return result, e
}

func tripoModel(ctx context.Context, client *http.Client, address string) ([]byte, error) {
	u, e := url.Parse(address)
	if e != nil || u.Scheme != "https" || u.User != nil || u.Port() != "" || u.Hostname() != "openapi.cdn.tripo3d.com" {
		return nil, errProduct3DGLB
	}
	r, e := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if e != nil {
		return nil, e
	}
	response, e := client.Do(r)
	if e != nil {
		return nil, e
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		return nil, fmt.Errorf("provider_download_failed")
	}
	data, e := io.ReadAll(io.LimitReader(response.Body, product3DMaxGLB+1))
	if e != nil {
		return nil, e
	}
	return data, validateProductGLB(data)
}

func (a *App) startProduct3DGeneration(ctx context.Context) {
	if _, _, enabled := product3DTripoSettings(); !enabled {
		return
	}
	go func() {
		client := product3DHTTPClient()
		timer := time.NewTicker(3 * time.Second)
		defer timer.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-timer.C:
				a.advanceProduct3DGeneration(ctx, client)
			}
		}
	}()
}

func (a *App) advanceProduct3DGeneration(parent context.Context, client *http.Client) {
	base, key, enabled := product3DTripoSettings()
	if !enabled {
		return
	}
	operations := a.operations()
	if operations.maintenance.Load() || operations.pauseWrites.Load() {
		return
	}
	operations.gate.RLock()
	defer operations.gate.RUnlock()
	operations.writes.RLock()
	defer operations.writes.RUnlock()
	if operations.maintenance.Load() || operations.pauseWrites.Load() {
		return
	}
	ctx, cancel := context.WithTimeout(parent, 95*time.Second)
	defer cancel()
	var task Product3DGenerationTask
	now := time.Now().UTC().Truncate(time.Millisecond)
	lease := now.Add(2 * time.Minute)
	if e := a.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("state IN ('queued','submitting','running','saving') AND next_at<=?", now).Order("next_at,id").Take(&task).Error; e != nil {
			return e
		}
		changes := map[string]any{"next_at": lease}
		if task.State == "queued" {
			changes["state"] = "submitting"
		}
		return tx.Model(&Product3DGenerationTask{}).Where("id=?", task.ID).Updates(changes).Error
	}); e != nil {
		return
	}
	update := func(values map[string]any) {
		_ = a.DB.Model(&Product3DGenerationTask{}).Where("id=? AND next_at=?", task.ID, lease).Updates(values).Error
	}
	failed := func(code string) { update(map[string]any{"state": "failed", "error": code}) }
	retry := func() { update(map[string]any{"next_at": time.Now().UTC().Add(18 * time.Second)}) }
	if !product3DGenerationVendor(task.VendorID) || now.Sub(task.CreatedAt) > 23*time.Hour {
		failed("product_3d_generation_expired")
		return
	}
	var p Content
	if e := a.DB.Where("id=? AND owner_id=? AND vendor_id=? AND kind='product'", task.ProductID, task.OwnerID, task.VendorID).Take(&p).Error; e != nil {
		failed("not_found")
		return
	}
	switch task.State {
	case "queued":
		views, e := a.tripoInputs(ctx, p, task.Views)
		if e != nil {
			failed("product_3d_generation_inputs")
			return
		}
		result, e := tripoJSON(ctx, client, http.MethodPost, base+"/api/v1/services/aigc/video-generation/3d-generation", key, map[string]any{"model": "Tripo/Tripo-P1.0", "input": map[string]any{"images": views}, "parameters": map[string]any{"texture_quality": "standard", "face_limit": 20000}})
		if e != nil || !tripoIdentifier.MatchString(result.Output.ID) {
			failed("product_3d_generation_submit")
			return
		}
		update(map[string]any{"state": "running", "provider_id": result.Output.ID, "next_at": now.Add(15 * time.Second)})
	case "submitting":
		failed("product_3d_generation_submit") // Never automatically resend an uncertain create.
	case "running":
		result, e := tripoJSON(ctx, client, http.MethodGet, base+"/api/v1/tasks/"+url.PathEscape(task.ProviderID), key, nil)
		if e != nil {
			retry()
			return
		}
		switch result.Output.Status {
		case "PENDING", "RUNNING":
			retry()
		case "SUCCEEDED":
			if len(result.Output.Results) == 0 {
				failed("product_3d_generation_failed")
				return
			}
			model := result.Output.Results[0].PBR
			if model == "" {
				model = result.Output.Results[0].Model
			}
			data, e := tripoModel(ctx, client, model)
			if errors.Is(e, errProduct3DGLB) {
				failed(e.Error())
				return
			}
			if e != nil {
				retry()
				return
			}
			u, e := a.storeProduct3DGeneration(ctx, p, task.ID, data)
			if e != nil {
				failed(cloudProcessingError(e))
				return
			}
			update(map[string]any{"state": "saving", "upload_id": u.ID, "next_at": time.Now().UTC()})
		default:
			failed("product_3d_generation_failed")
		}
	case "saving":
		var upload FileUploadSession
		if e := a.DB.Where("id=? AND owner_id=? AND business_id=? AND business_scope=? AND business_type=?", task.UploadID, task.OwnerID, task.ProductID, product3DProductScope, product3DModel).Take(&upload).Error; e != nil {
			failed("product_3d_storage_unavailable")
			return
		}
		switch upload.UploadState {
		case "completed":
			update(map[string]any{"state": "completed", "model_id": upload.MediaID})
		case "validating":
			retry()
		default:
			if upload.Error != "" {
				failed(upload.Error)
			} else {
				failed("product_3d_storage_unavailable")
			}
		}
	}
}

func (a *App) tripoInputs(ctx context.Context, p Content, raw string) ([]map[string]string, error) {
	var views []uint64
	if json.Unmarshal([]byte(raw), &views) != nil || !validProduct3DViews(views) {
		return nil, err3DInput
	}
	result := make([]map[string]string, 4)
	for i, id := range views {
		result[i] = map[string]string{}
		if id == 0 {
			continue
		}
		s, e := product3DProductUpload(a.DB, p, id, product3DPhoto)
		if e != nil {
			return nil, e
		}
		if s.MimeType != "image/jpeg" && s.MimeType != "image/png" {
			return nil, err3DInput
		}
		o, e := product3DOriginalObject(a.DB, s)
		if e != nil {
			return nil, e
		}
		profile, e := a.storageProfile(o.StoreID)
		if e != nil || profile.Purpose != "enterprise_private" {
			return nil, err3DStorage
		}
		signed, e := a.signedObject(ctx, profile, product3DPhysicalKey(o), "GET", 0, "")
		if e != nil {
			return nil, e
		}
		result[i] = map[string]string{"type": strings.TrimPrefix(s.MimeType, "image/"), "file_token": signed.URL}
	}
	return result, nil
}

func (a *App) storeProduct3DGeneration(ctx context.Context, p Content, task uint64, data []byte) (FileUploadSession, error) {
	sha := fmt.Sprintf("%x", sha256.Sum256(data))
	req := cloudUploadRequest{IdempotencyKey: fmt.Sprintf("3d-generation-%d", task), Kind: product3DModel, BusinessKind: product3DProductScope, BusinessID: p.ID, Filename: sha + ".glb", MimeType: "model/gltf-binary", Size: int64(len(data))}
	u, e := a.reserveCloudUpload(req, p.OwnerID, p.VendorID, p.OwnerID, ".glb")
	if e != nil || u.UploadState == "completed" || u.UploadState == "validating" {
		return u, e
	}
	if u.UploadState != "uploading" || !u.ExpiresAt.After(time.Now()) {
		return u, err3DConflict
	}
	profile, e := a.storageProfile(u.StoreID)
	if e != nil {
		return u, e
	}
	client, e := a.cloudClient(profile, false)
	if e != nil {
		return u, e
	}
	_, e = client.PutObject(ctx, &oss.PutObjectRequest{Bucket: oss.Ptr(profile.Bucket), Key: oss.Ptr(u.ObjectKey), Body: bytes.NewReader(data), ContentLength: oss.Ptr(req.Size), ContentType: oss.Ptr(req.MimeType), ForbidOverwrite: oss.Ptr("true")})
	if e != nil && (cloudError(e).Error() != "oss_object_conflict" || verifyObject(ctx, &ossObjectStore{Client: client, Bucket: profile.Bucket}, u.ObjectKey, sha, req.Size) != nil) {
		return u, err3DStorage
	}
	e = a.DB.WithContext(ctx).Model(&u).Where("upload_state='uploading'").Update("upload_state", "validating").Error
	return u, e
}
