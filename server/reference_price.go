package main

import (
	"fmt"
	"strconv"
	"strings"
)

// Limit to nine digits before the decimal point, within exact JavaScript integer precision.
const maxReferencePriceFen = 99_999_999_999

type ReferencePrice struct {
	MinFen int64  `json:"min_fen"`
	MaxFen *int64 `json:"max_fen,omitempty"`
}

func (p ReferencePrice) valid() bool {
	return p.MinFen > 0 && p.MinFen <= maxReferencePriceFen &&
		(p.MaxFen == nil || (*p.MaxFen > p.MinFen && *p.MaxFen <= maxReferencePriceFen))
}

func formatReferenceYuan(fen int64) string {
	whole := strconv.FormatInt(fen/100, 10)
	for i := len(whole) - 3; i > 0; i -= 3 {
		whole = whole[:i] + "," + whole[i:]
	}
	fraction := strings.TrimRight(fmt.Sprintf(".%02d", fen%100), "0")
	return "¥" + whole + strings.TrimSuffix(fraction, ".")
}

func (p *ReferencePrice) Display() string {
	if p == nil || !p.valid() {
		return "面议"
	}
	if p.MaxFen == nil {
		return formatReferenceYuan(p.MinFen)
	}
	return formatReferenceYuan(p.MinFen) + "–" + formatReferenceYuan(*p.MaxFen)
}
