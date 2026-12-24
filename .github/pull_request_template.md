## Summary

<!-- Briefly describe what changed and why. -->

## Changes

-

## Verification Checklist

- [ ] Backend checks pass (`uv run ruff check app tests`, `uv run ruff format --check app tests`, `uv run mypy app`, `uv run pytest -v --cov=app`)
- [ ] Frontend checks pass (`npm run build:css` with no diff on `static/dist/tailwind.css`, `node --check static/js/*.js`)
- [ ] If static assets changed, `?v=N` cache-busting query strings were bumped across `static/index.html`, `static/js/main.js`, and `static/js/theme.js` (`python3 scripts/check_static_versions.py`)
- [ ] Shell scripts still pass `bash -n run.sh scripts/login-item.sh` (if edited)
- [ ] No local databases (`hn_pulse.db`), secrets, or oversized raw media files committed

## Screenshots / Notes (optional)

<!-- Attach before/after screenshots for UI or theme changes. -->
