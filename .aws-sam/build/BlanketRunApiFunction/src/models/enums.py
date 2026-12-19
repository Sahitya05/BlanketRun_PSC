from enum import Enum


class Role(str, Enum):
    ADMIN = "admin"
    CENTRE_MANAGER = "centre_manager"
    SHELTER_MANAGER = "shelter_manager"
    VOLUNTEER = "volunteer"


class Category(str, Enum):
    BLANKETS = "blankets"
    JACKETS = "winter_jackets"
    SWEATERS = "sweaters"
    SOCKS = "socks"
    ACCESSORIES = "winter_accessories"
    OTHER = "other_winter_essentials"


class Condition(str, Enum):
    NEW = "new"
    GOOD = "good"
    NEEDS_INSPECTION = "needs_inspection"


class Urgency(str, Enum):
    CRITICAL = "critical"
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"


class RequestStatus(str, Enum):
    PENDING_APPROVAL = "pending_approval"
    OPEN = "open"
    FULFILLED = "fulfilled"
    CANCELLED = "cancelled"
    REJECTED = "rejected"


class ReservationStatus(str, Enum):
    ACTIVE = "active"          # stock held, not yet collected; can expire / be cancelled
    COLLECTED = "collected"    # picked up; no longer expirable
    FULFILLED = "fulfilled"    # delivered
    CANCELLED = "cancelled"
    EXPIRED = "expired"


class DeliveryStatus(str, Enum):
    AVAILABLE = "available"    # virtual: an opportunity, not persisted
    RESERVED = "reserved"
    PICKUP_CONFIRMED = "pickup_confirmed"
    IN_TRANSIT = "in_transit"
    DELIVERED = "delivered"
    CANCELLED = "cancelled"
    EXPIRED = "expired"


class ReceiptStatus(str, Enum):
    PENDING = "pending"
    CONFIRMED = "confirmed"
    DISCREPANCY = "discrepancy"


class NotificationChannel(str, Enum):
    IN_APP = "in_app"
    EMAIL = "email"
    SMS = "sms"


class NotificationDeliveryStatus(str, Enum):
    PENDING = "pending"
    SENT = "sent"
    SKIPPED = "skipped"
    FAILED = "failed"


class NotificationEvent(str, Enum):
    NEW_SHELTER_REQUEST = "new_shelter_request"
    NEW_DONATION = "new_donation"
    MATCHING_DONATION_FOUND = "matching_donation_found"
    RESERVATION_CLAIMED = "reservation_claimed"
    RESERVATION_CANCELLED = "reservation_cancelled"
    RESERVATION_EXPIRED = "reservation_expired"
    PICKUP_CONFIRMED = "pickup_confirmed"
    DELIVERY_IN_TRANSIT = "delivery_in_transit"
    DELIVERY_COMPLETED = "delivery_completed"
    RECEIPT_CONFIRMED = "receipt_confirmed"
    DELIVERY_DISCREPANCY = "delivery_discrepancy"
    ACCOUNT_CONFIRMED = "account_confirmed"


class ImageStatus(str, Enum):
    PENDING = "pending"
    VERIFIED = "verified"
    REJECTED = "rejected"
