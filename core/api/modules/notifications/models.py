from django.db import models

from kernel.models import TenantModel


class NotificationTemplate(TenantModel):
    """What a tenant sends, for one event, on one channel (D-012). A channel is on for an
    event when its template exists and is enabled; there is no other switch."""

    event_name = models.TextField()
    channel = models.TextField()
    enabled = models.BooleanField(default=True)
    subject = models.TextField(null=True, blank=True)  # email only
    body = models.TextField()
    # Zalo ZNS sends a template the provider approved in advance; this is its id.
    provider_template_id = models.TextField(null=True, blank=True)

    class Meta:
        db_table = "notification_templates"
        constraints = [
            models.UniqueConstraint(
                fields=["tenant", "event_name", "channel"], name="notification_templates_key"
            ),
        ]


class DeliveryStatus(models.TextChoices):
    SENT = "SENT"
    FAILED = "FAILED"  # tried and the provider refused; the worker tries again
    SKIPPED = "SKIPPED"  # nobody to send to (no e-mail address, no phone number)


class NotificationDelivery(TenantModel):
    """One message for one event on one channel, with the text that was sent. The unique key
    makes a replayed event send nothing twice."""

    event_id = models.UUIDField()
    event_name = models.TextField()
    channel = models.TextField()
    membership_id = models.UUIDField(null=True, blank=True)
    booking_id = models.UUIDField(null=True, blank=True)
    recipient = models.TextField(null=True, blank=True)
    status = models.TextField(choices=DeliveryStatus.choices)
    detail = models.TextField(null=True, blank=True)
    subject = models.TextField(null=True, blank=True)
    body = models.TextField()

    class Meta:
        db_table = "notification_deliveries"
        constraints = [
            models.UniqueConstraint(
                fields=["tenant", "event_id", "channel"], name="notification_deliveries_once"
            ),
        ]
        indexes = [
            models.Index(fields=["tenant", "booking_id"], name="notif_deliveries_booking"),
        ]
