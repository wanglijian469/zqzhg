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
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss"
	"github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss/credentials"
	"github.com/gin-gonic/gin"
)

type product3DOSSFixture struct {
	*httptest.Server
	mu        sync.Mutex
	objects   map[string][]byte
	types     map[string]string
	failCopy  string
	appOrigin string
}

func newProduct3DOSSFixture(t *testing.T, a *App) *product3DOSSFixture {
	t.Helper()
	t.Setenv("PRODUCT_3D_ENABLED", "true")
	t.Setenv("PRODUCT_3D_LEGACY", "true")
	t.Setenv("OSS_ENABLED", "true")
	t.Setenv("OSS_TEST_ASSUME_READY", "true")
	if e := a.initializeCloudFiles(); e != nil {
		t.Fatal(e)
	}
	f := &product3DOSSFixture{objects: map[string][]byte{}, types: map[string]string{}}
	f.Server = httptest.NewServer(http.HandlerFunc(f.handle))
	t.Cleanup(f.Close)
	provider := credentials.NewStaticCredentialsProvider("fixture-id", "fixture-secret", "fixture-token")
	a.cloudFiles().provider = provider
	var profiles []StorageProfile
	if e := a.DB.Where("purpose IN ?", []string{"enterprise_private", "enterprise_public"}).Find(&profiles).Error; e != nil {
		t.Fatal(e)
	}
	for _, p := range profiles {
		cfg := func() *oss.Config {
			return oss.LoadDefaultConfig().WithRegion(p.Region).WithEndpoint(f.URL).WithDisableSSL(true).WithCredentialsProvider(provider).WithRetryMaxAttempts(1)
		}
		a.cloudFiles().clients[fmt.Sprintf("%d|%s|%s|%s", p.ID, p.Endpoint, p.Bucket, p.RoleName)] = oss.NewClient(cfg().WithUsePathStyle(true))
		a.cloudFiles().clients[fmt.Sprintf("%d|%s|%s|%s", p.ID, p.PublicBaseURL, p.Bucket, p.RoleName)] = oss.NewClient(cfg().WithUseCName(true).WithAdditionalHeaders([]string{"content-length"}))
	}
	return f
}

func (f *product3DOSSFixture) handle(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.appOrigin != "" && f.appOrigin == r.Header.Get("Origin") {
		w.Header().Set("Access-Control-Allow-Origin", f.appOrigin)
		w.Header().Set("Access-Control-Allow-Methods", "GET, HEAD, PUT, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", r.Header.Get("Access-Control-Request-Headers"))
		w.Header().Set("Access-Control-Expose-Headers", "ETag, Content-Length")
	}
	if r.Method == "OPTIONS" {
		w.WriteHeader(204)
		return
	}
	if r.Header.Get("Authorization") == "" && r.URL.Query().Get("x-oss-signature") == "" {
		w.WriteHeader(403)
		return
	}
	key := func(path string) string {
		_, suffix, ok := strings.Cut(path, "/companies/")
		if !ok {
			return path
		}
		return "/companies/" + suffix
	}
	k := key(r.URL.Path)
	switch r.Method {
	case "PUT":
		if _, ok := f.objects[k]; ok {
			w.WriteHeader(409)
			io.WriteString(w, "<Error><Code>FileAlreadyExists</Code></Error>")
			return
		}
		if source := r.Header.Get("x-oss-copy-source"); source != "" {
			if f.failCopy != "" && strings.Contains(k, f.failCopy) {
				w.WriteHeader(503)
				io.WriteString(w, "<Error><Code>ServiceUnavailable</Code></Error>")
				return
			}
			decoded, _ := url.PathUnescape(source)
			f.objects[k] = append([]byte(nil), f.objects[key(decoded)]...)
			f.types[k] = r.Header.Get("Content-Type")
			w.Header().Set("Content-Type", "application/xml")
			io.WriteString(w, "<CopyObjectResult><ETag>etag</ETag><LastModified>2026-11-21T00:00:00.000Z</LastModified></CopyObjectResult>")
			return
		}
		f.objects[k], _ = io.ReadAll(r.Body)
		f.types[k] = r.Header.Get("Content-Type")
		w.Header().Set("ETag", `"etag"`)
	case "HEAD", "GET":
		b, ok := f.objects[k]
		if !ok {
			w.WriteHeader(404)
			if r.Method == "GET" {
				io.WriteString(w, "<Error><Code>NoSuchKey</Code></Error>")
			}
			return
		}
		w.Header().Set("Content-Type", f.types[k])
		w.Header().Set("Cache-Control", "no-store")
		http.ServeContent(w, r, "model", time.Unix(1700000000, 0), bytes.NewReader(b))
	case "DELETE":
		delete(f.objects, k)
		delete(f.types, k)
		w.WriteHeader(204)
	default:
		w.WriteHeader(405)
	}
}

