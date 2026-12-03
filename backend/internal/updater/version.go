package updater

import (
	"strconv"
	"strings"
)

// isNewer reports whether release version a is newer than current b, using
// semantic version comparison (numeric core, then prerelease). Accepts an
// optional leading "v".
func isNewer(a, b string) bool {
	coreA, preA := splitVersion(a)
	coreB, preB := splitVersion(b)
	n := len(coreA)
	if len(coreB) > n {
		n = len(coreB)
	}
	for i := 0; i < n; i++ {
		var x, y int
		if i < len(coreA) {
			x = coreA[i]
		}
		if i < len(coreB) {
			y = coreB[i]
		}
		if x != y {
			return x > y
		}
	}
	// Equal cores: a release (no prerelease) is newer than a prerelease.
	if preA == "" && preB == "" {
		return false
	}
	if preA == "" {
		return true
	}
	if preB == "" {
		return false
	}
	return preA > preB
}

func splitVersion(version string) (core []int, prerelease string) {
	v := strings.TrimSpace(version)
	v = strings.TrimPrefix(strings.TrimPrefix(v, "v"), "V")
	if idx := strings.IndexAny(v, "-+"); idx >= 0 {
		prerelease = strings.ToLower(v[idx+1:])
		v = v[:idx]
	}
	for _, part := range strings.Split(v, ".") {
		n, _ := strconv.Atoi(part)
		core = append(core, n)
	}
	return core, prerelease
}
