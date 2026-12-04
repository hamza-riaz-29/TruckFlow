"""Admin-only: user management, admin/role management, permissions, password resets."""
import secrets
import string
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field

from .. import db
from ..security import (require_admin, hash_password, GRANTABLE_PERMISSIONS, DEFAULT_DISPATCHER_PERMISSIONS,
                        effective_permissions, ROLE_ADMIN, ROLE_DISPATCHER)
from ..utils import serialize, now, log_activity, oid, get_or_404, regex
from .auth import validate_password, PHONE_RE

router = APIRouter(prefix="/api/admin/users", tags=["admin-users"])


def out(u: dict) -> dict:
    d = serialize(u)
    d["permissions"] = effective_permissions(u)
    d.pop("token_version", None)
    return d


def guard_super(target: dict, actor: dict, action: str) -> None:
    """The primary Super Admin cannot be removed/modified by ordinary admins."""
    if target.get("is_super") and not actor.get("is_super"):
        raise HTTPException(403, f"Only the Super Admin can {action} the Super Admin account")


@router.get("/permissions")
def permission_catalog(_: dict = Depends(require_admin)):
    return {"permissions": [{"key": k, "label": v} for k, v in GRANTABLE_PERMISSIONS.items()],
            "dispatcher_defaults": DEFAULT_DISPATCHER_PERMISSIONS}


@router.get("")
def list_users(q: str = "", role: str = "", status: str = "", _: dict = Depends(require_admin)):
    flt: dict = {}
    if q:
        flt["$or"] = [{"full_name": regex(q)}, {"email": regex(q)}]
    if role in (ROLE_ADMIN, ROLE_DISPATCHER):
        flt["role"] = role
    if status == "active":
        flt["is_active"] = True
    elif status == "inactive":
        flt["is_active"] = False
    return [out(u) for u in db.users.find(flt).sort("created_at", -1)]


class UserCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=80)
    email: EmailStr
    phone: str
    password: str
    role: Literal["admin", "dispatcher"] = "dispatcher"
    permissions: list[str] | None = None
    is_active: bool = True


@router.post("", status_code=201)
def create_user(body: UserCreate, admin: dict = Depends(require_admin)):
    if not PHONE_RE.match(body.phone.strip()):
        raise HTTPException(400, "Enter a valid phone number")
    validate_password(body.password)
    email = body.email.lower()
    if db.users.find_one({"email": email}):
        raise HTTPException(409, "An account with this email already exists")
    perms = [p for p in (body.permissions if body.permissions is not None else DEFAULT_DISPATCHER_PERMISSIONS)
             if p in GRANTABLE_PERMISSIONS]
    doc = {"full_name": body.full_name.strip(), "email": email, "phone": body.phone.strip(),
           "password_hash": hash_password(body.password), "role": body.role, "is_super": False,
           "permissions": perms, "is_active": body.is_active, "token_version": 0, "notification_prefs": {},
           "created_at": now(), "created_by": admin["_id"], "last_login": None}
    doc["_id"] = db.users.insert_one(doc).inserted_id
    log_activity(admin, f"Created {body.role} account {email}", "account")
    return out(doc)


class UserUpdate(BaseModel):
    full_name: str = Field(min_length=2, max_length=80)
    email: EmailStr
    phone: str


@router.put("/{user_id}")
def update_user(user_id: str, body: UserUpdate, admin: dict = Depends(require_admin)):
    target = get_or_404(db.users, user_id, "User")
    guard_super(target, admin, "edit")
    if not PHONE_RE.match(body.phone.strip()):
        raise HTTPException(400, "Enter a valid phone number")
    email = body.email.lower()
    if email != target["email"] and db.users.find_one({"email": email}):
        raise HTTPException(409, "Email already in use")
    db.users.update_one({"_id": target["_id"]}, {"$set": {
        "full_name": body.full_name.strip(), "email": email, "phone": body.phone.strip()}})
    log_activity(admin, f"Edited account {email}", "account")
    return out(db.users.find_one({"_id": target["_id"]}))


class StatusIn(BaseModel):
    is_active: bool


