package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func quoteFixture(t *testing.T, a *App) (testClient, string, string, map[string]any, gin.H, func(map[string]any)) {
	t.Helper()
	tc := testClient{t, a.router()}
	merchant := resourceTestSession(t, a, "merchant")
	admin := resourceTestSession(t, a, "admin")
	agreements := serviceTestRefs(t, a, "terms", "privacy", "showroom-agreement")
	approve := func(item map[string]any) {
		tc.call("POST", "/merchant/contents/"+number(item["id"])+"/submit", merchant, gin.H{
			"revision_id": item["revision_id"], "agreements": agreements,
		}, 200)
		tc.call("POST", "/admin/revisions/"+number(item["revision_id"])+"/review", admin, gin.H{"decision": "approve"}, 200)
	}
	vendor := tc.fixtureCall("POST", "/merchant/contents", merchant, gin.H{
		"kind": "vendor", "data": Payload{Name: "咨询验收厂商", NameEN: "Consultation manufacturer", RegionName: "河北", MainProducts: "设备", Phone: "13900000001"},
	}, 201)
	approve(vendor)
	data := gin.H{"name": "咨询验收产品", "name_en": "Consultation equipment", "media_ids": []uint64{appFlowProductImage(t, a, merchant)}}
	product := tc.fixtureCall("POST", "/merchant/contents", merchant, gin.H{"kind": "product", "data": data}, 201)
	approve(product)
	return tc, merchant, admin, product, data, approve
}

func TestReferencePricePublicationAndLegacyWrite(t *testing.T) {
	a := importTestAppAtSchema(t, 40)
	tc, merchant, admin, product, data, approve := quoteFixture(t, a)
	if err := migrate(a.DB); err != nil {
		t.Fatal(err)
	}
	if err := migrate(a.DB); err != nil {
		t.Fatal(err)
	}
	if !a.DB.Migrator().HasTable(&ProductConsultation{}) {
		t.Fatal("schema 41 did not add product consultations")
	}
	productID := number(product["id"])
	path := "/merchant/contents/" + productID
	publicPath := "/public/products/" + productID
	assertPrice := func(item map[string]any, min, max int64) {
		t.Helper()
		price, _ := item["data"].(map[string]any)["reference_price"].(map[string]any)
		if min == 0 {
			if price != nil {
				t.Fatalf("expected negotiable, got %v", price)
			}
			return
		}
		if price["min_fen"] != float64(min) || (max == 0 && price["max_fen"] != nil) ||
			(max > 0 && price["max_fen"] != float64(max)) {
			t.Fatalf("expected %d–%d, got %v", min, max, price)
		}
	}
	publicItem := func() map[string]any { return tc.call("GET", publicPath, "", nil, 200)["item"].(map[string]any) }
	save := func(owner, endpoint string, want int) map[string]any {
		t.Helper()
		return tc.fixtureCall("PUT", endpoint+"/draft", owner, gin.H{"revision_id": product["revision_id"], "data": data}, want)
	}

	assertPrice(publicItem(), 0, 0)
	for _, invalid := range []gin.H{{"min_fen": 0}, {"min_fen": -1}, {"min_fen": 1.5}, {"min_fen": 200, "max_fen": 200}, {"min_fen": 200, "max_fen": 199}, {"min_fen": maxReferencePriceFen + 1}} {
		data["reference_price"] = invalid
		save(merchant, path, 400)
	}
	data["reference_price"] = gin.H{"min_fen": 123456}
	product = save(merchant, path, 200)
	assertPrice(publicItem(), 0, 0)
	approve(product)
	assertPrice(publicItem(), 123456, 0)

	delete(data, "reference_price")
	product = save(merchant, path, 200)
	assertPrice(product, 123456, 0)
	approve(product)
	assertPrice(publicItem(), 123456, 0)

	data["reference_price"] = gin.H{"min_fen": 200000, "max_fen": 350025}
	product = save(admin, "/admin/contents/"+productID, 200)
	assertPrice(publicItem(), 123456, 0)
	approve(product)
	assertPrice(publicItem(), 200000, 350025)
	list := tc.call("GET", "/public/products", "", nil, 200)
	assertPrice(list["items"].([]any)[0].(map[string]any), 200000, 350025)

	data["reference_price"] = nil
	product = save(merchant, path, 200)
	assertPrice(publicItem(), 200000, 350025)
	approve(product)
	assertPrice(publicItem(), 0, 0)
}

