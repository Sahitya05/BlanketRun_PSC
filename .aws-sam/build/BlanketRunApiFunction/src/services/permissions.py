from ..models.enums import Role
from ..utils.errors import Forbidden
from .context import Actor


def require_role(actor: Actor, *roles: Role) -> None:
    if actor.role not in {r.value for r in roles}:
        raise Forbidden("You do not have permission to perform this action")


def require_centre_access(actor: Actor, centre_id: str) -> None:
    if actor.role == Role.ADMIN.value:
        return
    if actor.role != Role.CENTRE_MANAGER.value or actor.centre_id != centre_id:
        raise Forbidden("You can only manage your own collection centre")


def require_shelter_access(actor: Actor, shelter_id: str) -> None:
    if actor.role == Role.ADMIN.value:
        return
    if actor.role != Role.SHELTER_MANAGER.value or actor.shelter_id != shelter_id:
        raise Forbidden("You can only manage your own shelter")
