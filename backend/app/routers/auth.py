"""Signup, login (dispatcher portal & admin portal), profile, password management."""
import re
import secrets
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field

from .. import db
from ..config import settings
from ..security import (hash_password, verify_password, create_token, get_current_user,
                        effective_permissions, DEFAULT_DISPATCHER_PERMISSIONS, ROLE_ADMIN, ROLE_DISPATCHER)
from ..utils import serialize, now, log_activity

router = APIRouter(prefix="/api/auth", tags=["auth"])

PHONE_RE = re.compile(r"^\+?[0-9\s\-]{7,20}$")


def validate_password(pw: str) -> None:
    if len(pw) < 8 or not re.search(r"[A-Za-z]", pw) or not re.search(r"\d", pw):
        raise HTTPException(400, "Password must be at least 8 characters and include letters and numbers")


def user_payload(user: dict) -> dict:
    u = serialize(user)
    u["permissions"] = effective_permissions(user)
    u.pop("token_version", None)
    return u


class SignupIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=80)
    email: EmailStr
    phone: str
    password: str
    confirm_password: str


class LoginIn(BaseModel):
    email: EmailStr
    password: str
    remember_me: bool = False
    portal: Literal["user", "admin"] = "user"


@router.post("/signup", status_code=201)
def signup(body: SignupIn):
    from ..sysconfig import get_settings
    if not get_settings().get("allow_signup", True):
        raise HTTPException(403, "Self-registration is currently disabled. Contact an administrator.")
    if not PHONE_RE.match(body.phone.strip()):
        raise HTTPException(400, "Enter a valid phone number")
    validate_password(body.password)
    if body.password != body.confirm_password:
        raise HTTPException(400, "Passwords do not match")
    email = body.email.lower()
    if db.users.find_one({"email": email}):
        raise HTTPException(409, "An account with this email already exists")
    user = {
        "full_name": body.full_name.strip(), "email": email, "phone": body.phone.strip(),
        "password_hash": hash_password(body.password), "role": ROLE_DISPATCHER, "is_super": False,
        "permissions": list(DEFAULT_DISPATCHER_PERMISSIONS), "is_active": True, "token_version": 0,
        "notification_prefs": {}, "created_at": now(), "last_login": None,
    }
    user["_id"] = db.users.insert_one(user).inserted_id
    log_activity(user, "Registered a new dispatcher account", "account")
    return {"message": "Account created successfully. You can now log in."}


@router.post("/login")
def login(body: LoginIn):
    user = db.users.find_one({"email": body.email.lower()})
    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(401, "Invalid email or password")
    if not user.get("is_active", True):
        raise HTTPException(403, "Your account has been deactivated. Contact an administrator.")
    if body.portal == "admin" and user["role"] != ROLE_ADMIN:
        log_activity(user, "Denied access to Admin Panel login", "security")
        raise HTTPException(403, "This account is not authorised to access the Admin Panel")
    db.users.update_one({"_id": user["_id"]}, {"$set": {"last_login": now()}})
    log_activity(user, f"Logged in ({'admin panel' if body.portal == 'admin' else 'dispatcher portal'})", "auth")
    return {"token": create_token(user, body.remember_me), "user": user_payload(user)}


@router.post("/logout")
def logout(user: dict = Depends(get_current_user)):
    log_activity(user, "Logged out", "auth")
    return {"message": "Logged out"}


@router.get("/me")
def me(user: dict = Depends(get_current_user)):
    return user_payload(user)


class ProfileIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=80)
    phone: str
    email: EmailStr
    notification_prefs: dict[str, bool] | None = None


@router.put("/me")
def update_me(body: ProfileIn, user: dict = Depends(get_current_user)):
    if not PHONE_RE.match(body.phone.strip()):
        raise HTTPException(400, "Enter a valid phone number")
    email = body.email.lower()
    if email != user["email"] and db.users.find_one({"email": email}):
        raise HTTPException(409, "Email already in use")
    upd = {"full_name": body.full_name.strip(), "phone": body.phone.strip(), "email": email}
    if body.notification_prefs is not None:
        upd["notification_prefs"] = body.notification_prefs
    db.users.update_one({"_id": user["_id"]}, {"$set": upd})
    log_activity(user, "Updated own profile", "account")
    return user_payload(db.users.find_one({"_id": user["_id"]}))


class PasswordIn(BaseModel):
    current_password: str
    new_password: str
    confirm_password: str


@router.post("/change-password")
def change_password(body: PasswordIn, user: dict = Depends(get_current_user)):
    if not verify_password(body.current_password, user["password_hash"]):
        raise HTTPException(400, "Current password is incorrect")
    validate_password(body.new_password)
    if body.new_password != body.confirm_password:
        raise HTTPException(400, "Passwords do not match")
    db.users.update_one({"_id": user["_id"]}, {
        "$set": {"password_hash": hash_password(body.new_password), "must_change_password": False},
        "$inc": {"token_version": 1}})
    log_activity(user, "Changed password", "account")
    fresh = db.users.find_one({"_id": user["_id"]})
    return {"message": "Password changed", "token": create_token(fresh)}


class ForgotIn(BaseModel):
    email: EmailStr


@router.post("/forgot-password")
def forgot_password(body: ForgotIn):
    user = db.users.find_one({"email": body.email.lower()})
    resp = {"message": "If that email is registered, a password reset link has been generated."}
    if user:
        token = secrets.token_urlsafe(32)
        db.password_resets.insert_one({"user_id": user["_id"], "token": token, "used": False,
                                       "expires_at": now() + timedelta(hours=1), "created_at": now()})
        link = f"{settings.FRONTEND_URL}/reset-password?token={token}"
        # No email server is configured in this project: in development the link is returned
        # so the flow can be tested. Set DEV_SHOW_RESET_LINK=false and send it by email in production.
        print(f"[password-reset] {user['email']}: {link}")
        if settings.DEV_SHOW_RESET_LINK:
            resp["dev_reset_link"] = link
    return resp


class ResetIn(BaseModel):
    token: str
    new_password: str
    confirm_password: str


@router.post("/reset-password")
def reset_password(body: ResetIn):
    rec = db.password_resets.find_one({"token": body.token, "used": False})
    if not rec or rec["expires_at"] < now():
        raise HTTPException(400, "This reset link is invalid or has expired")
    validate_password(body.new_password)
    if body.new_password != body.confirm_password:
        raise HTTPException(400, "Passwords do not match")
    db.users.update_one({"_id": rec["user_id"]}, {"$set": {"password_hash": hash_password(body.new_password)},
                                                  "$inc": {"token_version": 1}})
    db.password_resets.update_one({"_id": rec["_id"]}, {"$set": {"used": True}})
    user = db.users.find_one({"_id": rec["user_id"]})
    log_activity(user, "Reset password via reset link", "account")
    return {"message": "Password has been reset. You can now log in."}
