// Package web embeds the production front-end build.
package web

import _ "embed"

// IndexHTML is the single file build produced by `make web`:
// scripts, styles and icons are inlined, so the binary needs no network.
//
//go:embed dist/index.html
var IndexHTML []byte
