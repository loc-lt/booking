from django.db import migrations

from kernel.db import enable_rls, same_tenant_fk


class Migration(migrations.Migration):
    dependencies = [("resources", "0006_resource_excluded_extra_ids_resourcetypeservices")]
    operations = [
        enable_rls("resource_type_services"),
        same_tenant_fk("resource_type_services", "location_id", "locations"),
        same_tenant_fk("resource_type_services", "resource_type_id", "resource_types"),
    ]
