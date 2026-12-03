package main

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestProduct3DOrders(t *testing.T) {
	t.Setenv("PRODUCT_3D_ENABLED", "true")
	t.Setenv("PRODUCT_3D_LEGACY", "true")
	a := importTestAppAtSchema(t, 41)
	if err := migrate(a.DB); err != nil {
		t.Fatal(err)
	}
	if err := migrate(a.DB); err != nil {
		t.Fatal(err)
	}
	tc := testClient{t, a.router()}
	merchant := resourceTestSession(t, a, "merchant")
	other := resourceTestSession(t, a, "merchant")
	admin := resourceTestSession(t, a, "admin")
	owner := serviceTestOwner(t, a, merchant)
	vendor := analyticsTestContent(t, a, owner, 0, "vendor", "3D fixture manufacturer", true)
	product := analyticsTestContent(t, a, owner, vendor, "product", "3D fixture product", true)
	pack := tc.call("POST", "/admin/product-3d/packages", admin, gin.H{"name": "展示", "initial_cents": 20000, "renewal_cents": 5000, "days": 30, "enabled": true}, 201)
	oldEnd := time.Now().UTC().Add(72 * time.Hour).Truncate(time.Millisecond)
	if err := a.DB.Exec("INSERT INTO product_3d_entitlements(product_id,vendor_id,version_id,starts_at,ends_at,merchant_paused,platform_offline) VALUES(?,?,1,?,?,1,0)", product, vendor, oldEnd.Add(-30*24*time.Hour), oldEnd).Error; err != nil {
		t.Fatal(err)
	}
	input := gin.H{"product_id": product, "package_id": pack["id"], "kind": "renewal", "request_id": "fixture-renewal-01"}
	order := tc.call("POST", "/merchant/product-3d/orders", merchant, input, 201)
	tc.call("PUT", "/admin/product-3d/packages/"+number(pack["id"]), admin, gin.H{"name": "新版套餐", "initial_cents": 21000, "renewal_cents": 7000, "days": 45, "enabled": true}, 200)
	conflicting := gin.H{"product_id": product, "package_id": pack["id"], "kind": "renewal", "request_id": "different-renewal"}
	tc.call("POST", "/merchant/product-3d/orders", merchant, conflicting, 409)
	replayed := tc.call("POST", "/merchant/product-3d/orders", merchant, input, 201)
	if order["id"] != replayed["id"] || order["amount_cents"] != float64(5000) {
		t.Fatal("price or retry mismatch", order, replayed)
	}
	path := "/merchant/product-3d/orders/" + number(order["id"])
	tc.call("GET", path, other, nil, 404)
	adminPath := "/admin/product-3d/orders/" + number(order["id"]) + "/actions"
	pay := gin.H{"action": "pay", "request_id": "fixture-pay-01", "amount_cents": 5000, "reference": "fixture"}
	body, _ := json.Marshal(pay)
	responses := make(chan int, 2)
	start := make(chan struct{})
	var workers sync.WaitGroup
	for range 2 {
		workers.Add(1)
		go func() {
			defer workers.Done()
			<-start
			req := httptest.NewRequest("POST", "/api/v1"+adminPath, bytes.NewReader(body))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Authorization", "Bearer "+admin)
			w := httptest.NewRecorder()
			tc.router.ServeHTTP(w, req)
			responses <- w.Code
		}()
	}
	close(start)
	workers.Wait()
	close(responses)
	for status := range responses {
		if status != 200 {
			t.Fatalf("concurrent replay returned %d", status)
		}
	}
	var end time.Time
	if err := a.DB.Raw("SELECT ends_at FROM product_3d_entitlements WHERE product_id=? AND merchant_paused=1", product).Row().Scan(&end); err != nil || !end.Equal(oldEnd.Add(30*24*time.Hour)) {
		t.Fatal("renewal applied more than once or cleared pause", end, err)
	}
}
