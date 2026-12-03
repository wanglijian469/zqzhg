package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type Product3DPackage struct {
	ID           uint64    `json:"id"`
	Name         string    `json:"name"`
	NameEN       string    `gorm:"column:name_en" json:"name_en"`
	InitialCents int64     `json:"initial_cents"`
	RenewalCents int64     `json:"renewal_cents"`
	Days         int       `json:"days"`
	Enabled      bool      `json:"enabled"`
	UpdatedAt    time.Time `json:"-"`
}

type Product3DOrder struct {
	ID                     uint64     `json:"id"`
	ProductID              uint64     `json:"product_id"`
	VendorID               uint64     `json:"vendor_id"`
	OwnerID                uint64     `json:"-"`
	OpenProductID          *uint64    `json:"-"`
	RequestID              string     `json:"-"`
	Fingerprint            string     `json:"-"`
	PackageID              uint64     `json:"package_id"`
	PackageName            string     `json:"package_name"`
	PackageNameEN          string     `gorm:"column:package_name_en" json:"package_name_en"`
	ProductName            string     `json:"product_name"`
	VendorName             string     `json:"vendor_name"`
	AmountCents, CostCents int64      `json:"-"`
	Days                   int        `json:"days"`
	Kind                   string     `json:"kind"`
	Status                 string     `json:"status"`
	PaymentStatus          string     `json:"payment_status"`
	PaidCents              int64      `json:"-"`
	PaidBy                 uint64     `json:"-"`
	PaidAt                 *time.Time `json:"paid_at,omitempty"`
	PaymentReference       string     `json:"-"`
	RefundedCents          int64      `json:"-"`
	RefundedBy             uint64     `json:"-"`
	RefundedAt             *time.Time `json:"refunded_at,omitempty"`
	RefundReference        string     `json:"-"`
	CurrentVersionID       uint64     `json:"current_version_id"`
	ServiceStartsAt        *time.Time `json:"service_starts_at,omitempty"`
	ServiceEndsAt          *time.Time `json:"service_ends_at,omitempty"`
	CreatedAt              time.Time  `json:"created_at"`
	UpdatedAt              time.Time  `json:"updated_at"`
}

type Product3DOrderPhoto struct {
	OrderID  uint64 `gorm:"primaryKey" json:"-"`
	MediaID  uint64 `gorm:"primaryKey" json:"id"`
	Position int    `json:"position"`
}

type Product3DVersion struct {
	ID           uint64    `json:"id"`
	OrderID      uint64    `json:"-"`
	ModelMediaID uint64    `json:"-"`
	CoverMediaID uint64    `json:"-"`
	CreatedBy    uint64    `json:"-"`
	CreatedAt    time.Time `json:"created_at"`
}

type Product3DEntitlement struct {
	ProductID       uint64    `gorm:"primaryKey" json:"product_id"`
	VendorID        uint64    `json:"-"`
	VersionID       uint64    `json:"version_id"`
	StartsAt        time.Time `json:"starts_at"`
	EndsAt          time.Time `json:"ends_at"`
	MerchantPaused  bool      `json:"merchant_paused"`
	PlatformOffline bool      `json:"platform_offline"`
	DeliveryStoreID uint64    `json:"-"`
	ModelKey        string    `json:"-"`
	CoverKey        string    `json:"-"`
}

type Product3DAction struct {
	ID          uint64    `json:"id"`
	OrderID     uint64    `json:"-"`
	ActorID     uint64    `json:"-"`
	RequestID   string    `json:"-"`
	Fingerprint string    `json:"-"`
	Action      string    `json:"action"`
	FromStatus  string    `json:"from_status"`
	ToStatus    string    `json:"to_status"`
	VersionID   uint64    `json:"version_id"`
	Note        string    `json:"note"`
	CreatedAt   time.Time `json:"created_at"`
}

// Keep SQL names stable regardless of the ORM's treatment of the 3D acronym.
func (Product3DPackage) TableName() string     { return "product_3d_packages" }
func (Product3DOrder) TableName() string       { return "product_3d_orders" }
func (Product3DOrderPhoto) TableName() string  { return "product_3d_order_photos" }
func (Product3DVersion) TableName() string     { return "product_3d_versions" }
func (Product3DEntitlement) TableName() string { return "product_3d_entitlements" }
func (Product3DAction) TableName() string      { return "product_3d_actions" }

