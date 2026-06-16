# Copyright (c) 2026, Neeraj and contributors
# For license information, please see license.txt

"""
Scheduled tasks for POS app.
"""

import frappe
from frappe.utils import flt


def check_stock_alerts():
	"""Daily task: Check all enabled stock alert rules and send notifications."""
	settings = frappe.get_single("POS Settings")
	if not settings.enable_stock_alerts:
		return

	from erpnext.stock.utils import get_stock_balance

	alerts = frappe.get_all(
		"POS Stock Alert Rule",
		filters={"enabled": 1},
		fields=["name", "item_code", "warehouse", "threshold_qty", "alert_to"],
	)

	for alert in alerts:
		current_qty = get_stock_balance(alert.item_code, alert.warehouse)
		if flt(current_qty) <= flt(alert.threshold_qty):
			# Check if we already sent an alert today
			already_sent = frappe.db.exists(
				"Notification Log",
				{
					"for_user": alert.alert_to,
					"subject": ["like", f"%{alert.item_code}%{alert.warehouse}%"],
					"creation": [">=", frappe.utils.today()],
				},
			)
			if already_sent:
				continue

			item_name = frappe.db.get_value("Item", alert.item_code, "item_name")
			subject = f"Low Stock Alert: {item_name} at {alert.warehouse}"
			message = (
				f"<b>{item_name}</b> ({alert.item_code}) at <b>{alert.warehouse}</b> "
				f"has <b>{current_qty}</b> units remaining. "
				f"Threshold is {alert.threshold_qty} units."
			)

			# Create notification
			notification = frappe.new_doc("Notification Log")
			notification.subject = subject
			notification.for_user = alert.alert_to
			notification.type = "Alert"
			notification.email_content = message
			notification.flags.ignore_permissions = True
			notification.insert()

	frappe.db.commit()
