#!/usr/bin/env python3
"""Apply a declarative demo dataset through the public API, preserving existing data.

Credentials, if needed: BOOKING_API_TOKEN and BOOKING_TENANT_ID environment variables.
No reset, deletes, invitations, direct database writes, or real gateway calls are made.
"""

import argparse
import hashlib
import json
import os
from collections import Counter
from datetime import date, datetime, time, timedelta
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode, urlparse
from urllib.request import Request, urlopen
from uuid import NAMESPACE_URL, uuid5
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]


class SeedError(Exception):
    def __init__(self, message, status=None, code=None):
        super().__init__(message)
        self.status = status
        self.code = code


def expand(value, n):
    if isinstance(value, str):
        return value.replace("{n:03}", f"{n:03}").replace("{n}", str(n))
    if isinstance(value, list):
        return [expand(item, n) for item in value]
    if isinstance(value, dict):
        return {key: expand(item, n) for key, item in value.items()}
    return value


def records(specs):
    for spec in specs:
        for n in range(1, spec.get("repeat", 1) + 1):
            yield expand(spec, n)


class HttpApi:
    def __init__(self, url):
        if urlparse(url).scheme not in ("http", "https"):
            raise SeedError("The API URL must use http or https.")
        self.url = url.rstrip("/")
        self.headers = {"Content-Type": "application/json"}
        if token := os.environ.get("BOOKING_API_TOKEN"):
            self.headers["Authorization"] = f"Bearer {token}"
        if tenant := os.environ.get("BOOKING_TENANT_ID"):
            self.headers["X-Tenant-Id"] = tenant

    def __call__(self, method, path, body=None, headers=None):
        request = Request(
            self.url + path,
            data=json.dumps(body).encode() if body is not None else None,
            method=method,
            headers={**self.headers, **(headers or {})},
        )
        try:
            with urlopen(request, timeout=30) as response:
                data = response.read()
                return json.loads(data) if data else None
        except HTTPError as error:
            try:
                detail = json.load(error)
            except (ValueError, UnicodeDecodeError):
                detail = {}
            # Do not print response bodies: they may include credentials or personal data.
            raise SeedError(
                f"{method} {path}: HTTP {error.code} {detail.get('code', '')}. "
                "Review the API validation response locally; completed steps are preserved.",
                status=error.code,
                code=detail.get("code"),
            ) from None


