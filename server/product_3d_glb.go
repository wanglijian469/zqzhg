package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"errors"
	"image"
	"io"
	"math"
	"strings"
)

const product3DMaxGLB = 15 << 20

var errProduct3DGLB = errors.New("product_3d_invalid_glb")

type glbView struct {
	Buffer, ByteOffset, ByteLength, ByteStride int
}

type glbAccessor struct {
	BufferView                       *int
	ByteOffset, ComponentType, Count int
	Type                             string
}

type glbPrimitive struct {
	Attributes              map[string]int
	Indices, Material, Mode *int
}

type glbDocument struct {
	Asset       struct{ Version, MinVersion string }
	Buffers     []struct{ ByteLength int }
	BufferViews []glbView
	Accessors   []glbAccessor
	Images      []struct {
		BufferView *int
		MimeType   string
	}
	Scenes []struct{ Nodes []int }
	Nodes  []struct {
		Mesh                                 *int
		Children                             []int
		Matrix, Translation, Rotation, Scale []float64
	}
	Meshes    []struct{ Primitives []glbPrimitive }
	Textures  []struct{ Source, Sampler *int }
	Materials []json.RawMessage
	Samplers  []json.RawMessage
	Scene     *int
}

func glbJSONAllowed(dec *json.Decoder, depth int) bool {
	if depth > 32 {
		return false
	}
	t, err := dec.Token()
	if err != nil {
		return false
	}
	switch t {
	case json.Delim('{'):
		seen := map[string]bool{}
		for dec.More() {
			key, err := dec.Token()
			k, ok := key.(string)
			k = strings.ToLower(k)
			if err != nil || !ok || seen[k] {
				return false
			}
			seen[k] = true
			switch k {
			case "uri", "extensions", "extensionsused", "extensionsrequired", "extras", "animations", "skins", "skin", "targets", "weights", "sparse", "cameras", "camera", "__proto__", "constructor", "prototype":
				return false
			}
			if !glbJSONAllowed(dec, depth+1) {
				return false
			}
		}
	case json.Delim('['):
		for dec.More() {
			if !glbJSONAllowed(dec, depth+1) {
				return false
			}
		}
	default:
		return true
	}
	_, err = dec.Token()
	return err == nil
}

