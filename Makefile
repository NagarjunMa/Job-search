.DEFAULT_GOAL := help

.PHONY: install setup typecheck harvest reset-portals dry-run discover apply apply-url \
        daemon-start daemon-stop daemon-restart daemon-status daemon-logs \
        reset-data clean help

install: ## Install dependencies and Playwright browser
	npm install
	npx playwright install chromium

setup: install ## Alias for install
	@echo "✓ Dependencies and Playwright installed. Next: fill config.json and add resumes"

typecheck: ## Run TypeScript type checker
	npx tsc --noEmit

harvest: ## Probe YC companies and refresh verified ATS portal list
	npm run harvest

reset-portals: ## Delete verified-portals.json (force re-harvest next run)
	rm -f data/verified-portals.json
	@echo "✓ data/verified-portals.json deleted. Run 'make harvest' to rebuild."

dry-run: ## Discover jobs and print them — no Notion push, no applications
	npm run dry-run

discover: ## Discover + evaluate + score jobs and push to Notion database
	npm run discover

apply: ## Auto-apply to all new jobs (up to max_applications_per_run)
	npm run apply

apply-url: ## Apply to a single URL: make apply-url URL=https://...
	@if [ -z "$(URL)" ]; then \
		echo "Usage: make apply-url URL=https://..."; \
		exit 1; \
	fi
	npm run apply:url -- "$(URL)"

daemon-start: ## Start nightly cron daemon (3 AM EST) via pm2
	npm run daemon:start
	npm run daemon:save
	@echo "✓ Daemon started. Runs daily at 3 AM EST (8 AM UTC)"

daemon-stop: ## Stop the cron daemon
	npm run daemon:stop

daemon-restart: ## Restart daemon (use after config changes)
	npm run daemon:restart

daemon-status: ## Show daemon health and PID
	npm run daemon:status

daemon-logs: ## Tail live daemon logs
	npm run daemon:logs

reset-data: ## Clear local job cache (run before fresh discovery cycle)
	echo "[]" > jobs/discovered.json
	@echo "✓ Local cache cleared. Delete old Notion entries manually in Notion UI."

clean: ## Remove compiled output and parse cache
	rm -rf dist/
	rm -f resume/.parsed-cache.json
	@echo "✓ Cleaned dist/ and cache"

help: ## Show this help message
	@echo "Job Application Automation — Makefile targets"
	@echo ""
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-20s\033[0m %s\n", $$1, $$2}'
	@echo ""
	@echo "Quick start:"
	@echo "  1. make install"
	@echo "  2. Fill config.json + create .env with Notion credentials"
	@echo "  3. Add resumes to resume/{ai,fullstack,india}/"
	@echo "  4. make harvest      (probe 3,930 YC companies — run weekly)"
	@echo "  5. make dry-run      (test discovery — no Notion push)"
	@echo "  6. make reset-data   (clear old cache, if needed)"
	@echo "  7. make discover     (push curated jobs to Notion)"
	@echo "  8. make daemon-start (enable daily 3 AM cron)"
	@echo ""
	@echo "For details, see README.md"