class Seeder:
    def __init__(
        self, spec, request, state=None, persist=None, profile="mock", start_date=None
    ):
        self.spec, self.request = spec, request
        self.state = state if state is not None else {}
        self.persist = persist or (lambda: None)
        self.profile = profile
        self.rows, self.cache = {}, {}
        self.created, self.kept = Counter(), Counter()
        self.skipped = []
        if self.state.get("dataset") not in (None, spec["id"]):
            raise SeedError("The state file belongs to another dataset.")
        self.state["dataset"] = spec["id"]
        self.state.setdefault("owned", {})
        self.state.setdefault("done", [])
        if start_date and self.state.get("startDate") not in (None, str(start_date)):
            raise SeedError(
                "This dataset already has a different start date in its state file."
            )
        today = datetime.now(ZoneInfo(spec["timezone"])).date()
        earliest = today + timedelta(days=7)
        monday = earliest + timedelta(days=(-earliest.weekday()) % 7)
        self.state.setdefault("startDate", str(start_date or monday))
        self.anchor = date.fromisoformat(self.state["startDate"])
        self.persist()

    def resolve(self, value):
        if isinstance(value, dict):
            if "$ref" in value:
                ref, _, attr = value["$ref"].partition(".")
                if ref not in self.rows:
                    raise SeedError(f"Unresolved reference: {ref}")
                result = self.rows[ref]
                for key in (attr or "id").split("."):
                    if key not in result:
                        raise SeedError(f"Missing result property: {value['$ref']}")
                    result = result[key]
                return result
            if "$time" in value:
                days, clock = value["$time"]
                return datetime.combine(
                    self.anchor + timedelta(days=days),
                    time.fromisoformat(clock),
                    ZoneInfo(self.spec["timezone"]),
                ).isoformat()
            if "$date" in value:
                return str(self.anchor + timedelta(days=value["$date"]))
            return {key: self.resolve(item) for key, item in value.items()}
        if isinstance(value, list):
            return [self.resolve(item) for item in value]
        return value

    def path(self, template):
        import re

        return re.sub(
            r"\{([a-zA-Z0-9_.-]+)\}",
            lambda m: str(self.resolve({"$ref": m[1]})),
            template,
        )

    def enabled(self, spec):
        return self.profile in spec.get("profiles", ["mock", "backend"])

    def listing(self, path):
        if path not in self.cache:
            rows, cursor, seen = [], None, set()
            while True:
                query = {"limit": 100}
                if cursor:
                    query["cursor"] = cursor
                response = self.request("GET", path + "?" + urlencode(query))
                rows.extend(response["data"])
                cursor = response.get("nextCursor")
                if not cursor:
                    break
                if cursor in seen:
                    raise SeedError(f"Repeated pagination cursor at {path}")
                seen.add(cursor)
            self.cache[path] = rows
        return self.cache[path]

    def ensure(self, spec):
        ref, path = spec["ref"], spec["collection"]
        if not self.enabled(spec):
            self.skipped.append(ref)
            return
        body = self.resolve(spec["body"])
        identity = self.resolve(spec["identity"])
        matches = [
            row
            for row in self.listing(path)
            if all(row.get(key) == value for key, value in identity.items())
        ]
        if len(matches) > 1:
            raise SeedError(
                f"Ambiguous existing record: {ref}; resolve duplicates before retrying."
            )
        if matches:
            row = matches[0]
            self.kept[path] += 1
        else:
            headers = {}
            if path == "/bookings":
                headers["Idempotency-Key"] = str(
                    uuid5(
                        NAMESPACE_URL,
                        f"{self.spec['id']}/{ref}/{self.anchor}/"
                        + json.dumps(body, sort_keys=True),
                    )
                )
            response = self.request("POST", path, body, headers=headers)
            row = (
                response.get("exception", response)
                if isinstance(response, dict)
                else response
            )
            self.cache[path].append(row)
            self.created[path] += 1
            self.state["owned"][ref] = row["id"]
            self.persist()
        self.rows[ref] = row
        for action in spec.get("after", []):
            self.configure({**action, "owner": ref})

    def configure(self, action):
        if not self.enabled(action):
            self.skipped.append(action["name"])
            return
        owner = action["owner"]
        if owner not in self.rows:
            raise SeedError(f"Missing action owner: {owner}")
        row = self.rows[owner]
        # Never change records the dataset did not create; don't reapply edits on reruns.
        if self.state["owned"].get(owner) != row["id"]:
            return
        key = f"{row['id']}/{action['name']}"
        if key in self.state["done"]:
            return
        if source := action.get("readVersion"):
            current = self.request("GET", self.path(source))
            body = {**self.resolve(action["body"]), "baseVersion": current["version"]}
        else:
            body = self.resolve(action.get("body", {}))
        response = self.request(action["method"], self.path(action["path"]), body)
        if action.get("refreshOwner"):
            self.rows[owner] = self.request("GET", self.path(action["refreshOwner"]))
        elif isinstance(response, dict) and response.get("id") == row["id"]:
            self.rows[owner] = response
        self.state["done"].append(key)
        self.persist()

    def verify(self):
        results = []
        for check in self.spec.get("checks", []):
            if not self.enabled(check):
                continue
            try:
                actual = self.request(
                    "POST", "/bookings/preview", self.resolve(check["body"])
                )
            except SeedError as error:
                actual = {"httpStatus": error.status, "code": error.code}
            mismatches = []
            for path, expected in check["expect"].items():
                value = actual
                for key in path.split("."):
                    value = value.get(key) if isinstance(value, dict) else None
                if value != expected:
                    mismatches.append(
                        {"field": path, "expected": expected, "actual": value}
                    )
            results.append(
                {"id": check["id"], "passed": not mismatches, "mismatches": mismatches}
            )
        return results

    def run(self, with_bookings=True):
        for spec in records(self.spec["records"]):
            self.ensure(spec)
        for action in self.spec.get("actions", []):
            self.configure(action)
        if with_bookings:
            for spec in records(self.spec.get("bookings", [])):
                self.ensure(spec)
        return {
            "dataset": self.spec["id"],
            "profile": self.profile,
            "startDate": str(self.anchor),
            "created": dict(self.created),
            "kept": dict(self.kept),
            "skipped": self.skipped,
            "ids": {ref: row["id"] for ref, row in self.rows.items()},
        }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--api-url", default="http://localhost:4000/api/v1")
    parser.add_argument("--profile", choices=["mock", "backend"], default="mock")
    parser.add_argument("--start-date", type=date.fromisoformat)
    parser.add_argument("--state", type=Path)
    parser.add_argument("--report", type=Path)
    parser.add_argument("--no-bookings", action="store_true")
    parser.add_argument(
        "--verify",
        action="store_true",
        help="Run the dataset’s read-only booking preview checks.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Describe the dataset without contacting the API.",
    )
    args = parser.parse_args()
    spec = json.loads(args.source.read_text())
    if args.dry_run:
        enabled = lambda item: args.profile in item.get("profiles", ["mock", "backend"])
        print(
            json.dumps(
                {
                    "dataset": spec["id"],
                    "profile": args.profile,
                    "records": dict(
                        Counter(
                            item["collection"]
                            for item in records(spec["records"])
                            if enabled(item)
                        )
                    ),
                    "bookings": 0
                    if args.no_bookings
                    else sum(enabled(item) for item in spec.get("bookings", [])),
                    "actions": sum(enabled(item) for item in spec.get("actions", [])),
                    "previewChecks": sum(
                        enabled(item) for item in spec.get("checks", [])
                    ),
                },
                indent=2,
            )
        )
        return
    target = args.api_url.rstrip("/") + "|" + os.environ.get("BOOKING_TENANT_ID", "")
    fingerprint = hashlib.sha256(target.encode()).hexdigest()[:16]
    state_path = (
        args.state or ROOT / ".cache" / "seeds" / f"{spec['id']}-{fingerprint}.json"
    )
    state = json.loads(state_path.read_text()) if state_path.exists() else {}
    if state.get("target") not in (None, fingerprint):
        raise SeedError("This state file belongs to another API URL or tenant.")
    state["target"] = fingerprint

    def persist():
        state_path.parent.mkdir(parents=True, exist_ok=True)
        temporary = state_path.with_suffix(".tmp")
        temporary.write_text(json.dumps(state, indent=2) + "\n")
        temporary.replace(state_path)

    seeder = Seeder(
        spec, HttpApi(args.api_url), state, persist, args.profile, args.start_date
    )
    report = seeder.run(not args.no_bookings)
    if args.verify:
        report["checks"] = seeder.verify()
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2) + "\n")
    print(
        json.dumps(
            {key: value for key, value in report.items() if key != "ids"}, indent=2
        )
    )
    print(f"State: {state_path}")
    if any(not check["passed"] for check in report.get("checks", [])):
        raise SeedError(
            "Some scenario checks failed; see the report. No seed data was removed."
        )


if __name__ == "__main__":
    try:
        main()
    except (SeedError, OSError, ValueError) as error:
        raise SystemExit(f"Seeding stopped: {error}") from None