func validateProductGLB(data []byte) error {
	if len(data) < 32 || len(data) > product3DMaxGLB || string(data[:4]) != "glTF" {
		return errProduct3DGLB
	}
	u32 := func(n int) int { return int(binary.LittleEndian.Uint32(data[n:])) }
	length := u32(12)
	if u32(4) != 2 || u32(8) != len(data) || u32(16) != 0x4e4f534a || length < 4 || length > min(len(data)-28, 1<<20) || length%4 != 0 {
		return errProduct3DGLB
	}
	bin := data[length+28:]
	if u32(length+20) != len(bin) || len(bin)%4 != 0 || u32(length+24) != 0x004e4942 {
		return errProduct3DGLB
	}
	jsonBytes := data[20 : 20+length]
	dec := json.NewDecoder(bytes.NewReader(jsonBytes))
	if !glbJSONAllowed(dec, 0) {
		return errProduct3DGLB
	}
	if _, err := dec.Token(); err != io.EOF {
		return errProduct3DGLB
	}
	var d glbDocument
	if json.Unmarshal(jsonBytes, &d) != nil || d.Asset.Version != "2.0" || (d.Asset.MinVersion != "" && d.Asset.MinVersion != "2.0") || len(d.Buffers) != 1 {
		return errProduct3DGLB
	}
	size := d.Buffers[0].ByteLength
	if size < 1 || size > len(bin) || len(bin)-size > 3 || len(d.BufferViews) > 1024 || len(d.Accessors) > 1024 || len(d.Images) > 32 || len(d.Textures) > 64 || len(d.Samplers) > 64 || len(d.Materials) > 64 || len(d.Meshes) > 256 || len(d.Nodes) > 256 || len(d.Scenes) == 0 || len(d.Scenes) > 8 {
		return errProduct3DGLB
	}
	for _, view := range d.BufferViews {
		if view.Buffer != 0 || view.ByteOffset < 0 || view.ByteOffset%4 != 0 || view.ByteLength < 1 || view.ByteLength > size || view.ByteOffset > size-view.ByteLength || (view.ByteStride != 0 && (view.ByteStride < 4 || view.ByteStride > 252 || view.ByteStride%4 != 0)) {
			return errProduct3DGLB
		}
	}
	for _, acc := range d.Accessors {
		if !validGLBIndex(acc.BufferView, len(d.BufferViews)) || acc.Count < 1 || acc.Count > 600000 {
			return errProduct3DGLB
		}
		a := glbComponentSize(acc.ComponentType)
		width := map[string]int{"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[acc.Type] * a
		v := d.BufferViews[*acc.BufferView]
		stride := v.ByteStride
		if stride == 0 {
			stride = width
		}
		if width == 0 || stride < width || acc.ByteOffset < 0 || acc.ByteOffset%a != 0 || acc.ByteOffset > v.ByteLength || (acc.Count-1)*stride+width > v.ByteLength-acc.ByteOffset {
			return errProduct3DGLB
		}
	}
	pixels := 0
	for _, texture := range d.Images {
		if !validGLBIndex(texture.BufferView, len(d.BufferViews)) {
			return errProduct3DGLB
		}
		view := d.BufferViews[*texture.BufferView]
		encoded := bin[view.ByteOffset : view.ByteOffset+view.ByteLength]
		cfg, format, err := image.DecodeConfig(bytes.NewReader(encoded))
		if err != nil || !(format == "jpeg" || format == "png") || texture.MimeType != "image/"+format || cfg.Width < 1 || cfg.Height < 1 || cfg.Width > 2048 || cfg.Height > 2048 {
			return errProduct3DGLB
		}
		pixels += cfg.Width * cfg.Height
		if pixels > 16000000 {
			return errProduct3DGLB
		}
		if _, _, err = image.Decode(bytes.NewReader(encoded)); err != nil {
			return errProduct3DGLB
		}
	}
	for _, texture := range d.Textures {
		if !validGLBIndex(texture.Source, len(d.Images)) || (texture.Sampler != nil && !validGLBIndex(texture.Sampler, len(d.Samplers))) {
			return errProduct3DGLB
		}
	}
	for _, raw := range d.Materials {
		var material struct {
			NormalTexture, OcclusionTexture, EmissiveTexture *struct{ Index *int }
			PbrMetallicRoughness                             struct{ BaseColorTexture, MetallicRoughnessTexture *struct{ Index *int } }
		}
		if json.Unmarshal(raw, &material) != nil {
			return errProduct3DGLB
		}
		for _, texture := range []*struct{ Index *int }{material.NormalTexture, material.OcclusionTexture, material.EmissiveTexture, material.PbrMetallicRoughness.BaseColorTexture, material.PbrMetallicRoughness.MetallicRoughnessTexture} {
			if texture != nil && !validGLBIndex(texture.Index, len(d.Textures)) {
				return errProduct3DGLB
			}
		}
	}
	triangles := make([]int, len(d.Meshes))
	geometryBudget := 2400000
	for i, mesh := range d.Meshes {
		if len(mesh.Primitives) < 1 || len(mesh.Primitives) > 64 {
			return errProduct3DGLB
		}
		for _, p := range mesh.Primitives {
			n, ok := d.primitiveVertices(p, bin, &geometryBudget)
			if !ok || n%3 != 0 {
				return errProduct3DGLB
			}
			triangles[i] += n / 3
			if triangles[i] > 200000 {
				return errProduct3DGLB
			}
		}
	}
	return d.validateScenes(triangles)
}

func glbComponentSize(ty int) int {
	return map[int]int{5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}[ty]
}
func validGLBIndex(i *int, size int) bool { return i != nil && *i >= 0 && *i < size }

func (d glbDocument) primitiveVertices(p glbPrimitive, bin []byte, budget *int) (int, bool) {
	i, hasPosition := p.Attributes["POSITION"]
	if !hasPosition || !validGLBIndex(&i, len(d.Accessors)) || (p.Mode != nil && *p.Mode != 4) || (p.Material != nil && !validGLBIndex(p.Material, len(d.Materials))) {
		return 0, false
	}
	position := d.Accessors[i]
	if position.Type != "VEC3" || position.ComponentType != 5126 {
		return 0, false
	}
	*budget -= position.Count
	if *budget < 0 || len(p.Attributes) > 6 {
		return 0, false
	}
	v := d.BufferViews[*position.BufferView]
	stride := v.ByteStride
	if stride == 0 {
		stride = 12
	}
	for offset := v.ByteOffset + position.ByteOffset; offset < v.ByteOffset+position.ByteOffset+stride*(position.Count-1)+12; offset += stride {
		for j := 0; j < 12; j += 4 {
			value := float64(math.Float32frombits(binary.LittleEndian.Uint32(bin[offset+j:])))
			if math.IsNaN(value) || math.IsInf(value, 0) || math.Abs(value) > 1e12 {
				return 0, false
			}
		}
	}
	for attribute, j := range p.Attributes {
		if !validGLBIndex(&j, len(d.Accessors)) || d.Accessors[j].Count != position.Count {
			return 0, false
		}
		if attribute != "POSITION" && attribute != "NORMAL" && attribute != "TANGENT" && attribute != "TEXCOORD_0" && attribute != "TEXCOORD_1" && attribute != "COLOR_0" {
			return 0, false
		}
	}
	if p.Indices == nil {
		return position.Count, true
	}
	if !validGLBIndex(p.Indices, len(d.Accessors)) {
		return 0, false
	}
	indices := d.Accessors[*p.Indices]
	*budget -= indices.Count
	if *budget < 0 {
		return 0, false
	}
	v = d.BufferViews[*indices.BufferView]
	if indices.Type != "SCALAR" || v.ByteStride != 0 || (indices.ComponentType != 5121 && indices.ComponentType != 5123 && indices.ComponentType != 5125) {
		return 0, false
	}
	step := glbComponentSize(indices.ComponentType)
	for i := 0; i < indices.Count; i++ {
		at := bin[v.ByteOffset+indices.ByteOffset+i*step:]
		var value uint32
		switch step {
		case 1:
			value = uint32(at[0])
		case 2:
			value = uint32(binary.LittleEndian.Uint16(at))
		case 4:
			value = binary.LittleEndian.Uint32(at)
		}
		if value >= uint32(position.Count) {
			return 0, false
		}
	}
	return indices.Count, true
}

func (d glbDocument) validateScenes(triangles []int) error {
	if d.Scene != nil && !validGLBIndex(d.Scene, len(d.Scenes)) {
		return errProduct3DGLB
	}
	parents := make([]int, len(d.Nodes))
	for _, node := range d.Nodes {
		if node.Mesh != nil && !validGLBIndex(node.Mesh, len(triangles)) {
			return errProduct3DGLB
		}
		for _, child := range node.Children {
			if !validGLBIndex(&child, len(d.Nodes)) || parents[child] != 0 {
				return errProduct3DGLB
			}
			parents[child]++
		}
		for n, values := range map[int][]float64{16: node.Matrix, 4: node.Rotation} {
			if len(values) != 0 && len(values) != n {
				return errProduct3DGLB
			}
		}
		if (node.Translation != nil && len(node.Translation) != 3) || (node.Scale != nil && len(node.Scale) != 3) {
			return errProduct3DGLB
		}
	}
	state := make([]uint8, len(d.Nodes))
	var visit func(int, int) (int, bool)
	visit = func(i, depth int) (int, bool) {
		if depth > 32 || state[i] != 0 {
			return 0, false
		}
		state[i] = 1
		n := 0
		node := d.Nodes[i]
		if node.Mesh != nil {
			n = triangles[*node.Mesh]
		}
		for _, child := range node.Children {
			count, ok := visit(child, depth+1)
			if !ok {
				return 0, false
			}
			n += count
		}
		return n, n <= 200000
	}
	covered := make([]bool, len(d.Nodes))
	for i, scene := range d.Scenes {
		clear(state)
		count := 0
		for _, root := range scene.Nodes {
			if !validGLBIndex(&root, len(d.Nodes)) || parents[root] != 0 {
				return errProduct3DGLB
			}
			n, ok := visit(root, 0)
			if !ok {
				return errProduct3DGLB
			}
			count += n
		}
		if count > 200000 || (count == 0 && (d.Scene == nil && i == 0 || d.Scene != nil && i == *d.Scene)) {
			return errProduct3DGLB
		}
		for i, seen := range state {
			covered[i] = covered[i] || seen != 0
		}
	}
	for _, ok := range covered {
		if !ok {
			return errProduct3DGLB
		}
	}
	return nil
}
