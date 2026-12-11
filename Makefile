# Windows 上 make 是原生程序，必须把 SHELL 指向 PATH 里的 sh.exe（Git for Windows 自带）。
# 只写 SHELL := sh 不够：make 会把不需要管道的命令直接 CreateProcess，导致 mkdir/echo 等找不到。
ifeq ($(OS),Windows_NT)
SHELL := $(firstword $(shell where sh))
ifeq ($(strip $(SHELL)),)
$(error 找不到 sh.exe，请安装 Git for Windows 并把 Git 的 bin 目录加入 PATH)
endif
else
SHELL := /bin/sh
endif

GO      ?= go
GO_WIN7 ?=
NPM     ?= npm

# 默认不带版本号；发布时用 make build VERSION=v1.0.0 COMMIT=abc BUILT=2026-01-01T00:00:00Z 覆盖。
VERSION ?= dev
COMMIT  ?= none
BUILT   ?=

export CGO_ENABLED := 0
LDFLAGS := -s -w -X main.version=$(VERSION) -X main.commit=$(COMMIT)

# 本机构建不预设平台：每次都用本机 Go 环境探测 GOOS/GOARCH，
# 这样 Windows/Linux、amd64/arm64 多台开发机共用同一份 Makefile，产物命名也和发布产物一致。
GOOS   ?= $(shell $(GO) env GOOS)
GOARCH ?= $(shell $(GO) env GOARCH)
EXE_EXT := $(if $(filter windows,$(GOOS)),.exe,)
LOCAL_BIN := dist/promptforge-$(GOOS)-$(GOARCH)$(EXE_EXT)
ifneq ($(strip $(BUILT)),)
LDFLAGS += -X main.builtAt=$(BUILT)
endif

.PHONY: help dev deps web build build-all test lint ci clean

help:
	@echo "make dev        run Go server on 127.0.0.1:9901 with Vite dev server (5173)"
	@echo "make deps       install web dependencies"
	@echo "make web        build single-file web/dist/index.html"
	@echo "make build      build web + binary for the detected local GOOS/GOARCH (dist/promptforge-<os>-<arch>)"
	@echo "make build-all  cross-build all release platforms (set GO_WIN7 to add the Win7 build)"
	@echo "make test       go test + web typecheck"
	@echo "make lint       go vet + web typecheck"
	@echo "make ci         full check incl. web/dist artifact consistency"
	@echo "make clean      remove dist/ and dev temp files"

dev:
	@echo "Go: 127.0.0.1:9901   Vite: http://127.0.0.1:5173"
	@$(GO) run ./cmd/promptforge --no-open --data ./data --port 9901 >.dev-server.log 2>&1 & echo $$! >.dev.pid; \
	cd web && $(NPM) run dev; \
	kill $$(cat .dev.pid) 2>/dev/null || true; rm -f .dev.pid

deps:
	cd web && $(NPM) ci --no-audit --no-fund

web:
	cd web && $(NPM) run build

build: web
	mkdir -p dist || exit 1
	GOOS=$(GOOS) GOARCH=$(GOARCH) $(GO) build -trimpath -ldflags "$(LDFLAGS)" -o $(LOCAL_BIN) ./cmd/promptforge
	@echo "built $(LOCAL_BIN) ($(GOOS)/$(GOARCH))"

build-all: web
	mkdir -p dist || exit 1
	GOOS=windows GOARCH=amd64 $(GO) build -trimpath -ldflags "$(LDFLAGS)" -o dist/promptforge-windows-amd64.exe ./cmd/promptforge
	GOOS=linux GOARCH=amd64 $(GO) build -trimpath -ldflags "$(LDFLAGS)" -o dist/promptforge-linux-amd64 ./cmd/promptforge
	GOOS=linux GOARCH=arm64 $(GO) build -trimpath -ldflags "$(LDFLAGS)" -o dist/promptforge-linux-arm64 ./cmd/promptforge
	@if [ -n "$(GO_WIN7)" ]; then \
		echo "building Win7 x64 with $(GO_WIN7)"; \
		GOOS=windows GOARCH=amd64 $(GO_WIN7) build -trimpath -ldflags "$(LDFLAGS)" -o dist/promptforge-windows-amd64-win7.exe ./cmd/promptforge; \
	else \
		echo "skip promptforge-windows-amd64-win7.exe (set GO_WIN7=/path/to/go1.20.14/bin/go to build it)"; \
	fi

test:
	$(GO) test ./...
	cd web && $(NPM) run typecheck

lint:
	$(GO) vet ./...
	cd web && $(NPM) run typecheck

ci: deps lint test web
	@sh scripts/check-web-dist.sh

clean:
	rm -rf dist .dev-server.log .dev.pid || true
	@echo "removed dist/"

