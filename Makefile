PYTHON ?= $(if $(wildcard .venv/bin/python),.venv/bin/python,python3)
UVICORN ?= $(if $(wildcard .venv/bin/uvicorn),.venv/bin/uvicorn,uvicorn)
IMAGE ?= creater:latest
COMPOSE ?= docker compose

.PHONY: test build-ui run docker-build docker-up docker-down

test:
	$(PYTHON) -m pytest -q

build-ui:
	cd frontend && npm run build

run:
	$(UVICORN) app.main:app --host 0.0.0.0 --port "$${CREATER_PORT:-8000}"

docker-build:
	docker build -t $(IMAGE) .

docker-up:
	$(COMPOSE) up -d --build

docker-down:
	$(COMPOSE) down