func product3DFixturePNG() []byte {
	var b bytes.Buffer
	_ = png.Encode(&b, image.NewRGBA(image.Rect(0, 0, 12, 12)))
	return b.Bytes()
}

func TestProduct3DCompleteWorkflow(t *testing.T) {
	a := importTestApp(t)
	f := newProduct3DOSSFixture(t, a)
	tc := testClient{t, a.router()}
	merchant := resourceTestSession(t, a, "merchant")
	other := resourceTestSession(t, a, "merchant")
	admin := resourceTestSession(t, a, "admin")
	operator := resourceTestSession(t, a, "operator")
	operatorID := serviceTestOwner(t, a, operator)
	if e := a.DB.Create(&PlatformOperator{AccountID: operatorID, Enabled: true, Permissions: `["product_3d.read"]`}).Error; e != nil {
		t.Fatal(e)
	}
	owner := serviceTestOwner(t, a, merchant)
	vendor := analyticsTestContent(t, a, owner, 0, "vendor", "3D firm", true)
	pid := analyticsTestContent(t, a, owner, vendor, "product", "3D product", true)
	otherPID := analyticsTestContent(t, a, owner, vendor, "product", "Refund fixture", true)
	pack := tc.call("POST", "/admin/product-3d/packages", admin, gin.H{"name": "Package", "initial_cents": 18000, "renewal_cents": 3000, "days": 30, "enabled": true}, 201)
	tc.call("GET", "/admin/product-3d/packages", operator, nil, 403)
	merchantRoot, adminRoot := "/merchant/product-3d", "/admin/product-3d"
	upload := func(root, token, key, kind, scope, name, mime string, target uint64, data []byte) float64 {
		t.Helper()
		req := gin.H{"kind": kind, "business_kind": scope, "business_id": target, "filename": name, "mime_type": mime, "size": len(data), "idempotency_key": key}
		result := tc.call("POST", root+"/uploads", token, req, 201)
		s := result["session"].(map[string]any)["id"].(string)
		put, e := http.NewRequest("PUT", result["url"].(string), bytes.NewReader(data))
		if e != nil {
			t.Fatal(e)
		}
		for k, v := range result["headers"].(map[string]any) {
			put.Header.Set(k, v.(string))
		}
		resp, e := http.DefaultClient.Do(put)
		if e != nil || resp.StatusCode != 200 {
			t.Fatal("test OSS PUT failed", e, resp)
		}
		resp.Body.Close()
		replay := put.Clone(context.Background())
		replay.Body, _ = put.GetBody()
		resp, e = http.DefaultClient.Do(replay)
		if e != nil || resp.StatusCode != 409 {
			t.Fatal("test OSS did not enforce collision", e, resp)
		}
		resp.Body.Close()
		tc.call("POST", root+"/uploads/"+s+"/complete", token, gin.H{}, 202)
		if !a.processNextCloudUpload(context.Background()) {
			t.Fatal("no upload processed")
		}
		ready := tc.call("GET", root+"/uploads/"+s, token, nil, 200)["session"].(map[string]any)
		if ready["state"] != "completed" {
			t.Fatal("upload not validated", ready)
		}
		return ready["media_id"].(float64)
	}
	photo := upload(merchantRoot, merchant, "source-test-01", product3DPhoto, "product_3d_product", "photo.png", "image/png", pid, product3DFixturePNG())
	tc.call("GET", "/merchant/files/"+number(photo)+"/access", merchant, nil, 404)
	tc.call("GET", "/media/"+number(photo), merchant, nil, 404)
	tc.call("DELETE", "/admin/media/"+number(photo), admin, gin.H{"confirm": true}, 404)
	order := tc.call("POST", merchantRoot+"/orders", merchant, gin.H{"request_id": "initial-3d-order", "kind": "initial", "package_id": pack["id"], "product_id": pid, "photo_ids": []float64{photo}, "consent": true}, 201)
	orderID := uint64(order["id"].(float64))
	opath := "/orders/" + number(order["id"])
	if tc.call("GET", adminRoot+opath, operator, nil, 200)["order"].(map[string]any)["amount_cents"] != nil {
		t.Fatal("read permission exposed financial data")
	}
	tc.call("GET", merchantRoot+opath, other, nil, 404)
	tc.call("GET", merchantRoot+opath+"/photos/"+number(photo), other, nil, 404)
	tc.call("POST", adminRoot+opath+"/actions", operator, gin.H{"request_id": "unauthorized-pay", "action": "pay", "amount_cents": 18000, "reference": "A1"}, 403)
	adminAction := func(action, key string, extra gin.H, code int) map[string]any {
		if extra == nil {
			extra = gin.H{}
		}
		extra["action"] = action
		extra["request_id"] = key
		return tc.call("POST", adminRoot+opath+"/actions", admin, extra, code)
	}
	adminAction("pay", "payment-request", gin.H{"amount_cents": 18000, "reference": "A1"}, 200)
	adminAction("start", "begin-production", nil, 200)
	model := upload(adminRoot, admin, "model-test-01", product3DModel, "product_3d_order", "product.glb", "model/gltf-binary", orderID, product3DTestGLB(triangleGLTF))
	cover := upload(adminRoot, admin, "cover-test-01", product3DCover, "product_3d_order", "cover.png", "image/png", orderID, product3DFixturePNG())
	version := adminAction("submit_version", "submit-version", gin.H{"model_id": model, "cover_id": cover}, 200)["current_version_id"]
	preview := tc.call("GET", merchantRoot+opath+"/versions/"+number(version), merchant, nil, 200)
	if !strings.Contains(preview["url"].(string), "x-oss-signature") {
		t.Fatal("private preview is unsigned")
	}
	tc.call("POST", merchantRoot+opath+"/actions", merchant, gin.H{"request_id": "wrong-version-id", "action": "confirm", "version_id": 999}, 409)
	tc.call("POST", merchantRoot+opath+"/actions", merchant, gin.H{"request_id": "change-version-id", "action": "request_changes", "version_id": version, "note": "Adjust the rear attachment"}, 200)
	prior := version
	secondModel := upload(adminRoot, admin, "model-test-02", product3DModel, "product_3d_order", "revised.glb", "model/gltf-binary", orderID, product3DTestGLB(triangleGLTF))
	version = adminAction("submit_version", "submit-revised-version", gin.H{"model_id": secondModel, "cover_id": cover}, 200)["current_version_id"]
	tc.call("GET", adminRoot+opath+"/versions/"+number(prior), admin, nil, 200)
	tc.call("GET", merchantRoot+opath+"/versions/"+number(prior), merchant, nil, 404)
	tc.call("POST", merchantRoot+opath+"/actions", merchant, gin.H{"request_id": "confirm-version-id", "action": "confirm", "version_id": version}, 200)
	adminAction("reject", "reject-revised-version", gin.H{"version_id": version, "note": "Check the material appearance"}, 200)
	thirdModel := upload(adminRoot, admin, "model-test-03", product3DModel, "product_3d_order", "accepted.glb", "model/gltf-binary", orderID, product3DTestGLB(triangleGLTF))
	version = adminAction("submit_version", "submit-final-version", gin.H{"model_id": thirdModel, "cover_id": cover}, 200)["current_version_id"]
	tc.call("POST", merchantRoot+opath+"/actions", merchant, gin.H{"request_id": "confirm-final-version", "action": "confirm", "version_id": version}, 200)
	public := fmt.Sprintf("/public/products/%d/3d", pid)
	tc.call("GET", public, "", nil, 404)
	f.mu.Lock()
	f.failCopy = "/cover."
	f.mu.Unlock()
	adminAction("publish", "publish-request", gin.H{"version_id": version}, 503)
	tc.call("GET", public, "", nil, 404)
	f.mu.Lock()
	f.failCopy = ""
	f.mu.Unlock()
	adminAction("publish", "publish-request", gin.H{"version_id": version}, 200)
	adminAction("publish", "publish-request", gin.H{"version_id": version}, 200)
	vendorKey, productKey := number(float64(vendor)), number(float64(pid))
	assertShowroom3DProducts(t, tc, vendorKey, productKey)
	access := tc.call("GET", public+"/access", "", nil, 200)["url"].(string)
	u, e := url.Parse(access)
	if e != nil || !strings.Contains(u.Path, "/3d-delivery/") || u.Query().Get("x-oss-expires") != "60" {
		t.Fatal("incorrect public delivery path or TTL", e)
	}
	resp, e := http.Get(f.URL + u.Path)
	if e != nil || resp.StatusCode != 403 {
		t.Fatal("unsigned access accepted", e)
	}
	resp.Body.Close()
	resp, e = http.Get(access)
	if e != nil || resp.StatusCode != 200 {
		t.Fatal("signed download failed", e)
	}
	resp.Body.Close()
	adminAction("offline", "offline-product-model", nil, 200)
	tc.call("GET", public+"/access", "", nil, 404)
	assertShowroom3DProducts(t, tc, vendorKey)
	adminAction("restore", "restore-product-model", nil, 200)
	if e = a.DB.Model(&Content{}).Where("id=?", vendor).Update("visible", false).Error; e != nil {
		t.Fatal(e)
	}
	tc.call("GET", public+"/access", "", nil, 404)
	if e = a.DB.Model(&Content{}).Where("id=?", vendor).Update("visible", true).Error; e != nil {
		t.Fatal(e)
	}
	assertShowroom3DProducts(t, tc, vendorKey, productKey)
	if e = a.DB.Model(&Product3DEntitlement{}).Where("product_id=?", pid).Update("ends_at", time.Now().UTC().Add(-time.Second)).Error; e != nil {
		t.Fatal(e)
	}
	tc.call("GET", public+"/access", "", nil, 404)
	assertShowroom3DProducts(t, tc, vendorKey)

	refundPhoto := upload(merchantRoot, merchant, "refund-source-01", product3DPhoto, "product_3d_product", "photo.png", "image/png", otherPID, product3DFixturePNG())
	refundOrder := tc.call("POST", merchantRoot+"/orders", merchant, gin.H{"request_id": "refund-3d-order", "kind": "initial", "package_id": pack["id"], "product_id": otherPID, "photo_ids": []float64{refundPhoto}, "consent": true}, 201)
	opath = "/orders/" + number(refundOrder["id"])
	adminAction("pay", "refund-order-pay", gin.H{"amount_cents": 18000, "reference": "B2"}, 200)
	adminAction("refund", "partial-invalid", gin.H{"amount_cents": 1000, "reference": "refund-B2"}, 400)
	result := adminAction("refund", "refund-in-full", gin.H{"amount_cents": 18000, "reference": "refund-B2"}, 200)
	if result["status"] != "cancelled" || result["payment_status"] != "refunded" {
		t.Fatal("refund did not close order")
	}
}

