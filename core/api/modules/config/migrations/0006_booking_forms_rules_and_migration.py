from django.db import migrations
from django.utils import timezone

from kernel.db import enable_rls, same_tenant_fk


def migrate_booking_questions(apps, schema_editor):
    Tenant = apps.get_model("tenancy", "Tenant")
    ResourceType = apps.get_model("resources", "ResourceType")
    Schema = apps.get_model("config", "ObjectSchemaVersion")
    Field = apps.get_model("config", "FieldDefinition")
    Form = apps.get_model("config", "BookingForm")
    Version = apps.get_model("config", "BookingFormVersion")
    Booking = apps.get_model("booking", "Booking")
    with schema_editor.connection.cursor() as cursor:
        cursor.execute("SELECT current_setting('app.tenant_id', true)")
        previous = cursor.fetchone()[0] or ""
        try:
            for tenant in Tenant.objects.all().iterator():
                cursor.execute("SELECT set_config('app.tenant_id', %s, true)", [str(tenant.id)])
                for kind in (
                    ResourceType.objects.filter(booking_form_id__isnull=True)
                    .exclude(status="ARCHIVED")
                    .iterator()
                ):
                    schemas = list(
                        Schema.objects.filter(
                            resource_type_id=kind.id, object_code="booking"
                        ).order_by("version")
                    )
                    if not schemas or not schemas[-1].ui_schema:
                        continue
                    form = Form.objects.create(
                        tenant_id=tenant.id,
                        name=f"{kind.name} booking form",
                        fields=schemas[-1].ui_schema,
                    )
                    latest = None
                    for schema in schemas:
                        latest = Version.objects.create(
                            tenant_id=tenant.id,
                            form_id=form.id,
                            version=schema.version,
                            name=form.name,
                            fields=schema.ui_schema,
                            json_schema=schema.json_schema,
                        )
                        Booking.objects.filter(schema_id=schema.id).update(
                            form_version_id=latest.id
                        )
                    form.published_version_id = latest.id
                    form.save(update_fields=["published_version"])
                    ResourceType.objects.filter(id=kind.id).update(booking_form_id=form.id)
                    Field.objects.filter(resource_type_id=kind.id, object_code="booking").update(
                        status="ARCHIVED", archived_at=timezone.now()
                    )
        finally:
            cursor.execute("SELECT set_config('app.tenant_id', %s, true)", [previous])


class Migration(migrations.Migration):
    dependencies = [
        ("config", "0005_booking_forms"),
        ("resources", "0008_booking_forms"),
        ("booking", "0005_booking_forms"),
    ]
    operations = [
        enable_rls("booking_forms"),
        enable_rls("booking_form_versions"),
        same_tenant_fk("booking_form_versions", "form_id", "booking_forms"),
        same_tenant_fk("booking_forms", "published_version_id", "booking_form_versions"),
        same_tenant_fk("resources", "booking_form_id", "booking_forms"),
        same_tenant_fk("resource_types", "booking_form_id", "booking_forms"),
        same_tenant_fk("bookings", "form_version_id", "booking_form_versions"),
        migrations.RunPython(migrate_booking_questions, migrations.RunPython.noop),
    ]
