.PHONY: build web test e2e run

build: web
	node scripts/notices.mjs
	go build -trimpath -o make-architecture-gpt .

web: web/node_modules/.package-lock.json
	npm --prefix web run build

web/node_modules/.package-lock.json: web/package.json web/package-lock.json
	npm --prefix web ci --ignore-scripts --no-audit --no-fund

test:
	go test ./...
	go vet ./...

run: build
	./make-architecture-gpt

e2e: build
	npm --prefix web run e2e
