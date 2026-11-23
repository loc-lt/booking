from django.db import migrations

from kernel.db import enable_rls, same_tenant_fk


class Migration(migrations.Migration):
    dependencies = [
        ("credits", "0001_initial"),
        ("users", "0002_db_rules"),
    ]

    operations = [
        enable_rls("credit_balances"),
        enable_rls("credit_entries"),
        same_tenant_fk("credit_balances", "membership_id", "memberships"),
        same_tenant_fk("credit_entries", "membership_id", "memberships"),
    ]
