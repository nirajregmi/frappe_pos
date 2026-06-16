# Copyright (c) 2026, Neeraj and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document


class POSLocationAssignment(Document):
	def validate(self):
		self.validate_duplicate_assignment()

	def validate_duplicate_assignment(self):
		"""Prevent duplicate assignment of same user to same warehouse with same role."""
		existing = frappe.db.exists(
			"POS Location Assignment",
			{
				"user": self.user,
				"warehouse": self.warehouse,
				"pos_role": self.pos_role,
				"enabled": 1,
				"name": ("!=", self.name),
			},
		)
		if existing:
			frappe.throw(
				f"User {self.user} is already assigned to {self.warehouse} as {self.pos_role}"
			)
