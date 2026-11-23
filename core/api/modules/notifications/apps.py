from django.apps import AppConfig


class NotificationsConfig(AppConfig):
    name = "modules.notifications"
    label = "notifications"

    def ready(self) -> None:
        from modules.notifications import consumers  # noqa: F401  (registers the sender)
