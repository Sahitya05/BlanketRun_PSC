"""Plain dataclasses describing stored records. Enum-valued fields hold their string values."""
from dataclasses import asdict, dataclass, field, fields
from typing import Optional


@dataclass(kw_only=True)
class Entity:
    id: str

    def to_item(self) -> dict:
        return {k: v for k, v in asdict(self).items() if v is not None}

    @classmethod
    def from_item(cls, item: dict):
        names = {f.name for f in fields(cls)}
        return cls(**{k: v for k, v in item.items() if k in names})


@dataclass(kw_only=True)
class User(Entity):
    name: str
    email: str
    role: str
    centre_id: Optional[str] = None
    shelter_id: Optional[str] = None
    phone: Optional[str] = None
    notification_preferences: Optional[dict] = None
    active: bool = True
    created_at: str
    is_seed: bool = False


@dataclass(kw_only=True)
class Place(Entity):  # shared by centres and shelters
    name: str
    address: str
    city: str
    lat: float
    lng: float
    contact_name: str
    contact_phone: str
    capacity: Optional[int] = None
    created_at: str
    is_seed: bool = False


@dataclass(kw_only=True)
class Donation(Entity):
    centre_id: str
    category: str
    description: Optional[str] = None
    size: Optional[str] = None
    condition: str
    distributable: bool
    qty_total: int
    qty_available: int
    qty_reserved: int = 0
    qty_delivered: int = 0
    qty_discarded: int = 0
    image_keys: list = field(default_factory=list)
    created_by: str
    created_at: str
    updated_at: str
    is_seed: bool = False


@dataclass(kw_only=True)
class ShelterRequest(Entity):
    shelter_id: str
    category: str
    size: Optional[str] = None
    urgency: str
    qty_needed: int
    qty_open: int          # still unreserved; maintained atomically (DynamoDB has no arithmetic in conditions)
    qty_reserved: int = 0
    qty_delivered: int = 0
    status: str
    notes: Optional[str] = None
    created_by: str
    created_at: str
    updated_at: str
    is_seed: bool = False


@dataclass(kw_only=True)
class Reservation(Entity):
    donation_id: str
    request_id: str
    delivery_id: str
    centre_id: str
    shelter_id: str
    volunteer_id: str
    qty: int
    status: str
    idempotency_key: str
    expires_at: str
    cancel_reason: Optional[str] = None
    created_at: str
    updated_at: str
    is_seed: bool = False


@dataclass(kw_only=True)
class Delivery(Entity):
    reservation_id: str
    donation_id: str
    request_id: str
    centre_id: str
    shelter_id: str
    volunteer_id: str
    category: str
    qty: int
    status: str
    distance_km: float
    receipt_status: str = "pending"
    received_qty: Optional[int] = None
    receipt_note: Optional[str] = None
    pickup_confirmed_at: Optional[str] = None
    in_transit_at: Optional[str] = None
    delivered_at: Optional[str] = None
    receipt_at: Optional[str] = None
    created_at: str
    updated_at: str
    is_seed: bool = False


@dataclass(kw_only=True)
class AuditLog(Entity):
    entity_key: str
    entity_type: str
    entity_id: str
    action: str
    actor_id: str
    details: dict = field(default_factory=dict)
    created_at: str


@dataclass(kw_only=True)
class Notification(Entity):
    user_id: str
    event_type: str
    title: str
    message: str
    entity_type: str
    entity_id: str
    read: bool = False
    read_at: Optional[str] = None
    delivery_status: str = "sent"
    channels: dict = field(default_factory=dict)
    metadata: dict = field(default_factory=dict)
    created_at: str
    is_seed: bool = False


@dataclass(kw_only=True)
class ImageMetadata(Entity):
    key: str
    centre_id: str
    donation_id: Optional[str] = None
    uploaded_by: str
    filename: str
    content_type: str
    size_bytes: int
    verified_size_bytes: Optional[int] = None
    width: Optional[int] = None
    height: Optional[int] = None
    sha256: Optional[str] = None
    status: str = "pending"
    created_at: str
    updated_at: str
    is_seed: bool = False
