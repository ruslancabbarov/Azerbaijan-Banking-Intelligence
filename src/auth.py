import base64
import hashlib
import hmac
import os
import secrets
import time
from datetime import datetime, timedelta, timezone
from typing import Dict, Optional

import jwt
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import Column, DateTime, Integer, String, Text, create_engine, text
from sqlalchemy.orm import Session, declarative_base, sessionmaker

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./abi_users.db").strip()
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql+psycopg://", 1)
elif DATABASE_URL.startswith("postgresql://") and "+psycopg" not in DATABASE_URL:
    DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+psycopg://", 1)

SECRET_KEY = os.getenv("SECRET_KEY", "dev-secret-change-in-render-2026")
ALGORITHM = "HS256"
WORKER_INVITE_CODE = os.getenv("WORKER_INVITE_CODE", "").strip()

connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, index=True)
    full_name = Column(String(120), nullable=False)
    email = Column(String(160), unique=True, index=True, nullable=False)
    password_hash = Column(String(256), nullable=False)
    role = Column(String(20), default="customer", nullable=False)
    avatar_url = Column(Text, nullable=True)
    department = Column(String(120), nullable=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))


Base.metadata.create_all(bind=engine)

with engine.begin() as conn:
    if not DATABASE_URL.startswith("sqlite"):
        conn.execute(text("ALTER TABLE users ALTER COLUMN avatar_url TYPE TEXT;"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS department VARCHAR(120);"))
    else:
        try:
            conn.execute(text("ALTER TABLE users ADD COLUMN department VARCHAR(120);"))
        except Exception:
            pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt.encode("utf-8"), n=16384, r=8, p=1)
    return f"{salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt, hex_dk = stored_hash.split("$", 1)
        dk = hashlib.scrypt(password.encode("utf-8"), salt=salt.encode("utf-8"), n=16384, r=8, p=1)
        return hmac.compare_digest(dk.hex(), hex_dk)
    except Exception:
        return False


def create_token(user: User) -> str:
    payload = {
        "sub": str(user.id),
        "email": user.email,
        "role": user.role,
        "name": user.full_name,
        "exp": datetime.now(timezone.utc) + timedelta(days=7),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def serialize_user(user: User) -> dict:
    return {
        "id": user.id,
        "full_name": user.full_name,
        "email": user.email,
        "role": user.role,
        "avatar_url": user.avatar_url,
        "department": user.department or "",
        "created_at": user.created_at.isoformat() if user.created_at else None,
    }


_FAILED_ATTEMPTS: Dict[str, list] = {}


class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=100)
    email: EmailStr
    password: str = Field(..., min_length=8)
    role: str = Field(default="customer")
    invite_code: Optional[str] = ""


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class ProfileUpdateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=100)
    department: Optional[str] = Field(default="", max_length=120)
    current_password: Optional[str] = None
    new_password: Optional[str] = Field(default=None, min_length=8)


router = APIRouter(prefix="/api/auth", tags=["Auth"])
security = HTTPBearer(auto_error=False)


def current_user(
    creds: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: Session = Depends(get_db),
) -> User:
    if not creds:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Giriş tələb olunur.")
    try:
        payload = jwt.decode(creds.credentials, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = int(payload["sub"])
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sessiya bitib, yenidən daxil olun.")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="İstifadəçi tapılmadı.")
    return user


def require_worker(user: User = Depends(current_user)) -> User:
    if user.role != "worker":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Bu bölmə yalnız bank analitikləri üçündür.")
    return user


@router.post("/register")
def register(req: RegisterRequest, db: Session = Depends(get_db)):
    email = req.email.lower().strip()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="Bu e-poçt artıq qeydiyyatdan keçib.")

    role = req.role.lower().strip()
    if role == "worker":
        if not WORKER_INVITE_CODE or req.invite_code != WORKER_INVITE_CODE:
            raise HTTPException(status_code=403, detail="Analitik (Worker) rolu üçün dəvət kodu yanlışdır.")
    else:
        role = "customer"

    user = User(
        full_name=req.full_name.strip(),
        email=email,
        password_hash=hash_password(req.password),
        role=role,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    return {"token": create_token(user), "user": serialize_user(user)}


@router.post("/login")
def login(req: LoginRequest, db: Session = Depends(get_db)):
    email = req.email.lower().strip()
    now = time.time()
    attempts = [t for t in _FAILED_ATTEMPTS.get(email, []) if now - t < 60]
    if len(attempts) >= 5:
        raise HTTPException(status_code=429, detail="Çoxsaylı uğursuz cəhd. 1 dəqiqə sonra yenidən yoxlayın.")

    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(req.password, user.password_hash):
        attempts.append(now)
        _FAILED_ATTEMPTS[email] = attempts
        raise HTTPException(status_code=401, detail="E-poçt və ya parol səhvdir.")

    _FAILED_ATTEMPTS.pop(email, None)
    return {"token": create_token(user), "user": serialize_user(user)}


@router.get("/me")
def get_me(user: User = Depends(current_user)):
    return serialize_user(user)


@router.put("/profile")
def update_profile(
    req: ProfileUpdateRequest,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    user.full_name = req.full_name.strip()
    user.department = (req.department or "").strip()

    if req.new_password:
        if not req.current_password or not verify_password(req.current_password, user.password_hash):
            raise HTTPException(status_code=400, detail="Cari parol yanlışdır.")
        user.password_hash = hash_password(req.new_password)

    db.commit()
    db.refresh(user)
    return {"token": create_token(user), "user": serialize_user(user)}


@router.post("/avatar")
async def upload_avatar(
    file: UploadFile = File(...),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    allowed = {"image/jpeg", "image/png", "image/webp"}
    if file.content_type not in allowed:
        raise HTTPException(status_code=400, detail="Yalnız JPG, PNG və ya WEBP şəkil yükləyə bilərsiniz.")

    raw = await file.read()
    if len(raw) > 800_000:
        raise HTTPException(status_code=413, detail="Şəkil ölçüsü maksimum 800 KB olmalıdır.")

    b64 = base64.b64encode(raw).decode("ascii")
    user.avatar_url = f"data:{file.content_type};base64,{b64}"
    db.commit()
    db.refresh(user)
    return {"user": serialize_user(user)}