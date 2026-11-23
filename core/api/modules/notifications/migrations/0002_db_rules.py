from django.db import migrations

from kernel.db import enable_rls


class Migration(migrations.Migration):
    dependencies = [
        ("notifications", "0001_initial"),
    ]

    operations = [
        enable_rls("notification_templates"),
        enable_rls("notification_deliveries"),
    ]
