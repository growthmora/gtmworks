"""The orders, payments and leads of run.sh's Odoo, put in with `odoo shell`. Days are counted back from today, at noon in UTC.
Prints the API key the server signs in with."""
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

E = env  # noqa: F821 - `odoo shell` gives it
egp, usd = E.ref("base.EGP"), E.ref("base.USD")
(egp | usd).active = True
E.company.currency_id = egp
if not E["account.journal"].search([("type", "=", "bank")], limit=1):
    E["account.chart.template"].try_loading("generic_coa", E.company, install_demo=False)
bank = E["account.journal"].search([("type", "=", "bank")], limit=1)
buyer = E["res.partner"].create({"name": "Buyer"})
course = E["product.product"].create({"name": "Course", "type": "service", "invoice_policy": "order", "taxes_id": False})
E["product.pricelist"].search([]).write({"currency_id": egp.id})
dollars = E["product.pricelist"].create({"name": "USD", "currency_id": usd.id})


def ago(days):
    return (datetime.utcnow() - timedelta(days=days)).replace(hour=12, minute=0, second=0, microsecond=0)


def orders(many, days, price, confirm=True, **more):
    line = {"product_id": course.id, "product_uom_qty": 1, "price_unit": price, "tax_ids": False}
    made = E["sale.order"].create([{"partner_id": buyer.id, "order_line": [(0, 0, dict(line))], **more} for _ in range(many)])
    if confirm:
        made.action_confirm()
    made.write({"date_order": ago(days)})
    return made


def paid(price, *parts):
    """An order of 100 days ago whose invoice was paid in these parts: (days ago, amount)."""
    invoice = orders(1, 100, price)._create_invoices()
    invoice.invoice_date = ago(100).date()
    invoice.action_post()
    for days, amount in parts:
        E["account.payment.register"].with_context(active_model="account.move", active_ids=invoice.ids).create(
            {"payment_date": ago(days).date(), "amount": amount, "journal_id": bank.id})._create_payments()


# Two campaigns Odoo shows by one name (it tells them apart by a second name of its own), one that brought nothing, and one
# archived since (#4200).
winter, summer, copy, _quiet, gone = [E["utm.campaign"].create({"title": title}) for title in ("Winter campaign – 20% off", "Summer", "Summer", "Quiet", "Gone")]
week = orders(250, 3, 10.1, source_id=E["utm.source"].create({"name": "Spring page"}).id)
for campaign, own in ((winter, week[:20]), (summer, week[20:30]), (copy, week[30:35])):
    own.campaign_id = campaign
# The last second of a day in Cairo, and the first of the next (#4201).
midnight = datetime.combine(ago(3).date(), time(), ZoneInfo("Africa/Cairo")).astimezone(timezone.utc).replace(tzinfo=None)
week[0].date_order, week[1].date_order = midnight - timedelta(seconds=1), midnight
orders(3, 3, 7.5, pricelist_id=dollars.id).campaign_id = winter
orders(9, 3, 99, confirm=False)
orders(40, 10, 5)
paid(1000, (4, 1000))
paid(500, (10, 200), (4, 300))
paid(70, (99, 70))
paid(8, (4, 3))
# Half paid ahead and the rest neither invoiced nor paid; then the same with the rest invoiced and unpaid.
for finish in (False, True):
    order = orders(1, 100, 600)
    E["sale.advance.payment.inv"].create({"sale_order_ids": [(6, 0, order.ids)], "advance_payment_method": "percentage", "amount": 50}).create_invoices()
    half = order.invoice_ids
    half.action_post()
    E["account.payment.register"].with_context(active_model="account.move", active_ids=half.ids).create({"payment_date": ago(4).date(), "journal_id": bank.id})._create_payments()
    if finish:
        order._create_invoices(final=True).action_post()
leads = E["crm.lead"].create([{"name": f"Lead {n}", "type": "opportunity" if n % 2 else "lead", "source_id": week[0].source_id.id if n < 50 else False} for n in range(130)])
E.flush_all()
E.cr.execute("UPDATE crm_lead SET create_date = %s WHERE id IN %s", (ago(3), tuple(leads.ids)))
E.invalidate_all()
leads[:30].campaign_id = winter
leads[30:35].campaign_id = gone
gone.active = False
leads[:20].action_archive()
key = E["res.users.apikeys"].with_user(E.ref("base.user_admin"))._generate("rpc", "probe", datetime.utcnow() + timedelta(days=1))
E.cr.commit()
print("KEY", key)
