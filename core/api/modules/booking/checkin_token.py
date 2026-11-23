"""Check-in tokens (D-011): a signed, short-lived proof that one booking may be checked in.

A kiosk, a scanner or a door system has no user and no JWT. The member (or staff) asks for a
token for a confirmed booking, shows it as a QR code or hands it to the device, and the device
presents it to `POST /check-in`. The token names the tenant and the booking and nothing else;
the audience differs from the access tokens', so neither can stand in for the other.
Pure functions: the secret and the clock come from the caller.
"""

from datetime import datetime
from uuid import UUID

import jwt

from kernel.errors import Unauthenticated

AUDIENCE = "booking-core:check-in"
KIND = "check_in"


def issue(
    *, secret: str, tenant_id: UUID, booking_id: UUID, now: datetime, expires: datetime
) -> str:
    if not secret:
        raise RuntimeError("Check-in tokens need JWT_SECRET.")
    claims = {
        "aud": AUDIENCE,
        "typ": KIND,
        "tid": str(tenant_id),
        "bid": str(booking_id),
        "iat": int(now.timestamp()),
        "exp": int(expires.timestamp()),
    }
    return jwt.encode(claims, secret, algorithm="HS256")


def verify(*, secret: str, token: str) -> tuple[UUID, UUID]:
    """(tenant id, booking id) of a valid token; anything else is UNAUTHENTICATED."""
    try:
        claims = jwt.decode(
            token,
            secret,
            algorithms=["HS256"],
            audience=AUDIENCE,
            options={"require": ["exp", "aud", "tid", "bid"]},
        )
        if claims.get("typ") != KIND:
            raise ValueError("wrong token type")
        return UUID(claims["tid"]), UUID(claims["bid"])
    except (jwt.InvalidTokenError, ValueError, KeyError):
        raise Unauthenticated("This check-in code is invalid or has expired.") from None
