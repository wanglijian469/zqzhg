package main

import (
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type product3DActionRequest struct {
	Action      string `json:"action"`
	RequestID   string `json:"request_id"`
	VersionID   uint64 `json:"version_id"`
	ModelID     uint64 `json:"model_id"`
	CoverID     uint64 `json:"cover_id"`
	AmountCents int64  `json:"amount_cents"`
	Reference   string `json:"reference"`
	Note        string `json:"note"`
}

func (a *App) product3DActionAllowed(c *gin.Context, action string) bool {
	who := actor(c)
	if who.Role == "merchant" {
		return action == "cancel" || action == "confirm" || action == "request_changes" || action == "pause" || action == "resume"
	}
	permission := map[string]string{
		"pay": "finance", "refund": "finance", "cost": "finance", "cancel": "operate", "start": "operate", "submit_version": "operate",
		"publish": "publish", "reject": "publish", "offline": "publish", "restore": "publish",
	}[action]
	return permission != "" && a.hasPermission(who, "product_3d."+permission)
}

func (a *App) applyProduct3DAction(c *gin.Context) {
	var req product3DActionRequest
	if c.ShouldBindJSON(&req) != nil || !product3DRequestID(req.RequestID) {
		product3DFail(c, err3DInput)
		return
	}
	req.Note, req.Reference = strings.TrimSpace(req.Note), strings.TrimSpace(req.Reference)
	if utf8.RuneCountInString(req.Note) > 1000 || utf8.RuneCountInString(req.Reference) > 200 {
		product3DFail(c, err3DInput)
		return
	}
	if !a.product3DActionAllowed(c, req.Action) {
		product3DFail(c, err3DForbidden)
		return
	}
	var order Product3DOrder
	who := actor(c).ID
	var orderScope Product3DOrder
	if e := a.product3DOrderQuery(a.DB, c).First(&orderScope, "id=?", id(c)).Error; e != nil {
		product3DFail(c, e)
		return
	}
	err := a.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		if req.Action == "publish" {
			var owner Account
			if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").First(&owner, orderScope.OwnerID).Error; e != nil {
				return e
			}
		}
		var product Content
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&product, "id=? AND kind='product' AND vendor_id=? AND owner_id=?", orderScope.ProductID, orderScope.VendorID, orderScope.OwnerID).Error; e != nil {
			return e
		}
		if e := a.product3DOrderQuery(tx, c).Clauses(clause.Locking{Strength: "UPDATE"}).First(&order, "id=?", orderScope.ID).Error; e != nil {
			return e
		}
		fp := product3DFingerprint(req)
		var op Product3DAction
		e := tx.Where("order_id=? AND actor_id=? AND request_id=?", order.ID, who, req.RequestID).Take(&op).Error
		if e == nil {
			if op.Fingerprint != fp {
				return err3DConflict
			}
			return nil
		}
		if !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
		before := order.Status
		note, e := a.transitionProduct3DOrder(c, tx, &order, req)
		if e != nil {
			return e
		}
		if e = tx.Save(&order).Error; e != nil {
			return e
		}
		op = Product3DAction{OrderID: order.ID, ActorID: who, RequestID: req.RequestID, Fingerprint: fp, Action: req.Action, FromStatus: before, ToStatus: order.Status, VersionID: order.CurrentVersionID, Note: note}
		if e = tx.Create(&op).Error; e != nil {
			return e
		}
		return recordOperation(tx, who, "product_3d_order", order.ID, "product_3d_"+req.Action, before+" → "+order.Status)
	})
	if err != nil {
		product3DFail(c, err)
		return
	}
	c.JSON(200, a.product3DView(c, order))
}

