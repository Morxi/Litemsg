#!/bin/bash

kill $(lsof -ti:8090) 2>/dev/null || true 
sleep 2
go run cmd/main.go serve