package main

import (
	"errors"
	"net/http"
	"net/mail"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type ProductConsultation struct {
	ID            uint64    `json:"id"`
	ProductID     uint64    `json:"product_id"`
	VendorID      uint64    `json:"vendor_id"`
	RequestID     string    `json:"-"`
	ProductName   string    `json:"product_name"`
	VendorName    string    `json:"vendor_name"`
	Message       string    `json:"message"`
	ContactMethod string    `json:"contact_method"`
	Contact       string    `json:"contact"`
	Status        string    `json:"status"`
	CreatedAt     time.Time `json:"created_at"`
	UpdatedAt     time.Time `json:"updated_at"`
}

type productConsultationInput struct {
	RequestID     string `json:"request_id"`
	Message       string `json:"message"`
	ContactMethod string `json:"contact_method"`
	Contact       string `json:"contact"`
	Consent       bool   `json:"consent"`
}

var (
	consultationRequestID = regexp.MustCompile(`^[a-f0-9]{32}$`)
	consultationPhone     = regexp.MustCompile(`^\+?[0-9]{7,15}$`)
	consultationWeChat    = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)
)

func (p *productConsultationInput) validate() string {
	p.Message = strings.TrimSpace(p.Message)
	p.Contact = strings.TrimSpace(p.Contact)
	if !consultationRequestID.MatchString(p.RequestID) {
		return "invalid_request"
	}
	if !p.Consent {
		return "consultation_consent_required"
	}
	if p.Message == "" || utf8.RuneCountInString(p.Message) > 1000 || strings.IndexFunc(p.Message, func(r rune) bool {
		return unicode.IsControl(r) && r != '\n' && r != '\r' && r != '\t'
	}) >= 0 {
		return "invalid_consultation_message"
	}
	if len(p.Contact) > 254 {
		return "invalid_consultation_contact"
	}
	switch p.ContactMethod {
	case "phone":
		p.Contact = strings.NewReplacer(" ", "", "-", "").Replace(p.Contact)
		if consultationPhone.MatchString(p.Contact) {
			return ""
		}
	case "wechat":
		if consultationWeChat.MatchString(p.Contact) {
			return ""
		}
	case "email":
		address, err := mail.ParseAddress(p.Contact)
		if err == nil && address.Address == p.Contact && !strings.ContainsAny(p.Contact, "\r\n") {
			return ""
		}
	}
	return "invalid_consultation_contact"
}

func (a *App) createProductConsultation(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16*1024)
	var input productConsultationInput
	if c.ShouldBindJSON(&input) != nil {
		fail(c, http.StatusBadRequest, "invalid_request")
		return
	}
	if code := input.validate(); code != "" {
		fail(c, http.StatusBadRequest, code)
		return
	}
	status := http.StatusCreated
	err := a.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		var product struct {
			ID, VendorID            uint64
			ProductName, VendorName string
		}
		// Lock the public product and manufacturer while checking eligibility and saving.
		err := (&App{DB: tx}).publicQuery("product").
			Select("contents.id, contents.vendor_id, r.name AS product_name, vr.name AS vendor_name").
			Where("contents.id = ?", id(c)).Clauses(clause.Locking{Strength: "UPDATE"}).Take(&product).Error
		if err != nil {
			return err
		}
		var previous ProductConsultation
		err = tx.Where("product_id = ? AND request_id = ?", product.ID, input.RequestID).Take(&previous).Error
		if err == nil {
			if previous.Message != input.Message || previous.ContactMethod != input.ContactMethod || previous.Contact != input.Contact {
				return serviceFailure{code: "consultation_request_conflict", status: http.StatusConflict}
			}
			status = http.StatusOK
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if !permit("product-consultation:"+c.ClientIP(), 8, time.Hour) {
			return serviceFailure{code: "consultation_rate_limited", status: http.StatusTooManyRequests}
		}
		return tx.Create(&ProductConsultation{
			ProductID: product.ID, VendorID: product.VendorID, RequestID: input.RequestID,
			ProductName: product.ProductName, VendorName: product.VendorName, Message: input.Message,
			ContactMethod: input.ContactMethod, Contact: input.Contact, Status: "pending",
		}).Error
	})
	if err != nil {
		dbFail(c, err)
		return
	}
	c.JSON(status, gin.H{"submitted": true})
}

func scopedProductConsultations(db *gorm.DB, ownerID uint64) *gorm.DB {
	return db.Model(&ProductConsultation{}).Where(
		"vendor_id IN (SELECT id FROM contents WHERE kind = 'vendor' AND owner_id = ?)", ownerID)
}

func validConsultationStatus(status string) bool {
	return status == "pending" || status == "handled"
}

func filterConsultations(q *gorm.DB, kind, value string) *gorm.DB {
	value = strings.TrimSpace(value)
	if value == "" {
		return q
	}
	if valueID, err := strconv.ParseUint(value, 10, 64); err == nil {
		return q.Where("("+kind+"_id = ? OR LOCATE(?, "+kind+"_name) > 0)", valueID, value)
	}
	return q.Where("LOCATE(?, "+kind+"_name) > 0", value)
}

func (a *App) listProductConsultations(platform bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		db := a.DB.WithContext(c.Request.Context())
		q := db.Model(&ProductConsultation{})
		if !platform {
			q = scopedProductConsultations(db, actor(c).ID)
		} else {
			q = filterConsultations(q, "vendor", c.Query("vendor"))
		}
		q = filterConsultations(q, "product", c.Query("product"))
		if status := c.Query("status"); status != "" {
			if !validConsultationStatus(status) {
				fail(c, http.StatusBadRequest, "invalid_request")
				return
			}
			q = q.Where("status = ?", status)
		}
		p, n := page(c)
		var total int64
		if err := q.Count(&total).Error; err != nil {
			dbFail(c, err)
			return
		}
		items := []ProductConsultation{}
		if int64(p-1) <= total/int64(n) {
			if err := q.Order("id DESC").Offset((p - 1) * n).Limit(n).Find(&items).Error; err != nil {
				dbFail(c, err)
				return
			}
		}
		c.JSON(http.StatusOK, gin.H{"items": items, "total": total, "page": p, "page_size": n})
	}
}

func (a *App) setProductConsultationStatus(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	var input struct {
		Status string `json:"status"`
	}
	if c.ShouldBindJSON(&input) != nil || !validConsultationStatus(input.Status) {
		fail(c, http.StatusBadRequest, "invalid_request")
		return
	}
	who := actor(c)
	err := a.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		var row ProductConsultation
		if err := scopedProductConsultations(tx, who.ID).Clauses(clause.Locking{Strength: "UPDATE"}).
			Where("id = ?", id(c)).Take(&row).Error; err != nil {
			return err
		}
		if row.Status == input.Status {
			return nil
		}
		if err := tx.Model(&row).Update("status", input.Status).Error; err != nil {
			return err
		}
		return recordOperation(tx, who.ID, "product_consultation", row.ID, "consultation_"+input.Status, "")
	})
	if err != nil {
		dbFail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": input.Status})
}
