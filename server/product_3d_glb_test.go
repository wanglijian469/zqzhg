package main

import (
	"encoding/binary"
	"strings"
	"testing"
)

const triangleGLTF = `{"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],"meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],"buffers":[{"byteLength":36}],"bufferViews":[{"buffer":0,"byteLength":36}],"accessors":[{"bufferView":0,"componentType":5126,"count":3,"type":"VEC3","min":[0,0,0],"max":[1,1,0]}]}`

func product3DTestGLB(json string) []byte {
	for len(json)%4 != 0 {
		json += " "
	}
	b := make([]byte, 28+len(json)+36)
	copy(b, "glTF")
	for offset, value := range map[int]uint32{4: 2, 8: uint32(len(b)), 12: uint32(len(json)), 16: 0x4e4f534a, 20 + len(json): 36, 24 + len(json): 0x004e4942} {
		binary.LittleEndian.PutUint32(b[offset:], value)
	}
	copy(b[20:], json)
	for _, offset := range []int{12, 28} {
		binary.LittleEndian.PutUint32(b[28+len(json)+offset:], 0x3f800000)
	}
	return b
}

func TestProduct3DGLBValidation(t *testing.T) {
	if err := validateProductGLB(product3DTestGLB(triangleGLTF)); err != nil {
		t.Fatal(err)
	}
	for label, json := range map[string]string{
		"external buffer":       strings.Replace(triangleGLTF, `{"byteLength":36}`, `{"byteLength":36,"uri":"https://example.invalid/model.bin"}`, 1),
		"bad span":              strings.Replace(triangleGLTF, `"count":3`, `"count":600003`, 1),
		"cycle":                 strings.Replace(triangleGLTF, `{"mesh":0}`, `{"mesh":0,"children":[0]}`, 1),
		"unsupported extension": strings.Replace(triangleGLTF, `"scene":0`, `"extensionsUsed":["EXT_meshopt_compression"],"scene":0`, 1),
	} {
		t.Run(label, func(t *testing.T) {
			if validateProductGLB(product3DTestGLB(json)) == nil {
				t.Fatal("accepted invalid GLB")
			}
		})
	}
}
