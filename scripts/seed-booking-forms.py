#!/usr/bin/env python3
"""Add sample forms through the public API without replacing existing forms.

python scripts/seed-booking-forms.py --api-url http://localhost:4000/api/v1
For an authenticated backend, set BOOKING_API_TOKEN and BOOKING_TENANT_ID.
"""

import argparse
import json
import os
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


def seed(api_url, source):
    headers = {"Content-Type": "application/json"}
    if token := os.environ.get("BOOKING_API_TOKEN"):
        headers["Authorization"] = f"Bearer {token}"
    if tenant := os.environ.get("BOOKING_TENANT_ID"):
        headers["X-Tenant-Id"] = tenant

    def request(path, body=None):
        req = Request(
            api_url.rstrip("/") + path,
            data=json.dumps(body).encode() if body is not None else None,
            headers=headers,
            method="POST" if body is not None else "GET",
        )
        with urlopen(req, timeout=30) as response:
            return json.load(response)

    existing = set()
    cursor = None
    while True:
        query = {"limit": 100}
        if cursor:
            query["cursor"] = cursor
        page = request("/booking-forms?" + urlencode(query))
        existing.update(form["name"] for form in page["data"])
        cursor = page["nextCursor"]
        if not cursor:
            break

    for spec in json.loads(source.read_text()):
        if spec["name"] in existing:
            print(f"Kept existing: {spec['name']}")
            continue
        payload = {key: value for key, value in spec.items() if key != "publish"}
        form = request("/booking-forms", payload)
        if spec["publish"]:
            request(
                f"/booking-forms/{form['id']}/publish", {"baseVersion": form["version"]}
            )
        existing.add(form["name"])
        print(
            f"Created {'published form' if spec['publish'] else 'draft'}: {form['name']}"
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api-url", default="http://localhost:4000/api/v1")
    parser.add_argument(
        "--source",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "seeds" / "booking-forms.json",
    )
    options = parser.parse_args()
    try:
        seed(options.api_url, options.source)
    except HTTPError as error:
        parser.exit(
            1,
            f"Seeding stopped: API returned HTTP {error.code}. Check the URL, credentials, and seed data.\n",
        )
