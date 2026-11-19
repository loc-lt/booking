# Core backend

@../docs/backend.md

The guide above is the one backend document: rules, how to run it, structure, request
lifecycle, data and tenancy, the engines, conventions, how to build a feature, and a reading
path. History and reference material (build history, folder-by-folder walkthrough, endpoint-to-
table map, open decisions) is in [docs/](../docs/backend.md#documentation-map).

Before changing code in `api/`: read "Conventions" and "How to build a feature or an API" in
`docs/backend.md`, and the row of "The engines" for the engine you touch, then its test file.
Run `python scripts/dev.py check` before opening a merge request.