var (
	err3DConflict  = errors.New("product_3d_conflict")
	err3DInput     = errors.New("product_3d_invalid_request")
	err3DStorage   = errors.New("product_3d_storage_unavailable")
	err3DForbidden = errors.New("forbidden")
	err3DQuota     = errors.New("storage_quota_exceeded")
)

const product3DMaxCents = 100000000000

func product3DEnabled() bool { return env("PRODUCT_3D_ENABLED", "false") == "true" }

func product3DGate(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !product3DEnabled() {
		c.Abort()
		fail(c, 404, "not_found")
		return
	}
	c.Next()
}

func product3DFail(c *gin.Context, err error) {
	switch {
	case errors.Is(err, gorm.ErrRecordNotFound):
		fail(c, 404, "not_found")
	case errors.Is(err, err3DInput):
		fail(c, 400, err.Error())
	case errors.Is(err, err3DConflict):
		fail(c, 409, err.Error())
	case errors.Is(err, err3DQuota):
		fail(c, 409, err.Error())
	case errors.Is(err, err3DForbidden):
		fail(c, 403, "forbidden")
	case errors.Is(err, err3DStorage):
		fail(c, 503, err3DStorage.Error())
	default:
		dbFail(c, err)
	}
}

func product3DRequestID(s string) bool {
	if len(s) < 8 || len(s) > 100 {
		return false
	}
	for _, r := range s {
		if !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '-' || r == '_') {
			return false
		}
	}
	return true
}

func product3DFingerprint(v any) string { b, _ := json.Marshal(v); return digestText(string(b)) }

func (a *App) product3DOrderQuery(db *gorm.DB, c *gin.Context) *gorm.DB {
	q := db.Model(&Product3DOrder{})
	if actor(c).Role == "merchant" {
		q = q.Where("owner_id=? AND EXISTS(SELECT 1 FROM contents p JOIN contents v ON v.id=p.vendor_id WHERE p.id=product_3d_orders.product_id AND p.kind='product' AND v.kind='vendor' AND v.id=product_3d_orders.vendor_id AND p.owner_id=product_3d_orders.owner_id AND v.owner_id=p.owner_id)", actor(c).ID)
	}
	return q
}

func (a *App) product3DView(c *gin.Context, o Product3DOrder) any {
	if actor(c).Role == "merchant" {
		return struct {
			Product3DOrder
			Amount int64 `json:"amount_cents"`
		}{o, o.AmountCents}
	}
	if !a.hasPermission(actor(c), "product_3d.finance") {
		return o
	}
	return struct {
		Product3DOrder
		Amount           int64  `json:"amount_cents"`
		Cost             int64  `json:"cost_cents"`
		Paid             int64  `json:"paid_cents"`
		PaidBy           uint64 `json:"paid_by"`
		PaymentReference string `json:"payment_reference"`
		Refunded         int64  `json:"refunded_cents"`
		RefundedBy       uint64 `json:"refunded_by"`
		RefundReference  string `json:"refund_reference"`
	}{o, o.AmountCents, o.CostCents, o.PaidCents, o.PaidBy, o.PaymentReference, o.RefundedCents, o.RefundedBy, o.RefundReference}
}

func (a *App) listProduct3DPackages(c *gin.Context) {
	q := a.DB.Order("id ASC")
	if actor(c).Role == "merchant" {
		q = q.Where("enabled=1")
	}
	items := []Product3DPackage{}
	if e := q.Find(&items).Error; e != nil {
		dbFail(c, e)
		return
	}
	c.JSON(200, gin.H{"items": items})
}

