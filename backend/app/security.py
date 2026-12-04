"""Password hashing, JWT tokens and role-based access control (RBAC).

Roles
-----
- admin       : full system authority. One admin is flagged ``is_super`` (the primary Super Admin)
                and can never be deleted, deactivated or demoted by anyone.
- dispatcher  : operational access only, controlled by a list of permission strings that an
                admin can adjust per user (see ``GRANTABLE_PERMISSIONS``).

Every protected endpoint declares what it needs via ``require_permission`` / ``require_admin``,
so access rules are enforced on the server, not just hidden in the UI.
"""
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from bson import ObjectId
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

from .config import settings
from . import db

ROLE_ADMIN = "admin"
ROLE_DISPATCHER = "dispatcher"
ROLES = (ROLE_ADMIN, ROLE_DISPATCHER)

# Permissions an admin may grant to / revoke from a dispatcher.
GRANTABLE_PERMISSIONS: dict[str, str] = {
    "trucks.view": "View trucks",
    "trucks.manage": "Add / edit / delete trucks",
    "drivers.view": "View drivers",
    "drivers.manage": "Add / edit / delete drivers",
    "loads.view": "View loads",
    "loads.manage": "Create / update loads",
    "dispatch.view": "View dispatches",
    "dispatch.manage": "Assign trucks & drivers, update dispatch status",
    "tracking.view": "Live tracking map",
    "routes.view": "View routes",
    "routes.manage": "Plan & save routes",
    "customers.view": "View customers",
    "customers.manage": "Add / edit / delete customers",
    "payments.view": "View payments & revenue",
    "payments.manage": "Record payments & generate invoices",
    "reports.view": "View history & reports",
    "reports.export": "Export reports (PDF / CSV)",
}

DEFAULT_DISPATCHER_PERMISSIONS = [
    "trucks.view", "drivers.view", "loads.view", "loads.manage", "dispatch.view",
    "dispatch.manage", "tracking.view", "routes.view", "routes.manage", "customers.view",
    "reports.view", "reports.export",
]

# Things that are ALWAYS admin-only regardless of granted permissions:
# user management, admin/role management, activity logs, system settings,
# deleting history records, deleting users.

bearer = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), hashed.encode("utf-8"))
    except ValueError:
        return False


def create_token(user: dict, remember: bool = False) -> str:
    exp = datetime.now(timezone.utc) + (
        timedelta(days=settings.REMEMBER_ME_DAYS) if remember else timedelta(hours=settings.TOKEN_HOURS))
    payload = {"sub": str(user["_id"]), "role": user["role"], "tv": user.get("token_version", 0), "exp": exp}
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def effective_permissions(user: dict) -> list[str]:
    if user.get("role") == ROLE_ADMIN:
        return list(GRANTABLE_PERMISSIONS.keys())
    return [p for p in user.get("permissions", []) if p in GRANTABLE_PERMISSIONS]


def get_current_user(creds: HTTPAuthorizationCredentials | None = Depends(bearer)) -> dict:
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    try:
        payload = jwt.decode(creds.credentials, settings.JWT_SECRET, algorithms=[settings.JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired, please log in again")
    except jwt.PyJWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token")
    try:
        user = db.users.find_one({"_id": ObjectId(payload["sub"])})
    except Exception:
        user = None
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User no longer exists")
    if not user.get("is_active", True):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your account has been deactivated")
    # Token invalidation after password change / role change
    if payload.get("tv", 0) != user.get("token_version", 0):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired, please log in again")
    return user


def is_admin(user: dict) -> bool:
    return user.get("role") == ROLE_ADMIN


def require_admin(user: dict = Depends(get_current_user)) -> dict:
    if not is_admin(user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Admin access required")
    return user


def require_permission(*perms: str):
    """Dependency: user must hold ALL listed permissions (admins hold everything)."""
    def checker(user: dict = Depends(get_current_user)) -> dict:
        if is_admin(user):
            return user
        have = set(effective_permissions(user))
        missing = [p for p in perms if p not in have]
        if missing:
            raise HTTPException(status.HTTP_403_FORBIDDEN,
                                f"You do not have permission for this action ({', '.join(missing)})")
        return user
    return checker


def has_permission(user: dict, perm: str) -> bool:
    return is_admin(user) or perm in effective_permissions(user)
