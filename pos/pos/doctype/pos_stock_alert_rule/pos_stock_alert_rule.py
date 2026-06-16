# Copyright (c) 2026, Neeraj and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document


class POSStockAlertRule(Document):
	def validate(self):
		if self.threshold_qty and self.threshold_qty < 0:
			frappe.throw("Threshold Qty must be a positive number")
