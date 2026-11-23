"""D-005: an availability exception may target every resource of one type at a site."""

import django.db.models.deletion
from django.db import migrations, models

from kernel.db import same_tenant_fk


class Migration(migrations.Migration):
    dependencies = [
        ("availability", "0003_db_rules"),
        ("resources", "0002_db_rules"),
    ]

    operations = [
        migrations.AddField(
            model_name="availabilityexception",
            name="resource_type",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name="+",
                to="resources.resourcetype",
            ),
        ),
        same_tenant_fk("availability_exceptions", "resource_type_id", "resource_types"),
        migrations.RunSQL(
            """
            ALTER TABLE availability_exceptions ADD CONSTRAINT availability_exceptions_type_needs_site
                CHECK (resource_type_id IS NULL OR location_id IS NOT NULL);
            """,
            "ALTER TABLE availability_exceptions DROP CONSTRAINT availability_exceptions_type_needs_site;",
        ),
    ]