func TestProduct3DBrowser(t *testing.T) {
	if os.Getenv("RUN_PRODUCT_3D_BROWSER") != "1" {
		t.Skip("requires isolated Web build and Playwright")
	}
	a := importTestApp(t)
	a.Config.WebDir = env("PRODUCT_3D_TEST_WEB_DIR", "../.local/product-3d-web")
	if _, e := os.Stat(filepath.Join(a.Config.WebDir, "index.html")); e != nil {
		t.Fatal(e)
	}
	tc, merchant, admin, plain, data, _ := quoteFixture(t, a)
	owner := serviceTestOwner(t, a, merchant)
	tc.call("POST", "/merchant/service-acceptances", merchant, gin.H{"agreements": serviceTestRefs(t, a, "terms", "privacy", "showroom-agreement")}, 200)
	var industry Category
	if e := a.DB.Where("code=?", "ciame.2026.vendor.27").First(&industry).Error; e != nil {
		t.Fatal(e)
	}
	category := tc.call("POST", "/merchant/product-categories", merchant, gin.H{"name": "3D Fixture", "industry_category_id": industry.ID}, 201)
	secondData := gin.H{"name": "Second 3D product", "name_en": "Second 3D product", "media_ids": data["media_ids"], "vendor_product_category_id": category["id"]}
	second := tc.call("POST", "/merchant/contents", merchant, gin.H{"kind": "product", "data": secondData}, 201)
	data["name"], data["name_en"] = "Fixture 3D product", "Fixture 3D product"
	data["model"] = "FIX-3D"
	data["parameters"] = "额定压力：21.00 MPa\n循环流量：100 L/min\n长编号：" + strings.Repeat("ABC123", 24) + "\n安装孔距：120 mm\n连接方式：法兰"
	data["vendor_product_category_id"] = category["id"]
	product := tc.call("POST", "/merchant/contents", merchant, gin.H{"kind": "product", "data": data}, 201)
	f := newProduct3DOSSFixture(t, a)
	t.Setenv("PRODUCT_3D_LEGACY", "false")
	secondModel := uploadRevision3D(t, a, tc, merchant, second["id"], "browser-second-3d", product3DModel, "second.glb", "model/gltf-binary", product3DTestGLB(triangleGLTF))
	secondData["display_3d"] = gin.H{"model_id": secondModel}
	second = tc.call("PUT", "/merchant/contents/"+number(second["id"])+"/draft", merchant, gin.H{"revision_id": second["revision_id"], "data": secondData}, 200)
	agreements := serviceTestRefs(t, a, "terms", "privacy", "showroom-agreement")
	tc.call("POST", "/merchant/contents/"+number(second["id"])+"/submit", merchant, gin.H{"revision_id": second["revision_id"], "agreements": agreements}, 200)
	tc.call("POST", "/admin/revisions/"+number(second["revision_id"])+"/review", admin, gin.H{"decision": "approve"}, 200)
	if !a.runNextStorageFileJob(context.Background()) {
		t.Fatal("expected publication job for the second 3D product")
	}
	app := httptest.NewServer(a.router())
	defer app.Close()
	f.mu.Lock()
	f.appOrigin = app.URL
	f.mu.Unlock()
	ctx, end := context.WithCancel(context.Background())
	defer end()
	workerDone := make(chan struct{})
	go func() {
		defer close(workerDone)
		ticker := time.NewTicker(250 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				a.processNextCloudUpload(ctx)
				a.runNextStorageFileJob(ctx)
			}
		}
	}()
	defer func() { end(); <-workerDone }()
	fixture, e := json.Marshal(gin.H{"base": app.URL, "merchant": merchant, "admin": admin, "owner": owner, "vendor": product["vendor_id"], "product": product["id"], "second": second["id"], "plain": plain["id"], "glb": product3DTestGLB(triangleGLTF)})
	if e != nil {
		t.Fatal(e)
	}
	deadline, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(deadline, "node", "../scripts/verify-product-3d.cjs")
	cmd.Stdin = bytes.NewReader(fixture)
	if out, e := cmd.CombinedOutput(); e != nil {
		t.Fatalf("browser: %v\n%s", e, out)
	} else {
		t.Log(string(out))
	}
}
