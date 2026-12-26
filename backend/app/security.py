"""Secret-key hashing. Only a salted PBKDF2 hash is stored; the key itself is never saved."""
import hashlib, hmac, os, secrets

ROUNDS = 200_000

def hash_secret(secret: str) -> str:
    salt = os.urandom(16)
    return salt.hex() + "$" + hashlib.pbkdf2_hmac("sha256", secret.encode(), salt, ROUNDS).hex()

def verify_secret(secret: str, stored: str) -> bool:
    try: salt_hex, digest = stored.split("$")
    except ValueError: return False
    calc = hashlib.pbkdf2_hmac("sha256", secret.encode(), bytes.fromhex(salt_hex), ROUNDS).hex()
    return hmac.compare_digest(calc, digest)


# ---- passwords: salted scrypt (standard library, no extra package) ----
def hash_password(pw: str) -> str:
    salt = os.urandom(16)
    h = hashlib.scrypt(pw.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return f"scrypt${2**14}$8$1${salt.hex()}${h.hex()}"

def verify_password(pw: str, stored: str) -> bool:
    try:
        algo, n, r, p, salt, digest = stored.split("$")
        if algo != "scrypt": return False
        calc = hashlib.scrypt(pw.encode(), salt=bytes.fromhex(salt), n=int(n), r=int(r), p=int(p), dklen=32)
    except Exception: return False
    return hmac.compare_digest(calc.hex(), digest)

DUMMY_HASH = hash_password("not-a-real-password-0")  # checked when the email is unknown, so timing does not reveal which emails exist
def sha256(s: str) -> str: return hashlib.sha256(s.encode()).hexdigest()
def new_token() -> str: return secrets.token_urlsafe(32)