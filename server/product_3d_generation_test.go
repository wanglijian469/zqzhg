package main

import (
	"context"
	"errors"
	"testing"
)

type mockProduct3DProvider struct{ task string }

func (p *mockProduct3DProvider) createGenerationTask(_ context.Context, _ product3DGenerationInput) (string, error) {
	p.task = "mock-3d-test"
	return p.task, nil
}
func (p *mockProduct3DProvider) getGenerationStatus(_ context.Context, id string) (product3DGenerationStatus, error) {
	if p.task == "" || id != p.task {
		return "", errors.New("mock task missing")
	}
	return "completed", nil
}
func (p *mockProduct3DProvider) getGenerationResult(ctx context.Context, id string) (product3DGenerationResult, error) {
	_, e := p.getGenerationStatus(ctx, id)
	return product3DGenerationResult{GLB: product3DTestGLB(triangleGLTF), Simulated: true}, e
}

func TestProduct3DGeneratedFixtureCannotEnterStorage(t *testing.T) {
	var provider product3DGenerationProvider = &mockProduct3DProvider{}
	ctx := context.Background()
	id, e := provider.createGenerationTask(ctx, product3DGenerationInput{OrderID: 1})
	if e != nil {
		t.Fatal(e)
	}
	result, e := provider.getGenerationResult(ctx, id)
	if e != nil || !result.Simulated {
		t.Fatal("fixture must be labeled simulated", e)
	}
	_, e = (&App{}).saveModelToOSS(ctx, 1, Account{Role: "admin"}, "fixture-request", result)
	if !errors.Is(e, err3DInput) {
		t.Fatalf("simulated model got %v", e)
	}
}
