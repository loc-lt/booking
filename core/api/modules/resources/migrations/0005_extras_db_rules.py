from django.db import migrations

from kernel.db import enable_rls, same_tenant_fk


class Migration(migrations.Migration):
    dependencies = [("resources", "0004_resource_extra_ids_extra")]
    operations = [
        enable_rls("extras"),
        same_tenant_fk("extras", "location_id", "locations"),
        same_tenant_fk("extras", "resource_id", "resources"),
    ]
