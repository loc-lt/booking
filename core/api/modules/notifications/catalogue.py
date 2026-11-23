"""What can be sent, on which channel, with which placeholders (docs/domain/events.md).

Pure functions: no database, no clock, no network. Channels stay generic (docs/core-boundaries.md):
nothing here knows a country, a provider or a customer.
"""

import re

EMAIL = "email"
SMS = "sms"
ZALO_ZNS = "zalo_zns"
CHANNELS = (EMAIL, SMS, ZALO_ZNS)

# Events a tenant may notify about, with when each fires (docs/domain/events.md).
EVENTS: dict[str, str] = {
    "booking.confirmed": "The booking is confirmed",
    "booking.rejected": "An approver rejected the booking",
    "booking.expired": "The payment failed or timed out",
    "booking.cancelled": "The member or an admin cancelled the booking",
    "booking.no_show": "The check-in window passed",
    "credits.purchased": "A member bought credits",
    "credits.refunded": "A cancelled or rejected booking gave credits back",
}

PLACEHOLDERS = (
    "memberName",
    "bookingCode",
    "resourceName",
    "siteName",
    "start",
    "end",
    "credits",
    "balance",
)

# SMS and ZNS carry a short text; e-mail is long.
MAX_BODY = {EMAIL: 5000, SMS: 480, ZALO_ZNS: 480}

_PLACEHOLDER = re.compile(r"\{\{\s*([A-Za-z]+)\s*\}\}")


def placeholders_in(text: str) -> set[str]:
    return set(_PLACEHOLDER.findall(text))


def render(text: str, values: dict[str, str]) -> str:
    """Fill {{name}} placeholders; a value the event does not have becomes empty."""
    return _PLACEHOLDER.sub(lambda m: str(values.get(m.group(1), "")), text)
