"""Sending one message on one channel.

E-mail goes through Django's mail backend (console locally, SMTP on servers). SMS and Zalo ZNS
need an account with a provider, so each is a plain function named in settings
(`NOTIFICATIONS["SMS_SENDER"]`, `NOTIFICATIONS["ZALO_SENDER"]`, a dotted path) with the shape of
`console_sender`. The default writes the message to the log and sends nothing; a server points
the setting at the provider's adapter. Raise `DeliveryError` when the provider refuses.
"""

import logging

from django.conf import settings
from django.core.mail import send_mail
from django.utils.module_loading import import_string

from modules.notifications.catalogue import EMAIL, SMS, ZALO_ZNS

logger = logging.getLogger("notifications")


class DeliveryError(Exception):
    """The provider refused or could not be reached; the worker will try again."""


def console_sender(*, recipient: str, body: str, template_id: str | None) -> None:
    """The default SMS and Zalo sender: log the message, send nothing."""
    logger.info("notification to %s (template %s): %s", recipient, template_id or "-", body)


def send(
    *, channel: str, recipient: str, subject: str | None, body: str, template_id: str | None
) -> None:
    if channel == EMAIL:
        try:
            send_mail(subject or "", body, None, [recipient], fail_silently=False)
        except Exception as exc:
            raise DeliveryError(str(exc)) from exc
        return
    key = {SMS: "SMS_SENDER", ZALO_ZNS: "ZALO_SENDER"}[channel]
    sender = import_string(settings.NOTIFICATIONS[key])
    try:
        sender(recipient=recipient, body=body, template_id=template_id)
    except DeliveryError:
        raise
    except Exception as exc:
        raise DeliveryError(str(exc)) from exc