func (a *App) saveProduct3DPackage(c *gin.Context) {
	var p Product3DPackage
	if c.ShouldBindJSON(&p) != nil || p.ID != 0 {
		product3DFail(c, err3DInput)
		return
	}
	p.Name, p.NameEN = strings.TrimSpace(p.Name), strings.TrimSpace(p.NameEN)
	if p.Name == "" || utf8.RuneCountInString(p.Name) > 100 || utf8.RuneCountInString(p.NameEN) > 100 || p.Days < 1 || p.Days > 3650 || p.InitialCents < 1 || p.InitialCents > product3DMaxCents || p.RenewalCents < 1 || p.RenewalCents > product3DMaxCents {
		product3DFail(c, err3DInput)
		return
	}
	status := 201
	p.ID = id(c)
	err := a.DB.Transaction(func(tx *gorm.DB) error {
		if p.ID == 0 && c.Request.Method == http.MethodPost {
			if e := tx.Create(&p).Error; e != nil {
				return e
			}
		} else {
			status = 200
			var current Product3DPackage
			if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&current, "id=?", p.ID).Error; e != nil {
				return e
			}
			if e := tx.Save(&p).Error; e != nil {
				return e
			}
		}
		return recordOperation(tx, actor(c).ID, "product_3d_package", p.ID, "product_3d_package_saved", "")
	})
	if err != nil {
		product3DFail(c, err)
		return
	}
	c.JSON(status, p)
}

type product3DCreateRequest struct {
	ProductID uint64   `json:"product_id"`
	PackageID uint64   `json:"package_id"`
	Kind      string   `json:"kind"`
	RequestID string   `json:"request_id"`
	PhotoIDs  []uint64 `json:"photo_ids"`
	Consent   bool     `json:"consent"`
}

func (a *App) createProduct3DOrder(c *gin.Context) {
	var req product3DCreateRequest
	if c.ShouldBindJSON(&req) != nil || !product3DRequestID(req.RequestID) || req.ProductID == 0 || req.PackageID == 0 || (req.Kind != "initial" && req.Kind != "renewal") || (req.Kind == "initial" && (!req.Consent || len(req.PhotoIDs) == 0 || len(req.PhotoIDs) > 12)) || (req.Kind == "renewal" && len(req.PhotoIDs) != 0) {
		product3DFail(c, err3DInput)
		return
	}
	owner := actor(c).ID
	var order Product3DOrder
	err := a.DB.Transaction(func(tx *gorm.DB) error {
		var account Account
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").First(&account, owner).Error; e != nil {
			return e
		}
		var product Content
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&product, "id=? AND owner_id=? AND kind='product' AND vendor_id<>0", req.ProductID, owner).Error; e != nil {
			return e
		}
		var vendor Content
		if e := tx.First(&vendor, "id=? AND owner_id=? AND kind='vendor'", product.VendorID, owner).Error; e != nil {
			return e
		}
		fp := product3DFingerprint(req)
		e := tx.Where("owner_id=? AND request_id=?", owner, req.RequestID).Take(&order).Error
		if e == nil {
			if order.Fingerprint != fp {
				return err3DConflict
			}
			return nil
		}
		if !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
		var open int64
		if e = tx.Model(&Product3DOrder{}).Where("open_product_id=?", product.ID).Count(&open).Error; e != nil {
			return e
		}
		if open > 0 {
			return err3DConflict
		}
		var p Product3DPackage
		if e = tx.First(&p, "id=? AND enabled=1", req.PackageID).Error; e != nil {
			return e
		}
		var h Product3DEntitlement
		e = tx.First(&h, "product_id=? AND vendor_id=?", product.ID, vendor.ID).Error
		if e != nil && !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
		if (req.Kind == "renewal") != (h.VersionID > 0) {
			return err3DConflict
		}
		amount := p.InitialCents
		if req.Kind == "renewal" {
			amount = p.RenewalCents
		}
		var names []Revision
		if e = tx.Where("id IN ?", []uint64{product.DraftRevisionID, product.PublishedRevisionID, vendor.DraftRevisionID, vendor.PublishedRevisionID}).Find(&names).Error; e != nil {
			return e
		}
		name := func(c Content) string {
			for _, n := range []uint64{c.PublishedRevisionID, c.DraftRevisionID} {
				for _, r := range names {
					if r.ID == n {
						return r.Name
					}
				}
			}
			return strconv.FormatUint(c.ID, 10)
		}
		order = Product3DOrder{ProductID: product.ID, VendorID: vendor.ID, OwnerID: owner, OpenProductID: &product.ID, RequestID: req.RequestID, Fingerprint: fp, PackageID: p.ID, PackageName: p.Name, PackageNameEN: p.NameEN, ProductName: name(product), VendorName: name(vendor), AmountCents: amount, Days: p.Days, Kind: req.Kind, Status: "pending_payment", PaymentStatus: "unpaid", CurrentVersionID: h.VersionID}
		if e = tx.Create(&order).Error; e != nil {
			return e
		}
		seen := make(map[uint64]bool, len(req.PhotoIDs))
		for index, mid := range req.PhotoIDs {
			if seen[mid] {
				return err3DInput
			}
			seen[mid] = true
			if _, e = product3DReadyUpload(tx, order, mid, product3DPhoto); e != nil {
				return e
			}
			var used int64
			if e = tx.Model(&Product3DOrderPhoto{}).Where("media_id=?", mid).Count(&used).Error; e != nil {
				return e
			}
			if used > 0 {
				return err3DConflict
			}
			if e = tx.Create(&Product3DOrderPhoto{OrderID: order.ID, MediaID: mid, Position: index}).Error; e != nil {
				return e
			}
		}
		note := ""
		if req.Kind == "initial" {
			note = "reference_image_processing_consent=true"
		}
		return recordOperation(tx, owner, "product_3d_order", order.ID, "product_3d_order_created", note)
	})
	if err != nil {
		product3DFail(c, err)
		return
	}
	c.JSON(201, a.product3DView(c, order))
}

