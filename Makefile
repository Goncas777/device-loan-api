.PHONY: start install build test

API_IP := $(shell getent ahostsv4 device-loan-api | awk 'NR == 1 {print $$1}')

start: build
	@test -n "$(API_IP)" || { echo "Connect the API container to device-loan-dev with the device-loan-api alias."; exit 1; }
	RESERVATIONS_LOCAL_TEST=1 func start --address $(API_IP) --port 7071

install:
	npm ci

build:
	npm run build

test: build
	API_HOST=$(API_IP) npm test
