# Copyright (c) 2026, Neeraj and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document
from frappe.utils import flt, nowtime, today


class POSQuickSale(Document):
	def validate(self):
		self.calculate_totals()
		self.set_posting_time()

	def set_posting_time(self):
		if not self.posting_date:
			self.posting_date = today()
		if not self.posting_time:
			self.posting_time = nowtime()

	def calculate_totals(self):
		self.total_qty = 0
		self.grand_total = 0
		for item in self.items:
			item.amount = flt(item.qty) * flt(item.rate)
			self.total_qty += flt(item.qty)
			self.grand_total += flt(item.amount)

	def on_submit(self):
		self.create_stock_entry()
		self.check_stock_alerts()

	def on_cancel(self):
		self.cancel_stock_entry()

	def create_stock_entry(self):
		"""Create a Material Issue Stock Entry to deduct stock."""
		se = frappe.new_doc("Stock Entry")
		se.stock_entry_type = "Material Issue"
		se.company = self.company
		se.posting_date = self.posting_date
		se.posting_time = self.posting_time
		se.set_posting_time = 1

		for item in self.items:
			se.append(
				"items",
				{
					"item_code": item.item_code,
					"qty": item.qty,
					"s_warehouse": self.warehouse,
					"uom": item.uom,
				},
			)

		se.flags.ignore_permissions = True
		se.insert()
		se.submit()

		self.db_set("stock_entry", se.name)
		frappe.msgprint(f"Stock Entry {se.name} created", indicator="green", alert=True)

	def cancel_stock_entry(self):
		"""Cancel the linked Stock Entry when sale is cancelled."""
		if self.stock_entry:
			se = frappe.get_doc("Stock Entry", self.stock_entry)
			se.flags.ignore_permissions = True
			se.cancel()
			frappe.msgprint(
				f"Stock Entry {se.name} cancelled", indicator="orange", alert=True
			)

	def check_stock_alerts(self):
		"""Check if stock has fallen below threshold after this sale."""
		for item in self.items:
			alerts = frappe.get_all(
				"POS Stock Alert Rule",
				filters={
					"item_code": item.item_code,
					"warehouse": self.warehouse,
					"enabled": 1,
				},
				fields=["name", "threshold_qty", "alert_to"],
			)
			if not alerts:
				continue

			current_qty = get_stock_balance(item.item_code, self.warehouse)
			for alert in alerts:
				if flt(current_qty) <= flt(alert.threshold_qty):
					send_stock_alert(
						item.item_code, self.warehouse, current_qty, alert
					)


def get_stock_balance(item_code, warehouse):
	"""Get current stock balance from ERPNext."""
	from erpnext.stock.utils import get_stock_balance as _get_stock_balance

	return _get_stock_balance(item_code, warehouse)


def send_stock_alert(item_code, warehouse, current_qty, alert):
	"""Send notification for low stock."""
	item_name = frappe.db.get_value("Item", item_code, "item_name")
	subject = f"Low Stock Alert: {item_name} at {warehouse}"
	message = (
		f"<b>{item_name}</b> ({item_code}) at <b>{warehouse}</b> "
		f"has fallen to <b>{current_qty}</b> units. "
		f"Threshold is {alert.threshold_qty} units."
	)

	frappe.sendmail(
		recipients=[alert.alert_to],
		subject=subject,
		message=message,
		now=True,
	)

	# Also create a Frappe notification
	notification = frappe.new_doc("Notification Log")
	notification.subject = subject
	notification.for_user = alert.alert_to
	notification.type = "Alert"
	notification.email_content = message
	notification.flags.ignore_permissions = True
	notification.insert()