func TestProductConsultationPrivacyAndTreatment(t *testing.T) {
	a := importTestApp(t)
	tc, merchant, admin, product, _, _ := quoteFixture(t, a)
	other := resourceTestSession(t, a, "merchant")
	createdOperator := tc.call("POST", "/admin/operators", admin, gin.H{
		"username": "consultation-reader", "display_name": "Reader", "enabled": true, "permissions": []string{"product.read"},
	}, 201)
	operatorLogin := func() string {
		return tc.call("POST", "/auth/admin", "", gin.H{"username": "consultation-reader", "password": createdOperator["initial_password"]}, 200)["token"].(string)
	}
	operator := operatorLogin()
	productID := number(product["id"])
	publicPath := "/public/products/" + productID + "/consultations"
	merchantPath := "/merchant/product-consultations"
	adminPath := "/admin/product-consultations"
	tc.call("GET", adminPath, "", nil, 401)
	tc.call("GET", adminPath, operator, nil, 403)

	input := productConsultationInput{Message: "想了解交货周期", Consent: true}
	contacts := []struct{ method, value string }{{"phone", "+86 139-0000-0001"}, {"wechat", "zqzt_test"}, {"email", "visitor@example.com"}}
	for i, contact := range contacts {
		input.RequestID = fmt.Sprintf("%032x", i+1)
		input.ContactMethod, input.Contact = contact.method, contact.value
		result := tc.call("POST", publicPath, "", input, 201)
		if len(result) != 1 || result["submitted"] != true {
			t.Fatal("the public response exposed record data", result)
		}
		tc.call("POST", publicPath, "", input, 200)
	}
	conflict := input
	conflict.Message += "和参数"
	tc.call("POST", publicPath, "", conflict, 409)
	input.RequestID = fmt.Sprintf("%032x", 4)
	input.Consent = false
	tc.call("POST", publicPath, "", input, 400)
	input.Consent = true
	input.Contact = "invalid address"
	tc.call("POST", publicPath, "", input, 400)
	input.Contact = "visitor@example.com"
	input.Message = strings.Repeat("询", 1001)
	tc.call("POST", publicPath, "", input, 400)
	input.Message = "咨询售后"

	inbox := tc.call("GET", merchantPath+"?status=pending&product="+productID, merchant, nil, 200)
	if inbox["total"] != float64(3) || tc.call("GET", merchantPath, other, nil, 200)["total"] != float64(0) {
		t.Fatal("unexpected consultation totals")
	}
	id := number(inbox["items"].([]any)[0].(map[string]any)["id"])
	changePath := merchantPath + "/" + id + "/status"
	tc.call("PUT", changePath, other, gin.H{"status": "handled"}, 404)
	tc.call("PUT", changePath, merchant, gin.H{"status": "handled"}, 200)
	tc.call("PUT", changePath, merchant, gin.H{"status": "handled"}, 200)
	pending := tc.call("GET", adminPath+"?status=pending&product="+productID+"&vendor="+number(product["vendor_id"]), admin, nil, 200)
	if pending["total"] != float64(2) {
		t.Fatal("status, product or vendor filter failed", pending)
	}
	var notes []OperationLog
	if err := a.DB.Where("target_kind = ?", "product_consultation").Find(&notes).Error; err != nil || len(notes) != 1 || notes[0].Note != "" {
		t.Fatal("status audit was duplicated or included private information", err)
	}
	tc.call("PUT", changePath, merchant, gin.H{"status": "pending"}, 200)

	tc.call("PUT", "/admin/operators/"+number(createdOperator["id"]), admin, gin.H{
		"enabled": true, "permissions": []string{"product_consultation.read"},
	}, 200)
	if tc.call("GET", adminPath+"?page_size=1", operatorLogin(), nil, 200)["total"] != float64(3) {
		t.Fatal("authorized platform operator cannot list consultations")
	}
	tc.call("POST", "/admin/contents/"+productID+"/offline", admin, nil, 200)
	tc.call("POST", publicPath, "", input, 404)
	if tc.call("GET", merchantPath, merchant, nil, 200)["total"] != float64(3) {
		t.Fatal("historical consultations disappeared after unpublication")
	}
}

func TestProductConsultationsBrowser(t *testing.T) {
	webDir := os.Getenv("PRODUCT_CONSULTATIONS_BROWSER_DIST")
	if webDir == "" {
		t.Skip("set PRODUCT_CONSULTATIONS_BROWSER_DIST to a built web directory")
	}
	a := importTestApp(t)
	a.Config.WebDir = webDir
	tc, merchant, admin, product, data, approve := quoteFixture(t, a)
	negotiableID := number(product["id"])
	addProduct := func(name, nameEN string, price gin.H) string {
		data["name"], data["name_en"], data["reference_price"] = name, nameEN, price
		p := tc.fixtureCall("POST", "/merchant/contents", merchant, gin.H{"kind": "product", "data": data}, 201)
		approve(p)
		return number(p["id"])
	}
	rangeID := addProduct("区间报价产品", "Range equipment", gin.H{"min_fen": 1200000, "max_fen": 1550050})
	fixedID := addProduct("固定报价产品", "Fixed price equipment", gin.H{"min_fen": 980050})
	a.Config.Env = "production"
	srv := httptest.NewServer(a.router())
	defer srv.Close()

	root, err := filepath.Abs("..")
	if err != nil {
		t.Fatal(err)
	}
	command := exec.CommandContext(t.Context(), "node", filepath.Join(root, "scripts", "verify-product-consultations.cjs"))
	command.Dir = root
	fixture, err := json.Marshal(gin.H{
		"base": srv.URL, "merchant": merchant, "admin": admin, "ownerID": serviceTestOwner(t, a, merchant),
		"negotiableID": negotiableID, "rangeID": rangeID, "fixedID": fixedID,
	})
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
