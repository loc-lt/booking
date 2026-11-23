"""Sends the notifications a tenant switched on, from the worker.

Subscribes to the events in catalogue.EVENTS; the booking module knows nothing about it
(docs/domain/events.md, rule 4).
"""

from typing import Any

from modules.events.service import subscribe
from modules.notifications import service
from modules.notifications.catalogue import EVENTS


@subscribe("notifications", list(EVENTS))
def send_notifications(event: dict[str, Any]) -> None:
    service.deliver_event(event)