func (a *App) listProduct3DOrders(c *gin.Context) {
	q := a.product3DOrderQuery(a.DB, c)
	for _, key := range []string{"vendor_id", "product_id", "status", "payment_status"} {
		if value := strings.TrimSpace(c.Query(key)); value != "" {
			q = q.Where(key+"=?", value)
		}
	}
	if value := strings.TrimSpace(c.Query("q")); value != "" && len(value) <= 300 {
		q = q.Where("LOCATE(?, product_name)>0 OR LOCATE(?, vendor_name)>0", value, value)
	}
	page, size := publicPage(c, 20)
	var total int64
	if e := q.Count(&total).Error; e != nil {
		dbFail(c, e)
		return
	}
	orders := []Product3DOrder{}
	if e := q.Order("id DESC").Offset((page - 1) * size).Limit(size).Find(&orders).Error; e != nil {
		dbFail(c, e)
		return
	}
	items := make([]any, 0, len(orders))
	for _, o := range orders {
		items = append(items, a.product3DView(c, o))
	}
	c.JSON(200, gin.H{"items": items, "page": page, "page_size": size, "total": total})
}

func (a *App) getProduct3DOrder(c *gin.Context) {
	var order Product3DOrder
	if e := a.product3DOrderQuery(a.DB, c).First(&order, "id=?", id(c)).Error; e != nil {
		product3DFail(c, e)
		return
	}
	photos := []Product3DOrderPhoto{}
	versions := []Product3DVersion{}
	actions := []Product3DAction{}
	if actor(c).Role == "merchant" || a.hasPermission(actor(c), "product_3d.operate") {
		if e := a.DB.Where("order_id=?", order.ID).Order("position").Find(&photos).Error; e != nil {
			dbFail(c, e)
			return
		}
	}
	versionQuery := a.DB.Where("order_id=?", order.ID)
	if order.Kind == "renewal" || actor(c).Role == "merchant" {
		versionQuery = a.DB.Where("id=?", order.CurrentVersionID)
	}
	if e := versionQuery.Order("id DESC").Find(&versions).Error; e != nil {
		dbFail(c, e)
		return
	}
	if actor(c).Role == "merchant" && order.Kind == "initial" && order.Status != "awaiting_merchant" && order.Status != "awaiting_publish" && order.Status != "completed" {
		versions = nil
	}
	if e := a.DB.Where("order_id=?", order.ID).Order("id DESC").Limit(100).Find(&actions).Error; e != nil {
		dbFail(c, e)
		return
	}
	var entitlement Product3DEntitlement
	e := a.DB.First(&entitlement, "product_id=? AND vendor_id=?", order.ProductID, order.VendorID).Error
	if e != nil && !errors.Is(e, gorm.ErrRecordNotFound) {
		dbFail(c, e)
		return
	}
	c.JSON(200, gin.H{"order": a.product3DView(c, order), "photos": photos, "versions": versions, "actions": actions, "entitlement": entitlement})
}
