package main

import (
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type MerchantVisitCounts struct {
	ShowroomViews    int64 `json:"showroom_views"`
	ShowroomVisitors int64 `json:"showroom_visitors"`
	ProductViews     int64 `json:"product_views"`
	ProductVisitors  int64 `json:"product_visitors"`
}

type merchantVisitDay struct {
	Day string `json:"day"`
	MerchantVisitCounts
}

type merchantProductVisits struct {
	ID       uint64 `json:"id"`
	Name     string `json:"name"`
	NameEN   string `json:"name_en"`
	Views    int64  `json:"views"`
	Visitors int64  `json:"visitors"`
}

const merchantVisitColumns = `
	COALESCE(SUM(event_name = 'vendor_view'), 0) AS showroom_views,
	COUNT(DISTINCT CASE WHEN event_name = 'vendor_view' THEN visitor_hash END) AS showroom_visitors,
	COALESCE(SUM(event_name = 'product_view'), 0) AS product_views,
	COUNT(DISTINCT CASE WHEN event_name = 'product_view' THEN visitor_hash END) AS product_visitors`

func (a *App) merchantAnalytics(c *gin.Context) {
	days, err := strconv.Atoi(c.DefaultQuery("days", "7"))
	search := strings.TrimSpace(c.Query("q"))
	if err != nil || (days != 7 && days != 30 && days != 90) || utf8.RuneCountInString(search) > 200 {
		fail(c, http.StatusBadRequest, "invalid_request")
		return
	}
	now := time.Now().In(shanghai)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, shanghai)
	from := today.AddDate(0, 0, 1-days)
	window := analyticsWindow{From: from.UTC(), Until: today.AddDate(0, 0, 1).UTC()}
	db := a.DB.WithContext(c.Request.Context())
	who := actor(c).ID
	showrooms := db.Model(&Content{}).Select("contents.id").Where("contents.kind = 'vendor' AND contents.owner_id = ?", who)
	products := db.Model(&Content{}).Where("contents.kind = 'product' AND contents.owner_id = ? AND contents.vendor_id IN (?)", who, showrooms)
	productIDs := products.Session(&gorm.Session{}).Select("contents.id")
	events := analyticFilter(db, window).Where(
		"((event_name = 'vendor_view' AND target_kind = 'vendor' AND target_id IN (?)) OR "+
			"(event_name = 'product_view' AND target_kind = 'product' AND target_id IN (?)))",
		showrooms, productIDs)

	var summary MerchantVisitCounts
	if err := events.Select(merchantVisitColumns).Scan(&summary).Error; err != nil {
		dbFail(c, err)
		return
	}
	var rows []merchantVisitDay
	const shanghaiDay = "DATE_FORMAT(DATE_ADD(occurred_at, INTERVAL 8 HOUR), '%Y-%m-%d')"
	if err := events.Select(shanghaiDay + " AS day, " + merchantVisitColumns).Group("day").Scan(&rows).Error; err != nil {
		dbFail(c, err)
		return
	}
	dailyByDay := make(map[string]MerchantVisitCounts, len(rows))
	for _, row := range rows {
		dailyByDay[row.Day] = row.MerchantVisitCounts
	}
	daily := make([]merchantVisitDay, 0, days)
	for i := 0; i < days; i++ {
		day := from.AddDate(0, 0, i).Format("2006-01-02")
		daily = append(daily, merchantVisitDay{Day: day, MerchantVisitCounts: dailyByDay[day]})
	}

	productList := products.Session(&gorm.Session{}).Joins("JOIN revisions AS draft ON draft.id = contents.draft_revision_id")
	if search != "" {
		productList = productList.Where("LOCATE(?, draft.name) > 0 OR LOCATE(?, draft.name_en) > 0", search, search)
	}
	var total int64
	if err := productList.Count(&total).Error; err != nil {
		dbFail(c, err)
		return
	}
	p, size := page(c)
	items := []merchantProductVisits{}
	if int64(p-1) <= total/int64(size) {
		counts := analyticFilter(db, window).
			Where("event_name = 'product_view' AND target_kind = 'product' AND target_id IN (?)", productIDs).
			Select("target_id, COUNT(*) AS views, COUNT(DISTINCT visitor_hash) AS visitors").Group("target_id")
		err := productList.Joins("LEFT JOIN (?) AS visit_counts ON visit_counts.target_id = contents.id", counts).
			Select("contents.id, draft.name, draft.name_en, COALESCE(visit_counts.views, 0) AS views, COALESCE(visit_counts.visitors, 0) AS visitors").
			Order("views DESC, contents.id DESC").Offset((p - 1) * size).Limit(size).Scan(&items).Error
		if err != nil {
			dbFail(c, err)
			return
		}
	}
	c.JSON(http.StatusOK, gin.H{
		"summary": summary, "daily": daily, "products": gin.H{"items": items, "total": total, "page": p, "page_size": size},
		"timezone": "Asia/Shanghai", "from": from.Format("2006-01-02"), "to": today.Format("2006-01-02"),
	})
}