func (a *App) transitionProduct3DOrder(c *gin.Context, tx *gorm.DB, o *Product3DOrder, req product3DActionRequest) (string, error) {
	now := time.Now().UTC().Truncate(time.Millisecond)
	actorID := actor(c).ID
	state := o.Status
	switch req.Action {
	case "cancel":
		if state != "pending_payment" {
			return "", err3DConflict
		}
		o.Status, o.OpenProductID = "cancelled", nil
	case "pay":
		if state != "pending_payment" || o.PaymentStatus != "unpaid" {
			return "", err3DConflict
		}
		if req.AmountCents != o.AmountCents || req.Reference == "" {
			return "", err3DInput
		}
		o.PaidBy, o.PaidCents, o.PaidAt, o.PaymentReference = actorID, req.AmountCents, &now, req.Reference
		o.Status, o.PaymentStatus = "paid", "paid"
		if o.Kind == "renewal" {
			var h Product3DEntitlement
			if e := tx.First(&h, "product_id=? AND vendor_id=? AND version_id=?", o.ProductID, o.VendorID, o.CurrentVersionID).Error; e != nil {
				return "", e
			}
			start := now
			if h.EndsAt.After(now) {
				start = h.EndsAt
			} else {
				h.StartsAt = now
			}
			h.EndsAt = start.AddDate(0, 0, o.Days)
			if e := tx.Save(&h).Error; e != nil {
				return "", e
			}
			o.Status, o.OpenProductID, o.ServiceStartsAt, o.ServiceEndsAt = "completed", nil, &start, &h.EndsAt
		}
	case "refund":
		if o.OpenProductID == nil || o.PaymentStatus != "paid" {
			return "", err3DConflict
		}
		if req.AmountCents != o.PaidCents || req.Reference == "" {
			return "", err3DInput
		}
		o.RefundedBy, o.RefundedCents, o.RefundedAt, o.RefundReference = actorID, req.AmountCents, &now, req.Reference
		o.Status, o.PaymentStatus, o.OpenProductID = "cancelled", "refunded", nil
	case "cost":
		if o.PaymentStatus == "unpaid" || req.AmountCents < 0 || req.AmountCents > product3DMaxCents {
			return "", err3DInput
		}
		o.CostCents = req.AmountCents
	case "start":
		if state != "paid" {
			return "", err3DConflict
		}
		o.Status = "in_production"
	case "submit_version":
		if state != "in_production" || req.ModelID == 0 || req.CoverID == 0 {
			return "", err3DConflict
		}
		if _, e := product3DReadyUpload(tx, *o, req.ModelID, product3DModel); e != nil {
			return "", e
		}
		if _, e := product3DReadyUpload(tx, *o, req.CoverID, product3DCover); e != nil {
			return "", e
		}
		var used int64
		if e := tx.Model(&Product3DVersion{}).Where("model_media_id=?", req.ModelID).Count(&used).Error; e != nil {
			return "", e
		}
		if used > 0 {
			return "", err3DConflict
		}
		v := Product3DVersion{OrderID: o.ID, ModelMediaID: req.ModelID, CoverMediaID: req.CoverID, CreatedBy: actorID}
		if e := tx.Create(&v).Error; e != nil {
			return "", e
		}
		o.Status, o.CurrentVersionID = "awaiting_merchant", v.ID
	case "confirm", "request_changes", "reject":
		expected := "awaiting_merchant"
		if req.Action == "reject" {
			expected = "awaiting_publish"
		}
		if state != expected || req.VersionID == 0 || o.CurrentVersionID != req.VersionID {
			return "", err3DConflict
		}
		if req.Action == "confirm" {
			o.Status = "awaiting_publish"
		} else {
			if req.Note == "" {
				return "", err3DInput
			}
			o.Status = "in_production"
			return req.Note, nil
		}
	case "publish":
		if state != "awaiting_publish" || req.VersionID == 0 || o.CurrentVersionID != req.VersionID {
			return "", err3DConflict
		}
		var public Content
		if e := (&App{DB: tx}).publicQuery("product").Select("contents.*").Where("contents.id=?", o.ProductID).Take(&public).Error; e != nil {
			if errors.Is(e, gorm.ErrRecordNotFound) {
				return "", err3DConflict
			}
			return "", e
		}
		h, e := a.publishProduct3DAssets(c.Request.Context(), tx, *o)
		if e != nil {
			return "", e
		}
		// Publication time follows durable verification of both OSS copies.
		start := time.Now().UTC().Truncate(time.Millisecond)
		h.StartsAt, h.EndsAt = start, start.AddDate(0, 0, o.Days)
		if e = tx.Create(&h).Error; e != nil {
			return "", e
		}
		o.Status, o.OpenProductID, o.ServiceStartsAt, o.ServiceEndsAt = "completed", nil, &h.StartsAt, &h.EndsAt
	case "pause", "resume", "offline", "restore":
		if state != "completed" {
			return "", err3DConflict
		}
		var h Product3DEntitlement
		if e := tx.First(&h, "product_id=? AND vendor_id=?", o.ProductID, o.VendorID).Error; e != nil {
			return "", e
		}
		if req.Action == "pause" || req.Action == "resume" {
			h.MerchantPaused = req.Action == "pause"
		} else {
			h.PlatformOffline = req.Action == "offline"
		}
		if e := tx.Save(&h).Error; e != nil {
			return "", e
		}
	default:
		return "", err3DInput
	}
	return "", nil
}

func (a *App) product3DRoutes(pub, merchant, admin *gin.RouterGroup) {
	for _, root := range []*gin.RouterGroup{merchant, admin} {
		g := root.Group("/product-3d", product3DGate)
		g.GET("/orders", a.listProduct3DOrders)
		g.GET("/orders/:id", a.getProduct3DOrder)
		g.POST("/orders/:id/actions", product3DLegacyGate, a.applyProduct3DAction)
		g.GET("/orders/:id/photos/:asset", a.accessProduct3DPhoto)
		g.GET("/orders/:id/versions/:asset", a.accessProduct3DVersion)
		a.product3DUploadRoutes(g)
	}
	m := merchant.Group("/product-3d", product3DGate)
	m.GET("/packages", a.listProduct3DPackages)
	m.POST("/orders", product3DLegacyGate, a.createProduct3DOrder)
	m.GET("/products/:id/models/:asset", a.previewProduct3DModel)
	m.GET("/products/:id/generation", a.getProduct3DGeneration)
	m.POST("/products/:id/generation", a.createProduct3DGeneration)
	p := admin.Group("/product-3d", product3DGate)
	p.GET("/packages", a.listProduct3DPackages)
	p.POST("/packages", product3DLegacyGate, a.saveProduct3DPackage)
	p.PUT("/packages/:id", product3DLegacyGate, a.saveProduct3DPackage)
	p.GET("/revisions/:id", a.previewProduct3DRevision)
	p.GET("/orders/:id/uploaded/:asset", a.previewProduct3DUpload)
	public := pub.Group("/products/:id/3d", product3DGate)
	public.GET("", a.publicProduct3D(false))
	public.GET("/access", a.publicProduct3D(true))
}

func product3DLegacyEnabled() bool { return env("PRODUCT_3D_LEGACY", "false") == "true" }

func product3DLegacyGate(c *gin.Context) {
	if !product3DLegacyEnabled() {
		c.Abort()
		fail(c, 404, "not_found")
		return
	}
	c.Next()
}