@router.patch("/{user_id}/status")
def set_status(user_id: str, body: StatusIn, admin: dict = Depends(require_admin)):
    target = get_or_404(db.users, user_id, "User")
    if target.get("is_super"):
        raise HTTPException(403, "The Super Admin account cannot be deactivated")
    if target["_id"] == admin["_id"]:
        raise HTTPException(400, "You cannot deactivate your own account")
    db.users.update_one({"_id": target["_id"]}, {"$set": {"is_active": body.is_active},
                                                 "$inc": {"token_version": 0 if body.is_active else 1}})
    log_activity(admin, f"{'Activated' if body.is_active else 'Deactivated'} account {target['email']}", "account")
    return out(db.users.find_one({"_id": target["_id"]}))


class RoleIn(BaseModel):
    role: Literal["admin", "dispatcher"]


@router.patch("/{user_id}/role")
def set_role(user_id: str, body: RoleIn, admin: dict = Depends(require_admin)):
    target = get_or_404(db.users, user_id, "User")
    if target.get("is_super"):
        raise HTTPException(403, "The Super Admin's role cannot be changed")
    if target["_id"] == admin["_id"]:
        raise HTTPException(400, "You cannot change your own role")
    upd = {"role": body.role}
    if body.role == ROLE_DISPATCHER and not target.get("permissions"):
        upd["permissions"] = list(DEFAULT_DISPATCHER_PERMISSIONS)
    db.users.update_one({"_id": target["_id"]}, {"$set": upd, "$inc": {"token_version": 1}})
    action = "Granted Admin privileges to" if body.role == ROLE_ADMIN else "Removed Admin privileges from"
    log_activity(admin, f"{action} {target['email']}", "role")
    return out(db.users.find_one({"_id": target["_id"]}))


class PermIn(BaseModel):
    permissions: list[str]


@router.put("/{user_id}/permissions")
def set_permissions(user_id: str, body: PermIn, admin: dict = Depends(require_admin)):
    target = get_or_404(db.users, user_id, "User")
    if target["role"] == ROLE_ADMIN:
        raise HTTPException(400, "Admins always have full access; permissions apply to dispatchers")
    bad = [p for p in body.permissions if p not in GRANTABLE_PERMISSIONS]
    if bad:
        raise HTTPException(400, f"Unknown permission(s): {', '.join(bad)}")
    db.users.update_one({"_id": target["_id"]}, {"$set": {"permissions": sorted(set(body.permissions))}})
    log_activity(admin, f"Updated permissions for {target['email']}", "role")
    return out(db.users.find_one({"_id": target["_id"]}))


class ResetIn(BaseModel):
    new_password: str | None = None


@router.post("/{user_id}/reset-password")
def admin_reset_password(user_id: str, body: ResetIn, admin: dict = Depends(require_admin)):
    target = get_or_404(db.users, user_id, "User")
    guard_super(target, admin, "reset the password of")
    pw = body.new_password
    if pw:
        validate_password(pw)
    else:
        alphabet = string.ascii_letters + string.digits
        pw = "".join(secrets.choice(alphabet) for _ in range(10)) + str(secrets.randbelow(10))
    db.users.update_one({"_id": target["_id"]}, {
        "$set": {"password_hash": hash_password(pw), "must_change_password": True}, "$inc": {"token_version": 1}})
    log_activity(admin, f"Reset password for {target['email']}", "account")
    # Shown once to the admin; the user is asked to change it after logging in.
    return {"message": "Password reset. Share the temporary password securely.", "temporary_password": pw}


@router.delete("/{user_id}")
def delete_user(user_id: str, admin: dict = Depends(require_admin)):
    target = get_or_404(db.users, user_id, "User")
    if target.get("is_super"):
        raise HTTPException(403, "The Super Admin account cannot be deleted")
    if target["_id"] == admin["_id"]:
        raise HTTPException(400, "You cannot delete your own account")
    db.users.delete_one({"_id": target["_id"]})
    log_activity(admin, f"Deleted account {target['email']} ({target['role']})", "account")
    return {"message": "User deleted"}


@router.get("/{user_id}/activity")
def user_activity(user_id: str, _: dict = Depends(require_admin)):
    target = get_or_404(db.users, user_id, "User")
    logs = list(db.activity_logs.find({"user_id": target["_id"]}).sort("created_at", -1).limit(200))
    dispatch_count = db.dispatches.count_documents({"created_by": target["_id"]})
    loads_count = db.loads.count_documents({"created_by": target["_id"]})
    return {"user": out(target), "logs": serialize(logs),
            "summary": {"dispatches_created": dispatch_count, "loads_created": loads_count,
                        "actions_logged": db.activity_logs.count_documents({"user_id": target["_id"]})}}
