package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

func analyticsTestContent(t *testing.T, a *App, owner, vendorID uint64, kind, name string, visible bool) uint64 {
	t.Helper()
	content := Content{Kind: kind, OwnerID: owner, VendorID: vendorID, Visible: visible}
	if err := a.DB.Create(&content).Error; err != nil {
		t.Fatal(err)
	}
	data, err := json.Marshal(Payload{Name: name, NameEN: name})
	if err != nil {
		t.Fatal(err)
	}
	revision := Revision{ContentID: content.ID, Name: name, NameEN: name, Status: "approved", Payload: string(data)}
	if err := a.DB.Create(&revision).Error; err != nil {
		t.Fatal(err)
	}
	if err := a.DB.Model(&content).Updates(map[string]any{"draft_revision_id": revision.ID, "published_revision_id": revision.ID}).Error; err != nil {
		t.Fatal(err)
	}
	return content.ID
}

func TestMerchantAnalyticsScopeAndCalendar(t *testing.T) {
	a := importTestApp(t)
	tc := testClient{t, a.router()}
	first := resourceTestSession(t, a, "merchant")
	second := resourceTestSession(t, a, "merchant")
	firstOwner := serviceTestOwner(t, a, first)
	secondOwner := serviceTestOwner(t, a, second)
	vendor := analyticsTestContent(t, a, firstOwner, 0, "vendor", "河北企业", true)
	otherVendor := analyticsTestContent(t, a, secondOwner, 0, "vendor", "其他企业", true)
	active := analyticsTestContent(t, a, firstOwner, vendor, "product", "液压翻转犁", true)
	offline := analyticsTestContent(t, a, firstOwner, vendor, "product", "下架农机", false)
	zero := analyticsTestContent(t, a, firstOwner, vendor, "product", "从未访问", true)
	otherProduct := analyticsTestContent(t, a, secondOwner, otherVendor, "product", "其他企业产品", true)
	now := time.Now().In(shanghai)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, shanghai)
	start := today.AddDate(0, 0, -6)
	events := []AnalyticsEvent{}
	add := func(name, kind string, target uint64, visitor, source string, at time.Time) {
		events = append(events, AnalyticsEvent{
			EventID: fmt.Sprintf("00000000-0000-0000-0000-%012d", len(events)+1), EventName: name,
			TargetKind: kind, TargetID: target, VisitorHash: visitor, SessionHash: visitor, Source: source, OccurredAt: at.UTC(),
		})
	}
	add("vendor_view", "vendor", vendor, "a", "web", start)
	add("vendor_view", "vendor", vendor, "a", "web", today)
	add("product_view", "product", active, "a", "web", start.Add(-time.Second))
	add("product_view", "product", active, "a", "web", start)
	add("product_view", "product", active, "a", "web", today)
	add("product_view", "product", offline, "a", "web", today)
	add("product_view", "product", active, "b", "android", today.Add(time.Second))
	add("product_view", "product", active, "too-late", "web", today.AddDate(0, 0, 1))
	add("page_view", "product", active, "generic-page-view", "web", today)
	add("vendor_view", "vendor", otherVendor, "other", "android", today)
	add("product_view", "product", otherProduct, "other", "android", today)
	if err := a.DB.Create(&events).Error; err != nil {
		t.Fatal(err)
	}
	page := func(path, auth string) map[string]any {
		return tc.call("GET", "/merchant/analytics"+path, auth, nil, 200)
	}
	products := func(report map[string]any) map[string]any { return report["products"].(map[string]any) }
	summary := func(report map[string]any) map[string]any { return report["summary"].(map[string]any) }
	wantNumber := func(value any, want int) {
		t.Helper()
		if value != float64(want) {
			t.Fatalf("got %v, want %d", value, want)
		}
	}
	report := page("", first)
	if report["from"] != start.Format("2006-01-02") || report["to"] != today.Format("2006-01-02") || report["timezone"] != "Asia/Shanghai" {
		t.Fatal(report)
	}
	totals := summary(report)
	wantNumber(totals["showroom_views"], 2)
	wantNumber(totals["showroom_visitors"], 1)
	wantNumber(totals["product_views"], 4)
	wantNumber(totals["product_visitors"], 2)
	series := report["daily"].([]any)
	if len(series) != 7 {
		t.Fatal(series)
	}
	wantNumber(series[0].(map[string]any)["product_views"], 1)
	wantNumber(series[1].(map[string]any)["product_views"], 0)
	wantNumber(series[6].(map[string]any)["product_views"], 3)
	items := products(report)["items"].([]any)
	for index, id := range []uint64{active, offline, zero} {
		wantNumber(items[index].(map[string]any)["id"], int(id))
	}
	wantNumber(items[2].(map[string]any)["visitors"], 0)

	filtered := page("?q="+url.QueryEscape("下架"), first)
	wantNumber(products(filtered)["total"], 1)
	wantNumber(summary(filtered)["product_views"], 4)
	wantNumber(products(page("?page=2&page_size=1", first))["items"].([]any)[0].(map[string]any)["id"], int(offline))
	wantNumber(summary(page("?days=30", first))["product_views"], 5)
	other := page("", second)
	wantNumber(summary(other)["product_views"], 1)
	wantNumber(products(other)["items"].([]any)[0].(map[string]any)["id"], int(otherProduct))
	wantNumber(products(page("", resourceTestSession(t, a, "merchant")))["total"], 0)
	tc.call("GET", "/merchant/analytics?days=8", first, nil, 400)
	tc.call("GET", "/merchant/analytics", "", nil, 401)
	tc.call("GET", "/merchant/analytics", resourceTestSession(t, a, "admin"), nil, 403)
}

func TestMerchantAnalyticsBrowser(t *testing.T) {
	web := os.Getenv("MERCHANT_ANALYTICS_BROWSER_DIST")
	if web == "" {
		t.Skip("set MERCHANT_ANALYTICS_BROWSER_DIST to a built web directory")
	}
	a := importTestApp(t)
	a.Config.Env = "production"
	a.Config.WebDir = web
	merchant := resourceTestSession(t, a, "merchant")
	owner := serviceTestOwner(t, a, merchant)
	vendor := analyticsTestContent(t, a, owner, 0, "vendor", "Fixture showroom", true)
	popular := analyticsTestContent(t, a, owner, vendor, "product", "Fixture popular product", false)
	for i := range 20 {
		analyticsTestContent(t, a, owner, vendor, "product", fmt.Sprintf("Fixture unvisited %02d", i), true)
	}
	events := []AnalyticsEvent{
		{EventID: "00000000-0000-0000-0000-000000000001", Source: "web", VisitorHash: "fixture", EventName: "vendor_view", TargetKind: "vendor", TargetID: vendor, OccurredAt: time.Now().UTC()},
		{EventID: "00000000-0000-0000-0000-000000000002", Source: "web", VisitorHash: "fixture", EventName: "product_view", TargetKind: "product", TargetID: popular, OccurredAt: time.Now().UTC()},
	}
	if err := a.DB.Create(&events).Error; err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(a.router())
	defer server.Close()
	root, err := filepath.Abs("..")
	if err != nil {
		t.Fatal(err)
	}
	command := exec.CommandContext(t.Context(), "node", filepath.Join(root, "scripts", "verify-merchant-analytics.cjs"))
	command.Dir = root
	fixture, err := json.Marshal(map[string]any{"base": server.URL, "token": merchant, "owner": owner})
	if err != nil {
		t.Fatal(err)
	}
	command.Stdin = bytes.NewReader(fixture)
	output, err := command.CombinedOutput()
	t.Log(string(output))
	if err != nil {
		t.Fatal(err)
	}
}
