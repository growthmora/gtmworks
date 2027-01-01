"""Seven leads made three days ago, put in run.sh's Odoo with `odoo shell`, and the key the App signs in
with, which it prints."""
from datetime import datetime, timedelta

E = env  # noqa: F821 - `odoo shell` gives it
leads = E["crm.lead"].create([{"name": f"Lead {n}", "type": "opportunity"} for n in range(7)])
E.flush_all()
E.cr.execute("UPDATE crm_lead SET create_date = %s WHERE id IN %s", ((datetime.utcnow() - timedelta(days=3)).replace(hour=12), tuple(leads.ids)))
keys = E["res.users.apikeys"].with_user(E.ref("base.user_admin"))
print("KEY", keys._generate("rpc", "the App", datetime.utcnow() + timedelta(days=1)))
E.cr.commit()
