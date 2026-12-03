package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func uploadRevision3D(t *testing.T, a *App, tc testClient, merchant string, pid any, key, kind, name, mime string, data []byte) float64 {
	t.Helper()
	const root = "/merchant/product-3d/uploads"
	auth := tc.call("POST", root, merchant, gin.H{"kind": kind, "business_kind": product3DProductScope, "business_id": pid,
		"filename": name, "mime_type": mime, "size": len(data), "idempotency_key": key}, 201)
	id := auth["session"].(map[string]any)["id"].(string)
	req, err := http.NewRequest("PUT", auth["url"].(string), bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	for key, value := range auth["headers"].(map[string]any) {
		req.Header.Set(key, value.(string))
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != 200 {
		t.Fatal("isolated OSS upload failed", resp.StatusCode)
	}
	tc.call("POST", root+"/"+id+"/complete", merchant, gin.H{}, 202)
	if !a.processNextCloudUpload(context.Background()) {
		t.Fatal("upload worker did not run")
	}
	session := tc.call("GET", root+"/"+id, merchant, nil, 200)["session"].(map[string]any)
	if session["state"] != "completed" {
		t.Fatal("upload validation failed", session)
	}
	return session["media_id"].(float64)
}

func assertShowroom3DProducts(t *testing.T, tc testClient, vendor string, want ...string) {
	t.Helper()
	showroom := tc.call("GET", "/public/showrooms/v-"+vendor, "", nil, 200)
	products := tc.call("GET", "/public/products?vendor_id="+vendor+"&has_3d=1", "", nil, 200)
	items := products["items"].([]any)
	if showroom["product_3d_count"] != float64(len(want)) || products["total"] != float64(len(want)) || len(items) != len(want) {
		t.Fatalf("expected %v in 3D showcase, count=%v total=%v page size=%d", want, showroom["product_3d_count"], products["total"], len(items))
	}
	for i, item := range items {
		if number(item.(map[string]any)["id"]) != want[i] {
			t.Fatalf("expected 3D product %s at position %d, got %v", want[i], i, item)
		}
	}
}

func TestProduct3DShowcasePagination(t *testing.T) {
	a := importTestApp(t)
	t.Setenv("PRODUCT_3D_ENABLED", "true")
	tc := testClient{t, a.router()}
	merchant := resourceTestSession(t, a, "merchant")
	owner := serviceTestOwner(t, a, merchant)
	vendor := analyticsTestContent(t, a, owner, 0, "vendor", "3D paging fixture", true)
	var products []uint64
	for i := 0; i < 25; i++ {
		pid := analyticsTestContent(t, a, owner, vendor, "product", "3D paging product", true)
		var content Content
		if err := a.DB.First(&content, pid).Error; err != nil {
			t.Fatal(err)
		}
		if err := a.DB.Exec("UPDATE revisions SET payload=JSON_SET(payload,'$.display_3d',JSON_OBJECT('model_id',1)) WHERE id=?", content.PublishedRevisionID).Error; err != nil {
			t.Fatal(err)
		}
		delivery := Product3DRevisionDelivery{RevisionID: content.PublishedRevisionID, ProductID: pid, ModelKey: "paging-fixture"}
		if err := a.DB.Create(&delivery).Error; err != nil {
			t.Fatal(err)
		}
		products = append(products, pid)
	}
	analyticsTestContent(t, a, owner, vendor, "product", "Product without 3D", true)
	vendorID := number(float64(vendor))
	showroom := tc.call("GET", "/public/showrooms/v-"+vendorID, "", nil, 200)
	if showroom["product_3d_count"] != float64(25) || showroom["product_count"] != float64(26) {
		t.Fatal("incorrect showroom counts", showroom["product_3d_count"], showroom["product_count"])
	}
	path := "/public/products?vendor_id=" + vendorID + "&has_3d=1"
	first := tc.call("GET", path, "", nil, 200)["items"].([]any)
	second := tc.call("GET", path+"&page=2", "", nil, 200)["items"].([]any)
	if len(first) != 24 || len(second) != 1 {
		t.Fatal("incorrect page sizes", len(first), len(second))
	}
	for i, item := range append(first, second...) {
		if item.(map[string]any)["id"] != float64(products[len(products)-1-i]) {
			t.Fatal("3D filter changed the default product order", i)
		}
	}
}

func TestProduct3DSelfServicePublication(t *testing.T) {
	a := importTestAppAtSchema(t, 42)
	tc, merchant, admin, product, data, approve := quoteFixture(t, a)
	if err := migrate(a.DB); err != nil {
		t.Fatal(err)
	}
	if err := migrate(a.DB); err != nil {
		t.Fatal(err)
	}
	f := newProduct3DOSSFixture(t, a)
	t.Setenv("PRODUCT_3D_LEGACY", "false")
	other := resourceTestSession(t, a, "merchant")
	otherOwner := serviceTestOwner(t, a, other)
	otherVendor := analyticsTestContent(t, a, otherOwner, 0, "vendor", "另一家厂商", true)
	otherProduct := analyticsTestContent(t, a, otherOwner, otherVendor, "product", "另一家厂商产品", true)
	reader := resourceTestSession(t, a, "operator")
	readerID := serviceTestOwner(t, a, reader)
	if err := a.DB.Create(&PlatformOperator{AccountID: readerID, Enabled: true, Permissions: `["product.read"]`}).Error; err != nil {
		t.Fatal(err)
	}
	pid := product["id"]
	vendor := number(product["vendor_id"])
	merchantPath := "/merchant/contents/" + number(pid)
	api3D := "/merchant/product-3d/products/" + number(pid)
	publicPath := "/public/products/" + number(pid)
	publish := func() {
		t.Helper()
		if !a.runNextStorageFileJob(context.Background()) {
			t.Fatal("expected publication job")
		}
	}
	save := func(value any, present bool, status int) {
		t.Helper()
		delete(data, "display_3d")
		if present {
			data["display_3d"] = value
		}
		item := tc.call("PUT", merchantPath+"/draft", merchant, gin.H{"revision_id": product["revision_id"], "data": data}, status)
		if status == 200 {
			product = item
		}
	}
	tc.call("POST", "/admin/product-3d/packages", admin, gin.H{}, 404)
	tc.call("GET", publicPath+"/3d", "", nil, 404)
	assertShowroom3DProducts(t, tc, vendor)
	otherModel := uploadRevision3D(t, a, tc, other, otherProduct, "other-model", product3DModel, "other.glb", "model/gltf-binary", product3DTestGLB(triangleGLTF))
	save(gin.H{"model_id": otherModel}, true, 400)
	model := uploadRevision3D(t, a, tc, merchant, pid, "draft-model-1", product3DModel, "model.glb", "model/gltf-binary", product3DTestGLB(triangleGLTF))
	cover := uploadRevision3D(t, a, tc, merchant, pid, "draft-cover-1", product3DCover, "cover.png", "image/png", product3DFixturePNG())
	access := api3D + "/models/" + number(model) + "?cover_id=" + number(cover)
	tc.call("GET", access, merchant, nil, 200)
	tc.call("GET", access, other, nil, 404)
	tc.call("GET", "/media/"+number(model), "", nil, 404)
	save(gin.H{"model_id": model, "cover_id": cover}, true, 200)
	submit := func() {
		t.Helper()
		agreements := serviceTestRefs(t, a, "terms", "privacy", "showroom-agreement")
		tc.call("POST", merchantPath+"/submit", merchant, gin.H{"revision_id": product["revision_id"], "agreements": agreements}, 200)
	}
	reviewPath := func() string { return "/admin/revisions/" + number(product["revision_id"]) + "/review" }
	revisionPreview := func() string { return "/admin/product-3d/revisions/" + number(product["revision_id"]) }
	submit()
	assertShowroom3DProducts(t, tc, vendor)
	dashboard := tc.call("GET", "/admin/dashboard", admin, nil, 200)
	if dashboard["counts"].(map[string]any)["product_pending"] != float64(1) {
		t.Fatal("3D revision was missing from the product review queue")
	}
	tc.call("GET", revisionPreview(), reader, nil, 403)
	tc.call("GET", revisionPreview(), admin, nil, 200)
	tc.call("POST", reviewPath(), admin, gin.H{"decision": "reject", "note": "调整模型正面"}, 200)
	if tc.call("GET", merchantPath, merchant, nil, 200)["review_note"] != "调整模型正面" {
		t.Fatal("rejection reason missing")
	}
	save(nil, false, 200)
	if product["data"].(map[string]any)["display_3d"].(map[string]any)["model_id"] != model {
		t.Fatal("editing without the 3D field lost the model")
	}
	approve(product)
	tc.call("GET", publicPath+"/3d", "", nil, 404)
	assertShowroom3DProducts(t, tc, vendor)
	publish()
	assertShowroom3DProducts(t, tc, vendor, number(pid))
	assertShowroom3DProducts(t, tc, number(float64(otherVendor)))
	old := tc.call("GET", publicPath+"/3d/access", "", nil, 200)
	if !strings.Contains(old["url"].(string), "/3d-delivery/") || !strings.Contains(old["cover_url"].(string), "/3d-delivery/") {
		t.Fatal("incorrect model or cover delivery")
	}
	ordinary := tc.call("GET", publicPath, "", nil, 200)["item"].(map[string]any)["data"].(map[string]any)
	if _, exists := ordinary["display_3d"]; exists {
		t.Fatal("private model metadata leaked in ordinary product details")
	}
	model2 := uploadRevision3D(t, a, tc, merchant, pid, "draft-model-2", product3DModel, "model2.glb", "model/gltf-binary", product3DTestGLB(triangleGLTF))
	save(gin.H{"model_id": model2}, true, 200)
	approve(product)
	f.failCopy = "/media-" + number(model2)
	publish()
	if item := tc.call("GET", publicPath+"/3d", "", nil, 200); item["version_id"] != old["version_id"] {
		t.Fatal("publication failure replaced the prior revision")
	}
	assertShowroom3DProducts(t, tc, vendor, number(pid))
	f.failCopy = ""
	var failed FileStorageJob
	if err := a.DB.Where("revision_id=? AND status='failed'", product["revision_id"]).Take(&failed).Error; err != nil {
		t.Fatal(err)
	}
	tc.call("POST", "/merchant/file-jobs/"+failed.ID+"/retry", merchant, gin.H{}, 202)
	publish()
	current := tc.call("GET", publicPath+"/3d/access", "", nil, 200)
	if current["version_id"] != product["revision_id"] || current["url"] == old["url"] {
		t.Fatal("retry did not activate the replacement model")
	}
	save(nil, true, 200)
	tc.call("GET", publicPath+"/3d", "", nil, 200)
	approve(product)
	tc.call("GET", publicPath+"/3d", "", nil, 404)
	assertShowroom3DProducts(t, tc, vendor)
	save(gin.H{"model_id": model}, true, 200)
	approve(product)
	publish()
	t.Setenv("PRODUCT_3D_ENABLED", "false")
	assertShowroom3DProducts(t, tc, vendor)
	tc.call("GET", publicPath+"/3d/access", "", nil, 404)
	t.Setenv("PRODUCT_3D_ENABLED", "true")
	tc.call("POST", merchantPath+"/offline", merchant, gin.H{}, 200)
	tc.call("GET", publicPath+"/3d/access", "", nil, 404)
	assertShowroom3DProducts(t, tc, vendor)
}

type product3DRoundTrip func(*http.Request) (*http.Response, error)

func (f product3DRoundTrip) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

func TestProduct3DSelfServiceGeneration(t *testing.T) {
	a := importTestApp(t)
	newProduct3DOSSFixture(t, a)
	t.Setenv("PRODUCT_3D_LEGACY", "false")
	t.Setenv("PRODUCT_3D_GENERATION_ENABLED", "true")
	t.Setenv("PRODUCT_3D_TRIPO_WORKSPACE", "test-workspace")
	t.Setenv("PRODUCT_3D_TRIPO_API_KEY", "fixture-only")
	tc := testClient{t, a.router()}
	merchant := resourceTestSession(t, a, "merchant")
	other := resourceTestSession(t, a, "merchant")
	owner, otherOwner := serviceTestOwner(t, a, merchant), serviceTestOwner(t, a, other)
	vendor := analyticsTestContent(t, a, owner, 0, "vendor", "河北派一液压机械有限公司", true)
	pid := analyticsTestContent(t, a, owner, vendor, "product", "2.5K 系列液压回转马达", true)
	otherVendor := analyticsTestContent(t, a, otherOwner, 0, "vendor", "另一家厂商", true)
	otherProduct := analyticsTestContent(t, a, otherOwner, otherVendor, "product", "其他产品", true)
	t.Setenv("PRODUCT_3D_GENERATION_VENDOR_IDS", fmt.Sprint(vendor))
	path := fmt.Sprintf("/merchant/product-3d/products/%d/generation", pid)
	otherPath := fmt.Sprintf("/merchant/product-3d/products/%d/generation", otherProduct)
	if tc.call("GET", otherPath, other, nil, 200)["enabled"] != false {
		t.Fatal("another vendor was allowed to generate")
	}
	tc.call("GET", path, other, nil, 404)
	var photo bytes.Buffer
	if err := png.Encode(&photo, image.NewRGBA(image.Rect(0, 0, 24, 24))); err != nil {
		t.Fatal(err)
	}
	front := uploadRevision3D(t, a, tc, merchant, pid, "front-photo", product3DPhoto, "front.png", "image/png", photo.Bytes())
	side := uploadRevision3D(t, a, tc, merchant, pid, "side-photo", product3DPhoto, "side.png", "image/png", photo.Bytes())
	sibling := analyticsTestContent(t, a, owner, vendor, "product", "同厂商其他产品", true)
	foreign := uploadRevision3D(t, a, tc, merchant, sibling, "foreign-photo", product3DPhoto, "foreign.png", "image/png", photo.Bytes())
	req := gin.H{"request_id": "tripo-pilot-001", "consent": false, "views": []float64{front, 0, side, 0}}
	tc.call("POST", path, merchant, req, 400)
	req["consent"] = true
	tc.call("POST", otherPath, other, req, 403)
	req["views"] = []float64{front, foreign, 0, 0}
	tc.call("POST", path, merchant, req, 404)
	req["views"] = []float64{front, 0, side, 0}
	original := tc.call("POST", path, merchant, req, 202)["id"]
	if tc.call("POST", path, merchant, req, 202)["id"] != original {
		t.Fatal("generation retry allocated another job")
	}
	req["request_id"] = "tripo-pilot-002"
	tc.call("POST", path, merchant, req, 409)
	calls := 0
	providerFailed := false
	model := product3DTestGLB(triangleGLTF)
	client := &http.Client{Transport: product3DRoundTrip(func(r *http.Request) (*http.Response, error) {
		t.Helper()
		calls++
		status := 200
		var raw []byte
		switch {
		case r.Method == "POST" && r.URL.Host == "test-workspace.cn-beijing.maas.aliyuncs.com":
			var payload struct {
				Model string `json:"model"`
				Input struct {
					Images []map[string]string `json:"images"`
				} `json:"input"`
			}
			if err := json.NewDecoder(r.Body).Decode(&payload); err != nil ||
				r.Header.Get("X-DashScope-Async") != "enable" || r.Header.Get("Authorization") != "Bearer fixture-only" ||
				payload.Model != "Tripo/Tripo-P1.0" || len(payload.Input.Images) != 4 ||
				!strings.Contains(payload.Input.Images[0]["file_token"], "x-oss-signature") ||
				len(payload.Input.Images[1]) != 0 || len(payload.Input.Images[3]) != 0 ||
				!strings.Contains(payload.Input.Images[2]["file_token"], "x-oss-signature") {
				t.Fatal("incorrect Tripo URL, headers, or photo ordering", err)
			}
			raw = []byte(`{"output":{"task_id":"isolated-generated-model","task_status":"PENDING"}}`)
		case r.Method == "GET" && r.URL.Path == "/api/v1/tasks/isolated-generated-model":
			if providerFailed {
				raw = []byte(`{"output":{"task_status":"FAILED"}}`)
			} else {
				raw = []byte(`{"output":{"task_status":"SUCCEEDED","results":[{"model_url":"https://openapi.cdn.tripo3d.com/test.glb"}]}}`)
			}
		case r.Method == "GET" && r.URL.Host == "openapi.cdn.tripo3d.com":
			if r.Header.Get("Authorization") != "" {
				t.Fatal("Tripo key leaked to the asset host")
			}
			raw = model
		default:
			t.Fatal("unexpected provider request", r.Method, r.URL.Host, r.URL.Path)
		}
		return &http.Response{StatusCode: status, Body: io.NopCloser(bytes.NewReader(raw))}, nil
	})}
	advance := func() {
		t.Helper()
		if err := a.DB.Model(&Product3DGenerationTask{}).Where("id=?", original).Update("next_at", time.Now().UTC().Add(-time.Second)).Error; err != nil {
			t.Fatal(err)
		}
		a.advanceProduct3DGeneration(context.Background(), client)
	}
	advance()
	advance()
	if !a.processNextCloudUpload(context.Background()) {
		t.Fatal("generated model was not queued for storage validation")
	}
	advance()
	result := tc.call("GET", path, merchant, nil, 200)
	task := result["task"].(map[string]any)
	if task["state"] != "completed" || task["model_id"] == nil || calls != 3 || task["provider_id"] != nil {
		t.Fatal("generation job did not complete privately", result, calls)
	}
	item := tc.call("GET", fmt.Sprintf("/merchant/contents/%d", pid), merchant, nil, 200)
	if _, exists := item["data"].(map[string]any)["display_3d"]; exists {
		t.Fatal("generation automatically attached its result to the draft")
	}
	providerFailed = true
	original = tc.call("POST", path, merchant, req, 202)["id"]
	advance()
	advance()
	result = tc.call("GET", path, merchant, nil, 200)
	task = result["task"].(map[string]any)
	views := result["views"].([]any)
	if task["state"] != "failed" || task["model_id"] != nil || views[0] != front || views[2] != side {
		t.Fatal("generation failure did not retain the selected photos", result)
	}
}

func TestProduct3DDraftFieldSemantics(t *testing.T) {
	for _, test := range []struct {
		raw     string
		present bool
		model   uint64
	}{
		{`{"name":"motor"}`, false, 0}, {`{"display_3d":null}`, true, 0},
		{`{"display_3d":{"model_id":12,"cover_id":13}}`, true, 12},
	} {
		var p Payload
		if e := json.Unmarshal([]byte(test.raw), &p); e != nil {
			t.Fatal(e)
		}
		model, present, e := productRevision3D(p)
		if e != nil || present != test.present || model.ModelID != test.model {
			t.Fatalf("unexpected 3D field in %s: %+v %t %v", test.raw, model, present, e)
		}
	}
}
